"""Atomic JSON persistence for the studio (scenes, mixer, stream settings)."""

from __future__ import annotations

import json
import logging
import os
import tempfile
import threading
import time
from pathlib import Path
from typing import Any

log = logging.getLogger("streamlink.config")


class ConfigStore:
    def __init__(self, path: Path) -> None:
        self.path = path
        self._lock = threading.Lock()

    def load(self) -> dict[str, Any] | None:
        """Return the saved config, or None when there is none that can be read."""
        with self._lock:
            try:
                data = json.loads(self.path.read_text("utf-8"))
            except FileNotFoundError:
                return None
            except (OSError, ValueError) as exc:
                # Keep the unreadable file so that the user can recover it by hand.
                backup = self.path.with_suffix(f".broken-{int(time.time())}.json")
                log.error("Config is unreadable (%s); moved to %s", exc, backup.name)
                try:
                    os.replace(self.path, backup)
                except OSError:
                    log.exception("Could not move the unreadable config aside")
                return None
        return data if isinstance(data, dict) else None

    def save(self, data: dict[str, Any]) -> None:
        payload = json.dumps(data, indent=2, ensure_ascii=False)
        with self._lock:
            # mkstemp creates the file with mode 0600: it holds the stream key.
            fd, tmp = tempfile.mkstemp(dir=self.path.parent, prefix=".config-", suffix=".tmp")
            try:
                with os.fdopen(fd, "w", encoding="utf-8") as handle:
                    handle.write(payload)
                    handle.flush()
                    os.fsync(handle.fileno())
                os.replace(tmp, self.path)
            except BaseException:
                Path(tmp).unlink(missing_ok=True)
                raise
