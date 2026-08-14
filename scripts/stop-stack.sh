#!/usr/bin/env bash
set -e

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "==> Stopping POC1 Streaming Container Stack..."
docker rm -f caddy frontend ai-worker gateway redis backend db 2>/dev/null || true

echo "========================================================"
echo " SUCCESS! All POC1 Streaming containers stopped."
echo "========================================================"
