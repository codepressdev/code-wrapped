// Original music for a deck, from its slide structure alone (Node side).
//
// engine.mjs composes and renders; wav.mjs writes the file; this module joins
// them: structure in, a calibrated score and samples out.
import {
  calibrateScore,
  composeScore,
  assertScore,
  MAX_TRACK_MS,
  SAMPLE_RATE,
  scoreTimeline,
} from "./engine.mjs";
import { FULL_CAP_MS, MIN_SLIDE_MS, SHORT_CAP_MS } from "../video/schedule.mjs";

export {
  barMs,
  builtinStyle,
  calibrateScore,
  composeScore,
  createTrackRenderer,
  limit,
  MAX_SCORE_BYTES,
  measureLufs,
  MOODS,
  normalizeStyle,
  renderTrack,
  scoreTimeline,
  snapBars,
  validateScore,
  validateStyle,
} from "./engine.mjs";

/**
 * How each cut's holds are snapped to the bar grid: the most it may last and
 * the least a slide is shown, in ms, read from the video schedule so the
 * music and the frame plan always agree. The deck keeps every slide's own hold,
 * snapped to whole bars, up to the engine's limit.
 */
export const CUT_LIMITS = Object.freeze({
  full: Object.freeze({ capMs: FULL_CAP_MS, floorMs: MIN_SLIDE_MS }),
  short: Object.freeze({ capMs: SHORT_CAP_MS, floorMs: MIN_SLIDE_MS }),
  deck: Object.freeze({ capMs: MAX_TRACK_MS, floorMs: 0 }),
});

/** Each section's hold in ms: whole bars at the score's one tempo. */
export function scoreHolds(score) {
  return scoreTimeline(score).durMs;
}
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
 * structure, its holds snapped to whole bars within `capMs` and not under
 * `floorMs` (see CUT_LIMITS). Returns { score, left, right, sampleRate, lufs,
 * peakDb, durationMs }; the score's sections give the snapped holds. The
 * sound is `mood` (a built-in name) or `style` (a style object, see
 * validateStyle). With a score, `mood`, `style` and `seed` are ignored, its bars define the holds and it needs
 * one section per slide; its gain is measured again so an edited score is
 * always at -14 LUFS.
 */
export function musicForStructure(structure, options = {}) {
  const rate = options.sampleRate ?? SAMPLE_RATE;
  if (options.score) {
    assertScore(options.score);
    if (options.score.sections.length !== structure.length)
      throw new Error(
        `the score has ${options.score.sections.length} sections but there are ${structure.length} slides`,
      );
  }
  const start = options.score
    ? options.score
    : composeScore(structure, {
        ...(options.style ? { style: options.style } : { mood: options.mood }),
        seed: options.seed,
        capMs: options.capMs,
        floorMs: options.floorMs,
      });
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
  if (score.style) head.style = "@style";
  return JSON.stringify(head, null, 2)
    .replace('"@style"', () => formatStyle(score.style).replace(/\n/g, "\n  "))
    .replace(
      '"@motif"',
      `[\n    ${score.motif.map((n) => JSON.stringify(n)).join(",\n    ")}\n  ]`,
    )
    .replace(
      '"@sections"',
      `[\n    ${score.sections.map((s) => JSON.stringify(s)).join(",\n    ")}\n  ]`,
    );
}

/**
 * A style as readable JSON: one field per line, each instrument on a few
 * lines and each pattern hit or progression on one.
 */
export function formatStyle(style) {
  const inline = (v) => JSON.stringify(v);
  const lines = Object.keys(style).map((k) => {
    const v = style[k];
    let text;
    if (Array.isArray(v) && v.length && Array.isArray(v[0]))
      text = `[\n    ${v.map(inline).join(",\n    ")}\n  ]`;
    else if (v !== null && typeof v === "object" && !Array.isArray(v))
      text = `{\n${Object.keys(v)
        .map((f) => `    ${JSON.stringify(f)}: ${inline(v[f])}`)
        .join(",\n")}\n  }`;
    else text = inline(v);
    return `  ${JSON.stringify(k)}: ${text}`;
  });
  return `{\n${lines.join(",\n")}\n}`;
}
