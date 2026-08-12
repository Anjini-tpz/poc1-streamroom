# Transport selection log (POC1)

## Primary (chosen)

**WebSocket Secure (WSS)** over the same HTTPS `:443` endpoint (`/media`).

- Binary POC1 frames: seq / timestamp / stream_id / codec / keyframe flag
- Media codecs (target): **VP8 + Opus** via WebCodecs @ ~30fps
- Works through standard reverse proxies (Caddy / Vite proxy in local)
- Matches “single external TCP 443” constraint

## Alternative (not implemented yet)

**WebTransport** — later spike only; compare setup time, head-of-line blocking, and proxy support. Record winner here after the spike.

## Decision (fill after spike)

- Winner:
- Reasons:
- Date:
