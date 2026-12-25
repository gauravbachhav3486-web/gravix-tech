"""Stateless signed JWT utilities for HttpOnly cookie authentication."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time

from django.conf import settings


def _base64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b'=').decode('ascii')


def _base64url_decode(data: str) -> bytes:
    padding = '=' * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def generate_jwt_token(user_id: str, email: str, role: str, expire_seconds: int = 86400) -> str:
    header = {'alg': 'HS256', 'typ': 'JWT'}
    payload = {
        'user_id': str(user_id),
        'email': email,
        'role': role,
        'exp': int(time.time()) + expire_seconds,
    }

    header_json = json.dumps(header, separators=(',', ':'), sort_keys=True).encode('utf-8')
    payload_json = json.dumps(payload, separators=(',', ':'), sort_keys=True).encode('utf-8')

    signing_input = f"{_base64url_encode(header_json)}.{_base64url_encode(payload_json)}".encode('ascii')
    secret = settings.SECRET_KEY.encode('utf-8')
    signature = hmac.new(secret, signing_input, hashlib.sha256).digest()

    return f"{signing_input.decode('ascii')}.{_base64url_encode(signature)}"


def verify_jwt_token(token: str) -> dict | None:
    if not token or not isinstance(token, str):
        return None
    parts = token.split('.')
    if len(parts) != 3:
        return None

    header_b64, payload_b64, signature_b64 = parts
    try:
        signing_input = f"{header_b64}.{payload_b64}".encode('ascii')
        secret = settings.SECRET_KEY.encode('utf-8')
        expected_signature = hmac.new(secret, signing_input, hashlib.sha256).digest()
        actual_signature = _base64url_decode(signature_b64)

        if not hmac.compare_digest(expected_signature, actual_signature):
            return None

        payload_bytes = _base64url_decode(payload_b64)
        payload = json.loads(payload_bytes.decode('utf-8'))

        if not isinstance(payload, dict) or 'exp' not in payload:
            return None

        if int(payload['exp']) < time.time():
            return None

        return payload
    except Exception:
        return None
