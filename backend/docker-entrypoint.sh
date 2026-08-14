#!/bin/sh
set -e
python - <<'PY'
import os, time, sys, socket
from urllib.parse import urlparse
url = os.getenv("DATABASE_URL", "")
if not url.startswith("postgres"):
    sys.exit(0)
u = urlparse(url)
host, port = u.hostname or "db", u.port or 5432
for _ in range(60):
    try:
        with socket.create_connection((host, port), timeout=2):
            print(f"db ready {host}:{port}")
            sys.exit(0)
    except OSError:
        time.sleep(1)
sys.exit(1)
PY
python manage.py migrate --noinput
python manage.py setup_roles 2>/dev/null || true
exec gunicorn config.wsgi:application --bind 0.0.0.0:8000 --workers 2 --timeout 60
