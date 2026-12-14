import type { MusicSlide, Mood, Score } from "./engine.mjs";
import type { CutPlan, DeckSlide } from "../code_wrapped.mjs";

export * from "./engine.mjs";
export { encodeWav, writeWav } from "./wav.mjs";

export interface MusicResult {
  score: Score;
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
  lufs: number;
  peakDb: number;
  durationMs: number;
}
export declare function structureFromPlan(
  plan: CutPlan,
  slides: DeckSlide[],
): MusicSlide[];
export declare function structureFromSlides(slides: DeckSlide[]): MusicSlide[];
export declare function musicForStructure(
  structure: MusicSlide[],
  options?: { mood?: Mood; seed?: number; score?: Score; sampleRate?: number },
): MusicResult;
export declare function formatScore(score: Score): string;
