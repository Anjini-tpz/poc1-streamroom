import {
  CODEC_OPUS,
  CODEC_VP8,
  FLAG_KEYFRAME,
  TYPE_AUDIO,
  TYPE_VIDEO,
  encodeConfig,
  encodeFrame,
  type StreamConfigPayload,
} from "./protocol";

const DEFAULT_W = 640;
const DEFAULT_H = 360;
const SCREEN_MAX_W = 1280;
const SCREEN_MAX_H = 720;
const VIDEO_BITRATE = 1_500_000;
const AUDIO_BITRATE = 64_000;
const TARGET_FPS = 30;
const KEYFRAME_EVERY = 60; // ~2s at 30fps

function assertWebCodecsSupport() {
  if (typeof VideoEncoder === "undefined" || typeof AudioEncoder === "undefined") {
    throw new Error("WebCodecs VideoEncoder/AudioEncoder not available — use Chromium.");
  }
  if (typeof MediaStreamTrackProcessor === "undefined") {
    throw new Error("MediaStreamTrackProcessor not available — use Chromium.");
  }
}

function encodeSize(track: MediaStreamTrack): { width: number; height: number } {
  const s = track.getSettings();
  const isScreen = track.contentHint === "detail" || /screen|window|web-contents|display/i.test(track.label);
  const maxW = isScreen ? SCREEN_MAX_W : DEFAULT_W;
  const maxH = isScreen ? SCREEN_MAX_H : DEFAULT_H;
  const width = Math.min(s.width || maxW, maxW);
  const height = Math.min(s.height || maxH, maxH);
  // VP8 encoders prefer even dimensions
  return { width: width - (width % 2), height: height - (height % 2) };
}

/**
 * Publish VP8 + Opus over POC1 binary WSS using WebCodecs.
 * Supports live track swap (camera ↔ screen) via replaceMediaStream().
 */
export class StreamPublisher {
  private ws: WebSocket | null = null;
  private seq = 0n;
  private stopped = false;
  private videoEncoder: VideoEncoder | null = null;
  private audioEncoder: AudioEncoder | null = null;
  private videoReader: ReadableStreamDefaultReader<VideoFrame> | null = null;
  private audioReader: ReadableStreamDefaultReader<AudioData> | null = null;
  private videoFrames = 0;
  private pumps: Promise<void>[] = [];

  constructor(
    private mediaStream: MediaStream,
    private streamId: string,
    private wsUrl: string,
  ) {}

  public onClose: ((clean: boolean) => void) | null = null;
  public onMessage: ((data: string) => void) | null = null;

  async start() {
    assertWebCodecsSupport();
    this.stopped = false;

    this.ws = new WebSocket(this.wsUrl);
    this.ws.binaryType = "arraybuffer";
    this.ws.onclose = (evt) => {
      if (!this.stopped && this.onClose) {
        this.onClose(evt.wasClean);
      }
    };
    this.ws.onmessage = (evt) => {
      if (typeof evt.data === "string" && this.onMessage) {
        this.onMessage(evt.data);
      }
    };
    await new Promise<void>((resolve, reject) => {
      if (!this.ws) return reject(new Error("no ws"));
      this.ws.onopen = () => resolve();
      this.ws.onerror = () => reject(new Error("websocket failed"));
    });

    await this.startEncoders(this.mediaStream);
  }

  /** Swap camera/screen/mic tracks without tearing down the gateway session. */
  async replaceMediaStream(stream: MediaStream) {
    this.mediaStream = stream;
    await this.stopEncodersOnly();
    this.stopped = false;
    await this.startEncoders(stream);
  }

  private async startEncoders(stream: MediaStream) {
    const videoTrack = stream.getVideoTracks()[0];
    const audioTrack = stream.getAudioTracks()[0];
    if (!videoTrack) throw new Error("No video track to encode (placeholder required for mic-only)");

    const { width, height } = encodeSize(videoTrack);
    const sampleRate = audioTrack ? 48000 : 0;
    const numberOfChannels = audioTrack ? Math.min(2, audioTrack.getSettings().channelCount || 1) : 0;

    const config: StreamConfigPayload = {
      video: {
        codec: "vp8",
        codedWidth: width || DEFAULT_W,
        codedHeight: height || DEFAULT_H,
      },
    };
    if (audioTrack) {
      config.audio = {
        codec: "opus",
        sampleRate: sampleRate || 48000,
        numberOfChannels: numberOfChannels || 1,
      };
    }

    this.videoFrames = 0;
    this.sendConfig(config);
    this.setupVideoEncoder(videoTrack, config.video.codedWidth, config.video.codedHeight);
    if (audioTrack && config.audio) {
      this.setupAudioEncoder(audioTrack, config.audio.sampleRate, config.audio.numberOfChannels);
    }
  }

  private nextSeq() {
    this.seq += 1n;
    return this.seq;
  }

  private sendBinary(buf: ArrayBuffer) {
    if (this.stopped || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(buf);
  }

  private sendConfig(config: StreamConfigPayload) {
    this.sendBinary(
      encodeConfig({
        streamId: this.streamId,
        seq: this.nextSeq(),
        tsMs: BigInt(Date.now()),
        config,
      }),
    );
  }

  private setupVideoEncoder(track: MediaStreamTrack, width: number, height: number) {
    this.videoEncoder = new VideoEncoder({
      output: (chunk) => {
        const payload = new Uint8Array(chunk.byteLength);
        chunk.copyTo(payload);
        const isKey = chunk.type === "key";
        this.sendBinary(
          encodeFrame({
            streamId: this.streamId,
            seq: this.nextSeq(),
            tsMs: BigInt(Math.max(0, Math.floor(chunk.timestamp / 1000))),
            codec: CODEC_VP8,
            msgType: TYPE_VIDEO,
            flags: isKey ? FLAG_KEYFRAME : 0,
            payload,
          }),
        );
      },
      error: (e) => console.error("VideoEncoder error", e),
    });

    this.videoEncoder.configure({
      codec: "vp8",
      width,
      height,
      bitrate: VIDEO_BITRATE,
      framerate: TARGET_FPS,
      latencyMode: "realtime",
    });

    const processor = new MediaStreamTrackProcessor<VideoFrame>({ track });
    this.videoReader = processor.readable.getReader();
    this.pumps.push(this.pumpVideo());
  }

  private async pumpVideo() {
    const reader = this.videoReader;
    const encoder = this.videoEncoder;
    if (!reader || !encoder) return;

    try {
      while (!this.stopped) {
        const { value: frame, done } = await reader.read();
        if (done || !frame) break;
        try {
          if (encoder.state !== "configured") {
            frame.close();
            continue;
          }
          if (encoder.encodeQueueSize > 4) {
            frame.close();
            continue;
          }
          const keyFrame = this.videoFrames % KEYFRAME_EVERY === 0;
          this.videoFrames += 1;
          encoder.encode(frame, { keyFrame });
        } finally {
          frame.close();
        }
      }
    } catch (err) {
      if (!this.stopped) console.error("video pump", err);
    }
  }

  private setupAudioEncoder(track: MediaStreamTrack, sampleRate: number, numberOfChannels: number) {
    let configured = false;
    this.audioEncoder = new AudioEncoder({
      output: (chunk) => {
        const payload = new Uint8Array(chunk.byteLength);
        chunk.copyTo(payload);
        this.sendBinary(
          encodeFrame({
            streamId: this.streamId,
            seq: this.nextSeq(),
            tsMs: BigInt(Math.max(0, Math.floor(chunk.timestamp / 1000))),
            codec: CODEC_OPUS,
            msgType: TYPE_AUDIO,
            flags: 0,
            payload,
          }),
        );
      },
      error: (e) => console.error("AudioEncoder error", e),
    });

    const processor = new MediaStreamTrackProcessor<AudioData>({ track });
    this.audioReader = processor.readable.getReader();
    this.pumps.push(
      (async () => {
        const reader = this.audioReader;
        const encoder = this.audioEncoder;
        if (!reader || !encoder) return;
        try {
          while (!this.stopped) {
            const { value: data, done } = await reader.read();
            if (done || !data) break;
            try {
              if (!configured) {
                encoder.configure({
                  codec: "opus",
                  sampleRate: data.sampleRate || sampleRate || 48000,
                  numberOfChannels: data.numberOfChannels || numberOfChannels || 1,
                  bitrate: AUDIO_BITRATE,
                });
                configured = true;
              }
              if (encoder.state !== "configured" || encoder.encodeQueueSize > 8) {
                data.close();
                continue;
              }
              encoder.encode(data);
            } finally {
              data.close();
            }
          }
        } catch (err) {
          if (!this.stopped) console.error("audio pump", err);
        }
      })(),
    );
  }

  private async stopEncodersOnly() {
    this.stopped = true;
    try {
      await this.videoReader?.cancel();
    } catch {
      /* ignore */
    }
    try {
      await this.audioReader?.cancel();
    } catch {
      /* ignore */
    }
    this.videoReader = null;
    this.audioReader = null;
    this.pumps = [];

    try {
      this.videoEncoder?.close();
    } catch {
      /* ignore */
    }
    try {
      this.audioEncoder?.close();
    } catch {
      /* ignore */
    }
    this.videoEncoder = null;
    this.audioEncoder = null;
  }

  stop() {
    void this.stopEncodersOnly();
    try {
      this.ws?.close();
    } catch {
      /* ignore */
    }
    this.ws = null;
  }
}
