import ipaddress
import subprocess

import pytest
from cryptography import x509

from cert_gen import ensure_certificates
from config_store import ConfigStore
from ffmpeg_ctrl import FFmpegBuild, FFmpegError, OutputSettings, StatsParser, encoder_args, recording_path, resolve_encoder, stream_command, stream_url
from network import LanAddress, pick_lan_address
from profile_store import ProfileStore


def test_certificate_covers_ip_and_follows_changes(tmp_path):
    first = ensure_certificates(tmp_path, "192.168.1.20")
    leaf_bytes, ca_bytes = first.cert_path.read_bytes(), first.ca_path.read_bytes()
    assert ensure_certificates(tmp_path, "192.168.1.20").cert_path.read_bytes() == leaf_bytes

    moved = ensure_certificates(tmp_path, "10.0.0.7")
    leaf = x509.load_pem_x509_certificate(moved.cert_path.read_bytes())
    names = leaf.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
    assert ipaddress.ip_address("10.0.0.7") in names.get_values_for_type(x509.IPAddress)
    assert moved.ca_path.read_bytes() == ca_bytes, "a phone that trusts the CA must keep working"
    assert first.key_path.stat().st_mode & 0o077 == 0


@pytest.mark.parametrize("ip", ["192.168.1.20", "192.0.2.2"])
def test_openssl_accepts_the_chain(tmp_path, ip):
    ensure_certificates(tmp_path, "10.0.0.7")
    bundle = ensure_certificates(tmp_path, ip)
    result = subprocess.run(
        ["openssl", "verify", "-x509_strict", "-verify_ip", ip, "-CAfile", bundle.ca_path, bundle.cert_path],
        capture_output=True, text=True,
    )
    assert result.returncode == 0, result.stderr


def test_config_round_trip_and_recovery(tmp_path):
    store = ConfigStore(tmp_path / "config.json")
    assert store.load() is None
    store.save({"scenes": [{"name": "Q&A é"}]})
    assert store.load() == {"scenes": [{"name": "Q&A é"}]}
    assert store.path.stat().st_mode & 0o077 == 0
    store.path.write_text("{broken")
    assert store.load() is None
    assert list(tmp_path.glob("config.broken-*.json"))


def test_stats_are_live_not_average():
    parser = StatsParser()
    line = "frame={f} fps= 12 q=28.0 size={s}KiB time=00:01:0{t}.50 bitrate=100.0kbits/s dup=1 drop={d} speed=1.0x"
    assert not parser.feed("Press [q] to stop", now=0)
    parser.feed(line.format(f=600, s=1000, t=0, d=0), now=0)
    parser.feed(line.format(f=660, s=1750, t=1, d=3), now=1)
    assert parser.stats.fps == 60
    assert parser.stats.bitrate == pytest.approx(6144)
    assert parser.stats.dropped_frames == 3
    assert parser.stats.time == 61.5


@pytest.mark.parametrize(
    ("server", "key", "expected"),
    [
        ("rtmp://a.rtmp.youtube.com/live2/", "abc", "rtmp://a.rtmp.youtube.com/live2/abc"),
        ("rtmps://live-api-s.facebook.com:443/rtmp", "FB-1?s=2&a=b", "rtmps://live-api-s.facebook.com:443/rtmp/FB-1?s=2&a=b"),
        ("rtmp://live-api-s.facebook.com/rtmp/", "FB-123", "rtmps://live-api-s.facebook.com:443/rtmp/FB-123"),
        ("rtmps://live-api-s.facebook.com:443/rtmp/", "rtmps://live-api-s.facebook.com:443/rtmp/FB-FULL", "rtmps://live-api-s.facebook.com:443/rtmp/FB-FULL"),
        ("srt://host:9000?mode=caller", "a/b", "srt://host:9000?mode=caller&streamid=a%2Fb"),
        ("srt://host:9000", "", "srt://host:9000"),
    ],
)
def test_stream_url(server, key, expected):
    assert stream_url(server, key) == expected


def test_facebook_stream_command_uses_44100_and_128k_and_prefers_non_secure_transport():
    from ffmpeg_ctrl import FFmpegToolkit

    st_build = FFmpegBuild("ffmpeg-st", "6.0", {"rtmps", "rtmp"}, ["libx264"], secure_transport=True)
    ossl_build = FFmpegBuild("ffmpeg-ossl", "8.0", {"rtmps", "rtmp"}, ["libx264"], secure_transport=False)
    toolkit = FFmpegToolkit([st_build, ossl_build])
    assert toolkit.build_for("rtmps") is ossl_build

    cmd = stream_command(
        ossl_build,
        OutputSettings(width=1280, height=720, fps=30, bitrate=3500, audio_bitrate=256),
        "libx264",
        "rtmps://live-api-s.facebook.com:443/rtmp/FB-123",
    )
    assert cmd[cmd.index("-ar") + 1] == "44100"
    assert cmd[cmd.index("-b:a") + 1] == "128k"
    assert "-rtmp_live" not in cmd
    assert "-force_key_frames" in cmd


@pytest.mark.parametrize("bad", ["", "http://x/y", "-i /etc/passwd", "file:///tmp/x", "rtmp://"])
def test_stream_url_rejects(bad):
    with pytest.raises(FFmpegError):
        stream_url(bad, "k")


def test_encoders():
    assert ["-preset", "veryfast", "-tune", "zerolatency"] == encoder_args("libx264", 6000, 60)[2:6]
    build = FFmpegBuild("ffmpeg", "7", set(), ["h264_nvenc", "libx264"])
    assert resolve_encoder(build, "auto") == "h264_nvenc"
    with pytest.raises(FFmpegError):
        resolve_encoder(build, "h264_amf")


def test_recording_path_never_overwrites(tmp_path):
    first = recording_path(tmp_path / "new", "mkv")
    first.touch()
    assert recording_path(tmp_path / "new", "mkv") != first
    with pytest.raises(FFmpegError):
        recording_path(tmp_path, "exe")


def test_preferred_address(monkeypatch):
    found = [LanAddress("192.168.1.5", "en0"), LanAddress("10.8.0.2", "utun3")]
    monkeypatch.setattr("network.list_lan_addresses", lambda: found)
    assert pick_lan_address().ip == "192.168.1.5"
    assert pick_lan_address("10.8.0.2").ip == "10.8.0.2"
    assert pick_lan_address("1.1.1.1").ip == "192.168.1.5"
    found.clear()
    assert pick_lan_address().interface == "offline"


def test_profile_store_lifecycle(tmp_path):
    legacy = ConfigStore(tmp_path / "config.json")
    legacy.save({"scenes": [{"id": "s1", "name": "Original"}]})
    store = ProfileStore(tmp_path, legacy)

    listed = store.list_profiles()
    assert listed["activeId"] == "default"
    assert len(listed["profiles"]) == 1
    assert store.load_active() == {"scenes": [{"id": "s1", "name": "Original"}]}

    created = store.create_profile("Facebook 9:16", {"scenes": [{"id": "s2", "name": "Portrait"}]})
    fb_id = created["profile"]["id"]
    assert created["activeId"] == fb_id
    assert store.load_active() == {"scenes": [{"id": "s2", "name": "Portrait"}]}

    store.rename_profile(fb_id, "Facebook Live")
    assert any(p["name"] == "Facebook Live" for p in store.list_profiles()["profiles"])

    back = store.activate_profile("default")
    assert back["config"] == {"scenes": [{"id": "s1", "name": "Original"}]}

    deleted = store.delete_profile(fb_id)
    assert len(deleted["profiles"]) == 1
    with pytest.raises(ValueError):
        store.delete_profile("default")
