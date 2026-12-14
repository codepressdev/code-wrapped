// Original music for a deck, from its slide structure alone (Node side).
//
// engine.mjs composes and renders; wav.mjs writes the file; this module joins
// them: structure in, a calibrated score and samples out.
import {
  calibrateScore,
  composeScore,
  assertScore,
  SAMPLE_RATE,
  scoreTimeline,
} from "./engine.mjs";

export {
  calibrateScore,
  composeScore,
  createSectionRenderer,
  limit,
  MAX_SCORE_BYTES,
  measureLufs,
  MOODS,
  renderSection,
  renderTrack,
  scoreTimeline,
  validateScore,
} from "./engine.mjs";
export { encodeWav, writeWav } from "./wav.mjs";

/**
 * The structure of a cut: for each planned slide its kind, start and hold in
 * ms (from the frame plan) and whether the slide counts a number up. Nothing
 * else of the slides is read.
 */
export function structureFromPlan(plan, slides) {
  return plan.segments.map((seg) => ({
    kind: seg.kind,
    startMs: (seg.firstFrame * 1000) / plan.fps,
    durationMs: (seg.frames * 1000) / plan.fps,
    hasNumber: slides[seg.slide].number !== null,
  }));
}

/** The structure of every slide held for its own time, back to back. */
export function structureFromSlides(slides) {
  let at = 0;
  return slides.map((s) => {
    const item = {
      kind: s.kind,
      startMs: at,
      durationMs: s.durationMs,
      hasNumber: s.number !== null && s.number !== undefined,
    };
    at += s.durationMs;
    return item;
  });
}

/**
 * Composes (or takes `options.score`), measures and levels the music for a
 * structure. Returns { score, left, right, sampleRate, lufs, peakDb, durationMs }.
 * With a score, `mood` and `seed` are ignored; its gain is measured again so an
 * edited score is always at -14 LUFS.
 */
export function musicForStructure(structure, options = {}) {
  const rate = options.sampleRate ?? SAMPLE_RATE;
  const start = options.score
    ? assertScore(options.score)
    : composeScore(structure, { mood: options.mood, seed: options.seed });
  const done = calibrateScore(start, rate);
  return {
    score: done.score,
    left: done.left,
    right: done.right,
    sampleRate: rate,
    lufs: done.lufs,
    peakDb: done.peakDb,
    durationMs: scoreTimeline(done.score, rate).totalMs,
  };
}

/** A score as readable JSON: the header on a few lines, one line per section. */
export function formatScore(score) {
  const head = { ...score, motif: "@motif", sections: "@sections" };
  return JSON.stringify(head, null, 2)
    .replace(
      '"@motif"',
      `[\n    ${score.motif.map((n) => JSON.stringify(n)).join(",\n    ")}\n  ]`,
    )
    .replace(
      '"@sections"',
      `[\n    ${score.sections.map((s) => JSON.stringify(s)).join(",\n    ")}\n  ]`,
    );
}
