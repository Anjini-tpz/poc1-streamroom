export type MediaPermissionState = "unknown" | "prompt" | "granted" | "denied" | "unsupported";

export type VideoSourceKind = "camera" | "screen" | "placeholder";

export type CaptureMode = "camera+mic" | "camera" | "mic" | "screen+mic" | "screen" | "synthetic";

export type CapturedMedia = {
  stream: MediaStream;
  mode: CaptureMode;
  videoKind: VideoSourceKind;
  note?: string;
  dispose?: () => void;
};

export type MediaDeviceStatus = {
  secureContext: boolean;
  mediaDevices: boolean;
  camera: MediaPermissionState;
  microphone: MediaPermissionState;
};

export type DeviceLists = {
  cameras: MediaDeviceInfo[];
  mics: MediaDeviceInfo[];
};

function isDomException(err: unknown): err is DOMException {
  return typeof DOMException !== "undefined" && err instanceof DOMException;
}

function errName(err: unknown): string {
  if (isDomException(err)) return err.name;
  if (err instanceof Error) return err.name;
  return "";
}

/** Map getUserMedia / getDisplayMedia failures into actionable UI text. */
export function explainMediaError(err: unknown): string {
  if (!window.isSecureContext) {
    return "Camera/mic/screen require a secure context (HTTPS or http://localhost). Open https://localhost:5173 and accept the cert.";
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    return "This browser does not expose mediaDevices.getUserMedia. Use a recent Chrome/Edge/Firefox.";
  }

  const name = errName(err);
  const message = err instanceof Error ? err.message : String(err);

  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
      return "Permission denied. Allow the specific prompt (Camera, Microphone, or Screen) in the address bar / system dialog, then retry that button.";
    case "NotFoundError":
    case "DevicesNotFoundError":
      return "No matching device found. Pick another camera/mic from the list (virtual cams appear after permission), or use screen share / mic-only.";
    case "NotReadableError":
    case "TrackStartError":
      return "Device is already in use by another app. Close Zoom/Meet/OBS preview conflicts and retry.";
    case "OverconstrainedError":
    case "ConstraintNotSatisfiedError":
      return "Selected device does not support the requested settings. Try another deviceId.";
    case "AbortError":
      return "Media request was aborted (often screen-share cancel). Try again.";
    case "SecurityError":
      return "Browser blocked media access (SecurityError). Use HTTPS and allow permissions.";
    case "TypeError":
      return `Invalid media constraints (${message}).`;
    case "NotSupportedError":
      return "Media capture is not supported in this context.";
    default:
      if (/WebCodecs|MediaStreamTrackProcessor|VideoEncoder|AudioEncoder|getDisplayMedia/i.test(message)) {
        return message;
      }
      return message || "Failed to access media devices.";
  }
}

async function queryPermission(name: "camera" | "microphone"): Promise<MediaPermissionState> {
  if (!navigator.permissions?.query) return "unknown";
  try {
    const status = await navigator.permissions.query({ name } as PermissionDescriptor);
    if (status.state === "granted" || status.state === "denied" || status.state === "prompt") {
      return status.state;
    }
    return "unknown";
  } catch {
    return "unknown";
  }
}

export async function getMediaDeviceStatus(): Promise<MediaDeviceStatus> {
  const secureContext = window.isSecureContext;
  const mediaDevices = Boolean(navigator.mediaDevices?.getUserMedia);
  if (!secureContext || !mediaDevices) {
    return {
      secureContext,
      mediaDevices,
      camera: "unsupported",
      microphone: "unsupported",
    };
  }
  const [camera, microphone] = await Promise.all([
    queryPermission("camera"),
    queryPermission("microphone"),
  ]);
  return { secureContext, mediaDevices, camera, microphone };
}

export async function listDevices(): Promise<DeviceLists> {
  if (!navigator.mediaDevices?.enumerateDevices) return { cameras: [], mics: [] };
  const devices = await navigator.mediaDevices.enumerateDevices();
  return {
    cameras: devices.filter((d) => d.kind === "videoinput"),
    mics: devices.filter((d) => d.kind === "audioinput"),
  };
}

/** @deprecated use listDevices */
export async function listAVInputs(): Promise<MediaDeviceInfo[]> {
  const { cameras, mics } = await listDevices();
  return [...cameras, ...mics];
}

function assertSecureMedia() {
  if (!window.isSecureContext) {
    throw new DOMException(
      "Insecure context: open https://localhost:5173 (or http://localhost).",
      "SecurityError",
    );
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new DOMException("mediaDevices.getUserMedia is unavailable", "NotSupportedError");
  }
}

/** Placeholder video when only mic / no video source is available. */
export function createPlaceholderVideoTrack(label = "Mic only"): {
  track: MediaStreamTrack;
  dispose: () => void;
} {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 360;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("canvas 2d unavailable");

  let raf = 0;
  let running = true;
  const draw = () => {
    if (!running) return;
    const t = performance.now() / 1000;
    ctx.fillStyle = "#0a1210";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#1f7a5c";
    ctx.beginPath();
    ctx.arc(320 + Math.sin(t) * 40, 180, 28 + Math.sin(t * 3) * 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#e8f0ee";
    ctx.font = "600 22px sans-serif";
    ctx.fillText(label, 24, 40);
    ctx.font = "14px monospace";
    ctx.fillText("no camera — placeholder video", 24, 68);
    raf = requestAnimationFrame(draw);
  };
  draw();

  const stream = canvas.captureStream(15);
  const track = stream.getVideoTracks()[0];
  if (!track) throw new Error("canvas captureStream produced no video track");
  track.contentHint = "motion";

  return {
    track,
    dispose: () => {
      running = false;
      cancelAnimationFrame(raf);
      track.stop();
    },
  };
}

/**
 * Ask for camera only (separate browser prompt). Supports physical + virtual cams via deviceId.
 */
export async function requestCameraOnly(deviceId?: string): Promise<MediaStreamTrack> {
  assertSecureMedia();
  const video: MediaTrackConstraints = deviceId
    ? { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
    : { width: { ideal: 1280 }, height: { ideal: 720 } };
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
    const track = stream.getVideoTracks()[0];
    if (!track) throw new DOMException("No video track", "NotFoundError");
    track.contentHint = "motion";
    return track;
  } catch (err) {
    if (deviceId && errName(err) === "OverconstrainedError") {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      const track = stream.getVideoTracks()[0];
      if (!track) throw err;
      track.contentHint = "motion";
      return track;
    }
    throw err;
  }
}

/**
 * Ask for microphone only (separate browser prompt).
 */
export async function requestMicOnly(deviceId?: string): Promise<MediaStreamTrack> {
  assertSecureMedia();
  const audio: MediaTrackConstraints = deviceId
    ? {
        deviceId: { exact: deviceId },
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      }
    : { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: false, audio });
    const track = stream.getAudioTracks()[0];
    if (!track) throw new DOMException("No audio track", "NotFoundError");
    return track;
  } catch (err) {
    if (deviceId && errName(err) === "OverconstrainedError") {
      const stream = await navigator.mediaDevices.getUserMedia({ video: false, audio: true });
      const track = stream.getAudioTracks()[0];
      if (!track) throw err;
      return track;
    }
    throw err;
  }
}

/**
 * Screen share (separate system picker). Video track only unless includeAudio.
 */
export async function requestScreenShare(includeAudio = false): Promise<{
  video: MediaStreamTrack;
  audio?: MediaStreamTrack;
}> {
  assertSecureMedia();
  if (!navigator.mediaDevices.getDisplayMedia) {
    throw new DOMException("getDisplayMedia is unavailable", "NotSupportedError");
  }
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: {
      frameRate: { ideal: 30 },
      width: { ideal: 1920 },
      height: { ideal: 1080 },
    } as MediaTrackConstraints,
    audio: includeAudio,
  });
  const video = stream.getVideoTracks()[0];
  if (!video) throw new DOMException("No screen video track", "NotFoundError");
  video.contentHint = "detail";
  const audio = stream.getAudioTracks()[0];
  return audio ? { video, audio } : { video };
}

export function composeCapturedMedia(opts: {
  video?: MediaStreamTrack | null;
  audio?: MediaStreamTrack | null;
  videoKind: VideoSourceKind;
  note?: string;
  dispose?: () => void;
}): CapturedMedia {
  const stream = new MediaStream();
  let dispose = opts.dispose;
  let videoKind = opts.videoKind;
  let video = opts.video ?? null;

  if (!video) {
    const placeholder = createPlaceholderVideoTrack(
      opts.audio ? "Mic only" : "No devices",
    );
    video = placeholder.track;
    videoKind = "placeholder";
    const prev = dispose;
    dispose = () => {
      placeholder.dispose();
      prev?.();
    };
  }

  stream.addTrack(video);
  if (opts.audio) stream.addTrack(opts.audio);

  let mode: CaptureMode;
  if (videoKind === "screen" && opts.audio) mode = "screen+mic";
  else if (videoKind === "screen") mode = "screen";
  else if (videoKind === "camera" && opts.audio) mode = "camera+mic";
  else if (videoKind === "camera") mode = "camera";
  else if (opts.audio) mode = "mic";
  else mode = "synthetic";

  return {
    stream,
    mode,
    videoKind,
    note: opts.note,
    dispose,
  };
}

/**
 * Back-compat helper: separate cam then mic prompts, then compose.
 * Prefer explicit UI buttons that call requestCameraOnly / requestMicOnly.
 */
export async function requestCameraAndMic(deviceIds?: {
  videoDeviceId?: string;
  audioDeviceId?: string;
}): Promise<CapturedMedia> {
  assertSecureMedia();

  let video: MediaStreamTrack | null = null;
  let audio: MediaStreamTrack | null = null;
  const notes: string[] = [];

  try {
    video = await requestCameraOnly(deviceIds?.videoDeviceId);
  } catch (err) {
    if (errName(err) === "NotAllowedError" || errName(err) === "PermissionDeniedError") {
      notes.push("Camera permission denied.");
    } else if (errName(err) === "NotFoundError") {
      notes.push("No camera found (virtual cams need the driver active).");
    } else {
      notes.push(explainMediaError(err));
    }
  }

  try {
    audio = await requestMicOnly(deviceIds?.audioDeviceId);
  } catch (err) {
    if (errName(err) === "NotAllowedError" || errName(err) === "PermissionDeniedError") {
      notes.push("Microphone permission denied.");
    } else if (errName(err) === "NotFoundError") {
      notes.push("No microphone found.");
    } else {
      notes.push(explainMediaError(err));
    }
  }

  if (!video && !audio) {
    throw new DOMException(notes.join(" ") || "No camera or microphone available", "NotFoundError");
  }

  return composeCapturedMedia({
    video,
    audio,
    videoKind: video ? "camera" : "placeholder",
    note: notes.length ? notes.join(" ") : undefined,
  });
}
