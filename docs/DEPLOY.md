# POC1 Streaming — Deployment Structure

Three deployment stages: **local processes** (Vite dev proxy), **Docker Container Stack** (production / single-node target), and **Kubernetes** (planned).

---

## 1. Environment Secrets Setup (`.env`)

Before deploying the container stack, configure your environment secrets in `.env`:

```env
DJANGO_SECRET_KEY=generate-with-python-secrets-module
DJANGO_DEBUG=0
ALLOWED_HOSTS=10.241.37.224,localhost,127.0.0.1,backend,caddy
GATEWAY_JWT_SECRET=generate-with-python-secrets-module
SERVICE_API_KEY=generate-with-python-secrets-module
ACCESS_TOKEN_LIFETIME=900
REFRESH_TOKEN_LIFETIME=86400
GATEWAY_JWT_TTL_SEC=3600
POSTGRES_DB=poc1
POSTGRES_USER=poc1
POSTGRES_PASSWORD=poc1pass
PUBLIC_APP_URL=https://10.241.37.224
REDIS_URL=redis://redis:6379
```

> [!IMPORTANT]
> Do NOT use default or wildcard (`*`) values for secret keys or `ALLOWED_HOSTS` in production deployments.

---

## 2. Docker Container Stack Deployment

The primary deployment target runs on public ports **443** (HTTPS) and **80** (HTTP redirect). Caddy terminates TLS and routes traffic by HTTP path.

```mermaid
flowchart TB
  B[Browsers]
  C[Caddy Edge TLS :443]
  F[frontend Nginx]
  D[backend Django]
  G[gateway WSS]
  P[(Postgres 16 volume: poc1-pgdata)]
  R[(Redis 7 Streams)]
  AI[ai-worker Pods]

  B --> C
  C -->|"/"| F
  C -->|"/api"| D
  C -->|"/media"| G
  D --> P
  G -.->|"Header: X-Service-Key"| D
  G -->|"XADD stream:frames:id"| R
  AI -->|"Header: X-Service-Key"| D
  AI -->|"1-to-1 XREAD"| R
  AI -.->|"Header: X-Service-Key"| D
```

### Microservices Container Matrix (`docker-compose.yml` / `scripts/start-stack.sh`)

| Container Service | Image / Build | Notes & Dependencies |
|---|---|---|
| `caddy` | `caddy:2.9-alpine` | Edge TLS reverse proxy (`443:443`, `80:80`) |
| `frontend` | `./frontend` | Nginx static build of React TypeScript UI |
| `backend` | `./backend` | Django REST Framework (`accounts` + `streams` apps) |
| `gateway` | `./gateway` | Node.js WSS media router (`SERVICE_API_KEY` auth) |
| `db` | `postgres:16-alpine` | PostgreSQL 16 database (volume `poc1-pgdata`) |
| `redis` | `redis:7-alpine` | High-throughput Redis Streams media backbone |
| `ai-worker` | `./ai-worker` | Dynamic 1-to-1 AI Pod consumer (`SERVICE_API_KEY` auth) |

### Quick Start Deployment Command

```bash
# Start full stack
sudo ./scripts/start-stack.sh

# Create initial Admin Superuser
sudo docker exec -it backend python manage.py createsuperuser
```

---

## 3. Caddy Reverse Proxy Routing (`deploy/Caddyfile`)

| Path | Upstream Container | Protocol |
|---|---|---|
| `/api/*` | `backend:8000` | HTTP/REST |
| `/media*` | `gateway:8081` | WebSocket (WSS) |
| `/` (default) | `frontend:80` | HTTP/HTML5 |

---

## 4. Kubernetes (Planned Architecture)

Same microservice topology; ingress handles TLS termination on `:443`.

```mermaid
flowchart TB
  U[Users]
  I[Ingress TLS :443]
  F[frontend Deployment]
  D[backend Deployment]
  G[gateway Deployment]
  P[(Postgres Managed DB)]
  R[(Redis Cluster)]
  AI[AI Worker Pod Consumer Pool]

  U --> I
  I -->|"/"| F
  I -->|"/api"| D
  I -->|"/media"| G
  D --> P
  G -.->|"Header: X-Service-Key"| D
  G -->|"Streams"| R
  AI -->|"1-to-1 KEDA Consumers"| R
```

### Kubernetes Scaling & AI Pod Allocation Notes:
- **KEDA (Kubernetes Event-driven Autoscaling)**: AI Worker Pods auto-scale 1-to-1 based on Redis Stream queue depth (`stream:frames:<stream_id>`).
- **Session Affinity**: Gateway Deployment uses sticky WebSocket routing per `stream_id`.
- **Zero Compute Starvation**: AI Pods implement **Smart Downsampling (10 FPS)** to ensure GPUs maintain sub-second AI inference latency.
