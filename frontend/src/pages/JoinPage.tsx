import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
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

const IDENTITY_KEY = "poc1_identity";

const selectStyle: CSSProperties = {
  flex: 1,
  minWidth: 160,
  padding: "0.55rem 0.65rem",
  borderRadius: 8,
  border: "1px solid #ccd",
  background: "#fff",
};

export default function JoinPage() {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [mode, setMode] = useState<CaptureMode | null>(null);
  const [videoKind, setVideoKind] = useState<VideoSourceKind | null>(null);
  const [identity, setIdentity] = useState(() => sessionStorage.getItem(IDENTITY_KEY) || "");
  const [streamId, setStreamId] = useState<string | null>(null);
  const [permStatus, setPermStatus] = useState<MediaDeviceStatus | null>(null);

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

  async function start() {
    setBusy(true);
    setError(null);
    try {
      if (!mediaRef.current) {
        // Ensure at least placeholder so publish works after mic-only
        applyPreview("placeholder", "Enable camera, mic, or screen before streaming for best results.");
      }
      if (!mediaRef.current?.getVideoTracks().length) {
        applyPreview("placeholder");
      }
      const media = mediaRef.current!;
      const session = await api.createSession({
        role: "participant",
        display_name: name || undefined,
        identity: identity || undefined,
      });
      sessionStorage.setItem(IDENTITY_KEY, session.identity);
      setIdentity(session.identity);

      const created = await api.createStream(session.identity);
      setStreamId(created.stream.id);

      const pub = new StreamPublisher(media, created.stream.id, mediaWsUrl(created.gateway_token));
      publisherRef.current = pub;
      await pub.start();
      setStreaming(true);
    } catch (err) {
      setError(explainMediaError(err));
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    setBusy(true);
    try {
      publisherRef.current?.stop();
      publisherRef.current = null;
      if (streamId) await api.stopStream(streamId).catch(() => undefined);
      setStreamId(null);
      setStreaming(false);
    } finally {
      setBusy(false);
    }
  }

  const insecure = permStatus && !permStatus.secureContext;
  const previewReady = Boolean(mediaRef.current);

  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: "2rem 1.25rem" }}>
      <p className="mono" style={{ color: "var(--leaf)", letterSpacing: "0.15em", fontSize: 12 }}>
        POC1 STREAMING
      </p>
      <h1 style={{ margin: "0.4rem 0 0.25rem" }}>Participant</h1>
      <p style={{ opacity: 0.7, marginTop: 0 }}>
        Separate camera / mic permissions, multi-device (incl. virtual cams), and screen share. WebCodecs VP8+Opus.
      </p>
      <p>
        <Link to="/admin">Open Admin (view all)</Link>
      </p>

      {insecure && (
        <p className="panel" style={{ marginTop: "1rem", borderColor: "#c97800", color: "#7a4500" }}>
          Not a secure context — use <strong>https://localhost:5173</strong>.
        </p>
      )}

      <div className="panel" style={{ marginTop: "1.5rem" }}>
        <video ref={videoRef} className="video-frame" autoPlay muted playsInline />

        <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", marginTop: "1rem" }}>
          <select
            aria-label="Camera device"
            value={cameraId}
            onChange={(e) => void onCameraDeviceChange(e.target.value)}
            style={selectStyle}
            disabled={busy || videoKind === "screen"}
          >
            <option value="">Default camera</option>
            {cameras.map((d) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label || `Camera ${d.deviceId.slice(0, 8)}`}
              </option>
            ))}
          </select>
          <select
            aria-label="Microphone device"
            value={micId}
            onChange={(e) => void onMicDeviceChange(e.target.value)}
            style={selectStyle}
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

        <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", marginTop: "0.75rem" }}>
          <button className="btn secondary" type="button" disabled={busy} onClick={() => void enableCamera()}>
            {hasCameraTrack && videoKind === "camera" ? "Camera on" : "Allow camera"}
          </button>
          <button className="btn secondary" type="button" disabled={busy} onClick={() => void enableMic()}>
            {hasMicTrack ? "Mic on" : "Allow microphone"}
          </button>
          <button className="btn secondary" type="button" disabled={busy} onClick={() => void enableScreen()}>
            {videoKind === "screen" ? "Screen sharing" : "Share screen"}
          </button>
        </div>

        <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", marginTop: "0.75rem" }}>
          <input
            placeholder="Display name (optional)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            style={{ flex: 1, minWidth: 180, padding: "0.6rem 0.75rem", borderRadius: 8, border: "1px solid #ccd" }}
          />
          {!streaming ? (
            <button className="btn" disabled={busy || (!previewReady && !hasMicTrack && !hasCameraTrack)} onClick={() => void start()}>
              {busy ? "Starting…" : "Start stream"}
            </button>
          ) : (
            <button className="btn secondary" disabled={busy} onClick={() => void stop()}>
              Stop
            </button>
          )}
        </div>

        {permStatus && (
          <p className="mono" style={{ fontSize: 12, opacity: 0.65, marginBottom: 0 }}>
            cam_perm={permStatus.camera} · mic_perm={permStatus.microphone}
            {mode ? ` · mode=${mode}` : ""} · cameras={cameras.length} · mics={mics.length}
          </p>
        )}
        {identity && (
          <p className="mono" style={{ fontSize: 12, opacity: 0.6, marginBottom: 0 }}>
            identity {identity}
            {streamId ? ` · stream ${streamId}` : ""}
          </p>
        )}
        {info && <p style={{ color: "var(--leaf)", marginBottom: 0 }}>{info}</p>}
        {error && <p style={{ color: "#a60", marginBottom: 0 }}>{error}</p>}
      </div>
    </main>
  );
}
