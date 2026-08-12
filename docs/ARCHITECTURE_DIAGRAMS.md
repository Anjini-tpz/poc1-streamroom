# POC1 Streaming — Complete Architecture & Flow Diagrams

This document contains all system architecture flowcharts, sequence diagrams, microservice component topologies, and edge routing diagrams for **POC1 Streaming**.

---

## 1. Overall System Architecture Topology

High-level architecture showing browser clients, Caddy Edge Proxy, Django Control Plane, Gateway WSS Media Server, Redis 7 Streams Backbone, and Dynamic 1-to-1 AI Worker Pods.

```mermaid
flowchart TB
  subgraph clients [Browsers / Clients]
    P[Participant /]
    A[Admin /admin]
  end

  subgraph edge [Caddy Edge Reverse Proxy :443 / :8443]
    V[Path Router: /api, /media, /]
  end

  subgraph services [Microservice Container Stack — poc1-net]
    D[Django REST Backend :8000]
    DB[(PostgreSQL 16 DB)]
    G[Gateway WSS Server :8081]
    R[(Redis 7 Streams Backbone)]
    AI[AI Worker Pod Manager]
  end

  P -->|"HTTPS UI + getUserMedia"| V
  A -->|HTTPS UI| V
  V -->|/api REST| D
  V -->|/media WSS| G
  D --> DB
  D -.->|"Mint JWT (HS256)"| G
  G -.->|"Metrics Report"| D
  P -->|"VP8 + Opus @ 30fps"| G
  G -->|subscribe_all Fan-out| A
  G -->|"XADD stream:frames:id"| R
  AI -->|"Polls live streams"| D
  AI -->|"1-to-1 XREAD stream:frames:id"| R
  AI -.->|"Reports AI Telemetry"| D
```

---

## 2. End-to-End Media & AI Data Flow (Sequence Diagram)

Sequence diagram illustrating user session creation, stream initialization, WebCodecs packet publishing, Redis Stream `XADD` queuing, dynamic 1-to-1 AI Pod worker spawning, 10 FPS smart downsampling, and Django metrics reporting.

```mermaid
sequenceDiagram
  participant P as Participant Browser
  participant C as Caddy Edge Proxy
  participant D as Django Backend
  participant G as Gateway WSS
  participant R as Redis 7 Streams
  participant AI as 1-to-1 AI Worker Pod

  P->>C: POST /api/session/ (role=participant)
  C->>D: Proxy Request
  D-->>P: Session Identity

  P->>C: POST /api/streams/ (identity)
  C->>D: Proxy Request
  D-->>P: Stream ID + Gateway JWT Token

  P->>C: WSS /media?token=JWT
  C->>G: Proxy WebSocket
  G->>G: Verify HS256 JWT
  G-->>P: Connection Ack

  loop Every 33ms (30 FPS)
    P->>G: Binary VP8/Opus Chunk (POC1 Protocol)
    G->>R: XADD stream:frames:stream_id
  end

  Note over AI,D: Auto-discovers new stream_id
  AI->>D: GET /api/streams/list/?status=live
  D-->>AI: Live Stream List

  Note over AI,R: Spawns dedicated 1-to-1 worker for stream_id
  loop AI Pod Processing Loop
    AI->>R: XREAD stream:frames:stream_id
    R-->>AI: Binary VP8/Opus Chunk
    AI->>AI: Downsample to 10 FPS<br/>Simulate AI Inference (~15ms)
    AI->>D: POST /api/gateway/report/ (AI Telemetry)
  end
```

---

## 3. Control Plane vs Media Plane vs AI Compute Flowchart

Detailed breakdown of data ownership across Django, Gateway, Redis Streams, and AI Worker Pods.

```mermaid
flowchart LR
  subgraph control [Control Plane — Django Backend]
    S[Session Metadata]
    ST[Stream Status Rows]
    JWT[Issue Gateway JWT]
    R[Receive Metrics Telemetry]
  end

  subgraph media [Media Plane — Node Gateway WSS]
    AUTH[Verify HS256 JWT]
    PUB[Accept Binary Frame Publish]
    KF[Cache Last Keyframe & Config]
    FAN[Fan-out to Admin Browsers]
    REDIS[XADD to Redis Streams]
  end

  subgraph ai [AI Compute Plane — ai-worker]
    DISC[Discover Live Streams]
    SPAWN[Spawn 1-to-1 Worker Pod]
    READ[XREAD stream:frames:ID]
    DOWN[Downsample to 10 FPS]
    INF[Simulate GPU Inference]
  end

  JWT -.-> AUTH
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
                                       │ HTTPS / WSS on Port 443 (or :8443)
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

## 5. Dynamic 1-to-1 Stream $\rightarrow$ AI Pod Routing

Dynamic stream-to-worker allocation pattern ensuring isolated processing per active stream.

```text
  Participant 1 (Browser) ──► Gateway ──► Redis Stream 1 ──► [AI Pod 1: Worker Stream 1]
  Participant 2 (Browser) ──► Gateway ──► Redis Stream 2 ──► [AI Pod 2: Worker Stream 2]
  Participant N (Browser) ──► Gateway ──► Redis Stream N ──► [AI Pod N: Worker Stream N]
```

---

## 6. Plane Responsibilities Summary Matrix

| Plane | Container / Service | Primary Responsibility | Data Handled |
|---|---|---|---|
| **Control Plane** | `backend` (Django) | Sessions, stream records, JWT token minting | JSON REST metadata |
| **Media Plane Router** | `gateway` (Node.js) | WSS token verification, frame fan-out | Binary VP8/Opus packets |
| **Media Plane Backbone** | `redis` (Redis 7) | Buffer queueing (`stream:frames:<id>`) | Capped stream memory buffers |
| **AI Compute Plane** | `ai-worker` | 1-to-1 Pod spawning, 10 FPS downsampling | AI GPU model inference & telemetry |
| **Database Plane** | `db` (Postgres 16) | Durable metadata storage | SQL tables |
| **Edge Ingress** | `caddy` | TLS termination & single-port path routing | HTTPS / WSS traffic on `:443` |
