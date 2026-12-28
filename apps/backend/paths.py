"""Filesystem locations used by the sidecar, in dev and in a PyInstaller bundle."""

from __future__ import annotations

import os
import sys
from pathlib import Path


def resource_dir() -> Path:
    bundled = getattr(sys, "_MEIPASS", None)
    return Path(bundled) if bundled else Path(__file__).resolve().parent


def data_dir() -> Path:
    """Per-user folder for the config, certificates and imported images."""
    override = os.environ.get("STREAMLINK_DATA_DIR")
    if override:
        base = Path(override)
    elif sys.platform == "darwin":
        base = Path.home() / "Library" / "Application Support" / "StreamLink Live"
    elif sys.platform == "win32":
        base = Path(os.environ.get("APPDATA", Path.home())) / "StreamLink Live"
    else:
        base = Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config")) / "streamlink-live"
    base.mkdir(parents=True, exist_ok=True)
    return base


def default_record_dir() -> Path:
    videos = Path.home() / ("Movies" if sys.platform == "darwin" else "Videos")
    return videos / "StreamLink Live"
