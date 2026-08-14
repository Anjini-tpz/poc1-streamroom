"""Custom DRF authentication classes.

CookieJWTAuthentication — reads JWT from HttpOnly 'access_token' cookie.
ServiceAPIKeyAuthentication — reads raw key from 'X-Service-Key' header.
"""

import hashlib
import logging

import jwt
from django.conf import settings
from django.contrib.auth import get_user_model
from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import AuthenticationFailed

from .tokens import decode_access_token

User = get_user_model()
logger = logging.getLogger(__name__)

# Sentinel user-like object for service key auth
_SERVICE_USER_CACHE: dict[str, object] = {}


class _ServiceUser:
    """Lightweight user-like object for service-to-service requests."""

    def __init__(self, key_name: str):
        self.pk = None
        self.id = None
        self.username = f"service:{key_name}"
        self.is_authenticated = True
        self.is_active = True
        self.is_staff = False
        self.is_superuser = False
        self.is_service = True
        self._key_name = key_name

    def __str__(self) -> str:
        return self.username


class CookieJWTAuthentication(BaseAuthentication):
    """Authenticate users via the 'access_token' HttpOnly cookie."""

    COOKIE_NAME = "access_token"

    def authenticate(self, request):
        token = request.COOKIES.get(self.COOKIE_NAME)
        if not token:
            return None  # No cookie → let other authenticators try

        try:
            payload = decode_access_token(token)
        except jwt.ExpiredSignatureError:
            raise AuthenticationFailed("Access token expired")
        except jwt.InvalidTokenError as exc:
            raise AuthenticationFailed(f"Invalid access token: {exc}")

        user_id = payload.get("sub")
        if not user_id:
            raise AuthenticationFailed("Token missing subject")

        try:
            user = User.objects.get(pk=user_id, is_active=True)
        except User.DoesNotExist:
            raise AuthenticationFailed("User not found or inactive")

        return (user, payload)

    def authenticate_header(self, request):
        return "Cookie"


class ServiceAPIKeyAuthentication(BaseAuthentication):
    """Authenticate internal services via the 'X-Service-Key' header."""

    HEADER_NAME = "HTTP_X_SERVICE_KEY"

    def authenticate(self, request):
        raw_key = request.META.get(self.HEADER_NAME, "").strip()
        if not raw_key:
            return None  # No header → let other authenticators try

        # Check env-based keys first (simpler deployment)
        env_keys = getattr(settings, "SERVICE_API_KEYS", [])
        if env_keys and raw_key in env_keys:
            svc_user = _ServiceUser("env-key")
            return (svc_user, {"auth_type": "service_key", "source": "env"})

        # Check database-stored keys
        from .models import ServiceAPIKey

        key_obj = ServiceAPIKey.verify(raw_key)
        if key_obj:
            svc_user = _ServiceUser(key_obj.name)
            return (svc_user, {"auth_type": "service_key", "source": "db", "key_name": key_obj.name})

        raise AuthenticationFailed("Invalid service API key")

    def authenticate_header(self, request):
        return "X-Service-Key"
