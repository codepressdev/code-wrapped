export type Mood = "bright" | "warm" | "night" | "punchy";
export type MusicLayer =
  | "kick"
  | "snare"
  | "hat"
  | "perc"
  | "bass"
  | "pad"
  | "keys"
  | "arp"
  | "lead";
export type AccentType = "sting" | "impact" | "fill" | "hit" | "cadence";
export type ArrangementPart =
  | "intro"
  | "build"
  | "drop"
  | "breakdown"
  | "outro";

/** What music knows of a slide: never a word, a name or a number's value. */
export interface MusicSlide {
  kind: string;
  startMs?: number;
  durationMs: number;
  hasNumber?: boolean;
}
/** A one-off moment in a section, on a beat counted from the section's start. */
export interface ScoreAccent {
  type: AccentType;
  beat: number;
  level: number;
}
export interface ScoreSection {
  role: "opener" | "body" | "closer";
  /** Where the section sits in the arrangement. */
  part: ArrangementPart;
  /** Whole 4/4 bars at the score's tempo (a multiple of 1/16 only when a cut is too short for whole bars). */
  bars: number;
  /** One chord degree (1-7) per bar. */
  chords: number[];
  layers: MusicLayer[];
  density: number;
  accents: ScoreAccent[];
}
/** One hit of a pattern: its position in beats (on eighths of a beat), then its numbers. */
export type Hit = number[];
/** A subtractive voice: oscillators [wave index 0-3, semitones, cents, level], envelope, filter, sends. */
export interface SynthPatch {
  type: "synth";
  osc: Array<[number, number, number, number]>;
  a?: number;
  d?: number;
  s?: number;
  r?: number;
  cut?: number;
  res?: number;
  fa?: number;
  fd?: number;
  key?: number;
  vib?: number;
  vibHz?: number;
  vibDelay?: number;
  amp?: number;
  rv?: number;
  dl?: number;
  duck?: number;
}
/** A two-operator FM voice (electric piano, bells). */
export interface FmPatch {
  type: "fm";
  ratio?: number;
  i0?: number;
  i1?: number;
  id?: number;
  tine?: number;
  tineRatio?: number;
  tineD?: number;
  a?: number;
  d?: number;
  s?: number;
  r?: number;
  lp?: number;
  vib?: number;
  vibHz?: number;
  amp?: number;
  rv?: number;
  dl?: number;
  duck?: number;
}
/** A kick drum: a falling sine, a click and drive. */
export interface KickPatch {
  type: "kick";
  f0?: number;
  f1?: number;
  pd?: number;
  dec?: number;
  click?: number;
  drive?: number;
  amp?: number;
}
/** Shaped noise through a filter (mode 0 low, 1 band, 2 high), with an optional pitched body. */
export interface NoisePatch {
  type: "noise";
  mode?: number;
  cut?: number;
  q?: number;
  a?: number;
  d?: number;
  r?: number;
  tone?: number;
  toneHz?: number;
  toneEnd?: number;
  toneD?: number;
  bursts?: number;
  gap?: number;
  amp?: number;
  rv?: number;
  dl?: number;
}
/**
 * A style: everything a track's sound is made of, as numbers, true/false and
 * names from fixed lists. A score carries a built-in `mood` or a `style`.
 */
export interface Style {
  tonics: string[];
  /** Modes to pick from; or `scale` instead. */
  modes?: Array<"major" | "minor" | "dorian" | "mixolydian" | "lydian">;
  /** A scale of its own: 5 to 8 rising semitones from 0. */
  scale?: number[];
  /** [slowest, fastest] bpm, within 60-180. */
  tempo: [number, number];
  swing: number;
  human: number;
  progs: number[][];
  alts: number[][];
  maxDensity: number;
  parts: Record<ArrangementPart, MusicLayer[]>;
  openParts: ArrangementPart[];
  crackle: boolean;
  pad: SynthPatch;
  padSteps: number[];
  padLo: number;
  arp: SynthPatch;
  arpSteps: number[];
  arpLo: number;
  bass: SynthPatch;
  bassPat: Hit[];
  keys: SynthPatch | FmPatch;
  keysPat: Hit[];
  keysSteps: number[];
  keysLo: number;
  lead: SynthPatch;
  leadLo: number;
  bell: FmPatch;
  kick: KickPatch;
  kickPat: Hit[][];
  snare: NoisePatch;
  snarePat: Hit[];
  hat: NoisePatch;
  open: NoisePatch;
  hatPats: Hit[][];
  openPat: Hit[];
  perc: NoisePatch;
  percPat: Hit[];
  crash: NoisePatch;
  room: number;
  damp: number;
  wet: number;
  delayBeats: number;
  fb: number;
  duck: number;
  duckS: number;
  tone: number;
  comp: number;
}
export interface Score {
  version: 2;
  seed: number;
  /** A built-in mood; a score has this or `style`. */
  mood?: Mood;
  /** A style of the person's own, written out in full; a score has this or `mood`. */
  style?: Style;
  key: string;
  /** "scale" when the style has a scale of its own. */
  mode: "major" | "minor" | "dorian" | "mixolydian" | "lydian" | "scale";
  /** The one tempo of the whole track. */
  bpm: number;
  motif: Array<{ step: number; at: number; len: number }>;
  master: { gainDb: number; ceilingDb: number };
  sections: ScoreSection[];
}
export interface Timeline {
  rate: number;
  bpm: number;
  beats: number;
  startBeat: number[];
  startMs: number[];
  durMs: number[];
  starts: number[];
  lens: number[];
  totalMs: number;
  totalSamples: number;
}
export interface TrackRenderer {
  /** The sample the renderer starts at. */
  offset: number;
  /** How many samples are left from `offset`. */
  length: number;
  rate: number;
  /** Each section's first sample. */
  starts: number[];
  /** Every note of the track; it sounds from sample `s` until sample `end`. */
  voices: Array<{ s: number; end: number }>;
  /** Writes the next `count` samples (fewer at the end); returns how many were written. */
  render(left: Float32Array, right: Float32Array, count: number): number;
}

export declare const SCORE_VERSION: 2;
export declare const SAMPLE_RATE: number;
export declare const MOODS: readonly Mood[];
export declare const KEYS: readonly string[];
export declare const MODES: readonly string[];
export declare const PARTS: readonly ArrangementPart[];
export declare const LAYERS: readonly MusicLayer[];
export declare const ROLES: readonly string[];
export declare const ACCENT_TYPES: readonly AccentType[];
export declare const PATCH_TYPES: readonly string[];
export declare const WAVES: readonly string[];
/** The slowest and fastest tempo a style may ask for. */
export declare const STYLE_TEMPO: readonly [number, number];
export declare const TARGET_LUFS: number;
export declare const PEAK_CEILING_DB: number;
export declare const MAX_SCORE_BYTES: number;
export declare const ENDING_QUIET_MS: number;
export declare const MAX_SECTIONS: number;
export declare const MAX_TRACK_MS: number;
/** The longest cut that is a trailer, and the short video cut's cap, in ms. */
export declare const TRAILER_MAX_MS: number;
/** The smallest step a section's bars may take. */
export declare const BAR_STEP: number;

export declare function createRng(seed: number): { s: number };
export declare function rngNext(r: { s: number }): number;
/** One 4/4 bar at `bpm`, in ms. */
export declare function barMs(bpm: number): number;
/** Bars per hold: each the nearest whole bars, at most `capMs` in all, at least `floorMs` each. */
export declare function snapBars(
  durations: number[],
  bpm: number,
  capMs: number,
  floorMs: number,
): number[];
export declare function composeScore(
  structure: MusicSlide[],
  options: (
    | { mood: Mood; style?: undefined }
    | { style: Style | Record<string, unknown>; mood?: undefined }
  ) & {
    seed: number;
    capMs?: number;
    floorMs?: number;
  },
): Score;
/** Checks a style: every problem, by field, never the value found. */
export declare function validateStyle(style: unknown): {
  ok: boolean;
  errors: string[];
};
/** A valid style written out in full, in a fixed order, defaults filled in. */
export declare function normalizeStyle(style: Style): Style;
/** A built-in mood as a style. */
export declare function builtinStyle(mood: string): Style;
export declare function validateScore(score: unknown): {
  ok: boolean;
  errors: string[];
};
export declare function assertScore(score: unknown): Score;
export declare function scoreTimeline(score: Score, rate?: number): Timeline;
export declare function createTrackRenderer(
  score: Score,
  rate?: number,
  options?: { fromSample?: number; loop?: boolean },
): TrackRenderer;
/** The bars the deck repeats past the body, in samples, both on bar lines. */
export declare function loopRegion(
  score: Score,
  rate?: number,
): { start: number; end: number };
export declare const ACCENT_MS: number;
/** A short accent in the score's own sound, ACCENT_MS long. */
export declare function renderAccent(
  score: Score,
  rate?: number,
  level?: number,
): { left: Float32Array; right: Float32Array };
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
