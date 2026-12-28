"""WebRTC signaling between one phone and the desktop studio.

Phones normally use the WebSocket. Some mobile browsers refuse `wss://` to a
self-signed host even after the person accepted the page's certificate, so the same
messages can also travel over HTTPS long polling.
"""

from __future__ import annotations

import asyncio
import logging
import secrets
import time
from collections import defaultdict, deque
from typing import Any

from fastapi import WebSocket

log = logging.getLogger("streamlink.signaling")

Message = dict[str, Any]
RELAYED = {"offer", "answer", "ice", "camera-state", "request-offer"}
POLL_SECONDS = 15.0
POLL_EXPIRY = 25.0
MAX_FAILURES = 10
FAILURE_WINDOW = 60.0


class PhonePeer:
    """A phone and its outbox. Either transport drains the outbox."""

    def __init__(self, device_id: str, device_name: str) -> None:
        self.session = secrets.token_urlsafe(16)
        self.device_id = device_id
        self.device_name = device_name
        self.outbox: asyncio.Queue[Message | None] = asyncio.Queue()
        self.last_seen = time.monotonic()
        self.polling = False

    def send(self, message: Message) -> None:
        self.outbox.put_nowait(message)

    def close(self) -> None:
        self.outbox.put_nowait(None)


class SignalingHub:
    def __init__(self) -> None:
        self.code = self._new_code()
        self.phone: PhonePeer | None = None
        self._departed: PhonePeer | None = None
        self.desktop: WebSocket | None = None
        self._failures: dict[str, deque[float]] = defaultdict(deque)

    @staticmethod
    def _new_code() -> str:
        return f"{secrets.randbelow(1_000_000):06d}"

    def rotate_code(self) -> str:
        self.code = self._new_code()
        return self.code

    # --- phone side ---------------------------------------------------------

    def _locked_out(self, client: str) -> bool:
        attempts = self._failures[client]
        cutoff = time.monotonic() - FAILURE_WINDOW
        while attempts and attempts[0] < cutoff:
            attempts.popleft()
        if not attempts:
            del self._failures[client]
            return False
        return len(attempts) >= MAX_FAILURES

    async def join(self, client: str, message: Message) -> tuple[PhonePeer | None, Message]:
        """Admit a phone. Returns the peer, or None with an error message to send."""
        if self._locked_out(client):
            return None, {"type": "error", "reason": "locked"}
        if not secrets.compare_digest(str(message.get("code", "")).encode(), self.code.encode()):
            self._failures[client].append(time.monotonic())
            return None, {"type": "error", "reason": "bad-code"}

        device_id = str(message.get("deviceId", ""))[:64] or secrets.token_hex(8)
        device_name = str(message.get("deviceName", ""))[:60] or "Phone"
        current = self.phone
        if current and current.device_id != device_id and not self._expired(current):
            return None, {"type": "error", "reason": "busy"}
        if current:
            current.close()
        peer = PhonePeer(device_id, device_name)
        self.phone = peer
        await self._to_desktop({"type": "peer-joined", "deviceName": device_name})
        return peer, {
            "type": "joined",
            "session": peer.session,
            "desktopOnline": self.desktop is not None,
        }

    @staticmethod
    def _expired(peer: PhonePeer) -> bool:
        return peer.polling and time.monotonic() - peer.last_seen > POLL_EXPIRY

    async def leave(self, peer: PhonePeer) -> None:
        peer.close()
        if self.phone is peer:
            self.phone = None
            self._departed = peer
            await self._to_desktop({"type": "peer-left"})

    async def expire(self) -> None:
        if self.phone and self._expired(self.phone):
            await self.leave(self.phone)

    async def from_phone(self, peer: PhonePeer, message: Message) -> None:
        peer.last_seen = time.monotonic()
        if peer is self.phone and message.get("type") in RELAYED:
            await self._to_desktop(message)

    def phone_by_session(self, session: str) -> PhonePeer | None:
        """Also finds the phone that just left, so that it can collect its last messages."""
        for peer in (self.phone, self._departed):
            if peer and secrets.compare_digest(peer.session.encode(), session.encode()):
                return peer
        return None

    async def poll(self, peer: PhonePeer) -> tuple[list[Message], bool]:
        """Wait for messages. The flag is False once the peer was replaced or removed."""
        peer.polling = True
        peer.last_seen = time.monotonic()
        messages: list[Message] = []
        if peer is not self.phone and peer.outbox.empty():
            return messages, False
        try:
            first = await asyncio.wait_for(peer.outbox.get(), POLL_SECONDS)
        except (asyncio.TimeoutError, TimeoutError):
            return messages, self.phone is peer
        finally:
            peer.last_seen = time.monotonic()
        while first is not None:
            messages.append(first)
            if peer.outbox.empty():
                return messages, True
            first = peer.outbox.get_nowait()
        return messages, False

    # --- desktop side -------------------------------------------------------

    async def attach_desktop(self, socket: WebSocket) -> None:
        self.desktop = socket
        if self.phone:
            await self._to_desktop({"type": "peer-joined", "deviceName": self.phone.device_name})
            self.phone.send({"type": "desktop-online"})

    def detach_desktop(self, socket: WebSocket) -> None:
        if self.desktop is socket:
            self.desktop = None
            if self.phone:
                self.phone.send({"type": "desktop-offline"})

    async def from_desktop(self, message: Message) -> None:
        peer = self.phone
        if not peer:
            return
        if message.get("type") == "disconnect":
            peer.send({"type": "disconnect"})
            await self.leave(peer)
        elif message.get("type") in RELAYED:
            peer.send(message)

    async def _to_desktop(self, message: Message) -> None:
        socket = self.desktop
        if socket is None:
            return
        try:
            await socket.send_json(message)
        except Exception:  # The socket closed between the check and the send.
            log.debug("Desktop signaling socket is gone")
            self.detach_desktop(socket)
