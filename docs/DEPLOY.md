# POC1 Streaming — Deployment Structure

Three stages: **local processes** (current), **Docker Compose + Caddy :443** (in repo), **full Kubernetes** (planned — not K3s).

## A — Local (current)

No Docker. Vite is the edge proxy. SQLite for metadata.

```mermaid
flowchart TB
  B[Browser Chrome]
  V[Vite HTTPS :5173]
  D[Django :8000]
  G[Gateway :8081]
  S[(SQLite)]

  B -->|"/ · /api · /media"| V
  V -->|/api| D
  V -->|/media WSS| G
  D --> S
```

| Process | Command / bind | Role |
|---|---|---|
| Frontend | `cd frontend && npm run dev` → `https://localhost:5173` | UI + proxy `/api`, `/media` |
| Backend | `cd backend && .venv/bin/python manage.py runserver 127.0.0.1:8000` | Sessions, streams, JWT |
| Gateway | `cd gateway && npm run dev` → `:8081` | WSS media fan-out |
| DB | `backend/db.sqlite3` | Metadata only |

Shared secret: `GATEWAY_JWT_SECRET` in `.env`. Certs: `./scripts/gen-dev-certs.sh` → `certs/app/`.

## B — Docker Compose (repo target)

Public ports **443 / 80 only**. Caddy terminates TLS and routes by path.

```mermaid
flowchart TB
  B[Browsers]
  C[Caddy :443]
  F[frontend nginx]
  D[backend Django]
  G[gateway WSS]
  P[(Postgres 16)]

  B --> C
  C -->|"/"| F
  C -->|"/api"| D
  C -->|"/media"| G
  D --> P
  G -.->|"metrics report"| D
```

### Compose services (`docker-compose.yml`)

| Service | Image / build | Notes |
|---|---|---|
| `caddy` | `caddy:2.9-alpine` | Publishes `443:443`, `80:80` |
| `frontend` | `./frontend` | Static nginx |
| `backend` | `./backend` | Django; `DATABASE_URL` → Postgres |
| `gateway` | `./gateway` | WSS `:8081` internal |
| `db` | `postgres:16-alpine` | Volume `pgdata` |

### Caddy routes (`deploy/Caddyfile`)

| Path | Upstream |
|---|---|
| `/api/*` | `backend:8000` |
| `/media*` | `gateway:8081` (WebSocket) |
| `/` (default) | `frontend:80` |

```bash
./scripts/gen-dev-certs.sh
docker compose up --build
# open https://localhost/
```

## C — Kubernetes (planned)

Same logical units as Compose; edge is **Ingress** (TLS on :443). Orchestration target: **full Kubernetes**, not K3s.

```mermaid
flowchart TB
  U[Users]
  I[Ingress TLS :443]
  F[frontend Deployment]
  D[backend Deployment]
  G[gateway Deployment]
  P[(Postgres SVC or managed)]

  U --> I
  I -->|"/"| F
  I -->|"/api"| D
  I -->|"/media"| G
  D --> P
  G -.->|"metrics"| D
```

Notes for later:

- Gateway may need session affinity / sticky WSS when scaled horizontally
- NetworkPolicy / CNI choice drives full K8s vs lighter distros
- Agones is orthogonal (not required for this POC media path)

## Repo layout ↔ deploy units

```text
poc1-streaming/
  frontend/     → UI image (Compose) / Vite (local)
  backend/      → Django image
  gateway/      → Node WSS image
  deploy/       → Caddyfile
  certs/app/    → TLS material for local / Compose
  docker-compose.yml
  docs/FLOW.md  → runtime data-plane flow
  docs/DEPLOY.md → this file
```

## Control vs media (unchanged across stages)

| Plane | Components | Owns |
|---|---|---|
| Control | Django + DB | Sessions, stream rows, JWT minting, sparse metrics |
| Media | Gateway | Encoded VP8/Opus over WSS, keyframe cache, Admin fan-out |
| Edge | Vite or Caddy/Ingress | Single public HTTPS entry; path routing |
