import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import ChangePasswordModal from "../components/ChangePasswordModal";
import { ClaySignalLight } from "../components/ClaySignalLight";
import { MotorTelemetryWidget, type MotorTelemetryData } from "../components/MotorTelemetryWidget";
import { useAuth } from "../context/AuthContext";
import { api, mediaWsUrl } from "../lib/api";
import {
  composeCapturedMedia,
  explainMediaError,
  getMediaDeviceStatus,
  listDevices,
  requestCameraOnly,
  requestMicOnly,
  requestScreenShare,
  type CaptureMode,
  type MediaDeviceStatus,
  type VideoSourceKind,
} from "../lib/media";
import { StreamPublisher } from "../lib/publisher";

const selectStyle: CSSProperties = {
  flex: 1,
  minWidth: 160,
  padding: "0.55rem 0.65rem",
  borderRadius: 8,
  border: "1px solid #ccd",
  background: "#fff",
};

import ChangePasswordModal from "../components/ChangePasswordModal";

export default function JoinPage() {
  const { user, logout } = useAuth();
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [name, setName] = useState(() => user?.display_name || user?.username || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [mode, setMode] = useState<CaptureMode | null>(null);
  const [videoKind, setVideoKind] = useState<VideoSourceKind | null>(null);
  const [identity, setIdentity] = useState(() => user?.username || "");
  const [streamId, setStreamId] = useState<string | null>(null);
  const [permStatus, setPermStatus] = useState<MediaDeviceStatus | null>(null);
  const [motorData, setMotorData] = useState<MotorTelemetryData | null>(null);

  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [cameraId, setCameraId] = useState("");
  const [micId, setMicId] = useState("");
  const [hasCameraTrack, setHasCameraTrack] = useState(false);
  const [hasMicTrack, setHasMicTrack] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const videoTrackRef = useRef<MediaStreamTrack | null>(null);
  const audioTrackRef = useRef<MediaStreamTrack | null>(null);
  const disposeRef = useRef<(() => void) | null>(null);
  const mediaRef = useRef<MediaStream | null>(null);
  const publisherRef = useRef<StreamPublisher | null>(null);

  useEffect(() => {
    void refreshDevicesAndPerms();
    const onDeviceChange = () => void refreshDevicesAndPerms();
    navigator.mediaDevices?.addEventListener?.("devicechange", onDeviceChange);
    return () => {
      navigator.mediaDevices?.removeEventListener?.("devicechange", onDeviceChange);
      publisherRef.current?.stop();
      disposeRef.current?.();
      videoTrackRef.current?.stop();
      audioTrackRef.current?.stop();
    };
  }, []);

  async function refreshDevicesAndPerms() {
    setPermStatus(await getMediaDeviceStatus());
    try {
      const lists = await listDevices();
      setCameras(lists.cameras);
      setMics(lists.mics);
      if (!cameraId && lists.cameras[0]?.deviceId) setCameraId(lists.cameras[0].deviceId);
      if (!micId && lists.mics[0]?.deviceId) setMicId(lists.mics[0].deviceId);
    } catch {
      /* ignore */
    }
  }

  function stopVideoTrack() {
    disposeRef.current?.();
    disposeRef.current = null;
    videoTrackRef.current?.stop();
    videoTrackRef.current = null;
    setHasCameraTrack(false);
  }

  function applyPreview(kind: VideoSourceKind, note?: string) {
    const captured = composeCapturedMedia({
      video: videoTrackRef.current,
      audio: audioTrackRef.current,
      videoKind: videoTrackRef.current ? kind : "placeholder",
      note,
      dispose: disposeRef.current ?? undefined,
    });
    // compose may add placeholder — keep dispose if created inside
    if (captured.dispose && captured.dispose !== disposeRef.current) {
      disposeRef.current = captured.dispose;
    }
    mediaRef.current = captured.stream;
    setMode(captured.mode);
    setVideoKind(captured.videoKind);
    setInfo(captured.note ?? note ?? null);
    if (videoRef.current) {
      videoRef.current.srcObject = captured.stream;
      void videoRef.current.play().catch(() => undefined);
    }
    return captured.stream;
  }

  async function syncPublisher(stream: MediaStream) {
    if (publisherRef.current && streaming) {
      await publisherRef.current.replaceMediaStream(stream);
    }
  }

  async function enableCamera() {
    setBusy(true);
    setError(null);
    try {
      stopVideoTrack();
      const track = await requestCameraOnly(cameraId || undefined);
      videoTrackRef.current = track;
      setHasCameraTrack(true);
      track.addEventListener("ended", () => {
        if (videoTrackRef.current === track) {
          videoTrackRef.current = null;
          setHasCameraTrack(false);
          const stream = applyPreview("placeholder", "Camera ended.");
          void syncPublisher(stream);
        }
      });
      const stream = applyPreview("camera");
      await refreshDevicesAndPerms();
      await syncPublisher(stream);
    } catch (err) {
      setError(explainMediaError(err));
      await refreshDevicesAndPerms();
    } finally {
      setBusy(false);
    }
  }

  async function enableMic() {
    setBusy(true);
    setError(null);
    try {
      audioTrackRef.current?.stop();
      const track = await requestMicOnly(micId || undefined);
      audioTrackRef.current = track;
      setHasMicTrack(true);
      const stream = applyPreview(videoKind === "screen" ? "screen" : videoTrackRef.current ? "camera" : "placeholder");
      await refreshDevicesAndPerms();
      await syncPublisher(stream);
    } catch (err) {
      setError(explainMediaError(err));
      await refreshDevicesAndPerms();
    } finally {
      setBusy(false);
    }
  }

  async function enableScreen() {
    setBusy(true);
    setError(null);
    try {
      stopVideoTrack();
      const { video, audio: displayAudio } = await requestScreenShare(false);
      videoTrackRef.current = video;
      setHasCameraTrack(true);
      video.addEventListener("ended", () => {
        if (videoTrackRef.current === video) {
          videoTrackRef.current = null;
          setHasCameraTrack(false);
          const stream = applyPreview("placeholder", "Screen share ended.");
          void syncPublisher(stream);
        }
      });
      // Optional: if OS gave display audio and user has no mic, use it
      if (displayAudio && !audioTrackRef.current) {
        audioTrackRef.current = displayAudio;
        setHasMicTrack(true);
      }
      const stream = applyPreview("screen", "Sharing screen (camera replaced). Mic stays if enabled.");
      await syncPublisher(stream);
    } catch (err) {
      setError(explainMediaError(err));
    } finally {
      setBusy(false);
    }
  }

  async function onCameraDeviceChange(id: string) {
    setCameraId(id);
    if (!hasCameraTrack || videoKind === "screen") return;
    setBusy(true);
    setError(null);
    try {
      stopVideoTrack();
      const track = await requestCameraOnly(id || undefined);
      videoTrackRef.current = track;
      setHasCameraTrack(true);
      const stream = applyPreview("camera");
      await syncPublisher(stream);
    } catch (err) {
      setError(explainMediaError(err));
    } finally {
      setBusy(false);
    }
  }

  async function onMicDeviceChange(id: string) {
    setMicId(id);
    if (!hasMicTrack) return;
    setBusy(true);
    setError(null);
    try {
      audioTrackRef.current?.stop();
      const track = await requestMicOnly(id || undefined);
      audioTrackRef.current = track;
      const stream = applyPreview(videoKind === "screen" ? "screen" : videoTrackRef.current ? "camera" : "placeholder");
      await syncPublisher(stream);
    } catch (err) {
      setError(explainMediaError(err));
    } finally {
      setBusy(false);
    }
  }

  const [streamStep, setStreamStep] = useState<string | null>(null);
  const [isReconnecting, setIsReconnecting] = useState(false);

  async function start() {
    setBusy(true);
    setError(null);
    setIsReconnecting(false);
    try {
      if (!mediaRef.current) {
        applyPreview("placeholder", "Enable camera, mic, or screen before streaming for best results.");
      }
      if (!mediaRef.current?.getVideoTracks().length) {
        applyPreview("placeholder");
      }
      const media = mediaRef.current!;

      setStreamStep("Registering session…");
      const session = await api.createSession({
        role: "participant",
        display_name: name || user?.display_name || user?.username || undefined,
        identity: identity || user?.username || undefined,
      });
      setIdentity(session.identity);

      setStreamStep("Creating stream…");
      const created = await api.createStream(session.identity);
      setStreamId(created.stream.id);

      setStreamStep("Connecting to gateway…");
      const pub = new StreamPublisher(media, created.stream.id, mediaWsUrl(created.gateway_token));
      pub.onMessage = (raw) => {
        try {
          const msg = JSON.parse(raw);
          if (msg.type === "motor_telemetry") {
            setMotorData({
              iu: msg.iu,
              iv: msg.iv,
              iw: msg.iw,
              time: msg.time,
              theta: msg.theta,
              speed: msg.speed,
            });
          }
        } catch {
          /* ignore */
        }
      };
      pub.onClose = () => {
        setIsReconnecting(true);
        // Attempt backoff reconnect
        setTimeout(() => {
          if (publisherRef.current === pub) {
            pub.start()
              .then(() => setIsReconnecting(false))
              .catch(() => {
                setIsReconnecting(false);
                setError("Connection lost. Please click Start Streaming again.");
                setStreaming(false);
              });
          }
        }, 3000);
      };

      publisherRef.current = pub;
      await pub.start();
      setStreaming(true);
    } catch (err) {
      setError(explainMediaError(err));
    } finally {
      setBusy(false);
      setStreamStep(null);
    }
  }

  async function stop() {
    setBusy(true);
    setIsReconnecting(false);
    try {
      publisherRef.current?.stop();
      publisherRef.current = null;
      if (streamId) await api.stopStream(streamId).catch(() => undefined);
      setStreamId(null);
      setStreaming(false);
    } finally {
      setBusy(false);
      setStreamStep(null);
    }
  }

  const insecure = permStatus && !permStatus.secureContext;
  const previewReady = Boolean(mediaRef.current);

  return (
    <main style={{ maxWidth: 960, margin: "0 auto", padding: "1.5rem 1.25rem" }}>
      {/* Slim Raised Clay Header Bar */}
      <div
        className="clay-card"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          padding: "0.85rem 1.5rem",
          borderRadius: 20,
          marginBottom: "1.75rem",
          flexWrap: "wrap",
          gap: "0.75rem",
        }}
      >
        <span className="font-display" style={{ color: "var(--signal-blue)", letterSpacing: "0.15em", fontSize: 13, fontWeight: 700 }}>
          POC1 STREAMING
        </span>
        {user && (
          <div style={{ display: "flex", gap: "0.65rem", alignItems: "center", fontSize: 13, flexWrap: "wrap" }}>
            <span style={{ color: "var(--ink-muted)" }}>
              Logged in as <strong>{user.display_name || user.username}</strong> ({user.role} · <span className="mono">{user.emp_id || "N/A"}</span>)
            </span>
            <button className="btn secondary" style={{ padding: "0.35rem 0.75rem", fontSize: 12 }} onClick={() => setShowPasswordModal(true)}>
              Change Password
            </button>
            <button className="btn secondary" style={{ padding: "0.35rem 0.75rem", fontSize: 12 }} onClick={() => void logout()}>
              Sign Out
            </button>
            {(user?.is_superuser || user?.groups.includes("admin") || user?.role === "admin") && (
              <Link to="/admin" className="btn violet" style={{ padding: "0.35rem 0.75rem", fontSize: 12, textDecoration: "none" }}>
                Open Admin (view all)
              </Link>
            )}
          </div>
        )}
      </div>

      <ChangePasswordModal isOpen={showPasswordModal} onClose={() => setShowPasswordModal(false)} />

      <h1 style={{ margin: "0 0 0.35rem", fontSize: "2rem", color: "var(--ink)" }}>Participant</h1>
      <p style={{ color: "var(--ink-muted)", marginTop: 0, fontSize: 14 }}>
        Camera and mic are separate — connect what you need, including virtual cams and screen share. WebCodecs VP8+Opus.
      </p>

      {insecure && (
        <div className="clay-well" style={{ marginTop: "1rem", color: "var(--alert-coral)", fontSize: 13 }}>
          Not a secure context — use <strong>https://localhost:5173</strong>.
        </div>
      )}

      {/* Main Content Grid: 2 Columns */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "1.5rem", marginTop: "1.5rem" }}>
        {/* Device Configuration Clay Card */}
        <div className="clay-card">
          <h2 style={{ margin: "0 0 1rem", fontSize: "1.2rem" }}>Device Configuration</h2>
          <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
            <div>
              <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "var(--ink-muted)", marginBottom: "0.35rem" }}>
                Camera Select
              </label>
              <select
                aria-label="Camera device"
                value={cameraId}
                onChange={(e) => void onCameraDeviceChange(e.target.value)}
                style={{ width: "100%" }}
                disabled={busy || videoKind === "screen"}
              >
                <option value="">Default camera</option>
                {cameras.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || `Camera ${d.deviceId.slice(0, 8)}`}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "var(--ink-muted)", marginBottom: "0.35rem" }}>
                Microphone Select
              </label>
              <select
                aria-label="Microphone device"
                value={micId}
                onChange={(e) => void onMicDeviceChange(e.target.value)}
                style={{ width: "100%" }}
                disabled={busy}
              >
                <option value="">Default microphone</option>
                {mics.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || `Mic ${d.deviceId.slice(0, 8)}`}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "var(--ink-muted)", marginBottom: "0.4rem" }}>
                Source Controls
              </label>
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                <button className="btn secondary" type="button" disabled={busy} onClick={() => void enableCamera()}>
                  {hasCameraTrack && videoKind === "camera" ? "Camera On" : "Enable Camera"}
                </button>
                <button className="btn secondary" type="button" disabled={busy} onClick={() => void enableMic()}>
                  {hasMicTrack ? "Mic On" : "Enable Mic"}
                </button>
                <button className="btn secondary" type="button" disabled={busy} onClick={() => void enableScreen()}>
                  {videoKind === "screen" ? "Screen Sharing" : "Share Screen"}
                </button>
              </div>
            </div>

            <div style={{ marginTop: "0.5rem" }}>
              <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "var(--ink-muted)", marginBottom: "0.35rem" }}>
                Media Permission Status
              </label>
              <ClaySignalLight
                state={permStatus?.camera === "granted" ? "live" : permStatus?.camera === "denied" ? "stopped" : "idle"}
                label={permStatus ? `Cam: ${permStatus.camera} · Mic: ${permStatus.microphone}` : "Checking permissions…"}
              />
            </div>
          </div>
        </div>

        {/* Live Preview Clay Card */}
        <div className="clay-card" style={{ display: "flex", flexDirection: "column" }}>
          <h2 style={{ margin: "0 0 1rem", fontSize: "1.2rem" }}>Live Preview</h2>
          <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center" }}>
            <video ref={videoRef} className="video-frame" autoPlay muted playsInline />
          </div>

          <div style={{ marginTop: "1rem" }}>
            <input
              placeholder="Display name (optional)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              style={{ width: "100%", marginBottom: "0.75rem" }}
            />
          </div>
        </div>
      </div>

      {/* Streaming Status Bar Clay Card */}
      <div
        className="clay-card"
        style={{
          marginTop: "1.5rem",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "1rem",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "1rem" }}>
          <ClaySignalLight
            state={streaming ? (isReconnecting ? "reconnecting" : "live") : "idle"}
            label={streaming ? (isReconnecting ? "Reconnecting…" : "Live Stream Active") : "Idle — Stream Stopped"}
          />
          {streamId && (
            <span className="mono" style={{ fontSize: 12, color: "var(--ink-muted)" }}>
              stream_id: {streamId.slice(0, 12)}…
            </span>
          )}
        </div>

        <div>
          {!streaming ? (
            <button
              className="btn"
              disabled={busy || (!previewReady && !hasMicTrack && !hasCameraTrack)}
              onClick={() => void start()}
              style={{ background: "var(--signal-blue)", minWidth: 140 }}
            >
              {busy ? (streamStep || "Starting…") : "Start Streaming"}
            </button>
          ) : (
            <button
              className="btn coral"
              disabled={busy}
              onClick={() => void stop()}
              style={{ minWidth: 140 }}
            >
              Stop Streaming
            </button>
          )}
        </div>
      </div>
      {error && <p style={{ color: "var(--alert-coral)", margin: "0.75rem 0 0" }}>{error}</p>}

      {/* Real-time Motor Telemetry Dashboard Widget (User Page) */}
      <MotorTelemetryWidget latestData={motorData} />
    </main>
  );
}
