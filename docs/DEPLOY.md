# POC1 Streaming — Deployment Structure

Three deployment stages: **local processes** (Vite dev proxy), **Docker Compose / Container Stack** (in repo), and **full Kubernetes** (planned).

## A — Local Development

Vite is the edge proxy. SQLite for metadata.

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

## B — Docker Container Stack (Active Environment)

Public ports **443 / 80** (or host mapped **8443 / 8080**). Caddy terminates TLS and routes by HTTP path.

```mermaid
flowchart TB
  B[Browsers]
  C[Caddy Edge TLS :443 / :8443]
  F[frontend Nginx]
  D[backend Django]
  G[gateway WSS]
  P[(Postgres 16)]
  R[(Redis 7 Streams)]
  AI[ai-worker Pods]

  B --> C
  C -->|"/"| F
  C -->|"/api"| D
  C -->|"/media"| G
  D --> P
  G -.->|"metrics report"| D
  G -->|"XADD stream:frames:id"| R
  AI -->|"Polls live streams"| D
  AI -->|"1-to-1 XREAD"| R
  AI -.->|"reports AI metrics"| D
```

### Microservices Container Matrix (`docker-compose.yml`)

| Container Service | Image / Build | Notes & Dependencies |
|---|---|---|
| `caddy` | `caddy:2.9-alpine` | Edge TLS reverse proxy (`8443:443`, `8080:80`) |
| `frontend` | `./frontend` | Nginx static build of React TypeScript UI |
| `backend` | `./backend` | Django REST Framework (`DATABASE_URL` → Postgres) |
| `gateway` | `./gateway` | Node.js WSS media router (`REDIS_URL` → Redis) |
| `db` | `postgres:16-alpine` | Metadata volume `pgdata` |
| `redis` | `redis:7-alpine` | High-throughput Redis Streams media backbone |
| `ai-worker` | `./ai-worker` | Dynamic 1-to-1 AI Pod stream consumer daemon |

### Caddy Routes ([`deploy/Caddyfile`](file:///home/vedya_test/vedya_release/poc1-streamroom/deploy/Caddyfile))

| Path | Upstream Container | Protocol |
|---|---|---|
| `/api/*` | `backend:8000` | HTTP/REST |
| `/media*` | `gateway:8081` | WebSocket (WSS) |
| `/` (default) | `frontend:80` | HTTP/HTML5 |

```bash
# Start deployment stack
./scripts/gen-dev-certs.sh
cp -n .env.example .env
docker compose up --build -d
```

## C — Kubernetes (Planned Architecture)

Same logical microservice units as Docker Compose; edge ingress handles TLS termination on `:443`.

```mermaid
flowchart TB
  U[Users]
  I[Ingress TLS :443]
  F[frontend Deployment]
  D[backend Deployment]
  G[gateway Deployment]
  P[(Postgres SVC or Managed)]
  R[(Redis Cluster)]
  AI[AI Worker Pod Consumer Pool]

  U --> I
  I -->|"/"| F
  I -->|"/api"| D
  I -->|"/media"| G
  D --> P
  G -.->|"metrics"| D
  G -->|"Streams"| R
  AI -->|"1-to-1 KEDA Consumers"| R
```

### Kubernetes Scaling & AI Pod Allocation Notes:
- **KEDA (Kubernetes Event-driven Autoscaling)**: AI Worker Pods auto-scale 1-to-1 based on Redis Stream queue depth (`stream:frames:<stream_id>`).
- **Session Affinity**: Gateway Deployment uses sticky WebSocket routing per `stream_id`.
- **Zero Compute Starvation**: AI Pods implement **Smart Downsampling (10 FPS)** to ensure GPUs maintain sub-second AI inference latency.

## Repo Layout & Deploy Units

```text
poc1-streaming/
  frontend/     → Nginx UI image
  backend/      → Django REST API image
  gateway/      → Node WSS Media image
  ai-worker/    → Dynamic 1-to-1 AI Worker Pod daemon image
  deploy/       → Caddyfile configuration
  certs/app/    → SAN TLS certificates for local / LAN / Compose
  docker-compose.yml
  docs/FLOW.md  → Data-plane sequence diagrams & topology
  docs/DEPLOY.md → Deployment structure (this file)
```
