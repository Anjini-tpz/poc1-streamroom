# POC1 Streaming — Complete Architecture & Flow Diagrams

This document contains all system architecture flowcharts, sequence diagrams, microservice component topologies, edge routing diagrams, and authentication boundaries for **POC1 Streaming**.

---

## 1. Overall System Architecture Topology

High-level architecture showing browser clients, Caddy Edge Proxy, Django Control Plane with `accounts` & `streams` apps, Gateway WSS Media Server, Redis 7 Streams Backbone, and Dynamic 1-to-1 AI Worker Pods.

```mermaid
flowchart TB
  subgraph clients [Browsers / Clients]
    L[LoginPage /login]
    P[Participant /]
    A[Admin /admin]
  end

  subgraph edge [Caddy Edge Reverse Proxy :443]
    V["Path Router: /api, /media, /"]
  end

  subgraph control [Control Plane — backend :8000]
    COOKIE["CookieJWTAuthentication"]
    SKEY["ServiceAPIKeyAuthentication"]
    CSRF["CsrfViewMiddleware"]
    ACC["accounts app (Users, Roles)"]
    STR["streams app (Sessions, Streams)"]
    DB[(PostgreSQL 16 DB volume: poc1-pgdata)]
  end

  subgraph services [Microservice Container Stack — poc1-net]
    G[Gateway WSS Server :8081]
    R[(Redis 7 Streams Backbone)]
    AI[AI Worker Pod Manager]
  end

  L -->|"POST /api/auth/login/"| V
  P -->|"HTTPS UI + Cookies + getUserMedia"| V
  A -->|"HTTPS UI + Cookies"| V
  V --> CSRF --> COOKIE --> ACC
  COOKIE --> STR
  STR --> DB
  D -.->|"Mint Gateway WSS JWT"| G
  G -.->|"Header: X-Service-Key"| V
  V --> SKEY --> STR
  P -->|"VP8 + Opus @ 30fps"| G
  G -->|subscribe_all Fan-out| A
  G -->|"XADD stream:frames:id"| R
  AI -->|"Header: X-Service-Key (Polls live streams)"| V
  AI -->|"1-to-1 XREAD stream:frames:id"| R
  AI -.->|"Header: X-Service-Key (Reports AI Telemetry)"| V
```

---

## 2. End-to-End Authentication & Media Flow (Sequence Diagram)

Sequence diagram illustrating user login, HttpOnly cookie issuance, authenticated session creation, stream initialization, WebCodecs packet publishing, Redis Stream `XADD` queuing, dynamic 1-to-1 AI Pod worker spawning with service key authentication, and smart downsampling.

```mermaid
sequenceDiagram
  participant U as Browser User
  participant C as Caddy Edge Proxy
  participant D as Django Backend
  participant G as Gateway WSS
  participant R as Redis 7 Streams
  participant AI as 1-to-1 AI Worker Pod

  Note over U,D: 1. User Authentication Flow
  U->>C: POST /api/auth/login/ (username, password)
  C->>D: Proxy Request
  D->>D: Verify Password Hash
  D-->>U: Set-Cookie: access_token (15m), refresh_token (24h)

  Note over U,D: 2. Session & Stream Creation
  U->>C: POST /api/session/ (role=participant) [Cookie: access_token]
  C->>D: Proxy Request
  D-->>U: Session Identity

  U->>C: POST /api/streams/ (identity) [Cookie: access_token]
  C->>D: Proxy Request
  D-->>U: Stream ID + Gateway WSS JWT Token

  Note over U,G: 3. Media Ingestion & Fan-out
  U->>C: WSS /media?token=JWT
  C->>G: Proxy WebSocket
  G->>G: Verify HS256 Gateway JWT
  G-->>U: Connection Ack

  loop Every 33ms (30 FPS)
    U->>G: Binary VP8/Opus Chunk (POC1 Protocol)
    G->>R: XADD stream:frames:stream_id
  end

  Note over AI,D: 4. AI Worker Ingestion (Service API Key Auth)
  AI->>C: GET /api/streams/list/?status=live [Header: X-Service-Key]
  C->>D: Proxy Request
  D-->>AI: Live Stream List

  Note over AI,R: Spawns dedicated 1-to-1 worker for stream_id
  loop AI Pod Processing Loop
    AI->>R: XREAD stream:frames:stream_id
    R-->>AI: Binary VP8/Opus Chunk
    AI->>AI: Downsample to 10 FPS<br/>Simulate AI Inference (~15ms)
    AI->>C: POST /api/gateway/report/ [Header: X-Service-Key]
    C->>D: Proxy Request
  end
```

---

## 3. Control Plane vs Media Plane vs AI Compute Flowchart

Detailed breakdown of data ownership across Django, Gateway, Redis Streams, and AI Worker Pods.

```mermaid
flowchart LR
  subgraph control [Control Plane — Django Backend]
    AUTH_COOKIE[Cookie JWT Auth]
    SESS[Session Metadata]
    ST[Stream Status Rows]
    JWT[Issue Gateway JWT]
    R[Receive Metrics Telemetry]
  end

  subgraph media [Media Plane — Node Gateway WSS]
    AUTH_WSS[Verify Gateway HS256 JWT]
    PUB[Accept Binary Frame Publish]
    KF[Cache Last Keyframe & Config]
    FAN[Fan-out to Admin Browsers]
    REDIS[XADD to Redis Streams]
  end

  subgraph ai [AI Compute Plane — ai-worker]
    DISC[Discover Live Streams with X-Service-Key]
    SPAWN[Spawn 1-to-1 Worker Pod]
    READ[XREAD stream:frames:ID]
    DOWN[Downsample to 10 FPS]
    INF[Simulate GPU Inference]
  end

  AUTH_COOKIE --> SESS
  JWT -.-> AUTH_WSS
  PUB --> KF
  PUB --> FAN
  PUB --> REDIS
  DISC -.-> ST
  SPAWN --> READ
  REDIS --> READ
  READ --> DOWN --> INF
  INF -.-> R
```

---

## 4. Caddy Edge Reverse Proxy Architecture (Port 443)

Single-entry point path routing architecture for HTTPS, WebSockets, and static frontend delivery.

```text
                             Public Internet Browsers
                                        │
                                        │ HTTPS / WSS on Port 443
                                        ▼
                           ┌─────────────────────────┐
                           │ Caddy Edge Proxy (:443) │  ◄── Single Front Door
                           └────────────┬────────────┘
                                        │
             ┌──────────────────────────┼──────────────────────────┐
             │ /api/*                   │ /media*                  │ / (default)
             ▼                          ▼                          ▼
  ┌─────────────────────┐    ┌─────────────────────┐    ┌─────────────────────┐
  │  backend (Django)   │    │  gateway (Node WSS) │    │  frontend (Nginx)   │
  └─────────────────────┘    └─────────────────────┘    └─────────────────────┘
```

---

## 5. Plane Responsibilities Summary Matrix

| Plane | Container / Service | Primary Responsibility | Authentication & Data Handled |
|---|---|---|---|
| **Security & Auth Plane** | `backend` (`accounts`) | User authentication, RBAC, cookie JWT, service key verification | HttpOnly JWT cookies, user passwords, roles |
| **Control Plane** | `backend` (`streams`) | Sessions, stream records, Gateway JWT token minting | JSON REST metadata |
| **Media Plane Router** | `gateway` (Node.js) | WSS token verification, frame fan-out | Binary VP8/Opus packets |
| **Media Plane Backbone** | `redis` (Redis 7) | Buffer queueing (`stream:frames:<id>`) | Capped stream memory buffers |
| **AI Compute Plane** | `ai-worker` | 1-to-1 Pod spawning, 10 FPS downsampling | `X-Service-Key` authenticated REST + Redis Streams |
| **Database Plane** | `db` (Postgres 16) | Durable metadata & user account storage | SQL tables (volume `poc1-pgdata`) |
| **Edge Ingress** | `caddy` | TLS termination & single-port path routing | HTTPS / WSS traffic on `:443` |
