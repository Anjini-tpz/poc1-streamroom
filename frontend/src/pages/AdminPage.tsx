import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, mediaWsUrl, type Stream } from "../lib/api";
import { decodeFrame } from "../lib/protocol";
import { StreamTilePlayer } from "../lib/streamPlayer";

const ADMIN_KEY = "poc1_admin_identity";

type TileMeta = {
  streamId: string;
  identity: string;
  seq: string;
};

function StreamTile({
  meta,
  onCanvas,
}: {
  meta: TileMeta;
  onCanvas: (streamId: string, el: HTMLCanvasElement | null) => void;
}) {
  return (
    <div className="panel">
      <canvas
        className="video-frame"
        ref={(el) => {
          onCanvas(meta.streamId, el);
        }}
      />
      <p style={{ margin: "0.5rem 0 0", fontWeight: 600 }}>{meta.identity}</p>
      <p className="mono" style={{ margin: 0, fontSize: 11, opacity: 0.55 }}>
        seq {meta.seq}
      </p>
    </div>
  );
}

export function AdminPage() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [streams, setStreams] = useState<Stream[]>([]);
  const [tileMeta, setTileMeta] = useState<Record<string, TileMeta>>({});
  const streamsRef = useRef<Stream[]>([]);
  const wsRef = useRef<WebSocket | null>(null);
  const players = useRef<Record<string, StreamTilePlayer>>({});
  const pending = useRef<Record<string, ArrayBuffer[]>>({});

  useEffect(() => {
    streamsRef.current = streams;
  }, [streams]);

  useEffect(() => {
    void api.listStreams("live").then(setStreams).catch(() => undefined);
    const id = window.setInterval(() => {
      void api.listStreams("live").then(setStreams).catch(() => undefined);
    }, 5000);
    return () => {
      window.clearInterval(id);
      wsRef.current?.close();
      for (const p of Object.values(players.current)) p.close();
      players.current = {};
      pending.current = {};
    };
  }, []);

  function identityFor(streamId: string) {
    const meta = streamsRef.current.find((s) => s.id === streamId);
    return meta?.display_name || meta?.identity || streamId.slice(0, 8);
  }

  function upsertTile(streamId: string, seq?: string) {
    setTileMeta((prev) => {
      const existing = prev[streamId];
      const identity = identityFor(streamId);
      if (existing && (!seq || existing.seq === seq) && existing.identity === identity) return prev;
      return {
        ...prev,
        [streamId]: {
          streamId,
          identity,
          seq: seq ?? existing?.seq ?? "0",
        },
      };
    });
  }

  function removeStream(id: string) {
    players.current[id]?.close();
    delete players.current[id];
    delete pending.current[id];
    setTileMeta((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }

  function onCanvas(streamId: string, el: HTMLCanvasElement | null) {
    if (!el) return;
    if (players.current[streamId]) return;
    const player = new StreamTilePlayer(el, {
      onSeq: (seq) => upsertTile(streamId, seq),
      onError: (message) => setError(message),
    });
    players.current[streamId] = player;
    const queued = pending.current[streamId] || [];
    delete pending.current[streamId];
    for (const buf of queued) player.handleBinary(buf);
  }

  function routeBinary(buf: ArrayBuffer) {
    const frame = decodeFrame(buf);
    if (!frame) return;
    const streamId = frame.streamId;
    upsertTile(streamId, String(frame.seq));
    const player = players.current[streamId];
    if (player) {
      player.handleBinary(buf);
      return;
    }
    const q = pending.current[streamId] || (pending.current[streamId] = []);
    // Keep config + recent keyframe + a small live tail
    if (q.length > 90) q.shift();
    q.push(buf);
  }

  async function connect() {
    setBusy(true);
    setError(null);
    try {
      if (typeof VideoDecoder === "undefined") {
        throw new Error("WebCodecs VideoDecoder unavailable — open Admin in Chromium");
      }
      const saved = sessionStorage.getItem(ADMIN_KEY) || undefined;
      const session = await api.createSession({
        role: "admin",
        display_name: "Admin",
        identity: saved,
      });
      sessionStorage.setItem(ADMIN_KEY, session.identity);
      const { gateway_token } = await api.adminSubscribeToken(session.identity);
      const ws = new WebSocket(mediaWsUrl(gateway_token));
      ws.binaryType = "arraybuffer";
      wsRef.current = ws;

      ws.onopen = () => {
        setConnected(true);
        // Unlock audio on user gesture
        void new AudioContext().resume().catch(() => undefined);
        ws.send(JSON.stringify({ type: "subscribe_all" }));
      };
      ws.onclose = () => setConnected(false);
      ws.onerror = () => setError("Admin websocket error");
      ws.onmessage = (ev) => {
        if (typeof ev.data === "string") {
          try {
            const msg = JSON.parse(ev.data);
            if (msg.type === "stream_ended" && msg.stream_id) {
              removeStream(msg.stream_id as string);
            }
          } catch {
            /* ignore */
          }
          return;
        }
        routeBinary(ev.data as ArrayBuffer);
      };
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ maxWidth: 1100, margin: "0 auto", padding: "2rem 1.25rem" }}>
      <p className="mono" style={{ color: "var(--leaf)", letterSpacing: "0.15em", fontSize: 12 }}>
        POC1 ADMIN
      </p>
      <h1 style={{ margin: "0.4rem 0 0.25rem" }}>View all streams</h1>
      <p style={{ opacity: 0.7 }}>
        Passwordless admin. WebCodecs VP8 + Opus decode grid.{" "}
        <Link to="/">Participant join</Link>
      </p>

      <div style={{ display: "flex", gap: "0.75rem", margin: "1rem 0" }}>
        {!connected ? (
          <button className="btn" disabled={busy} onClick={() => void connect()}>
            {busy ? "Connecting…" : "Connect as Admin"}
          </button>
        ) : (
          <button
            className="btn secondary"
            onClick={() => {
              wsRef.current?.close();
              setConnected(false);
              for (const p of Object.values(players.current)) p.close();
              players.current = {};
              pending.current = {};
              setTileMeta({});
            }}
          >
            Disconnect
          </button>
        )}
        <span className="mono" style={{ alignSelf: "center", fontSize: 12, opacity: 0.65 }}>
          {connected ? "WSS connected" : "disconnected"} · live API {streams.length} · tiles{" "}
          {Object.keys(tileMeta).length}
        </span>
      </div>
      {error && <p style={{ color: "#a60" }}>{error}</p>}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
          gap: "1rem",
        }}
      >
        {Object.values(tileMeta).map((t) => (
          <StreamTile key={t.streamId} meta={t} onCanvas={onCanvas} />
        ))}
        {!Object.keys(tileMeta).length && (
          <div className="panel" style={{ opacity: 0.7 }}>
            Waiting for publisher frames…
          </div>
        )}
      </div>
    </main>
  );
}

export default AdminPage;
