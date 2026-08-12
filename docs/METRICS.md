# Metrics to Capture (POC1 Streaming)

| Metric | How | Target |
|---|---|---|
| Connection setup | Time from Start stream → first media chunk after `config` | < 100ms |
| Transport latency | Frame `ts_ms` vs admin / AI receive time | < 20ms |
| Loss / drops | Gateway seq gaps + GoP-aligned `droppedFrames` | 0% under normal load |
| Keyframe cadence | Time between keyframes per stream | ~2s (60 frames @ 30fps) |
| Throughput | Gateway `/metrics` bytes + video/audio frame counts | ~1.5 Mbps per stream |
| Redis Queue Depth | Length of `stream:frames:<stream_id>` in Redis | < 500 frames |
| **AI Processing FPS** | Telemetry reported by `ai-worker` daemon | ~10 FPS (Smart Downsampled) |
| **AI Inference Latency** | Time per frame GPU inference execution | ~15ms |
| Browser CPU | Chrome performance monitor during publish @ 30fps | Light (GPU offloaded) |
| Gateway CPU/mem | `docker stats` / process metrics | Minimal (No transcoding) |

### Monitoring Endpoints:
- **Gateway Metrics**: `GET http://gateway:8081/metrics`
- **Django Stream Telemetry (including AI metrics)**: `GET /api/streams/list/?status=live`
