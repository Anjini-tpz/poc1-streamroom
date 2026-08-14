import http from "node:http";
import { WebSocketServer } from "ws";
import { jwtVerify } from "jose";
import Redis from "ioredis";

const PORT = Number(process.env.GATEWAY_PORT || 8081);
const rawJwtSecret = process.env.GATEWAY_JWT_SECRET || "gateway-jwt-secret-poc1-streamroom-2026";
const JWT_SECRET = new TextEncoder().encode(rawJwtSecret);
const REPORT_URL = process.env.DJANGO_REPORT_URL || "http://backend:8000/api/gateway/report/";
const REDIS_URL = process.env.REDIS_URL || "";

let redis = null;
if (REDIS_URL) {
  redis = new Redis(REDIS_URL, { maxRetriesPerRequest: 3 });
  redis.on("error", (err) => console.error("Redis error:", err.message));
  redis.on("connect", () => console.log(`poc1-gateway connected to Redis Streams at ${REDIS_URL}`));
}


/** POC1 header constants (mirrored from frontend protocol.ts) */
const MAGIC = 0x31504f43;
const HEADER_LEN = 44;
const TYPE_VIDEO = 1;
const TYPE_CONFIG = 3;
const FLAG_KEYFRAME = 1 << 0;
const BACKPRESSURE_BYTES = 2 * 1024 * 1024; // 2 MiB bufferedAmount → drop until keyframe

/**
 * @typedef {{
 *   meta: object,
 *   seq: number,
 *   bytes: number,
 *   publishers: Set<any>,
 *   lastConfig?: Buffer,
 *   lastKeyframe?: Buffer,
 *   keyframeCount: number,
 *   lastKeyframeAt?: number,
 * }} StreamState
 */

/** @type {Map<string, StreamState>} */
const streams = new Map();
/** @type {Set<any>} */
const admins = new Set();

const METRICS = {
  connections: 0,
  publishFrames: 0,
  droppedFrames: 0,
  adminFans: 0,
  gopDrops: 0,
  configs: 0,
  keyframes: 0,
};

function json(res, code, body) {
  const data = JSON.stringify(body);
  res.writeHead(code, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(data),
  });
  res.end(data);
}

async function verifyToken(token) {
  const { payload } = await jwtVerify(token, JWT_SECRET, { algorithms: ["HS256"] });
  return payload;
}

function parseQuery(url) {
  const u = new URL(url, "http://localhost");
  return Object.fromEntries(u.searchParams.entries());
}

/** Parse POC1 header fields from a binary frame. */
function parseHeader(buf) {
  if (buf.length < HEADER_LEN) return null;
  const magic = buf.readUInt32LE(0);
  if (magic !== MAGIC) return null;
  const version = buf.readUInt8(4);
  const msgType = buf.readUInt8(5);
  const seq = Number(buf.readBigUInt64LE(6));
  const flags = buf.readUInt8(23);
  return {
    version,
    msgType,
    seq,
    flags,
    isKeyframe: msgType === TYPE_VIDEO && (flags & FLAG_KEYFRAME) !== 0,
    isConfig: msgType === TYPE_CONFIG,
  };
}

function sendToAdmin(ws, frame) {
  if (ws.readyState !== 1) return false;

  // GoP-aware backpressure: if buffered, drop until next keyframe/config.
  if (ws.bufferedAmount > BACKPRESSURE_BYTES) {
    ws.dropUntilKeyframe = true;
  }

  const header = parseHeader(frame);
  if (ws.dropUntilKeyframe) {
    if (header?.isConfig) {
      // always deliver config
    } else if (header?.isKeyframe) {
      ws.dropUntilKeyframe = false;
    } else {
      METRICS.gopDrops += 1;
      METRICS.droppedFrames += 1;
      return false;
    }
  }

  ws.send(frame);
  METRICS.adminFans += 1;
  return true;
}

function broadcastToAdmins(frame) {
  for (const ws of admins) {
    sendToAdmin(ws, frame);
  }
}

/** Replay config + last keyframe so late joiners can start decoding. */
function replayStreamBootstrap(ws, stream) {
  if (stream.lastConfig && ws.readyState === 1) {
    sendToAdmin(ws, stream.lastConfig);
  }
  if (stream.lastKeyframe && ws.readyState === 1) {
    // Force through even if drop flag set
    const prev = ws.dropUntilKeyframe;
    ws.dropUntilKeyframe = false;
    ws.send(stream.lastKeyframe);
    METRICS.adminFans += 1;
    ws.dropUntilKeyframe = prev;
  }
}

const SERVICE_API_KEY = process.env.SERVICE_API_KEY || "";

async function reportToDjango(streamId, lastSeq, metrics) {
  try {
    const headers = { "Content-Type": "application/json" };
    if (SERVICE_API_KEY) headers["X-Service-Key"] = SERVICE_API_KEY;
    await fetch(REPORT_URL, {
      method: "POST",
      headers,
      body: JSON.stringify({ stream_id: streamId, last_seq: lastSeq, metrics }),
    });
  } catch {
    /* ignore control-plane blips */
  }
}

const server = http.createServer((req, res) => {
  if (req.url?.startsWith("/health")) {
    return json(res, 200, { ok: true, service: "poc1-gateway", ...METRICS, live_streams: streams.size });
  }
  if (req.url?.startsWith("/metrics")) {
    return json(res, 200, {
      ...METRICS,
      streams: [...streams.entries()].map(([id, s]) => ({
        id,
        seq: s.seq,
        bytes: s.bytes,
        publishers: s.publishers.size,
        keyframeCount: s.keyframeCount,
        lastKeyframeAt: s.lastKeyframeAt || null,
        hasConfig: Boolean(s.lastConfig),
        hasKeyframe: Boolean(s.lastKeyframe),
        identity: s.meta?.identity,
        display_name: s.meta?.display_name,
      })),
    });
  }
  json(res, 404, { detail: "not found" });
});

const wss = new WebSocketServer({ server, path: "/media" });

wss.on("connection", async (ws, req) => {
  METRICS.connections += 1;
  const q = parseQuery(req.url || "/");
  let claims;
  try {
    claims = await verifyToken(q.token || "");
  } catch {
    ws.close(4401, "invalid token");
    return;
  }

  const role = String(claims.role || "participant");
  const identity = String(claims.sub || "");
  ws.role = role;
  ws.identity = identity;
  ws.streamId = claims.stream_id ? String(claims.stream_id) : null;
  ws.isAdmin = role === "admin";
  ws.lastSeq = 0;
  ws.dropUntilKeyframe = false;

  if (ws.isAdmin) {
    admins.add(ws);
    ws.send(
      JSON.stringify({
        type: "hello",
        role: "admin",
        mode: "subscribe_all",
        live: [...streams.keys()],
      }),
    );
    for (const [, s] of streams) {
      replayStreamBootstrap(ws, s);
    }
  } else {
    if (!ws.streamId) {
      ws.close(4400, "stream_id required for publisher");
      return;
    }
    if (!streams.has(ws.streamId)) {
      streams.set(ws.streamId, {
        meta: { identity, display_name: identity, stream_id: ws.streamId },
        seq: 0,
        bytes: 0,
        publishers: new Set(),
        keyframeCount: 0,
      });
    }
    streams.get(ws.streamId).publishers.add(ws);
    ws.send(JSON.stringify({ type: "hello", role: "participant", stream_id: ws.streamId }));
  }

  ws.on("message", (data, isBinary) => {
    if (!isBinary) {
      try {
        const msg = JSON.parse(String(data));
        if (msg.type === "subscribe_all" && ws.isAdmin) {
          ws.send(JSON.stringify({ type: "subscribed", live: [...streams.keys()] }));
          for (const [, s] of streams) {
            replayStreamBootstrap(ws, s);
          }
        } else if (msg.type === "motor_telemetry") {
          const payload = JSON.stringify(msg);
          if (ws.streamId && streams.has(ws.streamId)) {
            for (const pub of streams.get(ws.streamId).publishers) {
              if (pub.readyState === 1) pub.send(payload);
            }
          }
          for (const admin of admins) {
            if (admin.readyState === 1) admin.send(payload);
          }
        }
      } catch {
        /* ignore */
      }
      return;
    }

    if (ws.isAdmin) return;

    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    const header = parseHeader(buf);
    if (!header) {
      METRICS.droppedFrames += 1;
      return;
    }

    const stream = streams.get(ws.streamId);
    if (!stream) return;

    if (header.seq && stream.seq && header.seq <= stream.seq) {
      // Allow equal only for first; still accept out-of-order audio/video with separate counters loosely
      // Soft-drop only when clearly stale relative to same stream progress
      if (header.seq + 30 < stream.seq) {
        METRICS.droppedFrames += 1;
        return;
      }
    }
    if (header.seq > stream.seq) stream.seq = header.seq;

    stream.bytes += buf.length;
    ws.lastSeq = stream.seq;
    METRICS.publishFrames += 1;

    if (header.isConfig) {
      stream.lastConfig = Buffer.from(buf);
      METRICS.configs += 1;
    }
    if (header.isKeyframe) {
      stream.lastKeyframe = Buffer.from(buf);
      stream.keyframeCount += 1;
      stream.lastKeyframeAt = Date.now();
      METRICS.keyframes += 1;
    }

    broadcastToAdmins(buf);

    if (redis && ws.streamId) {
      void redis.xadd(
        `stream:frames:${ws.streamId}`,
        "MAXLEN",
        "~",
        "500",
        "*",
        "seq",
        String(header.seq),
        "msgType",
        String(header.msgType),
        "isKeyframe",
        header.isKeyframe ? "1" : "0",
        "isConfig",
        header.isConfig ? "1" : "0",
        "payload",
        buf.toString("base64"),
      ).catch(() => undefined);
    }

    if (METRICS.publishFrames % 120 === 0) {

      void reportToDjango(ws.streamId, stream.seq, {
        bytes: stream.bytes,
        publish_frames: METRICS.publishFrames,
        keyframes: stream.keyframeCount,
        gop_drops: METRICS.gopDrops,
      });
    }
  });

  ws.on("close", () => {
    if (ws.isAdmin) {
      admins.delete(ws);
      return;
    }
    const stream = ws.streamId ? streams.get(ws.streamId) : null;
    if (stream) {
      stream.publishers.delete(ws);
      if (stream.publishers.size === 0) {
        streams.delete(ws.streamId);
        for (const a of admins) {
          if (a.readyState === 1) {
            a.send(JSON.stringify({ type: "stream_ended", stream_id: ws.streamId }));
          }
        }
      }
    }
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`poc1-gateway listening on :${PORT} (WSS path /media via reverse proxy)`);
});
