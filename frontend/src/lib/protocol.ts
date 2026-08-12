/** POC1 binary frame protocol (version 2 = WebCodecs VP8 + Opus) */

export const MAGIC = 0x31504f43; // POC1
export const PROTOCOL_VERSION = 2;

export const TYPE_VIDEO = 1;
export const TYPE_AUDIO = 2;
export const TYPE_CONFIG = 3;

export const CODEC_JPEG = 1; // legacy spike
export const CODEC_VP8 = 2;
export const CODEC_OPUS = 3;

export const FLAG_KEYFRAME = 1 << 0;

export const HEADER_LEN = 44;

export type StreamConfigPayload = {
  video: {
    codec: string;
    codedWidth: number;
    codedHeight: number;
  };
  audio?: {
    codec: string;
    sampleRate: number;
    numberOfChannels: number;
  };
};

export type DecodedFrame = {
  version: number;
  msgType: number;
  seq: bigint;
  tsMs: bigint;
  codec: number;
  flags: number;
  streamId: string;
  payload: Uint8Array;
  isKeyframe: boolean;
};

function uuidToBytes(id: string): Uint8Array {
  const hex = id.replace(/-/g, "");
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function bytesToUuid(bytes: Uint8Array): string {
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function encodeFrame(opts: {
  streamId: string;
  seq: bigint;
  tsMs: bigint;
  codec: number;
  payload: Uint8Array;
  msgType?: number;
  flags?: number;
  version?: number;
}): ArrayBuffer {
  const buf = new ArrayBuffer(HEADER_LEN + opts.payload.byteLength);
  const view = new DataView(buf);
  const u8 = new Uint8Array(buf);
  view.setUint32(0, MAGIC, true);
  view.setUint8(4, opts.version ?? PROTOCOL_VERSION);
  view.setUint8(5, opts.msgType ?? TYPE_VIDEO);
  view.setBigUint64(6, opts.seq, true);
  view.setBigUint64(14, opts.tsMs, true);
  view.setUint8(22, opts.codec);
  view.setUint8(23, opts.flags ?? 0);
  u8.set(uuidToBytes(opts.streamId), 24);
  view.setUint32(40, opts.payload.byteLength, true);
  u8.set(opts.payload, HEADER_LEN);
  return buf;
}

export function decodeFrame(buf: ArrayBuffer): DecodedFrame | null {
  if (buf.byteLength < HEADER_LEN) return null;
  const view = new DataView(buf);
  if (view.getUint32(0, true) !== MAGIC) return null;
  const version = view.getUint8(4);
  const msgType = view.getUint8(5);
  const seq = view.getBigUint64(6, true);
  const tsMs = view.getBigUint64(14, true);
  const codec = view.getUint8(22);
  const flags = view.getUint8(23);
  const streamId = bytesToUuid(new Uint8Array(buf, 24, 16));
  const len = view.getUint32(40, true);
  if (HEADER_LEN + len > buf.byteLength) return null;
  return {
    version,
    msgType,
    seq,
    tsMs,
    codec,
    flags,
    streamId,
    payload: new Uint8Array(buf, HEADER_LEN, len),
    isKeyframe: (flags & FLAG_KEYFRAME) !== 0,
  };
}

export function encodeConfig(opts: {
  streamId: string;
  seq: bigint;
  tsMs: bigint;
  config: StreamConfigPayload;
}): ArrayBuffer {
  const json = new TextEncoder().encode(JSON.stringify(opts.config));
  return encodeFrame({
    streamId: opts.streamId,
    seq: opts.seq,
    tsMs: opts.tsMs,
    codec: 0,
    msgType: TYPE_CONFIG,
    flags: 0,
    payload: json,
  });
}

export function decodeConfig(frame: DecodedFrame): StreamConfigPayload | null {
  if (frame.msgType !== TYPE_CONFIG) return null;
  try {
    return JSON.parse(new TextDecoder().decode(frame.payload)) as StreamConfigPayload;
  } catch {
    return null;
  }
}
