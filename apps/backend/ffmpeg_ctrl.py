"""FFmpeg discovery, hardware encoder detection, and output processes.

Each output (record, stream, virtual camera) is one FFmpeg process. The desktop app
sends it the composited programme as a Matroska/WebM byte stream on stdin.
"""

from __future__ import annotations

import asyncio
import datetime as dt
import logging
import os
import re
import shutil
import ssl
import subprocess
import sys
import time
from collections import deque
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal
from urllib.parse import quote, urlsplit

import psutil

log = logging.getLogger("streamlink.ffmpeg")

Kind = Literal["record", "stream", "virtualcam"]
State = Literal["idle", "starting", "running", "stopping", "error"]

SOFTWARE_ENCODER = "libx264"
_HARDWARE_ENCODERS: dict[str, tuple[str, ...]] = {
    "darwin": ("h264_videotoolbox",),
    "win32": ("h264_nvenc", "h264_amf"),
    "linux": ("h264_nvenc",),
}
KNOWN_ENCODERS = ("h264_videotoolbox", "h264_nvenc", "h264_amf", SOFTWARE_ENCODER)
_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)

_STATS = {
    "frame": re.compile(r"frame=\s*(\d+)"),
    "size": re.compile(r"size=\s*(\d+)\s*(?:kB|KiB)"),
    "time": re.compile(r"time=\s*(\d+):(\d+):(\d+(?:\.\d+)?)"),
    "bitrate": re.compile(r"bitrate=\s*([\d.]+)kbits/s"),
    "dup": re.compile(r"dup=\s*(\d+)"),
    "drop": re.compile(r"drop=\s*(\d+)"),
    "speed": re.compile(r"speed=\s*([\d.]+)x"),
}


class FFmpegError(RuntimeError):
    """A problem to show to the user as it is."""


# --- discovery ---------------------------------------------------------------


def _candidate_binaries() -> list[str]:
    exe = "ffmpeg.exe" if sys.platform == "win32" else "ffmpeg"
    candidates = [
        os.environ.get("STREAMLINK_FFMPEG"),
        shutil.which("ffmpeg"),
        f"/opt/homebrew/bin/{exe}",
        f"/usr/local/bin/{exe}",
    ]
    found: list[str] = []
    for item in candidates:
        if item and Path(item).is_file() and item not in found:
            found.append(item)
    return found


def _run(binary: str, *args: str, timeout: float = 15) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [binary, "-hide_banner", *args],
        capture_output=True,
        text=True,
        errors="replace",
        timeout=timeout,
        stdin=subprocess.DEVNULL,
        creationflags=_NO_WINDOW,
    )


@dataclass
class FFmpegBuild:
    path: str
    version: str
    protocols: set[str]
    encoders: list[str]
    secure_transport: bool = False

    @property
    def best_encoder(self) -> str:
        return self.encoders[0]


class RtmpsTunnel:
    """Local TCP-to-TLS bridge so macOS SecureTransport FFmpeg builds work with TLS 1.3 RTMPS (e.g. Facebook Live)."""

    def __init__(self, remote_host: str, remote_port: int) -> None:
        self.remote_host = remote_host
        self.remote_port = remote_port
        self.port = 0
        self._server: asyncio.AbstractServer | None = None
        self._tasks: set[asyncio.Task[None]] = set()

    async def start(self) -> int:
        self._server = await asyncio.start_server(self._handle, "127.0.0.1", 0)
        sock = self._server.sockets[0]
        self.port = sock.getsockname()[1]
        return self.port

    async def _handle(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        remote_writer: asyncio.StreamWriter | None = None
        try:
            ctx = ssl.create_default_context()
            remote_reader, remote_writer = await asyncio.open_connection(
                self.remote_host, self.remote_port, ssl=ctx, server_hostname=self.remote_host
            )

            async def pipe(src: asyncio.StreamReader, dst: asyncio.StreamWriter) -> None:
                try:
                    while chunk := await src.read(65536):
                        dst.write(chunk)
                        await dst.drain()
                except (ConnectionError, OSError, asyncio.CancelledError):
                    pass
                finally:
                    try:
                        dst.close()
                    except Exception:
                        pass

            t1 = asyncio.create_task(pipe(reader, remote_writer))
            t2 = asyncio.create_task(pipe(remote_reader, writer))
            self._tasks.update((t1, t2))
            await asyncio.gather(t1, t2, return_exceptions=True)
            self._tasks.discard(t1)
            self._tasks.discard(t2)
        except Exception as exc:
            log.warning("RTMPS TLS tunnel to %s:%s failed: %s", self.remote_host, self.remote_port, exc)
        finally:
            for w in (writer, remote_writer):
                if w is not None:
                    try:
                        w.close()
                    except Exception:
                        pass

    async def close(self) -> None:
        for task in list(self._tasks):
            task.cancel()
        self._tasks.clear()
        if self._server is not None:
            self._server.close()
            await self._server.wait_closed()
            self._server = None


def _encoder_works(binary: str, encoder: str) -> bool:
    """Encode a few frames: builds list encoders that the machine can't run."""
    try:
        result = _run(
            binary, "-loglevel", "error", "-f", "lavfi", "-i", "color=black:s=1280x720:r=30",
            "-frames:v", "10", "-pix_fmt", "yuv420p", "-c:v", encoder, "-f", "null", "-",
        )
    except (OSError, subprocess.TimeoutExpired):
        return False
    return result.returncode == 0


def inspect_build(binary: str) -> FFmpegBuild | None:
    try:
        version = _run(binary, "-version")
        listed = _run(binary, "-encoders").stdout
        protocols = _run(binary, "-protocols").stdout
    except (OSError, subprocess.TimeoutExpired) as exc:
        log.warning("Skipping %s: %s", binary, exc)
        return None
    match = re.search(r"ffmpeg version (\S+)", version.stdout)
    if version.returncode != 0 or not match:
        return None
    output_protocols = protocols.split("Output:")[-1].split()
    wanted = (*_HARDWARE_ENCODERS.get(sys.platform, ()), SOFTWARE_ENCODER)
    encoders = [e for e in wanted if f" {e} " in listed and _encoder_works(binary, e)]
    if not encoders:
        return None
    vout = version.stdout
    # On macOS, FFmpeg defaults to Apple's deprecated SecureTransport unless OpenSSL/GnuTLS/mbedTLS is enabled.
    # SecureTransport hangs/drops on Facebook Live's TLS 1.3 RTMPS servers.
    secure_transport = (
        sys.platform == "darwin"
        and "rtmps" in output_protocols
        and "--enable-openssl" not in vout
        and "--enable-gnutls" not in vout
        and "--enable-mbedtls" not in vout
    )
    return FFmpegBuild(binary, match.group(1), set(output_protocols), encoders, secure_transport)


class FFmpegToolkit:
    """The usable FFmpeg builds on this computer. The first one is the default."""

    def __init__(self, builds: list[FFmpegBuild]) -> None:
        self.builds = builds

    @classmethod
    def detect(cls) -> FFmpegToolkit:
        builds = [b for b in map(inspect_build, _candidate_binaries()) if b]
        for build in builds:
            log.info("FFmpeg %s at %s, encoders %s, secure_transport=%s", build.version, build.path, build.encoders, build.secure_transport)
        return cls(builds)

    def build_for(self, protocol: str | None = None) -> FFmpegBuild:
        if not self.builds:
            raise FFmpegError("FFmpeg was not found. Run `npm run setup`, or install FFmpeg and restart.")
        matching = [b for b in self.builds if protocol is None or protocol in b.protocols]
        if not matching:
            raise FFmpegError(
                f"The installed FFmpeg can't send {protocol.upper() if protocol else ''}. "
                "Install an FFmpeg build that includes it, and restart."
            )
        # Prefer OpenSSL/GnuTLS FFmpeg builds for RTMPS because macOS SecureTransport breaks on TLS 1.3 ingest (e.g. Facebook Live).
        if protocol == "rtmps":
            for build in matching:
                if not build.secure_transport:
                    return build
        return matching[0]

    def describe(self) -> dict[str, Any]:
        if not self.builds:
            return {"available": False, "path": None, "version": None, "encoders": [], "protocols": []}
        first = self.builds[0]
        protocols = {p for b in self.builds for p in b.protocols if p in ("rtmp", "rtmps", "srt")}
        return {
            "available": True,
            "path": first.path,
            "version": first.version,
            "encoders": first.encoders,
            "protocols": sorted(protocols),
        }


# --- commands ----------------------------------------------------------------


@dataclass(frozen=True)
class OutputSettings:
    width: int = 1920
    height: int = 1080
    fps: int = 60
    bitrate: int = 6000
    encoder: str = "auto"
    audio_bitrate: int = 160


def encoder_args(encoder: str, bitrate: int, fps: int) -> list[str]:
    rate = ["-b:v", f"{bitrate}k", "-maxrate", f"{bitrate}k", "-bufsize", f"{bitrate * 2}k"]
    # Streaming services (especially Facebook Live & YouTube) require a keyframe every 2 seconds.
    gop = str(fps * 2)
    common = [
        "-pix_fmt", "yuv420p",
        "-g", gop,
        "-keyint_min", gop,
        "-force_key_frames", "expr:gte(t,n_forced*2)",
        "-bf", "0",
        "-profile:v", "high",
    ]
    # The canvas arrives as BT.709. Without the tags, some players guess and shift the colors.
    common += ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"]
    tuning = {
        "h264_videotoolbox": ["-realtime", "1", "-allow_sw", "1"],
        "h264_nvenc": ["-preset", "p4", "-tune", "ll", "-rc", "cbr"],
        "h264_amf": ["-usage", "lowlatency", "-quality", "speed", "-rc", "cbr"],
        SOFTWARE_ENCODER: ["-preset", "veryfast", "-tune", "zerolatency", "-sc_threshold", "0"],
    }[encoder]
    return ["-c:v", encoder, *tuning, *rate, *common]


def _input_args() -> list[str]:
    return [
        "-hide_banner", "-loglevel", "info", "-stats", "-stats_period", "0.5", "-y",
        "-fflags", "+genpts", "-analyzeduration", "2000000", "-probesize", "10000000",
        "-f", "matroska", "-i", "pipe:0",
    ]


def _video_args(s: OutputSettings, pixel_format: str = "yuv420p") -> list[str]:
    graph = f"scale={s.width}:{s.height}:flags=bicubic,format={pixel_format}"
    return ["-vf", graph, "-r", str(s.fps), "-fps_mode", "cfr"]


def _is_facebook_url(url: str) -> bool:
    host = (urlsplit(url).hostname or "").lower()
    return host.endswith("facebook.com") or host.endswith("fbcdn.net")


def _encode_args(s: OutputSettings, encoder: str, *, facebook: bool = False) -> list[str]:
    # Facebook Live strictly requires 44.1 kHz AAC audio (max 128 kbps on standard accounts).
    audio_rate = "44100" if facebook else "48000"
    audio_bitrate = min(s.audio_bitrate, 128) if facebook else s.audio_bitrate
    return [
        "-map", "0:v:0", "-map", "0:a:0?",
        *_video_args(s),
        *encoder_args(encoder, s.bitrate, s.fps),
        "-c:a", "aac", "-b:a", f"{audio_bitrate}k", "-ar", audio_rate, "-ac", "2",
        # Fill the gaps that silence or a late start leaves in the audio timeline.
        "-af", "aresample=async=1000:first_pts=0",
    ]


def record_command(build: FFmpegBuild, s: OutputSettings, encoder: str, target: Path) -> list[str]:
    container = "matroska" if target.suffix == ".mkv" else "mp4"
    return [build.path, *_input_args(), *_encode_args(s, encoder), "-f", container, str(target)]


def stream_command(
    build: FFmpegBuild,
    s: OutputSettings,
    encoder: str,
    url: str,
    *,
    tcurl: str | None = None,
) -> list[str]:
    facebook = _is_facebook_url(tcurl or url)
    if url.startswith("srt://"):
        muxer = ["-f", "mpegts"]
    else:
        muxer = ["-flvflags", "no_duration_filesize", "-f", "flv"]
        if tcurl:
            muxer = ["-rtmp_tcurl", tcurl, *muxer]
    return [build.path, *_input_args(), *_encode_args(s, encoder, facebook=facebook), *muxer, url]


def virtualcam_command(build: FFmpegBuild, s: OutputSettings) -> list[str]:
    return [
        build.path, *_input_args(), "-map", "0:v:0", "-an", *_video_args(s, "nv12"),
        "-f", "rawvideo", "pipe:1",
    ]


def stream_url(server: str, key: str) -> str:
    server, key = server.strip(), key.strip()
    # If the user pasted the full rtmp(s)://... URL directly into the Stream Key box, use it cleanly.
    if key.startswith(("rtmp://", "rtmps://", "srt://")):
        server, key = key, ""
    parts = urlsplit(server)
    if parts.scheme not in ("rtmp", "rtmps", "srt") or not parts.hostname:
        raise FFmpegError("The server URL must start with rtmp://, rtmps:// or srt://.")
    # Facebook Live requires RTMPS over port 443 and blocks unencrypted RTMP.
    if parts.scheme == "rtmp" and _is_facebook_url(server):
        path = parts.path or "/rtmp/"
        server = f"rtmps://{parts.hostname}:443{path}"
        if parts.query:
            server = f"{server}?{parts.query}"
    if parts.scheme == "srt":
        if key and "streamid=" not in parts.query:
            return f"{server}{'&' if parts.query else '?'}streamid={quote(key, safe='')}"
        return server
    key = key.lstrip("/")
    if not key:
        return server
    return f"{server.rstrip('/')}/{key}"


def recording_path(directory: str | Path, container: str) -> Path:
    if container not in ("mp4", "mkv"):
        raise FFmpegError("Recordings can be saved as mp4 or mkv.")
    folder = Path(directory).expanduser()
    try:
        folder.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        raise FFmpegError(f"Can't create the recording folder: {exc.strerror}.") from exc
    if not os.access(folder, os.W_OK):
        raise FFmpegError(f"Can't write to the recording folder {folder}.")
    if shutil.disk_usage(folder).free < 500 * 1024 * 1024:
        raise FFmpegError("Less than 500 MB is free on the recording disk.")
    stem = dt.datetime.now().strftime("StreamLink_%Y-%m-%d_%H-%M-%S")
    target, n = folder / f"{stem}.{container}", 2
    while target.exists():
        target, n = folder / f"{stem}_{n}.{container}", n + 1
    return target


# --- processes ---------------------------------------------------------------


@dataclass
class Stats:
    fps: float = 0.0
    bitrate: float = 0.0
    dropped_frames: int = 0
    duplicated_frames: int = 0
    time: float = 0.0
    speed: float = 0.0
    frame: int = 0


@dataclass
class StatsParser:
    """Turns FFmpeg's progress lines into live figures.

    FFmpeg reports averages since the start. `fps` and `bitrate` here cover the last
    few seconds, so that a problem shows at once.
    """

    window: float = 3.0
    stats: Stats = field(default_factory=Stats)
    _history: deque[tuple[float, int, int]] = field(default_factory=deque)

    def feed(self, line: str, now: float | None = None) -> bool:
        frame = _STATS["frame"].search(line)
        clock = _STATS["time"].search(line)
        if not frame:
            return False
        now = time.monotonic() if now is None else now
        s = self.stats
        s.frame = int(frame[1])
        if clock:
            s.time = int(clock[1]) * 3600 + int(clock[2]) * 60 + float(clock[3])
        if drop := _STATS["drop"].search(line):
            s.dropped_frames = int(drop[1])
        if dup := _STATS["dup"].search(line):
            s.duplicated_frames = int(dup[1])
        if speed := _STATS["speed"].search(line):
            s.speed = float(speed[1])
        size = _STATS["size"].search(line)
        size_kb = int(size[1]) if size else 0

        self._history.append((now, s.frame, size_kb))
        while len(self._history) > 2 and now - self._history[0][0] > self.window:
            self._history.popleft()
        start, first_frame, first_kb = self._history[0]
        elapsed = now - start
        if elapsed > 0:
            s.fps = round((s.frame - first_frame) / elapsed, 1)
            s.bitrate = round(max(0, size_kb - first_kb) * 1024 * 8 / 1000 / elapsed, 1)
        if s.bitrate == 0 and (average := _STATS["bitrate"].search(line)):
            s.bitrate = float(average[1])
        return True


Listener = Callable[["OutputProcess"], Awaitable[None]]


class OutputProcess:
    """One FFmpeg process, from start to a finalized file or closed connection."""

    def __init__(self, kind: Kind, on_change: Listener) -> None:
        self.kind = kind
        self.state: State = "idle"
        self.error: str | None = None
        self.target: str | None = None
        self.encoder: str | None = None
        self.parser = StatsParser()
        self._on_change = on_change
        self._secrets: list[str] = []
        self._log: deque[str] = deque(maxlen=60)
        self._process: asyncio.subprocess.Process | None = None
        self._ps: psutil.Process | None = None
        self._watcher: asyncio.Task[None] | None = None
        self._tunnel: RtmpsTunnel | None = None
        self._stop_requested = False
        self._write_lock = asyncio.Lock()

    @property
    def active(self) -> bool:
        return self.state in ("starting", "running", "stopping")

    def snapshot(self) -> dict[str, Any]:
        s = self.parser.stats
        return {
            "state": self.state,
            "error": self.error,
            "target": self.target,
            "encoder": self.encoder,
            "fps": s.fps,
            "bitrate": s.bitrate,
            "droppedFrames": s.dropped_frames,
            "time": s.time,
            "speed": s.speed,
        }

    async def _set(self, state: State, error: str | None = None) -> None:
        self.state, self.error = state, error
        await self._on_change(self)

    async def start(
        self,
        command: list[str],
        *,
        target: str,
        encoder: str | None,
        secrets: list[str] | None = None,
        on_stdout: Callable[[asyncio.StreamReader], Awaitable[None]] | None = None,
        tunnel: RtmpsTunnel | None = None,
    ) -> None:
        if self.active:
            raise FFmpegError(f"The {self.kind} output is already running.")
        self.parser = StatsParser()
        self._log.clear()
        self._secrets = [s for s in (secrets or []) if s]
        self._stop_requested = False
        self._tunnel = tunnel
        self.target, self.encoder = target, encoder
        self.state = "starting"
        log.info("Starting %s: %s", self.kind, self._redact(" ".join(command)))
        try:
            self._process = await asyncio.create_subprocess_exec(
                *command,
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE if on_stdout else asyncio.subprocess.DEVNULL,
                stderr=asyncio.subprocess.PIPE,
                limit=8 * 1024 * 1024,
                creationflags=_NO_WINDOW,
            )
        except OSError as exc:
            if self._tunnel is not None:
                await self._tunnel.close()
                self._tunnel = None
            await self._set("error", f"FFmpeg could not start: {exc.strerror}.")
            raise FFmpegError(self.error or "FFmpeg could not start.") from exc
        try:
            self._ps = psutil.Process(self._process.pid)
            self._ps.cpu_percent()
        except psutil.Error:
            self._ps = None
        self._watcher = asyncio.create_task(self._watch(self._process, on_stdout))
        await self._on_change(self)

    async def write(self, data: bytes) -> bool:
        """Pass media to FFmpeg. Returns False when it no longer accepts any."""
        process = self._process
        if process is None or process.stdin is None or self._stop_requested:
            return False
        async with self._write_lock:
            try:
                process.stdin.write(data)
                await process.stdin.drain()
            except (BrokenPipeError, ConnectionResetError, RuntimeError):
                return False
        return True

    async def stop(self, timeout: float = 30.0) -> None:
        """Close the input so that FFmpeg finalizes the output, then wait for it."""
        process, watcher = self._process, self._watcher
        if process is None or watcher is None or not self.active:
            return
        if not self._stop_requested:
            self._stop_requested = True
            await self._set("stopping")
            if process.stdin:
                process.stdin.close()
        try:
            await asyncio.wait_for(asyncio.shield(watcher), timeout)
        except (asyncio.TimeoutError, TimeoutError):
            log.warning("%s did not stop within %.0fs; killing it", self.kind, timeout)
            if process.returncode is None:
                process.kill()
            await watcher

    def cpu_percent(self) -> float:
        """Share of the whole machine that this process used since the last call."""
        if self._ps is None or not self.active:
            return 0.0
        try:
            return self._ps.cpu_percent() / (psutil.cpu_count() or 1)
        except psutil.Error:
            return 0.0

    def _redact(self, text: str) -> str:
        for secret in self._secrets:
            text = text.replace(secret, "****")
        return text

    async def _watch(
        self,
        process: asyncio.subprocess.Process,
        on_stdout: Callable[[asyncio.StreamReader], Awaitable[None]] | None,
    ) -> None:
        consumer: asyncio.Task[None] | None = None
        if on_stdout and process.stdout:
            consumer = asyncio.create_task(on_stdout(process.stdout))
            consumer.add_done_callback(lambda task: self._consumer_done(process, task))
        assert process.stderr is not None
        await self._read_stderr(process.stderr)
        code = await process.wait()
        if consumer:
            await asyncio.gather(consumer, return_exceptions=True)
        if self._tunnel is not None:
            await self._tunnel.close()
            self._tunnel = None
        self._process = self._ps = None
        produced = self.parser.stats.frame > 0
        if self._stop_requested and (code == 0 or produced):
            await self._set("idle")
        else:
            await self._set("error", self._explain(code))

    def _consumer_done(self, process: asyncio.subprocess.Process, task: asyncio.Task[None]) -> None:
        if task.cancelled() or task.exception() is None:
            return
        self._log.append(f"Virtual camera error: {task.exception()}")
        if process.returncode is None:
            process.kill()

    async def _read_stderr(self, stream: asyncio.StreamReader) -> None:
        buffer = ""
        while chunk := await stream.read(4096):
            buffer += chunk.decode("utf-8", "replace")
            # FFmpeg ends progress lines with \r and log lines with \n.
            *lines, buffer = re.split(r"[\r\n]", buffer)
            for line in filter(None, map(str.strip, lines)):
                if self.parser.feed(line):
                    if self.state == "starting" and self.parser.stats.frame > 0:
                        await self._set("running")
                else:
                    self._log.append(self._redact(line))
                    log.debug("[%s] %s", self.kind, self._log[-1])

    def _explain(self, code: int) -> str:
        text = "\n".join(self._log)
        if text:
            log.warning("[%s] FFmpeg exited with code %s:\n%s", self.kind, code, text)
        known = (
            (r"Virtual camera error: (.+)", "{0}"),
            (r"Connection refused", "The streaming server refused the connection."),
            (r"Failed to resolve hostname|Name or service not known|nodename nor servname",
             "The streaming server's name could not be found. Check the URL and your internet."),
            (r"timed out|Operation timed out", "The connection to the streaming server timed out."),
            (r"TLS|SSL|certificate verify failed", "TLS/RTMPS handshake failed. Check your network or system clock."),
            (r"NetStream\.Publish\.BadName|BadName|Rejected|Unauthorized|403",
             "The streaming server rejected the stream key. Copy a fresh key from Live Producer."),
            (r"Broken pipe|Connection reset|End of file|Error writing trailer|Input/output error",
             "The streaming server closed the connection. Check the stream key (and for Facebook Live, use ≤ 4000 kbps & 30 fps on standard accounts)."),
            (r"No space left on device", "The recording disk is full."),
            (r"Permission denied", "FFmpeg was not allowed to write to that location."),
        )
        for pattern, message in known:
            if match := re.search(pattern, text, re.IGNORECASE):
                return message.format(*match.groups())
        detail = self._log[-1] if self._log else "no details"
        return f"FFmpeg stopped unexpectedly (code {code}): {detail}"


def resolve_encoder(build: FFmpegBuild, requested: str) -> str:
    if requested == "auto":
        return build.best_encoder
    if requested not in KNOWN_ENCODERS:
        raise FFmpegError(f"Unknown encoder {requested}.")
    if requested not in build.encoders:
        raise FFmpegError(f"The encoder {requested} doesn't work on this computer. Choose Automatic.")
    return requested
