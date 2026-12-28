import http.server
import subprocess
import threading
import time

import pytest
from fastapi.testclient import TestClient

from ffmpeg_ctrl import FFmpegError, FFmpegToolkit
from ip_camera import camera_url, explain
from main import create_control_app
from onvif import OnvifClient, parse_probe_match

AUTH = {"X-StreamLink-Token": "test-token"}


def test_camera_url_adds_an_encoded_login():
    assert camera_url("rtsp://10.0.0.5:554/stream1", "admin", "p@ss/1") == "rtsp://admin:p%40ss%2F1@10.0.0.5:554/stream1"
    assert camera_url("rtsp://me:x@10.0.0.5/a", "admin", "p") == "rtsp://me:x@10.0.0.5/a"
    assert camera_url(" http://10.0.0.5:8080/video ") == "http://10.0.0.5:8080/video"


@pytest.mark.parametrize("bad", ["", "10.0.0.5", "file:///etc/passwd", "-i x", "concat:a|b", "rtsp://", "rtsp://h:99999/x"])
def test_camera_url_rejects(bad):
    with pytest.raises(FFmpegError):
        camera_url(bad)


def test_problems_are_explained():
    assert "password" in explain("method DESCRIBE failed: 401 Unauthorized")
    assert "path" in explain("Server returned 404 Not Found")


def test_probe_answers():
    reply = b"""<s:Envelope xmlns:s="s" xmlns:d="d"><s:Body><d:ProbeMatches><d:ProbeMatch>
    <d:Scopes>onvif://www.onvif.org/type/video onvif://www.onvif.org/name/Front%20Door</d:Scopes>
    <d:XAddrs>http://169.254.1.1/onvif http://10.0.0.5:2020/onvif/device_service</d:XAddrs>
    </d:ProbeMatch></d:ProbeMatches></s:Body></s:Envelope>"""
    assert parse_probe_match(reply, "10.0.0.5") == {"name": "Front Door", "ip": "10.0.0.5", "service": "http://10.0.0.5:2020/onvif/device_service"}
    assert parse_probe_match(b"not xml", "10.0.0.5") is None
    assert parse_probe_match(b"<!DOCTYPE x [<!ENTITY a 'b'>]><x>&a;</x>", "10.0.0.5") is None


def serve(handler):
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


class FakeOnvif(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"])).decode()
        if "GetSystemDateAndTime" in body:
            answer = "<UTCDateTime><Time><Hour>1</Hour><Minute>2</Minute><Second>3</Second></Time><Date><Year>2020</Year><Month>5</Month><Day>6</Day></Date></UTCDateTime>"
        elif "<Username>admin</Username>" not in body or "<Created" not in body or "2020-05-06T01:0" not in body:
            self.send_response(400)
            self.end_headers()
            self.wfile.write(b"<Fault>ter:NotAuthorized</Fault>")
            return
        elif "GetCapabilities" in body:
            answer = f"<Media><XAddr>http://192.168.99.99:{self.server.server_port}/media</XAddr></Media>"
        elif "GetProfiles" in body:
            answer = '<Profiles token="main"><Name>Main</Name><VideoEncoderConfiguration><Resolution><Width>1920</Width><Height>1080</Height></Resolution></VideoEncoderConfiguration></Profiles>'
        else:
            assert "<trt:ProfileToken>main<" in body
            answer = "<MediaUri><Uri>rtsp://192.168.99.99:554/stream1</Uri></MediaUri>"
        self.send_response(200)
        self.end_headers()
        self.wfile.write(f'<E xmlns="x"><Body>{answer}</Body></E>'.encode())

    def log_message(self, *_):
        pass


def test_onvif_streams():
    server = serve(FakeOnvif)
    service = f"http://127.0.0.1:{server.server_port}/onvif/device_service"
    # The camera reports an old address and a clock that is years behind.
    assert OnvifClient(service, "admin", "x").streams() == [
        {"name": "Main", "url": "rtsp://127.0.0.1:554/stream1", "width": 1920, "height": 1080}
    ]
    with pytest.raises(FFmpegError, match="password"):
        OnvifClient(service, "", "").streams()
    server.shutdown()


def frames_from(socket, count):
    frames = []
    while len(frames) < count:
        message = socket.receive()
        if message.get("bytes"):
            frames.append(message["bytes"])
        else:
            pytest.fail(message.get("text") or str(message))
    return frames


@pytest.fixture
def control(studio):
    studio.toolkit = FFmpegToolkit.detect()
    if not studio.toolkit.builds:
        pytest.skip("FFmpeg is not installed")
    with TestClient(create_control_app(studio)) as client:
        yield client


@pytest.mark.parametrize("codec", ["mjpeg", "h264"])
def test_reads_http_cameras(control, codec):
    encode = {"mjpeg": ["-c:v", "mjpeg", "-f", "mpjpeg"], "h264": ["-c:v", "libx264", "-g", "15", "-f", "mpegts"]}[codec]
    kind = {"mjpeg": "multipart/x-mixed-replace;boundary=ffmpeg", "h264": "video/mp2t"}[codec]
    camera = subprocess.Popen(
        ["ffmpeg", "-loglevel", "error", "-re", "-f", "lavfi", "-i", "testsrc2=s=640x360:r=15", "-t", "20", *encode,
         "-listen", "1", "-content_type", kind, "http://127.0.0.1:18090/video"])
    time.sleep(1)
    try:
        with control.websocket_connect("/ws/camera?token=test-token") as socket:
            socket.send_json({"url": "http://127.0.0.1:18090/video"})
            frames = frames_from(socket, 5)
        assert all(frame.startswith(b"\xff\xd8") and frame.rstrip(b"\r\n\0").endswith(b"\xff\xd9") for frame in frames)
        assert len(set(frames)) == 5
    finally:
        camera.kill()
        camera.wait()


def test_unreachable_camera_is_explained(control):
    with control.websocket_connect("/ws/camera?token=test-token") as socket:
        socket.send_json({"url": "rtsp://127.0.0.1:1/x", "username": "admin", "password": "hunter2"})
        message = socket.receive_json()
    assert message["type"] == "error" and "refused the connection" in message["message"]
    with control.websocket_connect("/ws/camera?token=test-token") as socket:
        socket.send_json({"url": "file:///etc/passwd"})
        assert socket.receive_json()["type"] == "invalid"


def test_camera_search_needs_the_token(control):
    assert control.get("/api/cameras").status_code == 401
    assert "cameras" in control.get("/api/cameras", headers=AUTH).json()
