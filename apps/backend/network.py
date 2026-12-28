"""LAN address detection."""

from __future__ import annotations

import ipaddress
import re
import socket
from dataclasses import asdict, dataclass

import psutil

_VIRTUAL = re.compile(
    r"^(lo|utun|tun|tap|ppp|wg|docker|veth|br-|bridge|virbr|vmnet|vboxnet|awdl|llw|gif|stf|anpi|ap\d)"
    r"|vethernet|virtualbox|vmware|hyper-v|tailscale|zerotier|wireguard|openvpn|loopback",
    re.IGNORECASE,
)
_WIFI = re.compile(r"^(en0|wl|wlan|wi-?fi|wireless)", re.IGNORECASE)


@dataclass(frozen=True)
class LanAddress:
    ip: str
    interface: str

    def as_dict(self) -> dict[str, str]:
        return asdict(self)


def _default_route_ip() -> str | None:
    """Ask the OS which local address it would route from. Sends no packets."""
    for target in ("10.255.255.255", "192.168.255.255", "8.8.8.8"):
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            try:
                sock.connect((target, 9))
                ip = sock.getsockname()[0]
            except OSError:
                continue
        if not ip.startswith(("127.", "0.")):
            return ip
    return None


def list_lan_addresses() -> list[LanAddress]:
    """Usable IPv4 addresses, best guess first."""
    route_ip = _default_route_ip()
    stats = psutil.net_if_stats()
    ranked: list[tuple[int, LanAddress]] = []
    for name, addresses in psutil.net_if_addrs().items():
        if name in stats and not stats[name].isup:
            continue
        for address in addresses:
            if address.family != socket.AF_INET:
                continue
            ip = ipaddress.ip_address(address.address)
            if ip.is_loopback or ip.is_unspecified:
                continue
            score = 0
            score += 8 if not _VIRTUAL.search(name) else 0
            score += 4 if ip.is_private and not ip.is_link_local else 0
            score += 2 if address.address == route_ip else 0
            score += 1 if _WIFI.search(name) else 0
            ranked.append((score, LanAddress(address.address, name)))
    ranked.sort(key=lambda item: (-item[0], item[1].interface, item[1].ip))
    return [item for _, item in ranked]


def pick_lan_address(preferred: str | None = None) -> LanAddress:
    addresses = list_lan_addresses()
    for address in addresses:
        if address.ip == preferred:
            return address
    return addresses[0] if addresses else LanAddress("127.0.0.1", "offline")
