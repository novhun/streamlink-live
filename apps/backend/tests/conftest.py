import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


@pytest.fixture
def studio(tmp_path, monkeypatch):
    monkeypatch.setenv("STREAMLINK_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STREAMLINK_TOKEN", "test-token")
    from main import Studio

    instance = Studio()
    instance.refresh_network()
    return instance
