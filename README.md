# POC1 Streaming

Realtime browser→server A/V over **HTTPS/WSS :443 only**.  
Media: **WebCodecs VP8 + Opus @ ~30fps** (Chromium).  
No LiveKit, WebRTC, TURN, UDP media ports, AI, or gRPC.

## Roles

- **Participant** — local camera/mic preview + publish encoded frames to Media Gateway
- **Admin** — passwordless; views all live streams (decode grid)

## Stack

| Piece | Role |
|---|---|
| React | UI (Join + Admin) — WebCodecs encode/decode |
| Django | Sessions, stream metadata, gateway JWT |
| SQLite / Postgres | Metadata only (SQLite local; Postgres in Compose) |
| Media Gateway | WSS binary frames, keyframe cache, Admin fan-out |
| Caddy | Single public :443 (`/`, `/api`, `/media`) |

## Browser

Use **Chromium / Chrome** (needs `VideoEncoder`, `AudioEncoder`, `MediaStreamTrackProcessor`, `VideoDecoder`, `AudioDecoder`). Firefox/Safari are not supported for this POC path.

## Quick start (local, no Docker)

```bash
cd ~/Projects/poc1-streaming
cp .env.example .env
./scripts/gen-dev-certs.sh
# terminal 1
cd backend && .venv/bin/python manage.py runserver 127.0.0.1:8000
# terminal 2
cd gateway && GATEWAY_JWT_SECRET=poc1-gateway-jwt-secret-change-me \
  DJANGO_REPORT_URL=http://127.0.0.1:8000/api/gateway/report/ npm run dev
# terminal 3 (Node ≥ 20.19)
cd frontend && npm run dev
```

Open `https://localhost:5173/` (accept self-signed cert).

- Participant: `/`
- Admin (see all): `/admin`

## Quick start (Docker)

```bash
cd ~/Projects/poc1-streaming
cp .env.example .env
./scripts/gen-dev-certs.sh
docker compose up --build
```

Open `https://localhost/` (accept self-signed cert).

## Docs

- [docs/FLOW.md](docs/FLOW.md) — complete topology + sequence diagrams
- [docs/DEPLOY.md](docs/DEPLOY.md) — local / Compose / K8s deploy structure
- [docs/METRICS.md](docs/METRICS.md)
- [docs/TRANSPORT.md](docs/TRANSPORT.md)
- StreamRoom app is a **separate** project and is not modified by this POC.
# poc1-streamroom
