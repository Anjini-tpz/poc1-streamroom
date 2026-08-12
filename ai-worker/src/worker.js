import Redis from "ioredis";

const REDIS_URL = process.env.REDIS_URL || "redis://redis:6379";
const DJANGO_LIST_URL = process.env.DJANGO_LIST_URL || "http://backend:8000/api/streams/list/?status=live";
const DJANGO_REPORT_URL = process.env.DJANGO_REPORT_URL || "http://backend:8000/api/gateway/report/";

const redis = new Redis(REDIS_URL, { maxRetriesPerRequest: null });
const activeWorkers = new Map();

console.log(`[ai-worker] Starting Pattern 2 Redis Stream AI Manager (Redis: ${REDIS_URL})`);

async function fetchLiveStreams() {
  try {
    const res = await fetch(DJANGO_LIST_URL);
    if (!res.ok) return [];
    return await res.json();
  } catch (err) {
    return [];
  }
}

async function reportAIMetrics(streamId, metrics) {
  try {
    await fetch(DJANGO_REPORT_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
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
