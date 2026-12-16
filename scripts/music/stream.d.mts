import type { Score, TrackRenderer } from "./engine.mjs";

export declare const STREAM_SLICE_S: number;
export declare const STREAM_DRIFT_S: number;

/** What the stream needs of an AudioContext (the package has no DOM types). */
export interface StreamNode {
  connect(to: unknown): unknown;
  disconnect(): void;
}
export interface StreamParam {
  value: number;
  setValueAtTime(v: number, t: number): unknown;
  linearRampToValueAtTime(v: number, t: number): unknown;
  cancelScheduledValues(t: number): unknown;
}
export interface StreamBuffer {
  length: number;
  copyToChannel(data: Float32Array, channel: number): void;
}
export interface StreamSource extends StreamNode {
  buffer: StreamBuffer | null;
  onended: (() => void) | null;
  start(when?: number): void;
  stop(when?: number): void;
}
export interface StreamContext {
  sampleRate: number;
  currentTime: number;
  state: string;
  outputLatency?: number;
  baseLatency?: number;
  createGain(): StreamNode & { gain: StreamParam };
  createBuffer(channels: number, length: number, rate: number): StreamBuffer;
  createBufferSource(): StreamSource;
}

export interface StreamEngine {
  createTrackRenderer(
    score: Score,
    rate?: number,
    options?: { fromSample?: number; loop?: boolean },
  ): TrackRenderer;
  renderAccent(
    score: Score,
    rate?: number,
    level?: number,
  ): { left: Float32Array; right: Float32Array };
}

export interface Stream {
  pump(more: () => boolean): number;
  nav(): number;
  stop(): void;
  heard(): number | null;
  posAt(t: number): number | null;
  readonly started: boolean;
  readonly dead: boolean;
  readonly from: number;
  timeline(): Array<{ at: number; F: number; n: number; pos: number }>;
  accents(): number[];
}

export declare function createStream(options: {
  engine: StreamEngine;
  score: Score;
  ctx: StreamContext;
  sink: unknown;
  from?: number;
  deck?: () => number | null;
  onstart?: () => void;
  fadeIn?: boolean;
}): Stream;
