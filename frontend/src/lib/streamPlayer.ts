import {
  CODEC_OPUS,
  CODEC_VP8,
  TYPE_AUDIO,
  TYPE_CONFIG,
  TYPE_VIDEO,
  decodeConfig,
  decodeFrame,
  type DecodedFrame,
  type StreamConfigPayload,
} from "./protocol";

type PlayerCallbacks = {
  onSeq?: (seq: string) => void;
  onError?: (message: string) => void;
};

/**
 * Per-stream WebCodecs decode path: VideoDecoder → canvas, AudioDecoder → AudioContext.
 */
export class StreamTilePlayer {
  private videoDecoder: VideoDecoder | null = null;
  private audioDecoder: AudioDecoder | null = null;
  private audioCtx: AudioContext | null = null;
  private config: StreamConfigPayload | null = null;
  private hasKeyframe = false;
  private closed = false;
  private joinPerf = performance.now();
  private joinWall = Date.now();
  private nextAudioTime = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    private callbacks: PlayerCallbacks = {},
  ) {}

  handleBinary(buf: ArrayBuffer) {
    if (this.closed) return;
    const frame = decodeFrame(buf);
    if (!frame) return;
    this.callbacks.onSeq?.(String(frame.seq));

    if (frame.msgType === TYPE_CONFIG) {
      const cfg = decodeConfig(frame);
      if (cfg) void this.applyConfig(cfg);
      return;
    }

    if (!this.config) return;

    if (frame.msgType === TYPE_VIDEO && frame.codec === CODEC_VP8) {
      this.handleVideo(frame);
      return;
    }
    if (frame.msgType === TYPE_AUDIO && frame.codec === CODEC_OPUS) {
      this.handleAudio(frame);
    }
  }

  private async applyConfig(cfg: StreamConfigPayload) {
    this.config = cfg;
    this.hasKeyframe = false;
    this.closeDecodersOnly();

    if (typeof VideoDecoder === "undefined") {
      this.callbacks.onError?.("VideoDecoder unavailable — use Chromium");
      return;
    }

    const ctx = this.canvas.getContext("2d", { alpha: false });
    this.videoDecoder = new VideoDecoder({
      output: (videoFrame) => {
        try {
          if (!ctx) return;
          const w = this.canvas.width;
          const h = this.canvas.height;
          ctx.drawImage(videoFrame, 0, 0, w, h);
        } finally {
          videoFrame.close();
        }
      },
      error: (e) => this.callbacks.onError?.(`VideoDecoder: ${e.message}`),
    });
    this.videoDecoder.configure({
      codec: cfg.video.codec || "vp8",
      codedWidth: cfg.video.codedWidth,
      codedHeight: cfg.video.codedHeight,
    });
    this.canvas.width = cfg.video.codedWidth;
    this.canvas.height = cfg.video.codedHeight;

    if (cfg.audio && typeof AudioDecoder !== "undefined") {
      this.audioCtx = this.audioCtx || new AudioContext();
      if (this.audioCtx.state === "suspended") {
        void this.audioCtx.resume().catch(() => undefined);
      }
      this.nextAudioTime = this.audioCtx.currentTime;

      this.audioDecoder = new AudioDecoder({
        output: (audioData) => {
          try {
            this.enqueueAudio(audioData);
          } finally {
            audioData.close();
          }
        },
        error: (e) => this.callbacks.onError?.(`AudioDecoder: ${e.message}`),
      });
      this.audioDecoder.configure({
        codec: cfg.audio.codec || "opus",
        sampleRate: cfg.audio.sampleRate,
        numberOfChannels: cfg.audio.numberOfChannels,
      });
    }
  }

  private handleVideo(frame: DecodedFrame) {
    if (!this.videoDecoder || this.videoDecoder.state !== "configured") return;
    if (!this.hasKeyframe) {
      if (!frame.isKeyframe) return;
      this.hasKeyframe = true;
    }
    try {
      const chunk = new EncodedVideoChunk({
        type: frame.isKeyframe ? "key" : "delta",
        timestamp: Number(frame.tsMs) * 1000,
        data: frame.payload,
      });
      this.videoDecoder.decode(chunk);
    } catch (err) {
      this.callbacks.onError?.(err instanceof Error ? err.message : String(err));
    }
  }

  private handleAudio(frame: DecodedFrame) {
    if (!this.audioDecoder || this.audioDecoder.state !== "configured") return;
    try {
      const chunk = new EncodedAudioChunk({
        type: "key",
        timestamp: Number(frame.tsMs) * 1000,
        data: frame.payload,
      });
      this.audioDecoder.decode(chunk);
    } catch (err) {
      this.callbacks.onError?.(err instanceof Error ? err.message : String(err));
    }
  }

  /** POC-quality scheduling: play ASAP with light pacing via AudioContext clock. */
  private enqueueAudio(audioData: AudioData) {
    if (!this.audioCtx) return;
    const channels = audioData.numberOfChannels;
    const frames = audioData.numberOfFrames;
    const rate = audioData.sampleRate;
    const buffer = this.audioCtx.createBuffer(channels, frames, rate);
    for (let ch = 0; ch < channels; ch++) {
      const plane = new Float32Array(frames);
      audioData.copyTo(plane, { planeIndex: ch, format: "f32-planar" });
      buffer.copyToChannel(plane, ch);
    }
    const src = this.audioCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.audioCtx.destination);
    const startAt = Math.max(this.audioCtx.currentTime + 0.02, this.nextAudioTime);
    src.start(startAt);
    this.nextAudioTime = startAt + buffer.duration;

    // Keep wall-clock join anchors for future sync improvements
    void this.joinPerf;
    void this.joinWall;
  }

  private closeDecodersOnly() {
    try {
      this.videoDecoder?.close();
    } catch {
      /* ignore */
    }
    try {
      this.audioDecoder?.close();
    } catch {
      /* ignore */
    }
    this.videoDecoder = null;
    this.audioDecoder = null;
  }

  close() {
    this.closed = true;
    this.closeDecodersOnly();
    try {
      void this.audioCtx?.close();
    } catch {
      /* ignore */
    }
    this.audioCtx = null;
  }
}
