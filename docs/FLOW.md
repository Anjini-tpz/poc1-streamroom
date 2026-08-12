# POC1 Streaming — Complete Flow (WebCodecs: VP8 + Opus, 30fps)

Same topology and control/media plane split as before. Media path target is **WebCodecs VP8 + Opus @ 30fps** over WSS — still **POC1** (not a separate POC). Magic stays `POC1`; protocol evolves via **version / msg type / codec / flags**.

Local-dev today: **Vite HTTPS :5173** proxies `/api` → Django `:8000` and `/media` → Gateway `:8081`. Metadata in **SQLite** (Postgres later). No LiveKit / WebRTC / UDP. Orchestration target later: **full Kubernetes** (not K3s).

## What changed (media path)

| Aspect | Previous (JPEG spike) | Target (POC1 WebCodecs) | Why |
|---|---|---|---|
| Frame rate | ~10fps | 30fps | Smoother video; higher frame volume |
| Video | Motion JPEG (`canvas.toBlob`) | VP8 via `VideoEncoder` | Inter-frame compression; frames not independently decodable |
| Audio | Not implemented | Opus via `AudioEncoder` | New wire path + A/V sync |
| Frame independence | Every frame self-contained | Keyframes + deltas | Late join + drop logic must respect keyframe boundaries |
| Decode (Admin) | JPEG blob → `<img>` | Per-stream `VideoDecoder` / `AudioDecoder` | Config required before decode |

Control plane (Django), session/stream/JWT, single-port `:443` target, Admin-as-debug-view — **unchanged**.

## System topology

```mermaid
flowchart TB
  subgraph clients [Browsers]
    P[Participant /]
    A[Admin /admin]
  end

  subgraph edge [Vite HTTPS :5173 → later Caddy :443]
    V[Proxy /api and /media]
  end

  subgraph services [Services]
    D[Django :8000]
    DB[(SQLite → Postgres)]
    G[Gateway :8081 WSS /media]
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
```

## Roles

| Role | Route | Does | Does not |
|---|---|---|---|
| Participant | `/` | Local preview + publish encoded A/V | Watch other people |
| Admin | `/admin` | Passwordless `subscribe_all` decode grid | Publish media |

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

**`config` (msg type 3)** — sent once per stream right after WSS open, before any media chunk. Carries codec string(s), video dimensions, audio sample rate so Admin can configure `VideoDecoder` / `AudioDecoder`. Required by WebCodecs before decode.

## Participant publish flow

```mermaid
sequenceDiagram
  participant U as Participant browser
  participant V as Vite :5173
  participant D as Django :8000
  participant DB as SQLite
  participant G as Gateway :8081

  U->>U: getUserMedia cam+mic<br/>(fallback: mic + placeholder video)
  U->>V: POST /api/session/ role=participant
  V->>D: proxy
  D->>DB: upsert Session
  D-->>U: identity, role

  U->>V: POST /api/streams/ identity
  V->>D: proxy
  D->>DB: create Stream status=live
  D-->>U: stream + gateway_token JWT

  U->>V: WSS /media?token=JWT
  V->>G: proxy WS
  G->>G: verify JWT HS256
  G-->>U: hello participant

  U->>G: config msg type=3
  Note over U: VideoEncoder VP8 + AudioEncoder Opus<br/>MediaStreamTrackProcessor · 30fps · key ~2s

  loop media
    U->>G: video chunks VP8 key/delta
    U->>G: audio chunks Opus
    G->>G: cache last keyframe · seq/bytes
    G-->>G: fan-out to Admin sockets<br/>(GoP-aware backpressure)
  end

  Note over G,D: sparse metrics
  G->>D: POST /api/gateway/report/

  U->>V: POST /api/streams/{id}/stop/
  V->>D: proxy
  D->>DB: status=stopped
  U->>G: WS close
  G-->>G: stream_ended to admins
```

### Steps (participant)

1. **Enable devices** — camera+mic; if no camera, mic-only + synthetic placeholder video (still feeds encoder for POC).
2. **`POST /api/session/`** — Session (`role=participant`, `identity`).
3. **`POST /api/streams/`** — Stream (`live`) + gateway JWT.
4. **`WSS /media?token=…`** — JWT verified with `GATEWAY_JWT_SECRET`.
5. **Send `config` once** — then encode with `VideoEncoder` (VP8) + `AudioEncoder` (Opus); tag video keyframes (`flags` bit0); target 30fps, keyframe interval ~2s.
6. **Stop** — `POST /api/streams/{id}/stop/` + close WebSocket.

## Admin view-all flow

```mermaid
sequenceDiagram
  participant A as Admin browser
  participant V as Vite :5173
  participant D as Django :8000
  participant G as Gateway :8081

  A->>V: POST /api/session/ role=admin
  V->>D: proxy
  D-->>A: admin Session

  A->>V: POST /api/admin/subscribe-token/
  V->>D: proxy
  D-->>A: gateway_token (no stream_id)

  A->>V: WSS /media?token=JWT
  V->>G: proxy WS
  G->>G: add to admins set
  G-->>A: hello + cached keyframe(s) if any

  A->>G: JSON subscribe_all
  G-->>A: subscribed + live ids

  loop per stream media
    G-->>A: config then VP8/Opus chunks
    A->>A: per-stream VideoDecoder + AudioDecoder<br/>init from config · sync on ts_ms<br/>wait for keyframe before deltas
  end

  loop every 5s
    A->>V: GET /api/streams/list/?status=live
    V->>D: proxy
    D-->>A: names / status metadata
  end
```

### Steps (admin)

1. **Connect as Admin** — passwordless POC role.
2. **`POST /api/session/`** — `role=admin`.
3. **`POST /api/admin/subscribe-token/`** — JWT without `stream_id`.
4. **WSS `/media`** — join admin set; gateway may push **cached last keyframe** for late join.
5. **`subscribe_all`** — one `VideoDecoder` + one `AudioDecoder` **per stream**; init from that stream’s `config`; A/V sync via protocol `ts_ms`; do not decode deltas before first keyframe (black/frozen OK for POC).
6. **Poll** `GET /api/streams/list/?status=live` for metadata.

## Gateway media rules (WebCodecs)

1. **Cache last keyframe** per live stream — on new Admin / mid-session `subscribe_all`, forward cached keyframe before live deltas.
2. **Keyframe-aware backpressure** — if a slow Admin cannot keep up, drop at **GoP** granularity (everything up to next keyframe), never a lone delta.
3. **Track keyframe cadence** per stream — observability for late-join wait time.

## Control plane vs media plane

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
    BUF[seq / bytes / cadence]
  end

  JWT -.-> AUTH
  PUB --> KF
  PUB --> FAN
  PUB --> BUF
  BUF -.-> R
```

| Plane | Owns | Does not own |
|---|---|---|
| **Django** | Sessions, stream rows, JWT minting, sparse metrics | Frame bytes |
| **Gateway** | WSS, keyframe cache, GoP-aware drop, fan-out | Durable media storage |

### Django API map (unchanged)

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health/` | Liveness |
| POST | `/api/session/` | Create/update identity + role |
| POST | `/api/streams/` | Create live stream + publisher JWT |
| POST | `/api/streams/{id}/stop/` | Mark stopped |
| GET | `/api/streams/list/?status=live` | Admin list |
| POST | `/api/admin/subscribe-token/` | Admin subscribe JWT |
| POST | `/api/gateway/report/` | Gateway metrics push |

## Happy path (one publisher + one admin)

```text
Participant                         Django                         Gateway                         Admin
    |                                  |                               |                              |
    |-- getUserMedia (cam|mic) ------->|                               |                              |
    |-- POST /session (participant) -->|                               |                              |
    |-- POST /streams ---------------->|                               |                              |
    |<-------- stream + JWT -----------|                               |                              |
    |-- WSS /media?token --------------|------------------------------>|                              |
    |-- config (type=3) ---------------|------------------------------>|                              |
    |                                  |                               |<-- WSS admin + subscribe_all -|
    |                                  |                               |-- cached keyframe (if any) -->|
    |-- VP8 + Opus chunks @30fps ------|------------------------------>|-- fan-out ------------------>|
    |                                  |<-- report metrics (sparse) ---|                              |
    |-- POST /streams/{id}/stop ------>|                               |                              |
    |-- WS close ----------------------|------------------------------>|-- stream_ended ------------->|
```

## Performance note

JPEG-era throughput/jitter numbers are **not** representative of VP8/Opus @ 30fps. Re-run measurement after WebCodecs lands (expect better bandwidth efficiency despite higher fps).

## Infra decision (record)

**Orchestration: full Kubernetes, not K3s** — networking/ops preference for standard K8s (CNI/NetworkPolicy maturity, existing tooling). Tradeoff: more control-plane overhead on owned hardware. Agones is orthogonal (works on CNCF-conformant distros including K3s).

## Local ports (current)

| Service | Bind | Notes |
|---|---|---|
| Frontend | `https://localhost:5173` | Proxies `/api`, `/media` |
| Django | `127.0.0.1:8000` | SQLite `backend/db.sqlite3` |
| Gateway | `0.0.0.0:8081` | Path `/media` |

Shared secret: `GATEWAY_JWT_SECRET` in `.env`.

## Implementation status

| Layer | Status |
|---|---|
| Topology + Django JWT control plane | Implemented |
| Gateway WSS fan-out + config/keyframe cache + GoP backpressure | Implemented |
| Publisher WebCodecs VP8+Opus @ 30fps | Implemented (Chromium + `MediaStreamTrackProcessor`) |
| Admin VideoDecoder/AudioDecoder + sync | Implemented (POC-quality audio pacing) |
