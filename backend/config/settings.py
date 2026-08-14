from pathlib import Path
import os
from urllib.parse import urlparse, unquote

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
ROOT_DIR = BASE_DIR.parent
load_dotenv(ROOT_DIR / ".env")

SECRET_KEY = os.getenv("DJANGO_SECRET_KEY") or "django-insecure-secret-key-poc1-streamroom-2026"
DEBUG = os.getenv("DJANGO_DEBUG", "0") == "1"

raw_hosts = os.getenv("ALLOWED_HOSTS", "10.241.37.224,localhost,127.0.0.1,backend,caddy")
ALLOWED_HOSTS = [h.strip() for h in raw_hosts.split(",") if h.strip()]
if "*" in ALLOWED_HOSTS and len(ALLOWED_HOSTS) > 1:
    ALLOWED_HOSTS.remove("*")

INSTALLED_APPS = [
    "django.contrib.contenttypes",
    "django.contrib.auth",
    "django.contrib.staticfiles",
    "corsheaders",
    "rest_framework",
    "accounts",
    "streams",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"

_database_url = os.getenv("DATABASE_URL", "").strip()
if _database_url.startswith("postgres"):
    p = urlparse(_database_url)
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": unquote(p.path.lstrip("/")),
            "USER": unquote(p.username or ""),
            "PASSWORD": unquote(p.password or ""),
            "HOST": p.hostname or "db",
            "PORT": str(p.port or 5432),
        }
    }
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": BASE_DIR / "db.sqlite3",
        }
    }

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True
STATIC_URL = "static/"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# ---------------------------------------------------------------------------
# CORS — restrict to same-origin (Caddy serves everything on one domain)
# ---------------------------------------------------------------------------
PUBLIC_APP_URL = os.getenv("PUBLIC_APP_URL", "https://10.241.37.224")
CORS_ALLOW_ALL_ORIGINS = False
CORS_ALLOWED_ORIGINS = [PUBLIC_APP_URL]
CORS_ALLOW_CREDENTIALS = True

# ---------------------------------------------------------------------------
# Django REST Framework — cookie JWT + service key auth, deny by default
# ---------------------------------------------------------------------------
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "accounts.authentication.CookieJWTAuthentication",
        "accounts.authentication.ServiceAPIKeyAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticated",
    ],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
}

# ---------------------------------------------------------------------------
# JWT Token Lifetimes (15 min access, 24 hr refresh)
# ---------------------------------------------------------------------------
ACCESS_TOKEN_LIFETIME_SECONDS = int(os.getenv("ACCESS_TOKEN_LIFETIME", "900"))
REFRESH_TOKEN_LIFETIME_SECONDS = int(os.getenv("REFRESH_TOKEN_LIFETIME", "86400"))

# ---------------------------------------------------------------------------
# Gateway JWT (for WSS media auth — separate from user auth)
# ---------------------------------------------------------------------------
GATEWAY_JWT_SECRET = os.getenv("GATEWAY_JWT_SECRET") or "gateway-jwt-secret-poc1-streamroom-2026"
GATEWAY_JWT_TTL_SEC = int(os.getenv("GATEWAY_JWT_TTL_SEC", "3600"))

# ---------------------------------------------------------------------------
# CSRF Protection
# ---------------------------------------------------------------------------
CSRF_COOKIE_HTTPONLY = False          # Frontend JS needs to read csrftoken cookie
CSRF_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_SECURE = not DEBUG
CSRF_TRUSTED_ORIGINS = [PUBLIC_APP_URL]

# ---------------------------------------------------------------------------
# Session / Cookie Security
# ---------------------------------------------------------------------------
SESSION_COOKIE_SECURE = not DEBUG
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"

# ---------------------------------------------------------------------------
# Service API Keys (env-based for internal microservice communication)
# ---------------------------------------------------------------------------
SERVICE_API_KEYS = [k.strip() for k in os.getenv("SERVICE_API_KEYS", "").split(",") if k.strip()]

# ---------------------------------------------------------------------------
# SSL Proxy Headers (Caddy terminates TLS)
# ---------------------------------------------------------------------------
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
USE_X_FORWARDED_HOST = True
