# Metrics to capture (POC1)

| Metric | How |
|---|---|
| Connection setup | Time from Start stream → first media chunk after `config` |
| Transport latency | Frame `ts_ms` vs admin receive time (same machine approx) |
| Loss / drops | Gateway seq gaps + GoP-aligned `droppedFrames` |
| Keyframe cadence | Time between keyframes per stream (late-join wait) |
| Throughput | Gateway `/metrics` bytes + video/audio frame counts |
| Browser CPU | Chrome performance monitor during publish @ 30fps |
| Gateway CPU/mem | `docker stats` / process metrics |
| Reconnect time | Kill WS → resume from cached keyframe (TODO client) |
| Concurrent streams | N publishers + 1 admin with per-stream decoders |
| A/V sync drift | Admin audio vs video presentation lag |

JPEG-era baselines are obsolete once WebCodecs lands — re-measure after VP8/Opus.

Gateway JSON: `GET /metrics` (via internal network or temporary expose).
