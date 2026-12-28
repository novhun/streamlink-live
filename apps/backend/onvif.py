"""Finds ONVIF cameras on the LAN, and asks them for their stream addresses."""

from __future__ import annotations

import base64
import datetime as dt
import hashlib
import os
import re
import socket
import time
import urllib.error
import urllib.request
import uuid
from typing import Any
from urllib.parse import unquote, urlsplit, urlunsplit
from xml.etree import ElementTree
from xml.sax.saxutils import escape

from ffmpeg_ctrl import FFmpegError
from network import list_lan_addresses

MULTICAST = ("239.255.255.250", 3702)
MAX_REPLY = 512 * 1024
MAX_PROFILES = 6

_PROBE = """<?xml version="1.0" encoding="UTF-8"?>
<e:Envelope xmlns:e="http://www.w3.org/2003/05/soap-envelope" xmlns:w="http://schemas.xmlsoap.org/ws/2004/08/addressing" xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery" xmlns:dn="http://www.onvif.org/ver10/network/wsdl">
<e:Header><w:MessageID>uuid:{id}</w:MessageID><w:To>urn:schemas-xmlsoap-org:ws:2005:04:discovery</w:To><w:Action>http://schemas.xmlsoap.org/ws/2005/04/discovery/Probe</w:Action></e:Header>
<e:Body><d:Probe><d:Types>dn:NetworkVideoTransmitter</d:Types></d:Probe></e:Body></e:Envelope>"""

_ENVELOPE = """<?xml version="1.0" encoding="UTF-8"?>
<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:tds="http://www.onvif.org/ver10/device/wsdl" xmlns:trt="http://www.onvif.org/ver10/media/wsdl" xmlns:tt="http://www.onvif.org/ver10/schema">
<s:Header>{security}</s:Header><s:Body>{body}</s:Body></s:Envelope>"""

_SECURITY = """<Security xmlns="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd" s:mustUnderstand="1"><UsernameToken><Username>{user}</Username><Password Type="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordDigest">{digest}</Password><Nonce EncodingType="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-soap-message-security-1.0#Base64Binary">{nonce}</Nonce><Created xmlns="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd">{created}</Created></UsernameToken></Security>"""


def _parse(data: bytes) -> ElementTree.Element | None:
    # A document type can define entities that expand without limit. SOAP never has one.
    if len(data) > MAX_REPLY or b"<!DOCTYPE" in data or b"<!ENTITY" in data:
        return None
    try:
        return ElementTree.fromstring(data)
    except ElementTree.ParseError:
        return None


def _text(root: ElementTree.Element | None, path: str) -> str:
    found = root.find(path) if root is not None else None
    return (found.text or "").strip() if found is not None else ""


def _scope(scopes: str, key: str) -> str:
    match = re.search(rf"onvif://www\.onvif\.org/{key}/(\S+)", scopes, re.IGNORECASE)
    return unquote(match[1]).replace("_", " ") if match else ""


def parse_probe_match(data: bytes, sender: str) -> dict[str, str] | None:
    root = _parse(data)
    addresses = _text(root, ".//{*}ProbeMatch/{*}XAddrs").split()
    if not addresses:
        return None
    # A camera can list several addresses. Prefer the one that it answered from.
    address = next((a for a in addresses if urlsplit(a).hostname == sender), addresses[0])
    scopes = _text(root, ".//{*}ProbeMatch/{*}Scopes")
    name = _scope(scopes, "name") or _scope(scopes, "hardware") or "Network camera"
    return {"name": name[:80], "ip": sender, "service": address}


def discover(seconds: float = 3.0) -> list[dict[str, str]]:
    """Send a WS-Discovery probe from each LAN address, and collect the answers."""
    sockets: list[socket.socket] = []
    for lan in list_lan_addresses():
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 2)
            sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, socket.inet_aton(lan.ip))
            sock.bind((lan.ip, 0))
            sock.settimeout(0.1)
            for _ in range(2):  # Wi-Fi often loses a multicast packet.
                sock.sendto(_PROBE.format(id=uuid.uuid4()).encode(), MULTICAST)
        except OSError:
            sock.close()
            continue
        sockets.append(sock)
    found: dict[str, dict[str, str]] = {}
    deadline = time.monotonic() + seconds
    try:
        while sockets and time.monotonic() < deadline:
            for sock in sockets:
                try:
                    data, (sender, _port) = sock.recvfrom(65535)
                except OSError:
                    continue
                if camera := parse_probe_match(data, sender):
                    found[sender] = camera
    finally:
        for sock in sockets:
            sock.close()
    return sorted(found.values(), key=lambda camera: socket.inet_aton(camera["ip"]))


class OnvifClient:
    def __init__(self, service: str, username: str, password: str) -> None:
        parts = urlsplit(service)
        if parts.scheme not in ("http", "https") or not parts.hostname:
            raise FFmpegError("The camera's ONVIF address is not valid.")
        self.service = service
        self.host = parts.hostname
        self.username = username
        self.password = password
        self.clock_offset = dt.timedelta()
        # Cameras are on the LAN, so a system proxy can't reach them.
        self._opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def on_host(self, url: str) -> str:
        """Point a returned address at this camera. Some report an old IP, or another host."""
        parts = urlsplit(url)
        port = f":{parts.port}" if parts.port else ""
        return urlunsplit(parts._replace(netloc=f"{self.host}{port}"))

    def _security(self) -> str:
        if not self.username:
            return ""
        nonce = os.urandom(16)
        created = (dt.datetime.now(dt.timezone.utc) + self.clock_offset).strftime("%Y-%m-%dT%H:%M:%SZ")
        digest = hashlib.sha1(nonce + created.encode() + self.password.encode()).digest()
        return _SECURITY.format(
            user=escape(self.username),
            digest=base64.b64encode(digest).decode(),
            nonce=base64.b64encode(nonce).decode(),
            created=created,
        )

    def call(self, url: str, body: str, signed: bool = True) -> ElementTree.Element:
        payload = _ENVELOPE.format(security=self._security() if signed else "", body=body).encode()
        request = urllib.request.Request(url, payload, {"Content-Type": "application/soap+xml; charset=utf-8"})
        try:
            with self._opener.open(request, timeout=6) as response:
                data = response.read(MAX_REPLY + 1)
        except urllib.error.HTTPError as exc:
            detail = exc.read(MAX_REPLY)
            if exc.code in (401, 403) or b"NotAuthorized" in detail or b"FailedAuthentication" in detail:
                raise FFmpegError("The camera refused the username or password.") from exc
            raise FFmpegError("The camera didn't accept the request. Enter its address by hand.") from exc
        except (OSError, ValueError) as exc:
            raise FFmpegError("The camera didn't answer.") from exc
        root = _parse(data)
        if root is None:
            raise FFmpegError("The camera sent an answer that can't be read. Enter its address by hand.")
        return root

    def sync_clock(self) -> None:
        """Logins are signed with the time, and many cameras have a wrong clock."""
        try:
            reply = self.call(self.service, "<tds:GetSystemDateAndTime/>", signed=False)
            values = [int(_text(reply, f".//{{*}}UTCDateTime//{{*}}{part}")) for part in ("Year", "Month", "Day", "Hour", "Minute", "Second")]
            self.clock_offset = dt.datetime(*values, tzinfo=dt.timezone.utc) - dt.datetime.now(dt.timezone.utc)  # type: ignore[arg-type, misc]
        except (FFmpegError, ValueError):
            self.clock_offset = dt.timedelta()

    def streams(self) -> list[dict[str, Any]]:
        self.sync_clock()
        capabilities = self.call(
            self.service, "<tds:GetCapabilities><tds:Category>Media</tds:Category></tds:GetCapabilities>"
        )
        media = _text(capabilities, ".//{*}Media/{*}XAddr")
        media = self.on_host(media) if media else self.service
        profiles = self.call(media, "<trt:GetProfiles/>").findall(".//{*}Profiles")
        streams: list[dict[str, Any]] = []
        for profile in profiles[:MAX_PROFILES]:
            token = escape(profile.get("token", ""), {'"': "&quot;"})
            reply = self.call(
                media,
                "<trt:GetStreamUri><trt:StreamSetup><tt:Stream>RTP-Unicast</tt:Stream><tt:Transport>"
                "<tt:Protocol>RTSP</tt:Protocol></tt:Transport></trt:StreamSetup>"
                f"<trt:ProfileToken>{token}</trt:ProfileToken></trt:GetStreamUri>",
            )
            uri = _text(reply, ".//{*}MediaUri/{*}Uri")
            if not uri.lower().startswith(("rtsp://", "rtsps://")):
                continue
            size = [_text(profile, f".//{{*}}VideoEncoderConfiguration/{{*}}Resolution/{{*}}{side}") for side in ("Width", "Height")]
            streams.append(
                {
                    "name": _text(profile, "{*}Name") or "Stream",
                    "url": self.on_host(uri),
                    "width": int(size[0]) if size[0].isdigit() else 0,
                    "height": int(size[1]) if size[1].isdigit() else 0,
                }
            )
        if not streams:
            raise FFmpegError("The camera has no video stream to offer. Enter its address by hand.")
        return streams
