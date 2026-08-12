#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$ROOT/certs/app"
# Include LAN IPs so camera/mic works when opening https://<lan-ip>:5173
SANS="DNS:localhost,IP:127.0.0.1"
while read -r ip; do
  [[ -n "$ip" ]] && SANS+=",IP:${ip}"
done < <(hostname -I 2>/dev/null | tr ' ' '\n' | grep -E '^[0-9.]+$' || true)
openssl req -x509 -nodes -newkey rsa:2048 -days 825 \
  -keyout "$ROOT/certs/app/privkey.pem" \
  -out "$ROOT/certs/app/fullchain.pem" \
  -subj "/CN=localhost" \
  -addext "subjectAltName=${SANS}"
echo "Wrote certs/app (${SANS})"
