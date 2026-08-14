# POC1 Streaming — Complete Flow (Authentication, WebCodecs, Redis Media Backbone)

Topology and control/media plane split with integrated **Cookie JWT Authentication**, **Role-Based Access Control**, **Admin User Management**, and **WebCodecs VP8 + Opus @ 30fps**.

Local & Production entry point: **Caddy HTTPS :443** proxies `/api` → Django `:8000`, `/media` → Gateway `:8081`, and `/` → Nginx frontend `:80`. Metadata stored persistently in **Postgres 16** (`poc1-pgdata` volume). Media Backbone uses **Redis 7 Streams** for decoupled AI worker pod stream processing.

---

## 1. Authentication & Media Path Summary

| Aspect | Implementation | Details |
|---|---|---|
| **User Login** | `POST /api/auth/login/` | Username + password → HttpOnly `access_token` (15m) + `refresh_token` (24h) |
| **User Roles** | Django Groups (`admin`, `participant`) | Enforced by DRF permission classes (`IsAdmin`, `IsParticipant`) |
| **User Creation** | `POST /api/auth/register/` | Admin-only flow from User Management UI |
| **Password Management** | `POST /api/auth/change-password/` & `PATCH /api/auth/users/<id>/` | Self-service password change + Admin password reset |
| **Service Auth** | `X-Service-Key` header | Internal authentication for `gateway` & `ai-worker` |
| **Frame Rate** | 30 FPS | WebCodecs `VideoEncoder` VP8 + `AudioEncoder` Opus |
| **Frame Stream Queue** | Redis Streams | `XADD stream:frames:<stream_id>` (capped at 500 entries) |
| **AI Stream Processing** | Dynamic 1-to-1 Worker Pods | `ai-worker` daemon reads from Redis Stream with 10 FPS smart downsampling |

---

## 2. System Sequence Diagram

```mermaid
sequenceDiagram
  participant U as Browser Client
  participant C as Caddy Edge :443
  participant D as Django Backend
  participant G as Gateway :8081
  participant R as Redis 7 Streams
  participant AI as AI Worker Pod Manager

  Note over U,D: Phase 1: User Sign In
  U->>C: POST /api/auth/login/ (username, password)
  C->>D: Proxy Request
  D->>D: Verify Password Hash
  D-->>U: Set-Cookie: access_token, refresh_token

  Note over U,D: Phase 2: Session & Stream Initialization
  U->>C: POST /api/session/ (role=participant) [Cookie: access_token]
  C->>D: Proxy Request
  D-->>U: Session Identity

  U->>C: POST /api/streams/ (identity) [Cookie: access_token]
  C->>D: Proxy Request
  D-->>U: Stream ID + Gateway WSS JWT

  Note over U,G: Phase 3: Media Publishing & Streaming
  U->>C: WSS /media?token=JWT
  C->>G: Proxy WebSocket
  G->>G: Verify HS256 Gateway JWT
  G-->>U: Connection Ack

  U->>G: Config Frame (msg type=3)
  loop Media @ 30 FPS
    U->>G: Binary VP8/Opus Frames
    G->>R: XADD stream:frames:stream_id
    G-->>G: Fan-out to Admin Viewers
  end

  Note over AI,D: Phase 4: AI Stream Discovery & Downsampled Processing
  loop Every 2s Stream Discovery
    AI->>C: GET /api/streams/list/?status=live [Header: X-Service-Key]
    C->>D: Proxy Request
    D-->>AI: Live Streams List
  end

  Note over AI,R: Spawns dedicated 1-to-1 worker per stream_id
  loop AI Pod Processing Loop
    AI->>R: XREAD stream:frames:stream_id
    R-->>AI: Binary Frame Packets
    AI->>AI: Downsample to 10 FPS<br/>Simulate AI Inference (~15ms)
    AI->>C: POST /api/gateway/report/ [Header: X-Service-Key]
    C->>D: Proxy Request
  end
```

---

## 3. User & Admin Roles

| Role | Frontend Route | Authentication | Capabilities |
|---|---|---|---|
| **Participant** | `/` | HttpOnly Cookie JWT | Local preview, device selection, stream publish, change own password |
| **Admin** | `/admin` | HttpOnly Cookie JWT (`admin` group) | Multi-stream decode grid, user registration, user role management, password resets |
| **AI Pod Worker** | `ai-worker` daemon | `X-Service-Key` Header | Discover live streams, read Redis stream buffers, perform 10 FPS AI downsampling, report telemetry |

---

## 4. Local Ports & Service Architecture

| Service | Bind / Container | Purpose |
|---|---|---|
| **Caddy** | `0.0.0.0:443`, `0.0.0.0:80` | Single-entry HTTPS edge proxy & TLS termination |
| **Frontend** | `frontend:80` | Production React UI static build (Nginx) |
| **Backend** | `backend:8000` | Django REST API (`accounts` + `streams` apps) |
| **Gateway** | `gateway:8081` | Node.js WebSocket media router |
| **Redis** | `redis:6379` | Redis 7 Streams media backbone |
| **AI Worker** | `ai-worker` | Dynamic 1-to-1 AI Pod stream consumer |
| **Postgres** | `db:5432` | PostgreSQL 16 database (persistent volume `poc1-pgdata`) |
