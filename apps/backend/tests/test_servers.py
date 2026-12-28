import json
import subprocess
import time

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from ffmpeg_ctrl import FFmpegToolkit
from main import create_control_app, create_lan_app

AUTH = {"X-StreamLink-Token": "test-token"}
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 20


@pytest.fixture
def control(studio):
    with TestClient(create_control_app(studio)) as client:
        yield client


@pytest.fixture
def both(studio):
    """Both apps on one event loop, as in production. The LAN app is under /lan."""
    app = create_control_app(studio)
    app.mount("/lan", create_lan_app(studio))
    with TestClient(app) as client:
        yield client


@pytest.fixture(scope="session")
def toolkit():
    found = FFmpegToolkit.detect()
    if not found.builds:
        pytest.skip("FFmpeg is not installed")
    return found


def media(seconds=2):
    """The kind of stream that the desktop app sends."""
    return subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=640x360:r=30", "-f", "lavfi", "-i", "sine=440:r=48000",
         "-t", str(seconds), "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "libopus", "-f", "matroska", "-"],
        capture_output=True, check=True,
    ).stdout


def probe(path):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "stream=codec_name,width,height,r_frame_rate,sample_rate:format=duration",
         "-of", "json", path], capture_output=True, text=True, check=True).stdout
    return json.loads(out)


def test_control_needs_the_token(control):
    assert control.get("/api/info").status_code == 401
    assert control.get("/api/config", headers={"X-StreamLink-Token": "nope"}).status_code == 401
    assert control.get("/api/info", headers=AUTH).json()["port"] == 8443
    for path in ("/ws/telemetry", "/ws/signaling", "/ws/media/record"):
        with pytest.raises(WebSocketDisconnect), control.websocket_connect(path + "?token=nope"):
            pass


def test_lan_server_exposes_no_control(studio):
    with TestClient(create_lan_app(studio)) as lan:
        assert "StreamLink Live Camera" in lan.get("/cam").text
        assert lan.get("/ca.crt").content.startswith(b"-----BEGIN CERTIFICATE")
        for path in ("/api/info", "/api/config", "/docs", "/openapi.json"):
            assert lan.get(path, headers=AUTH).status_code == 404


def test_config_and_assets(control):
    assert control.get("/api/config", headers=AUTH).json() == {"config": None}
    control.put("/api/config", headers=AUTH, json={"a": 1})
    assert control.get("/api/config", headers=AUTH).json() == {"config": {"a": 1}}
    name = control.post("/api/assets", headers=AUTH, files={"file": ("x.png", PNG)}).json()["asset"]
    assert control.get(f"/api/assets/{name}", headers=AUTH).content == PNG
    assert control.post("/api/assets", headers=AUTH, files={"file": ("x.png", b"<svg/>")}).status_code == 415
    assert control.get("/api/assets/..%2Fconfig.json", headers=AUTH).status_code == 404


@pytest.mark.parametrize("container", ["mp4", "mkv"])
def test_records_a_playable_file(studio, control, toolkit, tmp_path, container):
    studio.toolkit = toolkit
    body = {"directory": str(tmp_path / "out"), "container": container, "width": 1280, "height": 720, "fps": 30, "bitrate": 3000}
    with control.websocket_connect("/ws/telemetry?token=test-token") as events:
        started = control.post("/api/outputs/record/start", headers=AUTH, json=body)
        assert started.status_code == 200, started.text
        assert control.post("/api/outputs/record/start", headers=AUTH, json=body).status_code == 409
        with control.websocket_connect("/ws/media/record?token=test-token") as socket:
            data = media()
            socket.send_bytes(data[: len(data) // 2])
            time.sleep(1.5)  # Long enough for a progress line.
            socket.send_bytes(data[len(data) // 2 :])
            socket.send_text("end")
            with pytest.raises(WebSocketDisconnect):
                socket.receive_bytes()
        seen = []
        while "idle" not in seen:
            message = events.receive_json()
            if message["type"] == "output":
                seen.append(message["state"])
    assert seen == ["starting", "running", "stopping", "idle"]
    result = probe(started.json()["target"])
    video, audio = result["streams"]
    assert (video["codec_name"], video["width"], video["height"], video["r_frame_rate"]) == ("h264", 1280, 720, "30/1")
    assert (audio["codec_name"], audio["sample_rate"]) == ("aac", "48000")
    assert float(result["format"]["duration"]) == pytest.approx(2, abs=0.2)


def test_streams_over_rtmp(studio, control, toolkit, tmp_path):
    studio.toolkit = toolkit
    received = tmp_path / "received.flv"
    server = subprocess.Popen(
        ["ffmpeg", "-loglevel", "error", "-listen", "1", "-i", "rtmp://127.0.0.1:19350/live/secret-key", "-c", "copy", received])
    time.sleep(1)
    body = {"server": "rtmp://127.0.0.1:19350/live", "key": "secret-key", "fps": 30, "width": 1280, "height": 720}
    assert control.post("/api/outputs/stream/start", headers=AUTH, json=body).status_code == 200
    with control.websocket_connect("/ws/media/stream?token=test-token") as socket:
        socket.send_bytes(media())
        socket.send_text("end")
        with pytest.raises(WebSocketDisconnect):
            socket.receive_bytes()
    server.wait(15)
    assert [s["codec_name"] for s in probe(received)["streams"]] == ["h264", "aac"]


def test_stream_failure_is_explained_without_the_key(studio, control, toolkit):
    studio.toolkit = toolkit
    body = {"server": "rtmp://127.0.0.1:1/live", "key": "secret-key", "fps": 30}
    control.post("/api/outputs/stream/start", headers=AUTH, json=body)
    with control.websocket_connect("/ws/media/stream?token=test-token") as socket:
        socket.send_bytes(media())
        socket.send_text("end")
        with pytest.raises(WebSocketDisconnect):
            socket.receive_bytes()
    state = studio.outputs["stream"].snapshot()
    assert state["state"] == "error"
    assert state["error"] == "The streaming server refused the connection."
    assert "secret-key" not in json.dumps(state) + "".join(studio.outputs["stream"]._log)


def join(code, device="a"):
    return {"type": "join", "code": code, "deviceId": device, "deviceName": "Pixel"}


def test_signaling_relay(studio, both):
    code = studio.hub.code
    with both.websocket_connect("/ws/signaling?token=test-token") as desktop:
        with both.websocket_connect("/lan/ws/signaling") as phone:
            phone.send_json(join(code))
            assert phone.receive_json()["desktopOnline"] is True
            assert desktop.receive_json() == {"type": "peer-joined", "slot": 1, "deviceName": "Pixel"}
            phone.send_json({"type": "offer", "sdp": "x"})
            assert desktop.receive_json() == {"type": "offer", "sdp": "x", "slot": 1}
            desktop.send_json({"type": "answer", "sdp": "y", "slot": 1})
            assert phone.receive_json() == {"type": "answer", "sdp": "y", "slot": 1}
            desktop.send_json({"type": "disconnect", "slot": 1})
            assert phone.receive_json() == {"type": "disconnect"}
        assert desktop.receive_json() == {"type": "peer-left", "slot": 1}


def test_signaling_by_polling(studio, both):
    with both.websocket_connect("/ws/signaling?token=test-token") as desktop:
        session = {"X-Session": both.post("/lan/signal/join", json=join(studio.hub.code)).json()["session"]}
        desktop.receive_json()
        both.post("/lan/signal/send", headers=session, json={"type": "ice", "candidate": 1})
        assert desktop.receive_json()["candidate"] == 1
        desktop.send_json({"type": "answer", "sdp": "y", "slot": 1})
        assert both.get("/lan/signal/poll", headers=session).json() == {"messages": [{"type": "answer", "sdp": "y", "slot": 1}], "connected": True}
        desktop.send_json({"type": "disconnect", "slot": 1})
        assert desktop.receive_json() == {"type": "peer-left", "slot": 1}
        # The phone was between two polls. It must still learn why it was dropped.
        assert both.get("/lan/signal/poll", headers=session).json() == {"messages": [{"type": "disconnect"}], "connected": False}
        assert both.get("/lan/signal/poll", headers=session).json() == {"messages": [], "connected": False}
        assert both.get("/lan/signal/poll", headers={"X-Session": "x"}).status_code == 410


def test_wrong_codes_lock_out(studio):
    wrong = "000000" if studio.hub.code != "000000" else "111111"
    with TestClient(create_lan_app(studio)) as lan:
        reasons = [lan.post("/signal/join", json=join(wrong)).json()["reason"] for _ in range(11)]
        assert reasons[0] == "bad-code" and reasons[-1] == "locked"
        assert lan.post("/signal/join", json=join(studio.hub.code)).json()["reason"] == "locked"


def test_four_phones_keep_their_numbers(studio, both):
    def connect(device):
        return both.post("/lan/signal/join", json=join(studio.hub.code, device)).json()

    with both.websocket_connect("/ws/signaling?token=test-token") as desktop:
        phones = {device: connect(device) for device in "abcd"}
        assert [phone["slot"] for phone in phones.values()] == [1, 2, 3, 4]
        assert [desktop.receive_json()["slot"] for _ in range(4)] == [1, 2, 3, 4]
        assert connect("e")["reason"] == "busy"

        # Messages reach only the phone they are for.
        desktop.send_json({"type": "answer", "sdp": "for c", "slot": 3})
        session = {"X-Session": phones["c"]["session"]}
        assert both.get("/lan/signal/poll", headers=session).json()["messages"][0]["sdp"] == "for c"
        assert studio.hub.phones[2].outbox.empty()

        both.post("/lan/signal/send", headers={"X-Session": phones["b"]["session"]}, json={"type": "bye"})
        assert desktop.receive_json() == {"type": "peer-left", "slot": 2}
        assert connect("b")["slot"] == 2
        assert connect("a")["slot"] == 1
