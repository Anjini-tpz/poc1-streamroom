# POC1 plan summary

See also Cursor plan `poc1_streaming.plan.md` and [FLOW.md](FLOW.md).

- Separate from StreamRoom
- WSS + binary **POC1** frames on `:443` `/media` (magic stays POC1; version/codecs evolve)
- Media target: **WebCodecs VP8 + Opus @ 30fps** (JPEG was an interim spike)
- Django control plane + metadata (SQLite now; Postgres later)
- Passwordless Admin views all; participants local preview + publish
- Docker Compose first; **full Kubernetes** later (not K3s)
