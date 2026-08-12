/// <reference types="vite/client" />

/** Minimal WebCodecs / Insertable Streams typings used by POC1 publisher. */
interface MediaStreamTrackProcessorInit {
  track: MediaStreamTrack;
}

declare class MediaStreamTrackProcessor<T = VideoFrame> {
  constructor(init: MediaStreamTrackProcessorInit);
  readonly readable: ReadableStream<T>;
}

interface AudioEncoderConfig {
  codec: string;
  sampleRate: number;
  numberOfChannels: number;
  bitrate?: number;
}

interface AudioData {
  readonly timestamp: number;
  readonly numberOfFrames: number;
  readonly numberOfChannels: number;
  readonly sampleRate: number;
  close(): void;
}

interface EncodedAudioChunk {
  readonly type: "key" | "delta";
  readonly timestamp: number;
  readonly byteLength: number;
  copyTo(destination: AllowSharedBufferSource): void;
}

interface AudioEncoderSupport {
  supported: boolean;
  config: AudioEncoderConfig;
}

declare class AudioEncoder {
  constructor(init: {
    output: (chunk: EncodedAudioChunk, meta?: EncodedAudioChunkMetadata) => void;
    error: (e: DOMException) => void;
  });
  configure(config: AudioEncoderConfig): void;
  encode(data: AudioData): void;
  flush(): Promise<void>;
  close(): void;
  readonly state: "unconfigured" | "configured" | "closed";
  readonly encodeQueueSize: number;
  static isConfigSupported(config: AudioEncoderConfig): Promise<AudioEncoderSupport>;
}

interface EncodedAudioChunkMetadata {
  decoderConfig?: { codec: string; sampleRate?: number; numberOfChannels?: number; description?: BufferSource };
}
