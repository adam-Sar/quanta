"""Password hashing (scrypt) and HMAC-SHA256 session tokens using stdlib primitives."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import time
from uuid import UUID

AUTH_COOKIE_NAME = "datalint_session"
_SCRYPT_N = 16_384
_SCRYPT_R = 8
_SCRYPT_P = 1
_DUMMY_HASH = "scrypt$00000000000000000000000000000000$" + ("00" * 32)


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    digest = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=_SCRYPT_N,
        r=_SCRYPT_R,
        p=_SCRYPT_P,
        dklen=32,
    )
    return f"scrypt${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    parts = stored_hash.split("$")
    if len(parts) != 3 or parts[0] != "scrypt":
        # Burn constant work even on malformed input.
        verify_password(password, _DUMMY_HASH)
        return False
    try:
        salt = bytes.fromhex(parts[1])
        expected = bytes.fromhex(parts[2])
    except ValueError:
        return False
    actual = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=_SCRYPT_N,
        r=_SCRYPT_R,
        p=_SCRYPT_P,
        dklen=32,
    )
    return hmac.compare_digest(actual, expected)


def verify_dummy_password(password: str) -> None:
    """Spend equivalent scrypt work when an account is not found."""

    verify_password(password, _DUMMY_HASH)


def _b64_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64_decode(encoded: str) -> bytes:
    padding = "=" * (-len(encoded) % 4)
    return base64.urlsafe_b64decode(encoded + padding)


def create_session_token(
    *,
    user_id: UUID,
    token_version: int,
    secret_key: str,
    ttl_seconds: int,
) -> str:
    now = int(time.time())
    payload = {
        "uid": str(user_id),
        "tv": token_version,
        "iat": now,
        "exp": now + ttl_seconds,
    }
    body = _b64_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(secret_key.encode("utf-8"), body.encode("ascii"), hashlib.sha256).digest()
    return f"{body}.{_b64_encode(sig)}"


def verify_session_token(token: str, *, secret_key: str) -> tuple[UUID, int] | None:
    if "." not in token:
        return None
    body, sig_b64 = token.split(".", 1)
    expected_sig = hmac.new(
        secret_key.encode("utf-8"), body.encode("ascii"), hashlib.sha256
    ).digest()
    try:
        provided_sig = _b64_decode(sig_b64)
        if not hmac.compare_digest(provided_sig, expected_sig):
            return None
        data = json.loads(_b64_decode(body).decode("utf-8"))
        if int(data["exp"]) < int(time.time()):
            return None
        return UUID(data["uid"]), int(data["tv"])
    except (ValueError, KeyError, TypeError):
        return None
