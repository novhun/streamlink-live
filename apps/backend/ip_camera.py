"""Network cameras: FFmpeg reads any address it understands, and hands over JPEG frames.

JPEG keeps this independent of the camera's codec (H.264, H.265, MJPEG), and each frame
stands alone, so a slow viewer can skip to the newest one instead of falling behind.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import re
import subprocess
from collections import deque
from typing import Any
from urllib.parse import quote, urlsplit, urlunsplit

from fastapi import WebSocket, WebSocketDisconnect

from ffmpeg_ctrl import FFmpegBuild, FFmpegError, FFmpegToolkit

log = logging.getLogger("streamlink.camera")

SCHEMES = ("rtsp", "rtsps", "rtmp", "rtmps", "http", "https", "srt")
# Keeps a hostile address or playlist from reading local files.
PROTOCOLS = "rtsp,rtsps,rtp,srtp,udp,tcp,tls,http,https,crypto,rtmp,rtmps,srt"
MAX_WIDTH = 1920
# Halves 60 fps cameras, and leaves room for the jitter of a 30 fps camera.
MIN_FRAME_GAP = 0.025
MAX_FRAME_BYTES = 16 * 1024 * 1024
FIRST_FRAME_SECONDS = 20.0
STALL_SECONDS = 10.0
RETRY_SECONDS = (2, 4, 8, 15)
_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def camera_url(address: str, username: str = "", password: str = "") -> str:
    """Check the address, and put the login into it. A login typed in the address wins."""
    address = address.strip()
    try:
        parts = urlsplit(address)
        host = parts.hostname
        _ = parts.port
    except ValueError as exc:
        raise FFmpegError("The camera address is not valid.") from exc
    if parts.scheme.lower() not in SCHEMES or not host:
        raise FFmpegError("The camera address must start with rtsp://, http://, rtmp:// or srt://.")
    if username and "@" not in parts.netloc:
        login = quote(username, safe="") + (":" + quote(password, safe="") if password else "")
        parts = parts._replace(netloc=f"{login}@{parts.netloc}")
    return urlunsplit(parts)


def camera_command(build: FFmpegBuild, url: str) -> list[str]:
    scheme = url.split(":", 1)[0].lower()
    if scheme in ("rtsp", "rtsps"):
        network = ["-rtsp_flags", "prefer_tcp", "-timeout", "8000000"]
    elif scheme == "srt":
        network = []
    else:
        network = ["-rw_timeout", "8000000"]
    return [
        build.path, "-hide_banner", "-loglevel", "warning", "-nostdin",
        "-protocol_whitelist", PROTOCOLS,
        "-fflags", "nobuffer", "-flags", "low_delay",
        "-analyzeduration", "1500000", "-probesize", "2000000",
        *network, "-i", url,
        "-map", "0:v:0", "-an", "-sn", "-dn",
        "-vf", f"select='isnan(prev_selected_t)+gte(t-prev_selected_t,{MIN_FRAME_GAP})',scale=w='min({MAX_WIDTH},iw)':h=-2",
        "-pix_fmt", "yuvj420p", "-fps_mode", "passthrough",
        "-c:v", "mjpeg", "-q:v", "3", "-flush_packets", "1", "-f", "mpjpeg", "pipe:1",
    ]


async def read_frame(stream: asyncio.StreamReader) -> bytes | None:
    """Read one part of FFmpeg's multipart output. None at the end of the stream."""
    length = 0
    while True:
        line = await stream.readline()
        if not line:
            return None
        text = line.strip().lower()
        if text.startswith(b"content-length:"):
            length = int(text.split(b":", 1)[1])
        elif not text and length:
            break
    if length > MAX_FRAME_BYTES:
        raise ValueError("Frame too large")
    try:
        return await stream.readexactly(length)
    except asyncio.IncompleteReadError:
        return None


def explain(output: str) -> str:
    known = (
        (r"401|Unauthorized|authorization failed", "The camera refused the username or password."),
        (r"403|Forbidden", "The camera doesn’t allow this login to view the stream."),
        (r"404|Not Found|400 Bad Request|454|Stream not found", "The camera is there, but this stream path is wrong."),
        (r"Connection refused", "The camera refused the connection. Check the port, and that RTSP is on."),
        (r"No route to host|Network is unreachable|Host is down", "The camera can’t be reached. Check the IP address and the Wi-Fi."),
        (r"timed out|Operation timed out|Error number -138", "The camera didn’t answer. Check the IP address and the Wi-Fi."),
        (r"resolve hostname|Name or service|nodename nor servname", "The camera’s name could not be found."),
        (r"Protocol not found", "The installed FFmpeg can’t read this kind of address."),
        (r"matches no streams|Invalid data found", "That address has no video."),
    )
    for pattern, message in known:
        if re.search(pattern, output, re.IGNORECASE):
            return message
    return "The camera’s video stopped."


class CameraFeed:
    """One camera for one viewer. It reconnects by itself until the viewer leaves."""

    def __init__(self, socket: WebSocket, build: FFmpegBuild, url: str) -> None:
        self.socket = socket
        self.build = build
        self.url = url
        self._latest: bytes | None = None
        self._fresh = asyncio.Event()

    async def run(self) -> None:
        tasks = [asyncio.create_task(job()) for job in (self._capture, self._send_frames, self._wait_for_close)]
        try:
            await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)

    async def _wait_for_close(self) -> None:
        with contextlib.suppress(WebSocketDisconnect, RuntimeError):
            while True:
                await self.socket.receive_text()

    async def _send_frames(self) -> None:
        while True:
            await self._fresh.wait()
            self._fresh.clear()
            frame, self._latest = self._latest, None
            if frame:
                await self.socket.send_bytes(frame)

    async def _capture(self) -> None:
        failures = 0
        while True:
            frames, output = await self._run_ffmpeg()
            failures = 0 if frames else failures + 1
            await self.socket.send_json({"type": "error", "message": explain(output)})
            await asyncio.sleep(RETRY_SECONDS[min(failures, len(RETRY_SECONDS) - 1)])

    async def _run_ffmpeg(self) -> tuple[int, str]:
        process = await asyncio.create_subprocess_exec(
            *camera_command(self.build, self.url),
            stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            limit=MAX_FRAME_BYTES,
            creationflags=_NO_WINDOW,
        )
        assert process.stdout is not None and process.stderr is not None
        recent: deque[str] = deque(maxlen=20)
        errors = asyncio.create_task(self._collect(process.stderr, recent))
        frames = 0
        try:
            while True:
                limit = STALL_SECONDS if frames else FIRST_FRAME_SECONDS
                try:
                    frame = await asyncio.wait_for(read_frame(process.stdout), limit)
                except (asyncio.TimeoutError, TimeoutError):
                    recent.append("timed out")
                    break
                except ValueError:
                    break
                if frame is None:
                    break
                frames += 1
                self._latest = frame
                self._fresh.set()
        finally:
            if process.returncode is None:
                with contextlib.suppress(ProcessLookupError):
                    process.kill()
            await process.wait()
            await asyncio.gather(errors, return_exceptions=True)
        return frames, "\n".join(recent)

    @staticmethod
    async def _collect(stream: asyncio.StreamReader, recent: deque[str]) -> None:
        while line := await stream.readline():
            recent.append(line.decode("utf-8", "replace").strip())


async def serve_camera(socket: WebSocket, toolkit: FFmpegToolkit) -> None:
    """The first message holds the address and login, which keeps them out of the URL."""
    try:
        request: dict[str, Any] = await socket.receive_json()
        url = camera_url(
            str(request.get("url", "")), str(request.get("username", "")), str(request.get("password", ""))
        )
        build = toolkit.build_for("srt" if url.startswith("srt:") else None)
    except (WebSocketDisconnect, json.JSONDecodeError):
        return
    except FFmpegError as exc:
        await socket.send_json({"type": "invalid", "message": str(exc)})
        return
    log.info("Camera opened: %s", urlsplit(url).hostname)
    await CameraFeed(socket, build, url).run()
