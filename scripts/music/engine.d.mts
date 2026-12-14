export type Mood = "bright" | "warm" | "night" | "punchy";
export type MusicLayer =
  | "kick"
  | "hat"
  | "bass"
  | "pad"
  | "arp"
  | "lead"
  | "tick";
export type AccentType = "sting" | "tick" | "riser" | "hit" | "cadence";

/** What music knows of a slide: never a word, a name or a number's value. */
export interface MusicSlide {
  kind: string;
  startMs?: number;
  durationMs: number;
  hasNumber?: boolean;
}
export interface ScoreAccent {
  type: AccentType;
  atMs: number;
  lenMs: number;
  level: number;
}
export interface ScoreSection {
  role: "opener" | "body" | "closer";
  beats: number;
  bpm: number;
  chords: number[];
  layers: MusicLayer[];
  density: number;
  accents: ScoreAccent[];
}
export interface Score {
  version: 1;
  seed: number;
  mood: Mood;
  key: string;
  mode: "major" | "minor" | "dorian" | "mixolydian" | "lydian";
  bpm: number;
  motif: Array<{ step: number; at: number; len: number }>;
  master: { gainDb: number; ceilingDb: number };
  sections: ScoreSection[];
}
export interface Timeline {
  rate: number;
  startMs: number[];
  durMs: number[];
  starts: number[];
  lens: number[];
  totalMs: number;
  totalSamples: number;
}
export interface SectionRenderer {
  offset: number;
  length: number;
  rate: number;
  /** Every note scheduled for the section; `s` is its start sample in the section. */
  voices: Array<{ s: number }>;
  /** Writes the next `count` samples; returns how many were written. */
  render(left: Float32Array, right: Float32Array, count: number): number;
}

export declare const SCORE_VERSION: 1;
export declare const SAMPLE_RATE: number;
export declare const MOODS: readonly Mood[];
export declare const KEYS: readonly string[];
export declare const MODES: readonly string[];
export declare const LAYERS: readonly MusicLayer[];
export declare const ROLES: readonly string[];
export declare const ACCENT_TYPES: readonly AccentType[];
export declare const TARGET_LUFS: number;
export declare const PEAK_CEILING_DB: number;
export declare const MAX_SCORE_BYTES: number;
export declare const ENDING_QUIET_MS: number;
export declare const MAX_SECTIONS: number;
export declare const MAX_TRACK_MS: number;

export declare function createRng(seed: number): { s: number };
export declare function rngNext(r: { s: number }): number;
export declare function structureHash(structure: MusicSlide[]): number;
export declare function composeScore(
  structure: MusicSlide[],
  options?: { mood?: Mood | null; seed?: number | null },
): Score;
export declare function validateScore(score: unknown): {
  ok: boolean;
  errors: string[];
};
export declare function assertScore(score: unknown): Score;
export declare function scoreTimeline(score: Score, rate?: number): Timeline;
export declare function createSectionRenderer(
  score: Score,
  k: number,
  rate?: number,
): SectionRenderer;
export declare function renderSection(
  score: Score,
  k: number,
  rate?: number,
): { left: Float32Array; right: Float32Array; offset: number; length: number };
export declare function renderTrackRaw(
  score: Score,
  rate?: number,
): { left: Float32Array; right: Float32Array };
export declare function limit(
  left: Float32Array,
  right: Float32Array,
  rate?: number,
  ceilingDb?: number,
  lookaheadMs?: number,
  releaseMs?: number,
): number;
export declare function masterTrack(
  left: Float32Array,
  right: Float32Array,
  score: Score,
  rate?: number,
): void;
export declare function renderTrack(
  score: Score,
  rate?: number,
): { left: Float32Array; right: Float32Array };
export declare function measureLufs(
  left: Float32Array,
  right: Float32Array,
  rate?: number,
): number;
export declare function samplePeak(
  left: Float32Array,
  right: Float32Array,
): number;
export declare function calibrateScore(
  score: Score,
  rate?: number,
  targetLufs?: number,
): {
  score: Score;
  left: Float32Array;
  right: Float32Array;
  lufs: number;
  peakDb: number;
};
