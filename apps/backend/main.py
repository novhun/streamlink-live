"""StreamLink Live sidecar.

Two servers share one event loop:

* the LAN server (HTTPS, 0.0.0.0:8443) serves the phone page and phone signaling only;
* the control server (HTTP, 127.0.0.1, random port) serves the desktop app. It needs a
  token on each request, so other programs and web pages can't start a stream or read
  the stream key.
"""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
import json
import logging
import os
import secrets
import signal
import socket
import ssl
import sys
import threading
from collections.abc import AsyncIterator, Iterator
from pathlib import Path
from typing import Any, Literal

import psutil
import uvicorn
from fastapi import Depends, FastAPI, HTTPException, Request, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response
from pydantic import BaseModel, Field

from cert_gen import CertificateBundle, ensure_certificates
from config_store import ConfigStore
from urllib.parse import urlsplit
from ffmpeg_ctrl import (
    FFmpegError,
    FFmpegToolkit,
    Kind,
    OutputProcess,
    OutputSettings,
    RtmpsTunnel,
    record_command,
    recording_path,
    resolve_encoder,
    stream_command,
    stream_url,
    virtualcam_command,
)
from ip_camera import serve_camera
from network import LanAddress, list_lan_addresses, pick_lan_address
from onvif import OnvifClient, discover
from paths import data_dir, default_record_dir, resource_dir
from profile_store import ProfileStore
from signaling import PhonePeer, SignalingHub
from virtual_cam import VirtualCamera

VERSION = "1.0.2"
LAN_PORT = 8443
KINDS: tuple[Kind, ...] = ("record", "stream", "virtualcam")
MAX_ASSET_BYTES = 40 * 1024 * 1024
MAX_MEDIA_BYTES = 250 * 1024 * 1024
IMAGE_TYPES = {
    b"\x89PNG\r\n\x1a\n": ("png", "image/png"),
    b"\xff\xd8\xff": ("jpg", "image/jpeg"),
    b"GIF8": ("gif", "image/gif"),
    b"RIFF": ("webp", "image/webp"),
}
MEDIA_TYPES: dict[str, tuple[str, str]] = {
    ".mp4": ("video/mp4", "video"),
    ".m4v": ("video/mp4", "video"),
    ".webm": ("video/webm", "video"),
    ".mov": ("video/quicktime", "video"),
    ".ogv": ("video/ogg", "video"),
    ".mp3": ("audio/mpeg", "audio"),
    ".wav": ("audio/wav", "audio"),
    ".ogg": ("audio/ogg", "audio"),
    ".m4a": ("audio/mp4", "audio"),
    ".aac": ("audio/aac", "audio"),
    ".flac": ("audio/flac", "audio"),
}
APP_ORIGINS = ["app://streamlink", "http://localhost:5173", "http://127.0.0.1:5173"]

log = logging.getLogger("streamlink")


class Studio:
    """State shared by both servers."""

    def __init__(self) -> None:
        self.data = data_dir()
        self.token = os.environ.get("STREAMLINK_TOKEN") or secrets.token_urlsafe(24)
        self.config = ConfigStore(self.data / "config.json")
        self.profiles = ProfileStore(self.data, self.config)
        self.assets = self.data / "assets"
        self.assets.mkdir(exist_ok=True)
        self.hub = SignalingHub()
        self.toolkit = FFmpegToolkit([])
        self.outputs = {kind: OutputProcess(kind, self._output_changed) for kind in KINDS}
        self.listeners: set[asyncio.Queue[dict[str, Any]]] = set()
        self.lan = LanAddress("127.0.0.1", "offline")
        self.lan_port = LAN_PORT
        self.preferred_ip: str | None = None
        self.certificates: CertificateBundle | None = None
        self.ssl_context: ssl.SSLContext | None = None
        self.stopping = asyncio.Event()
        self._load_preferred_ip(self.profiles.load_active())

    # --- network ---

    def _load_preferred_ip(self, config: dict[str, Any] | None) -> None:
        try:
            value = (config or {})["settings"]["network"]["preferredIp"]
        except (KeyError, TypeError):
            value = None
        self.preferred_ip = value if isinstance(value, str) and value else None

    def refresh_network(self) -> bool:
        """Follow LAN changes, and reissue the certificate for a new address."""
        lan = pick_lan_address(self.preferred_ip)
        if lan == self.lan and self.certificates:
            return False
        bundle = ensure_certificates(self.data / "certs", lan.ip)
        self.lan, self.certificates = lan, bundle
        if self.ssl_context:
            # New connections use the new certificate; the server keeps running.
            self.ssl_context.load_cert_chain(bundle.cert_path, bundle.key_path)
        log.info("LAN address: %s (%s)", lan.ip, lan.interface)
        return True

    def info(self) -> dict[str, Any]:
        base = f"https://{self.lan.ip}:{self.lan_port}"
        return {
            "version": VERSION,
            "platform": sys.platform,
            "lan": self.lan.as_dict(),
            "addresses": [a.as_dict() for a in list_lan_addresses()],
            "port": self.lan_port,
            "baseUrl": base,
            "camUrl": f"{base}/cam",
            "pairingUrl": f"{base}/cam#{self.hub.code}",
            "pairingCode": self.hub.code,
            "caFingerprint": self.certificates.fingerprint if self.certificates else "",
            "defaultRecordDir": str(default_record_dir()),
            "ffmpeg": self.toolkit.describe(),
        }

    # --- telemetry ---

    def publish(self, message: dict[str, Any]) -> None:
        for queue in self.listeners:
            if queue.full():
                queue.get_nowait()
            queue.put_nowait(message)

    async def _output_changed(self, output: OutputProcess) -> None:
        self.publish({"type": "output", "kind": output.kind, **output.snapshot()})

    def telemetry(self) -> dict[str, Any]:
        return {
            "type": "telemetry",
            "cpu": round(psutil.cpu_percent(), 1),
            "encoderCpu": round(sum(o.cpu_percent() for o in self.outputs.values()), 1),
            "outputs": {kind: output.snapshot() for kind, output in self.outputs.items()},
        }

    async def telemetry_loop(self) -> None:
        tick = 0
        while True:
            await asyncio.sleep(1)
            tick += 1
            self.publish(self.telemetry())
            await self.hub.expire()
            if tick % 5 == 0:
                try:
                    changed = await asyncio.to_thread(self.refresh_network)
                except OSError:
                    log.exception("Could not refresh the network state")
                    continue
                if changed:
                    self.publish({"type": "info", "info": self.info()})

    async def stop_outputs(self) -> None:
        await asyncio.gather(*(output.stop() for output in self.outputs.values()))


# --- request models -----------------------------------------------------------


class EncodeRequest(BaseModel):
    width: int = Field(1920, ge=320, le=3840, multiple_of=2)
    height: int = Field(1080, ge=240, le=2160, multiple_of=2)
    fps: int = Field(60, ge=15, le=60)
    bitrate: int = Field(6000, ge=500, le=60000)
    encoder: str = "auto"
    audioBitrate: int = Field(160, ge=64, le=320)

    def output(self) -> OutputSettings:
        return OutputSettings(self.width, self.height, self.fps, self.bitrate, self.encoder, self.audioBitrate)


class RecordRequest(EncodeRequest):
    directory: str = ""
    container: Literal["mp4", "mkv"] = "mp4"


class StreamRequest(EncodeRequest):
    bitrate: int = Field(6000, ge=2500, le=8000)
    server: str
    key: str = ""


class OnvifRequest(BaseModel):
    service: str = Field(max_length=500)
    username: str = Field("", max_length=200)
    password: str = Field("", max_length=200)


class ProfileCreateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=60)
    config: dict[str, Any] | None = None
    activate: bool = True


class ProfileRenameRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=60)


# --- control server -----------------------------------------------------------


def create_control_app(studio: Studio) -> FastAPI:
    app = FastAPI(title="StreamLink Live control", docs_url=None, redoc_url=None, openapi_url=None)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=APP_ORIGINS,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    def valid(token: str | None) -> bool:
        return token is not None and secrets.compare_digest(token.encode(), studio.token.encode())

    def authorize(request: Request) -> None:
        if not valid(request.headers.get("x-streamlink-token")):
            raise HTTPException(401, "Missing or wrong token.")

    async def accept(socket: WebSocket) -> bool:
        if not valid(socket.query_params.get("token")):
            await socket.close(4401)
            return False
        await socket.accept()
        return True

    @app.exception_handler(FFmpegError)
    async def ffmpeg_error(_: Request, exc: FFmpegError) -> JSONResponse:
        return JSONResponse({"detail": str(exc)}, status_code=409)

    api = Depends(authorize)

    @app.get("/api/info", dependencies=[api])
    async def info() -> dict[str, Any]:
        return studio.info()

    @app.post("/api/pairing/rotate", dependencies=[api])
    async def rotate_pairing() -> dict[str, Any]:
        studio.hub.rotate_code()
        return studio.info()

    @app.get("/api/config", dependencies=[api])
    async def get_config() -> dict[str, Any]:
        return {"config": await asyncio.to_thread(studio.profiles.load_active)}

    @app.put("/api/config", dependencies=[api])
    async def put_config(config: dict[str, Any]) -> dict[str, bool]:
        await asyncio.to_thread(studio.profiles.save_active, config)
        before = studio.preferred_ip
        studio._load_preferred_ip(config)
        if studio.preferred_ip != before and await asyncio.to_thread(studio.refresh_network):
            studio.publish({"type": "info", "info": studio.info()})
        return {"saved": True}

    @app.get("/api/profiles", dependencies=[api])
    async def list_profiles() -> dict[str, Any]:
        return await asyncio.to_thread(studio.profiles.list_profiles)

    @app.post("/api/profiles", dependencies=[api])
    async def create_profile(body: ProfileCreateRequest) -> dict[str, Any]:
        result = await asyncio.to_thread(
            studio.profiles.create_profile, body.name, body.config, activate=body.activate
        )
        if body.activate and body.config is not None:
            before = studio.preferred_ip
            studio._load_preferred_ip(body.config)
            if studio.preferred_ip != before and await asyncio.to_thread(studio.refresh_network):
                studio.publish({"type": "info", "info": studio.info()})
        return result

    @app.get("/api/profiles/{profile_id}", dependencies=[api])
    async def get_profile(profile_id: str) -> dict[str, Any]:
        try:
            meta, config = await asyncio.to_thread(studio.profiles.get_profile_config, profile_id)
        except (KeyError, ValueError) as exc:
            raise HTTPException(404, str(exc)) from exc
        return {"profile": meta, "config": config}

    @app.patch("/api/profiles/{profile_id}", dependencies=[api])
    async def rename_profile(profile_id: str, body: ProfileRenameRequest) -> dict[str, Any]:
        try:
            return await asyncio.to_thread(studio.profiles.rename_profile, profile_id, body.name)
        except KeyError as exc:
            raise HTTPException(404, str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from exc

    @app.post("/api/profiles/{profile_id}/activate", dependencies=[api])
    async def activate_profile(profile_id: str) -> dict[str, Any]:
        try:
            result = await asyncio.to_thread(studio.profiles.activate_profile, profile_id)
        except (KeyError, ValueError) as exc:
            raise HTTPException(404, str(exc)) from exc
        before = studio.preferred_ip
        studio._load_preferred_ip(result["config"])
        if studio.preferred_ip != before and await asyncio.to_thread(studio.refresh_network):
            studio.publish({"type": "info", "info": studio.info()})
        return result

    @app.delete("/api/profiles/{profile_id}", dependencies=[api])
    async def delete_profile(profile_id: str) -> dict[str, Any]:
        try:
            return await asyncio.to_thread(studio.profiles.delete_profile, profile_id)
        except KeyError as exc:
            raise HTTPException(404, str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from exc

    @app.post("/api/assets", dependencies=[api])
    async def add_asset(file: UploadFile) -> dict[str, str]:
        data = await file.read(MAX_ASSET_BYTES + 1)
        if len(data) > MAX_ASSET_BYTES:
            raise HTTPException(413, "Images can be up to 40 MB.")
        kind = next((k for magic, k in IMAGE_TYPES.items() if data.startswith(magic)), None)
        if kind is None:
            raise HTTPException(415, "Choose a PNG, JPEG, WebP or GIF image.")
        name = f"{hashlib.sha256(data).hexdigest()[:24]}.{kind[0]}"
        await asyncio.to_thread((studio.assets / name).write_bytes, data)
        return {"asset": name}

    @app.get("/api/assets/{name}", dependencies=[api])
    async def get_asset(name: str) -> Response:
        path = studio.assets / Path(name).name
        media = next((m for ext, m in IMAGE_TYPES.values() if path.suffix == f".{ext}"), None)
        if media is None or not path.is_file():
            raise HTTPException(404, "That image is no longer in the studio folder.")
        return FileResponse(path, media_type=media)

    @app.post("/api/media", dependencies=[api])
    async def add_media(file: UploadFile) -> dict[str, str]:
        ext = Path(file.filename or "").suffix.lower()
        info = MEDIA_TYPES.get(ext)
        if info is None:
            raise HTTPException(415, "Choose a video (MP4, WebM, MOV) or audio (MP3, WAV, OGG, M4A, AAC, FLAC) file.")
        hasher = hashlib.sha256()
        total = 0
        tmp_path = studio.assets / f".upload-{secrets.token_hex(8)}{ext}"
        try:
            with tmp_path.open("wb") as handle:
                while chunk := await file.read(1024 * 1024):
                    total += len(chunk)
                    if total > MAX_MEDIA_BYTES:
                        raise HTTPException(413, "Media files can be up to 250 MB.")
                    hasher.update(chunk)
                    handle.write(chunk)
            name = f"{hasher.hexdigest()[:24]}{ext}"
            final_path = studio.assets / name
            await asyncio.to_thread(os.replace, tmp_path, final_path)
        except BaseException:
            tmp_path.unlink(missing_ok=True)
            raise
        return {"asset": name, "kind": info[1]}

    @app.get("/api/media/{name}")
    async def get_media(name: str, request: Request, token: str | None = None) -> Response:
        given = token or request.headers.get("x-streamlink-token", "")
        if not secrets.compare_digest(given, studio.token):
            raise HTTPException(401, "Missing or wrong token.")
        path = studio.assets / Path(name).name
        info = MEDIA_TYPES.get(path.suffix.lower())
        if info is None or not path.is_file():
            raise HTTPException(404, "That media file is no longer in the studio folder.")
        return FileResponse(path, media_type=info[0])

    @app.post("/api/outputs/record/start", dependencies=[api])
    async def start_record(body: RecordRequest) -> dict[str, Any]:
        build, settings = studio.toolkit.build_for(), body.output()
        encoder = resolve_encoder(build, settings.encoder)
        target = recording_path(body.directory or default_record_dir(), body.container)
        output = studio.outputs["record"]
        command = record_command(build, settings, encoder, target)
        await output.start(command, target=str(target), encoder=encoder)
        return output.snapshot()

    @app.post("/api/outputs/stream/start", dependencies=[api])
    async def start_stream(body: StreamRequest) -> dict[str, Any]:
        url = stream_url(body.server, body.key)
        build, settings = studio.toolkit.build_for(url.split(":", 1)[0]), body.output()
        encoder = resolve_encoder(build, settings.encoder)
        output = studio.outputs["stream"]
        tunnel: RtmpsTunnel | None = None
        push_url = url
        tcurl: str | None = None
        if url.startswith("rtmps://") and build.secure_transport:
            parts = urlsplit(url)
            assert parts.hostname is not None
            tunnel = RtmpsTunnel(parts.hostname, parts.port or 443)
            local_port = await tunnel.start()
            path_q = parts.path + (f"?{parts.query}" if parts.query else "")
            push_url = f"rtmp://127.0.0.1:{local_port}{path_q}"
            app_name = parts.path.strip("/").split("/", 1)[0]
            tcurl = f"rtmps://{parts.hostname}:{parts.port or 443}/{app_name}"
        await output.start(
            stream_command(build, settings, encoder, push_url, tcurl=tcurl),
            target=body.server,
            encoder=encoder,
            secrets=[body.key.strip(), url.removeprefix(body.server.strip()).lstrip("/")],
            tunnel=tunnel,
        )
        return output.snapshot()

    @app.post("/api/outputs/virtualcam/start", dependencies=[api])
    async def start_virtualcam(body: EncodeRequest) -> dict[str, Any]:
        output = studio.outputs["virtualcam"]
        if output.active:
            raise FFmpegError("The virtual camera is already on.")
        build, settings = studio.toolkit.build_for(), body.output()
        camera = VirtualCamera(settings.width, settings.height, settings.fps)
        device = await camera.open()
        try:
            await output.start(
                virtualcam_command(build, settings), target=device, encoder=None, on_stdout=camera.consumer()
            )
        except FFmpegError:
            await camera.close()
            raise
        return output.snapshot()

    @app.post("/api/outputs/{kind}/stop", dependencies=[api])
    async def stop_output(kind: Kind) -> dict[str, Any]:
        await studio.outputs[kind].stop()
        return studio.outputs[kind].snapshot()

    @app.get("/api/cameras", dependencies=[api])
    async def find_cameras() -> dict[str, Any]:
        return {"cameras": await asyncio.to_thread(discover)}

    @app.post("/api/cameras/streams", dependencies=[api])
    async def camera_streams(body: OnvifRequest) -> dict[str, Any]:
        client = OnvifClient(body.service, body.username, body.password)
        return {"streams": await asyncio.to_thread(client.streams)}

    @app.post("/api/shutdown", dependencies=[api])
    async def shutdown() -> dict[str, bool]:
        await studio.stop_outputs()
        studio.stopping.set()
        return {"stopped": True}

    @app.websocket("/ws/media/{kind}")
    async def media(socket: WebSocket, kind: Kind) -> None:
        """Binary messages are media; the text message `end` finishes the output."""
        if not await accept(socket):
            return
        output = studio.outputs[kind]
        try:
            while True:
                message = await socket.receive()
                if message["type"] == "websocket.disconnect" or message.get("text") == "end":
                    break
                if (data := message.get("bytes")) and not await output.write(data):
                    break
        finally:
            # Also on a lost connection: what was sent so far must stay playable.
            await output.stop()
            with contextlib.suppress(RuntimeError):
                await socket.close()

    @app.websocket("/ws/camera")
    async def camera(socket: WebSocket) -> None:
        """The client sends the address first, then receives JPEG frames and status messages."""
        if not await accept(socket):
            return
        try:
            await serve_camera(socket, studio.toolkit)
        finally:
            with contextlib.suppress(RuntimeError):
                await socket.close()

    @app.websocket("/ws/telemetry")
    async def telemetry(socket: WebSocket) -> None:
        if not await accept(socket):
            return
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=100)
        studio.listeners.add(queue)

        async def send() -> None:
            await socket.send_json({"type": "info", "info": studio.info()})
            while True:
                await socket.send_json(await queue.get())

        sender = asyncio.create_task(send())
        try:
            while True:
                await socket.receive_text()
        except WebSocketDisconnect:
            pass
        finally:
            studio.listeners.discard(queue)
            sender.cancel()
            await asyncio.gather(sender, return_exceptions=True)

    @app.websocket("/ws/signaling")
    async def desktop_signaling(socket: WebSocket) -> None:
        if not await accept(socket):
            return
        await studio.hub.attach_desktop(socket)
        try:
            while True:
                await studio.hub.from_desktop(await socket.receive_json())
        except (WebSocketDisconnect, json.JSONDecodeError):
            pass
        finally:
            studio.hub.detach_desktop(socket)

    return app


# --- LAN server ---------------------------------------------------------------


def create_lan_app(studio: Studio) -> FastAPI:
    app = FastAPI(title="StreamLink Live camera", docs_url=None, redoc_url=None, openapi_url=None)
    hub = studio.hub
    page = resource_dir() / "static" / "cam.html"
    icon = resource_dir() / "static" / "icon.png"

    @app.middleware("http")
    async def headers(request: Request, call_next: Any) -> Response:
        response: Response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        return response

    @app.get("/")
    async def root() -> RedirectResponse:
        return RedirectResponse("/cam")

    @app.get("/cam")
    async def cam() -> FileResponse:
        return FileResponse(page, media_type="text/html")

    @app.get("/icon.png")
    async def app_icon() -> FileResponse:
        return FileResponse(icon, media_type="image/png")

    @app.get("/ca.crt")
    async def ca() -> FileResponse:
        assert studio.certificates is not None
        return FileResponse(
            studio.certificates.ca_path,
            media_type="application/x-x509-ca-cert",
            filename="streamlink-live-ca.crt",
        )

    @app.websocket("/ws/signaling")
    async def phone_signaling(socket: WebSocket) -> None:
        origin = socket.headers.get("origin")
        if origin and origin.split("://", 1)[-1] != socket.headers.get("host"):
            await socket.close(4403)
            return
        await socket.accept()
        client = socket.client.host if socket.client else "unknown"
        peer: PhonePeer | None = None

        async def send(active: PhonePeer) -> None:
            while (message := await active.outbox.get()) is not None:
                await socket.send_json(message)
            await socket.close(4000)

        sender: asyncio.Task[None] | None = None
        try:
            peer, reply = await hub.join(client, await socket.receive_json())
            await socket.send_json(reply)
            if peer is None:
                await socket.close(4001)
                return
            sender = asyncio.create_task(send(peer))
            while True:
                message = await socket.receive_json()
                if message.get("type") != "ping":
                    await hub.from_phone(peer, message)
        except (WebSocketDisconnect, json.JSONDecodeError, RuntimeError):
            pass
        finally:
            if peer:
                await hub.leave(peer)
            if sender:
                sender.cancel()
                await asyncio.gather(sender, return_exceptions=True)

    def peer_for(request: Request) -> PhonePeer:
        peer = hub.phone_by_session(request.headers.get("x-session", ""))
        if peer is None:
            raise HTTPException(410, "This phone is no longer connected.")
        return peer

    @app.post("/signal/join")
    async def signal_join(request: Request, message: dict[str, Any]) -> dict[str, Any]:
        client = request.client.host if request.client else "unknown"
        peer, reply = await hub.join(client, message)
        if peer:
            peer.polling = True
        return reply

    @app.post("/signal/send")
    async def signal_send(message: dict[str, Any], peer: PhonePeer = Depends(peer_for)) -> dict[str, bool]:
        if message.get("type") == "bye":
            await hub.leave(peer)
        else:
            await hub.from_phone(peer, message)
        return {"ok": True}

    @app.get("/signal/poll")
    async def signal_poll(peer: PhonePeer = Depends(peer_for)) -> dict[str, Any]:
        messages, connected = await hub.poll(peer)
        return {"messages": messages, "connected": connected}

    return app


# --- process ------------------------------------------------------------------


class EmbeddedServer(uvicorn.Server):
    """A server whose lifetime `run` controls, instead of process signals."""

    @contextlib.contextmanager
    def capture_signals(self) -> Iterator[None]:
        yield


def bind(host: str, port: int, attempts: int = 1) -> socket.socket:
    for offset in range(attempts):
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        if sys.platform != "win32":
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sock.bind((host, port + offset if port else 0))
        except OSError:
            sock.close()
            if offset == attempts - 1:
                raise
            continue
        return sock
    raise OSError("No port to bind")


def watch_parent(loop: asyncio.AbstractEventLoop, stopping: asyncio.Event) -> None:
    """Stop when the desktop app goes away, even if it crashed."""

    def wait() -> None:
        with contextlib.suppress(OSError, ValueError):
            while sys.stdin.buffer.read(1024):
                pass
        with contextlib.suppress(RuntimeError):
            loop.call_soon_threadsafe(stopping.set)

    threading.Thread(target=wait, daemon=True, name="parent-watch").start()


@contextlib.asynccontextmanager
async def serving(server: uvicorn.Server, sock: socket.socket) -> AsyncIterator[None]:
    task = asyncio.create_task(server.serve(sockets=[sock]))
    while not server.started:
        if task.done():
            task.result()
            raise RuntimeError("A server stopped while starting")
        await asyncio.sleep(0.02)
    try:
        yield
    finally:
        server.should_exit = True
        with contextlib.suppress(asyncio.TimeoutError, TimeoutError):
            await asyncio.wait_for(task, 5)


async def run() -> None:
    studio = Studio()
    await asyncio.to_thread(studio.refresh_network)
    studio.toolkit = await asyncio.to_thread(FFmpegToolkit.detect)
    assert studio.certificates is not None

    lan_socket = bind("0.0.0.0", LAN_PORT, attempts=20)
    studio.lan_port = lan_socket.getsockname()[1]
    control_socket = bind("127.0.0.1", int(os.environ.get("STREAMLINK_CONTROL_PORT", "0")))
    control_port = control_socket.getsockname()[1]

    lan_config = uvicorn.Config(
        create_lan_app(studio),
        ssl_certfile=str(studio.certificates.cert_path),
        ssl_keyfile=str(studio.certificates.key_path),
        ws_ping_interval=5,
        ws_ping_timeout=8,
        timeout_graceful_shutdown=2,
        log_level="warning",
        lifespan="off",
    )
    lan_config.load()
    studio.ssl_context = lan_config.ssl
    control_config = uvicorn.Config(
        create_control_app(studio),
        ws_max_size=256 * 1024 * 1024,
        # The media socket applies back-pressure, which can delay a pong for long.
        ws_ping_interval=None,
        timeout_graceful_shutdown=2,
        log_level="warning",
        lifespan="off",
    )

    loop = asyncio.get_running_loop()
    for name in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(name, studio.stopping.set)
        except NotImplementedError:  # Windows event loops
            signal.signal(name, lambda *_: loop.call_soon_threadsafe(studio.stopping.set))
    if os.environ.get("STREAMLINK_PARENT_WATCH"):
        watch_parent(loop, studio.stopping)

    async with (
        serving(EmbeddedServer(lan_config), lan_socket),
        serving(EmbeddedServer(control_config), control_socket),
    ):
        ready: dict[str, Any] = {"controlPort": control_port, "lanPort": studio.lan_port}
        if "STREAMLINK_TOKEN" not in os.environ:
            ready["token"] = studio.token
        print("STREAMLINK_READY " + json.dumps(ready), flush=True)
        log.info("Phone camera page: %s", studio.info()["camUrl"])
        telemetry = asyncio.create_task(studio.telemetry_loop())
        try:
            await studio.stopping.wait()
        finally:
            telemetry.cancel()
            await studio.stop_outputs()


def main() -> None:
    logging.basicConfig(
        level=os.environ.get("STREAMLINK_LOG", "INFO").upper(),
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
        stream=sys.stderr,
    )
    asyncio.run(run())


if __name__ == "__main__":
    main()
