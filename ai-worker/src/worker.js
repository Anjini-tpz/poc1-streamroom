import Redis from "ioredis";
import WebSocket from "ws";

const REDIS_URL = process.env.REDIS_URL || "redis://redis:6379";
const DJANGO_LIST_URL = process.env.DJANGO_LIST_URL || "http://backend:8000/api/streams/list/?status=live";
const DJANGO_REPORT_URL = process.env.DJANGO_REPORT_URL || "http://backend:8000/api/gateway/report/";
const GATEWAY_WS_URL = process.env.GATEWAY_WS_URL || "ws://gateway:8081/media";
const SERVICE_API_KEY = process.env.SERVICE_API_KEY || "";

const redis = new Redis(REDIS_URL, { maxRetriesPerRequest: null });
const activeWorkers = new Map();

console.log(`[ai-worker] Starting Pattern 2 Redis Stream AI Manager (Redis: ${REDIS_URL})`);

async function fetchLiveStreams() {
  try {
    const headers = {};
    if (SERVICE_API_KEY) headers["X-Service-Key"] = SERVICE_API_KEY;
    const res = await fetch(DJANGO_LIST_URL, { headers });
    if (!res.ok) return [];
    return await res.json();
  } catch (err) {
    return [];
  }
}

async function reportAIMetrics(streamId, metrics) {
  try {
    const headers = { "Content-Type": "application/json" };
    if (SERVICE_API_KEY) headers["X-Service-Key"] = SERVICE_API_KEY;
    await fetch(DJANGO_REPORT_URL, {
      method: "POST",
      headers,
      body: JSON.stringify({ stream_id: streamId, metrics: { ai_pod: metrics } }),
    });
  } catch {
    /* ignore control plane blips */
  }
}

/** 1-to-1 Dedicated AI Worker loop reading from Redis Stream stream:frames:<streamId> */
async function startAIWorkerForStream(streamId, displayName) {
  console.log(`[ai-worker] Spawning dedicated 1-to-1 AI Pod worker for stream ${streamId} (${displayName})`);
  const workerState = { running: true, processed: 0, downsampledFps: 10, faces: 0 };
  activeWorkers.set(streamId, workerState);

  // Connect AI Pod WSS telemetry stream to Gateway
  let ws = null;
  try {
    ws = new WebSocket(`${GATEWAY_WS_URL}?token=service_ai_pod`);
  } catch {
    /* ignore */
  }

  let t_ms = 0;
  const telemetryTimer = setInterval(() => {
    if (!workerState.running) {
      clearInterval(telemetryTimer);
      if (ws && ws.readyState === 1) ws.close();
      return;
    }
    t_ms += 40;
    const speed = 1800 + Math.sin(t_ms / 350) * 950 + Math.sin(t_ms / 50) * 40;
    const theta = (t_ms * 0.72) % 360;
    const iu = Math.sin(t_ms / 90) * 18;
    const iv = Math.sin(t_ms / 90 + (2 * Math.PI) / 3) * 18;
    const iw = Math.sin(t_ms / 90 + (4 * Math.PI) / 3) * 18;

    if (ws && ws.readyState === 1) {
      ws.send(
        JSON.stringify({
          type: "motor_telemetry",
          stream_id: streamId,
          iu: Number(iu.toFixed(2)),
          iv: Number(iv.toFixed(2)),
          iw: Number(iw.toFixed(2)),
          time: t_ms,
          theta: Number(theta.toFixed(1)),
          speed: Number(speed.toFixed(1)),
        })
      );
    }
  }, 40);

  let lastId = "0-0";
  let frameCounter = 0;

  while (workerState.running) {
    try {
      const results = await redis.xread("BLOCK", 2000, "STREAMS", `stream:frames:${streamId}`, lastId);
      if (!results || !results[0]) continue;

      const [, entries] = results[0];
      for (const [id, fields] of entries) {
        lastId = id;
        frameCounter++;

        // Downsample: process Keyframes + 1 out of 3 deltas (10 FPS target)
        const fieldMap = {};
        for (let i = 0; i < fields.length; i += 2) {
          fieldMap[fields[i]] = fields[i + 1];
        }

        const isKeyframe = fieldMap.isKeyframe === "1";
        if (!isKeyframe && frameCounter % 3 !== 0) {
          continue; // Downsampling skip
        }

        // Simulate AI GPU Inference latency (~15ms)
        await new Promise((r) => setTimeout(r, 15));
        workerState.processed += 1;
        if (workerState.processed % 2 === 0) workerState.faces += 1;

        if (workerState.processed % 30 === 0) {
          console.log(`[ai-worker][stream ${streamId}] AI Pod processed ${workerState.processed} frames (Downsampled @ 10 FPS)`);
          await reportAIMetrics(streamId, {
            status: "active",
            pattern: "Pattern 2 (Redis Streams)",
            processed_frames: workerState.processed,
            ai_fps: workerState.downsampledFps,
            faces_detected: workerState.faces > 0,
            inference_latency_ms: 15,
            stream_key: `stream:frames:${streamId}`,
          });
        }
      }
    } catch (err) {
      if (!workerState.running) break;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }

  console.log(`[ai-worker] Terminated AI Pod worker for stream ${streamId}`);
}

async function reconcileWorkers() {
  const liveStreams = await fetchLiveStreams();
  const liveIds = new Set(liveStreams.map((s) => s.id));

  // Spawn worker for new live streams
  for (const s of liveStreams) {
    if (!activeWorkers.has(s.id)) {
      startAIWorkerForStream(s.id, s.display_name || s.identity);
    }
  }

  // Terminate workers for stopped streams
  for (const [streamId, worker] of activeWorkers.entries()) {
    if (!liveIds.has(streamId)) {
      worker.running = false;
      activeWorkers.delete(streamId);
    }
  }
}

setInterval(() => {
  void reconcileWorkers();
}, 2000);

void reconcileWorkers();
