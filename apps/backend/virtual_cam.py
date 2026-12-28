"""Virtual camera output through pyvirtualcam.

An operating system only accepts a camera from an installed driver. pyvirtualcam uses
the one that OBS Studio installs (macOS, Windows) or v4l2loopback (Linux).
"""

from __future__ import annotations

import asyncio
import sys
from collections.abc import Awaitable, Callable
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from ffmpeg_ctrl import FFmpegError

HELP = {
    "darwin": "Install OBS Studio 30 or later, start its virtual camera once, then try again.",
    "win32": "Install OBS Studio, which provides the virtual camera driver, then try again.",
}.get(sys.platform, "Load the v4l2loopback kernel module, then try again.")


class VirtualCamera:
    def __init__(self, width: int, height: int, fps: int) -> None:
        self.width, self.height, self.fps = width, height, fps
        # The camera API must be used from the thread that opened it.
        self._thread = ThreadPoolExecutor(max_workers=1, thread_name_prefix="virtualcam")
        self._camera: Any = None

    async def open(self) -> str:
        try:
            self._camera = await self._call(self._open)
        except Exception as exc:
            self._thread.shutdown(wait=False)
            raise FFmpegError(f"No virtual camera driver is available. {HELP}") from exc
        return str(self._camera.device)

    def _open(self) -> Any:
        import pyvirtualcam

        return pyvirtualcam.Camera(
            width=self.width, height=self.height, fps=self.fps, fmt=pyvirtualcam.PixelFormat.NV12
        )

    async def close(self) -> None:
        if self._camera is not None:
            camera, self._camera = self._camera, None
            await self._call(camera.close)
        self._thread.shutdown(wait=False)

    def consumer(self) -> Callable[[asyncio.StreamReader], Awaitable[None]]:
        frame_size = self.width * self.height * 3 // 2

        async def consume(stream: asyncio.StreamReader) -> None:
            import numpy as np

            try:
                while True:
                    try:
                        data = await stream.readexactly(frame_size)
                    except asyncio.IncompleteReadError:
                        return
                    await self._call(self._camera.send, np.frombuffer(data, np.uint8))
            finally:
                await self.close()

        return consume

    async def _call(self, function: Callable[..., Any], *args: Any) -> Any:
        return await asyncio.get_running_loop().run_in_executor(self._thread, function, *args)
