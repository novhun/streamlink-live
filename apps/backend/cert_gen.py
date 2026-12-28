"""Local TLS certificates, so that phone browsers allow camera access on a LAN IP.

A small private CA (`ca.pem`, `ca.key`) is created once per install, and signs the
server certificate (`cert.pem`, `key.pem`). The server certificate is reissued when
the LAN address changes; a phone that trusts the CA keeps working across networks.

The CA carries critical name constraints that limit it to private addresses, so it
can't be used to impersonate a public website even if its key leaks.
"""

from __future__ import annotations

import datetime as dt
import ipaddress
import os
import socket
from dataclasses import dataclass
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

CA_DAYS = 3650
LEAF_DAYS = 397  # Apple rejects server certificates that live longer than 825 days.
RENEW_BEFORE = dt.timedelta(days=14)
PERMITTED_NETWORKS = (
    "10.0.0.0/8",
    "172.16.0.0/12",
    "192.168.0.0/16",
    "169.254.0.0/16",
    "100.64.0.0/10",
    "127.0.0.0/8",
)


@dataclass(frozen=True)
class CertificateBundle:
    cert_path: Path
    key_path: Path
    ca_path: Path
    fingerprint: str


def _write_private(path: Path, data: bytes) -> None:
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "wb") as handle:
        handle.write(data)


def _key_bytes(key: ec.EllipticCurvePrivateKey) -> bytes:
    return key.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    )


def _now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def _permitted_networks(lan_ip: str) -> list[ipaddress.IPv4Network]:
    networks = [ipaddress.IPv4Network(network) for network in PERMITTED_NETWORKS]
    if not any(ipaddress.IPv4Address(lan_ip) in network for network in networks):
        # A few LANs hand out public addresses. Allow this one address only.
        networks.append(ipaddress.IPv4Network(lan_ip))
    return networks


def _permits(ca: x509.Certificate, lan_ip: str) -> bool:
    try:
        constraints = ca.extensions.get_extension_for_class(x509.NameConstraints).value
    except x509.ExtensionNotFound:
        return False
    return any(
        isinstance(name, x509.IPAddress) and ipaddress.ip_address(lan_ip) in name.value
        for name in constraints.permitted_subtrees or []
        if isinstance(getattr(name, "value", None), ipaddress.IPv4Network)
    )


def _create_ca(cert_path: Path, key_path: Path, lan_ip: str) -> None:
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name(
        [
            x509.NameAttribute(NameOID.COMMON_NAME, f"StreamLink Live ({socket.gethostname()[:40]})"),
            x509.NameAttribute(NameOID.ORGANIZATION_NAME, "StreamLink Live local certificate"),
        ]
    )
    permitted: list[x509.GeneralName] = [
        x509.IPAddress(network) for network in _permitted_networks(lan_ip)
    ]
    permitted += [x509.DNSName("local"), x509.DNSName("localhost")]
    cert = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(_now() - dt.timedelta(days=1))
        .not_valid_after(_now() + dt.timedelta(days=CA_DAYS))
        .add_extension(x509.BasicConstraints(ca=True, path_length=0), critical=True)
        .add_extension(
            x509.KeyUsage(
                digital_signature=False,
                content_commitment=False,
                key_encipherment=False,
                data_encipherment=False,
                key_agreement=False,
                key_cert_sign=True,
                crl_sign=True,
                encipher_only=False,
                decipher_only=False,
            ),
            critical=True,
        )
        .add_extension(x509.NameConstraints(permitted_subtrees=permitted, excluded_subtrees=None), critical=True)
        .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), critical=False)
        .sign(key, hashes.SHA256())
    )
    _write_private(key_path, _key_bytes(key))
    cert_path.write_bytes(cert.public_bytes(serialization.Encoding.PEM))


def _load(cert_path: Path) -> x509.Certificate | None:
    try:
        return x509.load_pem_x509_certificate(cert_path.read_bytes())
    except (OSError, ValueError):
        return None


def _load_key(key_path: Path) -> ec.EllipticCurvePrivateKey | None:
    try:
        key = serialization.load_pem_private_key(key_path.read_bytes(), password=None)
    except (OSError, ValueError):
        return None
    return key if isinstance(key, ec.EllipticCurvePrivateKey) else None


def _is_current(cert: x509.Certificate | None) -> bool:
    return cert is not None and cert.not_valid_after_utc - _now() > RENEW_BEFORE


def _covers(cert: x509.Certificate, ip: str) -> bool:
    try:
        san = cert.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
    except x509.ExtensionNotFound:
        return False
    return ipaddress.ip_address(ip) in san.get_values_for_type(x509.IPAddress)


def ensure_certificates(directory: Path, lan_ip: str) -> CertificateBundle:
    """Create or renew what is missing, and return the paths of a valid bundle."""
    directory.mkdir(parents=True, exist_ok=True)
    ca_path, ca_key_path = directory / "ca.pem", directory / "ca.key"
    cert_path, key_path = directory / "cert.pem", directory / "key.pem"

    ca, ca_key = _load(ca_path), _load_key(ca_key_path)
    usable = (
        ca is not None
        and ca_key is not None
        and _is_current(ca)
        and _permits(ca, lan_ip)
        and ca.public_key() == ca_key.public_key()
    )
    if not usable:
        _create_ca(ca_path, ca_key_path, lan_ip)
        ca, ca_key = _load(ca_path), _load_key(ca_key_path)
    assert ca is not None and ca_key is not None

    leaf, leaf_key = _load(cert_path), _load_key(key_path)
    valid = (
        leaf is not None
        and leaf_key is not None
        and _is_current(leaf)
        and _covers(leaf, lan_ip)
        and leaf.public_key() == leaf_key.public_key()
        and _signed_by(leaf, ca)
    )
    if not valid:
        _create_leaf(cert_path, key_path, ca, ca_key, lan_ip)

    digest = ca.fingerprint(hashes.SHA256()).hex().upper()
    fingerprint = ":".join(digest[i : i + 2] for i in range(0, len(digest), 2))
    return CertificateBundle(cert_path, key_path, ca_path, fingerprint)


def _signed_by(leaf: x509.Certificate, ca: x509.Certificate) -> bool:
    try:
        leaf.verify_directly_issued_by(ca)
    except Exception:  # The library raises several types for a mismatch.
        return False
    return True


def _create_leaf(
    cert_path: Path,
    key_path: Path,
    ca: x509.Certificate,
    ca_key: ec.EllipticCurvePrivateKey,
    lan_ip: str,
) -> None:
    key = ec.generate_private_key(ec.SECP256R1())
    addresses = {ipaddress.ip_address(lan_ip), ipaddress.ip_address("127.0.0.1")}
    names: list[x509.GeneralName] = [x509.IPAddress(ip) for ip in sorted(addresses, key=str)]
    names.append(x509.DNSName("localhost"))
    cert = (
        x509.CertificateBuilder()
        .subject_name(x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "StreamLink Live")]))
        .issuer_name(ca.subject)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(_now() - dt.timedelta(days=1))
        .not_valid_after(_now() + dt.timedelta(days=LEAF_DAYS))
        .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
        .add_extension(x509.SubjectAlternativeName(names), critical=False)
        .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), critical=False)
        .add_extension(
            x509.AuthorityKeyIdentifier.from_issuer_public_key(ca_key.public_key()), critical=False
        )
        .sign(ca_key, hashes.SHA256())
    )
    _write_private(key_path, _key_bytes(key))
    chain = cert.public_bytes(serialization.Encoding.PEM) + ca.public_bytes(serialization.Encoding.PEM)
    cert_path.write_bytes(chain)
