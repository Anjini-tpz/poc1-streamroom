#!/usr/bin/env bash
set -e

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
echo "==> Starting POC1 Streaming Stack on Port 443..."

# Source .env if present
if [ -f "$ROOT_DIR/.env" ]; then
  set -a
  source "$ROOT_DIR/.env"
  set +a
fi

if [ -z "$DJANGO_SECRET_KEY" ] || [ -z "$GATEWAY_JWT_SECRET" ] || [ -z "$SERVICE_API_KEY" ]; then
  echo "ERROR: DJANGO_SECRET_KEY, GATEWAY_JWT_SECRET, and SERVICE_API_KEY must be set in .env"
  exit 1
fi

# 0. Build application container images
echo "==> [0/7] Building container images..."
docker build -t poc1-backend "${ROOT_DIR}/backend"
docker build -t poc1-gateway "${ROOT_DIR}/gateway"
docker build -t poc1-ai-worker "${ROOT_DIR}/ai-worker"
docker build -t poc1-frontend "${ROOT_DIR}/frontend"

# Ensure Network exists
docker network create poc1-net 2>/dev/null || true

# Cleanup any existing containers
echo "==> Removing stale containers..."
docker rm -f caddy frontend ai-worker gateway redis backend db 2>/dev/null || true

# 1. Database (PostgreSQL 16)
echo "==> [1/7] Starting db (PostgreSQL 16)..."
docker run -d --name db --network poc1-net \
  -v poc1-pgdata:/var/lib/postgresql/data \
  -e POSTGRES_DB="${POSTGRES_DB:-poc1}" \
  -e POSTGRES_USER="${POSTGRES_USER:-poc1}" \
  -e POSTGRES_PASSWORD="${POSTGRES_PASSWORD:-poc1pass}" \
  postgres:16-alpine

# Wait for DB readiness
echo "==> Waiting for Postgres to initialize..."
sleep 3

# 2. Backend (Django REST)
echo "==> [2/7] Starting backend (Django)..."
ENV_FILE_ARG=""
if [ -f "${ROOT_DIR}/.env" ]; then
  ENV_FILE_ARG="--env-file ${ROOT_DIR}/.env"
fi

docker run -d --name backend --network poc1-net ${ENV_FILE_ARG} \
  -e DATABASE_URL="postgres://${POSTGRES_USER:-poc1}:${POSTGRES_PASSWORD:-poc1pass}@db:5432/${POSTGRES_DB:-poc1}" \
  -e SERVICE_API_KEYS="${SERVICE_API_KEY}" \
  poc1-backend

# 3. Redis (Redis 7 Streams)
echo "==> [3/7] Starting redis..."
docker run -d --name redis --network poc1-net \
  redis:7-alpine

# 4. Gateway (Node.js WSS Media Server)
echo "==> [4/7] Starting gateway..."
docker run -d --name gateway --network poc1-net ${ENV_FILE_ARG} \
  -e GATEWAY_PORT=8081 \
  -e DJANGO_REPORT_URL=http://backend:8000/api/gateway/report/ \
  -e REDIS_URL=redis://redis:6379 \
  poc1-gateway

# 5. AI Worker (Dynamic 1-to-1 AI Pod Consumer & Motor Telemetry Streamer)
echo "==> [5/7] Starting ai-worker..."
docker run -d --name ai-worker --network poc1-net ${ENV_FILE_ARG} \
  -e REDIS_URL=redis://redis:6379 \
  -e GATEWAY_WS_URL=ws://gateway:8081/media \
  -e DJANGO_LIST_URL=http://backend:8000/api/streams/list/?status=live \
  -e DJANGO_REPORT_URL=http://backend:8000/api/gateway/report/ \
  poc1-ai-worker

# 6. Frontend (React static Nginx)
echo "==> [6/7] Starting frontend..."
docker run -d --name frontend --network poc1-net \
  poc1-frontend

# 7. Caddy Edge Proxy (Port 443 & 80)
CADDY_HTTPS_PORT="${CADDY_HTTPS_PORT:-443}"
CADDY_HTTP_PORT="${CADDY_HTTP_PORT:-80}"
echo "==> [7/7] Starting caddy (Edge Proxy on Port ${CADDY_HTTPS_PORT})..."
docker run -d --name caddy --network poc1-net \
  -p "${CADDY_HTTPS_PORT}:443" -p "${CADDY_HTTP_PORT}:80" \
  -v "${ROOT_DIR}/deploy/Caddyfile:/etc/caddy/Caddyfile:ro" \
  -v "${ROOT_DIR}/certs/app:/etc/caddy/certs:ro" \
  caddy:2.9-alpine

echo ""
echo "========================================================"
echo " SUCCESS! POC1 Streaming Stack is live on Port ${CADDY_HTTPS_PORT}!"
echo " Participant UI: https://10.241.37.224:${CADDY_HTTPS_PORT}/"
echo " Admin UI:       https://10.241.37.224:${CADDY_HTTPS_PORT}/admin"
echo " API Health:     https://10.241.37.224:${CADDY_HTTPS_PORT}/api/health/"
echo "========================================================"
