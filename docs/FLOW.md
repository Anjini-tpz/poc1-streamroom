# POC1 Streaming — Complete Flow (WebCodecs: VP8 + Opus @ 30fps + Redis Pattern 2 AI Pods)

Same topology and control/media plane split as before. Media path target is **WebCodecs VP8 + Opus @ 30fps** over WSS — still **POC1**. Magic stays `POC1`; protocol evolves via **version / msg type / codec / flags**.

Local-dev today: **Caddy HTTPS :8443 / :443** (or Vite dev proxy `:5173`) proxies `/api` → Django `:8000` and `/media` → Gateway `:8081`. Metadata in **SQLite** (local) or **Postgres 16** (Docker Compose). Media Backbone uses **Redis 7 Streams** for decoupled AI worker pod stream processing.

## What changed (media path & AI processing)

| Aspect | Previous (JPEG / Direct Admin) | Target (POC1 WebCodecs + Redis Pattern 2) | Why |
|---|---|---|---|
| Frame rate | ~10fps | 30fps | Smoother video; higher frame volume |
| Video | Motion JPEG (`canvas.toBlob`) | VP8 via `VideoEncoder` | Inter-frame compression; frames not independently decodable |
| Audio | Not implemented | Opus via `AudioEncoder` | New wire path + A/V sync |
| Frame independence | Every frame self-contained | Keyframes + deltas | Late join + drop logic must respect keyframe boundaries |
| Decode (Admin) | JPEG blob → `<img>` | Per-stream `VideoDecoder` / `AudioDecoder` | Config required before decode |
| AI Stream Ingestion | None (Human Admin view only) | **Pattern 2: Redis Streams Backbone (`ai-worker`)** | Decouples AI GPU model inference from WSS network congestion |
| AI Pod Routing | Manual / N/A | **Dynamic 1-to-1 Stream-to-Pod Spawning** | Dedicated worker thread/pod allocated per active `stream_id` |
| AI Frame Rate | N/A | **Smart Downsampling (10 FPS)** | Filters 2 in 3 deltas to prevent AI compute starvation |

Control plane (Django), session/stream/JWT, single-port `:443` target — **unchanged**.

## System topology

```mermaid
flowchart TB
  subgraph clients [Browsers]
    P[Participant /]
    A[Admin /admin]
  end

  subgraph edge [Caddy HTTPS :443 / :8443]
    V[Proxy /api, /media, /]
  end

  subgraph services [Services]
    D[Django :8000]
    DB[(SQLite / Postgres 16)]
    G[Gateway :8081 WSS /media]
    R[(Redis 7 Streams)]
    AI[AI Worker Pod Manager]
  end

  P -->|"HTTPS UI + getUserMedia"| V
  A -->|HTTPS UI| V
  V -->|/api| D
  V -->|/media WSS| G
  D --> DB
  D -.->|"JWT secret shared"| G
  G -.->|"metrics report"| D
  P -->|"publish VP8 + Opus"| G
  G -->|subscribe_all fan-out| A
  G -->|"XADD stream:frames:id"| R
  AI -->|"Polls live streams"| D
  AI -->|"1-to-1 XREAD stream:frames:id"| R
  AI -.->|"reports AI metrics"| D
```

## Roles

| Role | Route | Does | Does not |
|---|---|---|---|
| Participant | `/` | Local preview + publish encoded A/V | Watch other people |
| Admin | `/admin` | Passwordless `subscribe_all` decode grid | Publish media |
| AI Pod Worker | `ai-worker` daemon | 1-to-1 Redis Stream ingestion + 10 FPS downsampling + AI inference | Direct user interaction |

## Binary frame protocol (POC1)

Magic remains **POC1**. Header layout is the same 44-byte shape; fields are extended for WebCodecs.

```text
Offset  Size  Field
0       4     magic = 0x31504F43 ("POC1" LE)
4       1     version (= 2 for WebCodecs path)
5       1     msg type (1=video, 2=audio, 3=config)
6       8     seq (u64 LE)
14      8     timestamp ms (u64 LE)
22      1     codec (JPEG=1 legacy, VP8=2, Opus=3)
23      1     flags (bit0 = is_keyframe, video only)
24      16    stream UUID bytes
40      4     payload length
44      N     encoded chunk / config payload
```

**`config` (msg type 3)** — sent once per stream right after WSS open, before any media chunk. Carries codec string(s), video dimensions, audio sample rate.

## Participant publish & AI Pod consumption flow (Pattern 2)

```mermaid
sequenceDiagram
  participant U as Participant browser
  participant C as Caddy :443 / :8443
  participant D as Django :8000
  participant G as Gateway :8081
  participant R as Redis 7 Streams
  participant AI as AI Worker Pod Manager

  U->>U: getUserMedia cam+mic
  U->>C: POST /api/session/ role=participant
  C->>D: proxy
  D-->>U: identity, role

  U->>C: POST /api/streams/ identity
  C->>D: proxy
  D-->>U: stream + gateway_token JWT

  U->>C: WSS /media?token=JWT
  C->>G: proxy WS
  G->>G: verify JWT HS256
  G-->>U: hello participant

  U->>G: config msg type=3
  loop media @ 30fps
    U->>G: video/audio chunks VP8/Opus
    G->>R: XADD stream:frames:stream_id
    G-->>G: fan-out to Admins
  end

  loop every 2s stream discovery
    AI->>C: GET /api/streams/list/?status=live
    C->>D: proxy
    D-->>AI: live streams list
  end

  Note over AI,R: Spawns dedicated 1-to-1 worker per stream_id
  loop AI Pod processing
    AI->>R: XREAD stream:frames:stream_id
    R-->>AI: binary frame packets
    AI->>AI: Downsample to 10 FPS<br/>Simulate AI GPU Inference (~15ms)
    AI->>D: POST /api/gateway/report/ (AI metrics)
  end
```

## Pattern 2 Redis Stream Rules

1. **Capped Memory Footprint**: Gateway publishes using `XADD stream:frames:<stream_id> MAXLEN ~ 500 * ...` to keep stream buffers capped in RAM.
2. **Decoupled Isolation**: Unprocessed frames in Redis Stream buffer safely without stalling the publisher connection or human Admin view.
3. **Smart Downsampling (10 FPS)**: AI Pod workers consume frames using `XREAD`, processing Keyframes + 1 out of 3 deltas, ensuring AI compute models are not overwhelmed by 30 FPS data.
4. **Dynamic 1-to-1 Allocation**: The `ai-worker` manager auto-detects stream creation/closure and allocates dedicated worker threads per active `stream_id`.

## Control plane vs media plane vs AI processing

```mermaid
flowchart LR
  subgraph control [Control plane — Django]
    S[Session]
    ST[Stream metadata]
    JWT[Issue gateway JWT]
    R[Receive metrics report]
  end

  subgraph media [Media plane — Gateway]
    AUTH[Verify JWT]
    PUB[Accept binary publish]
    KF[Cache last keyframe]
    FAN[Fan-out to admins]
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

## Local ports & Services

| Service | Bind / Container | Purpose |
|---|---|---|
| Caddy | `0.0.0.0:8443`, `0.0.0.0:8080` (or `:443`/`:80`) | Single-entry HTTPS edge proxy |
| Frontend | `frontend:80` | Production React UI static build |
| Backend | `backend:8000` | Django REST API + Postgres 16 |
| Gateway | `gateway:8081` | Node.js WebSocket media router |
| Redis | `redis:6379` | Redis 7 Streams media backbone |
| AI Worker | `ai-worker` | Dynamic 1-to-1 AI Pod stream consumer |

Shared secret: `GATEWAY_JWT_SECRET` in `.env`.

## Implementation status

| Layer | Status |
|---|---|
| Topology + Django JWT control plane | Implemented |
| Gateway WSS fan-out + keyframe cache + GoP backpressure | Implemented |
| Publisher WebCodecs VP8+Opus @ 30fps | Implemented |
| Admin VideoDecoder/AudioDecoder | Implemented |
| **Pattern 2 Redis Streams Media Backbone (`redis:7-alpine`)** | **Implemented** |
| **Gateway `XADD` Stream publishing (`ioredis`)** | **Implemented** |
| **Dynamic 1-to-1 AI Worker Pod Manager (`ai-worker`)** | **Implemented** |
| **Smart AI Downsampling (10 FPS) & Telemetry Reporting** | **Implemented** |
