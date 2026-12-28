"""Multi-profile storage built on atomic 0600 JSON files."""

from __future__ import annotations

import datetime as dt
import json
import os
import re
import secrets
import tempfile
import threading
from pathlib import Path
from typing import Any

from config_store import ConfigStore

DEFAULT_PROFILE_ID = "default"
_SAFE_ID = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")


def _now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class ProfileStore:
    """Manages named studio profiles, each persisted as its own ConfigStore JSON file."""

    def __init__(self, data_dir: Path, legacy_config: ConfigStore) -> None:
        self.dir = data_dir / "profiles"
        self.dir.mkdir(parents=True, exist_ok=True)
        self.index_path = self.dir / "index.json"
        self.legacy_config = legacy_config
        self._lock = threading.Lock()
        self._ensure_initialized()

    def _profile_store(self, profile_id: str) -> ConfigStore:
        if not _SAFE_ID.match(profile_id):
            raise ValueError("Invalid profile id.")
        return ConfigStore(self.dir / f"{profile_id}.json")

    def _read_index(self) -> dict[str, Any] | None:
        try:
            data = json.loads(self.index_path.read_text("utf-8"))
        except (FileNotFoundError, OSError, ValueError):
            return None
        if not isinstance(data, dict) or not isinstance(data.get("profiles"), list) or not data["profiles"]:
            return None
        return data

    def _write_index(self, data: dict[str, Any]) -> None:
        payload = json.dumps(data, indent=2, ensure_ascii=False)
        fd, tmp = tempfile.mkstemp(dir=self.dir, prefix=".index-", suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as handle:
                handle.write(payload)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(tmp, self.index_path)
        except BaseException:
            Path(tmp).unlink(missing_ok=True)
            raise

    def _ensure_initialized(self) -> None:
        with self._lock:
            if self._read_index() is not None:
                return
            legacy = self.legacy_config.load()
            if legacy is not None:
                self._profile_store(DEFAULT_PROFILE_ID).save(legacy)
            self._write_index(
                {
                    "activeId": DEFAULT_PROFILE_ID,
                    "profiles": [
                        {"id": DEFAULT_PROFILE_ID, "name": "Default", "updatedAt": _now_iso()},
                    ],
                }
            )

    def list_profiles(self) -> dict[str, Any]:
        with self._lock:
            index = self._read_index()
            assert index is not None
            return {
                "activeId": index["activeId"],
                "profiles": list(index["profiles"]),
            }

    def active_id(self) -> str:
        with self._lock:
            index = self._read_index()
            assert index is not None
            return str(index["activeId"])

    def load_active(self) -> dict[str, Any] | None:
        pid = self.active_id()
        data = self._profile_store(pid).load()
        if data is None and pid == DEFAULT_PROFILE_ID:
            return self.legacy_config.load()
        return data

    def save_active(self, config: dict[str, Any]) -> None:
        with self._lock:
            index = self._read_index()
            assert index is not None
            pid = str(index["activeId"])
            self._profile_store(pid).save(config)
            # Keep legacy config.json synchronized with the active profile for backwards compatibility.
            self.legacy_config.save(config)
            now = _now_iso()
            for item in index["profiles"]:
                if item["id"] == pid:
                    item["updatedAt"] = now
                    break
            self._write_index(index)

    def create_profile(
        self,
        name: str,
        config: dict[str, Any] | None = None,
        *,
        activate: bool = True,
    ) -> dict[str, Any]:
        clean_name = name.strip()[:60] or "New Profile"
        with self._lock:
            index = self._read_index()
            assert index is not None
            taken = {str(p["name"]) for p in index["profiles"]}
            final_name = clean_name
            n = 2
            while final_name in taken:
                final_name = f"{clean_name} {n}"
                n += 1
            pid = secrets.token_hex(6)
            if config is not None:
                self._profile_store(pid).save(config)
                if activate:
                    self.legacy_config.save(config)
            entry = {"id": pid, "name": final_name, "updatedAt": _now_iso()}
            index["profiles"].append(entry)
            if activate:
                index["activeId"] = pid
            self._write_index(index)
            return {
                "profile": entry,
                "activeId": index["activeId"],
                "profiles": list(index["profiles"]),
                "config": config,
            }

    def rename_profile(self, profile_id: str, name: str) -> dict[str, Any]:
        clean_name = name.strip()[:60]
        if not clean_name:
            raise ValueError("Profile name cannot be empty.")
        with self._lock:
            index = self._read_index()
            assert index is not None
            found = next((p for p in index["profiles"] if p["id"] == profile_id), None)
            if found is None:
                raise KeyError("Profile not found.")
            found["name"] = clean_name
            found["updatedAt"] = _now_iso()
            self._write_index(index)
            return {"activeId": index["activeId"], "profiles": list(index["profiles"])}

    def activate_profile(self, profile_id: str) -> dict[str, Any]:
        with self._lock:
            index = self._read_index()
            assert index is not None
            if not any(p["id"] == profile_id for p in index["profiles"]):
                raise KeyError("Profile not found.")
            index["activeId"] = profile_id
            self._write_index(index)
            config = self._profile_store(profile_id).load()
            if config is not None:
                self.legacy_config.save(config)
            return {
                "activeId": profile_id,
                "profiles": list(index["profiles"]),
                "config": config,
            }

    def get_profile_config(self, profile_id: str) -> tuple[dict[str, Any], dict[str, Any] | None]:
        with self._lock:
            index = self._read_index()
            assert index is not None
            meta = next((p for p in index["profiles"] if p["id"] == profile_id), None)
            if meta is None:
                raise KeyError("Profile not found.")
            config = self._profile_store(profile_id).load()
            return dict(meta), config

    def delete_profile(self, profile_id: str) -> dict[str, Any]:
        with self._lock:
            index = self._read_index()
            assert index is not None
            if len(index["profiles"]) <= 1:
                raise ValueError("Cannot delete the last remaining profile.")
            remaining = [p for p in index["profiles"] if p["id"] != profile_id]
            if len(remaining) == len(index["profiles"]):
                raise KeyError("Profile not found.")
            index["profiles"] = remaining
            if index["activeId"] == profile_id:
                index["activeId"] = remaining[0]["id"]
            self._write_index(index)
            (self.dir / f"{profile_id}.json").unlink(missing_ok=True)
            config = self._profile_store(str(index["activeId"])).load()
            if config is not None:
                self.legacy_config.save(config)
            return {
                "activeId": index["activeId"],
                "profiles": list(index["profiles"]),
                "config": config,
            }
