"""JWT token utilities for cookie-based authentication.

Access tokens (15 min) are stored in HttpOnly cookies and carry user identity + roles.
Refresh tokens (24 hr) are stored in a separate HttpOnly cookie scoped to /api/auth/refresh/.
"""

import time
import uuid

import jwt
from django.conf import settings

ALGORITHM = "HS256"


def _secret() -> str:
    return settings.SECRET_KEY


def _access_lifetime() -> int:
    return getattr(settings, "ACCESS_TOKEN_LIFETIME_SECONDS", 900)


def _refresh_lifetime() -> int:
    return getattr(settings, "REFRESH_TOKEN_LIFETIME_SECONDS", 86400)


def create_access_token(user) -> str:
    """Mint a short-lived access token for the given Django User."""
    now = int(time.time())
    groups = list(user.groups.values_list("name", flat=True))
    emp_id = ""
    if hasattr(user, "profile") and user.profile:
        emp_id = user.profile.emp_id
    else:
        emp_id = f"EMP-{user.username.upper()}"

    payload = {
        "token_type": "access",
        "sub": str(user.pk),
        "username": user.username,
        "emp_id": emp_id,
        "groups": groups,
        "is_staff": user.is_staff,
        "is_superuser": user.is_superuser,
        "iat": now,
        "exp": now + _access_lifetime(),
        "jti": uuid.uuid4().hex,
    }
    return jwt.encode(payload, _secret(), algorithm=ALGORITHM)


def create_refresh_token(user) -> str:
    """Mint a long-lived refresh token for the given Django User."""
    now = int(time.time())
    payload = {
        "token_type": "refresh",
        "sub": str(user.pk),
        "iat": now,
        "exp": now + _refresh_lifetime(),
        "jti": uuid.uuid4().hex,
    }
    return jwt.encode(payload, _secret(), algorithm=ALGORITHM)


def decode_access_token(token: str) -> dict:
    """Decode and validate an access token. Raises jwt.PyJWTError on failure."""
    payload = jwt.decode(token, _secret(), algorithms=[ALGORITHM])
    if payload.get("token_type") != "access":
        raise jwt.InvalidTokenError("Not an access token")
    return payload


def decode_refresh_token(token: str) -> dict:
    """Decode and validate a refresh token. Raises jwt.PyJWTError on failure."""
    payload = jwt.decode(token, _secret(), algorithms=[ALGORITHM])
    if payload.get("token_type") != "refresh":
        raise jwt.InvalidTokenError("Not a refresh token")
    return payload
