import time
import uuid

import jwt
from django.conf import settings


def new_identity(prefix: str = "user") -> str:
    return f"{prefix}-{uuid.uuid4().hex[:10]}"


def issue_gateway_token(*, identity: str, role: str, stream_id: str | None = None) -> str:
    now = int(time.time())
    payload = {
        "sub": identity,
        "role": role,
        "stream_id": stream_id,
        "iat": now,
        "exp": now + settings.GATEWAY_JWT_TTL_SEC,
    }
    return jwt.encode(payload, settings.GATEWAY_JWT_SECRET, algorithm="HS256")
