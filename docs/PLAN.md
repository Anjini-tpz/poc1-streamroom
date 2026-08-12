# POC1 Plan Summary

See also [FLOW.md](FLOW.md) and [DEPLOY.md](DEPLOY.md).

- **Media Protocol**: WSS + binary **POC1** frames on `:443` `/media` (VP8 + Opus @ 30fps over WebCodecs).
- **Control Plane**: Django REST API + Postgres 16 (JWT token minting, stream metadata).
- **Media Plane Backbone**: **Pattern 2 Redis 7 Streams (`redis`)** for high-throughput stream packet queuing.
- **AI Processing Plane**: **Dynamic 1-to-1 AI Worker Pods (`ai-worker`)** with **Smart 10 FPS Downsampling** and AI metrics telemetry.
- **Edge Routing**: Caddy single-entry HTTPS/WSS proxy with SSL certificate termination.
- **Orchestration Target**: Docker Compose stack currently running; **full Kubernetes** target for production KEDA autoscaling.
