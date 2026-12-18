/**
 * Which slide is on screen at each video frame, and at what slide time.
 *
 * Pure functions over the rendered deck, so the whole timeline is known
 * before a browser starts and tests need neither Chrome nor ffmpeg.
 */

import { TRAILER_MAX_MS } from "../music/engine.mjs";

export const DEFAULT_FPS = 30;
/**
 * The longest the full cut may run: 2 min 20 s, the longest video X takes
 * from a standard account. A deck of default holds fits whole, so the video
 * keeps every slide's deck hold instead of squeezing it.
 */
export const FULL_CAP_MS = 140_000;
/** The longest the short cut (the trailer) may run: the music engine's trailer length. */
export const SHORT_CAP_MS = TRAILER_MAX_MS;
export const MIN_SLIDE_MS = 2_000;
/**
 * The hold of a slide whose data-dur is missing or unreadable: an ordinary
 * slide's default (defaultHoldMs in code_wrapped.mjs; the deck page uses the
 * same number).
 */
export const FALLBACK_HOLD_MS = 9_500;

/** A length in ms as people read it: "30 s", "2 min 20 s". */
export function formatCap(ms) {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
}
/** Entrance animations, count-ups and the receipt print settle by about 2 s of slide time. */
export const ENTRANCE_MS = 2_000;
/** When the opener has settled: its name and year have risen in. */
export const COVER_AT_MS = 2_500;

const SLIDE_RE = /<section\b([^>]*\bclass="slide\b[^"]*"[^>]*)>/g;
const NUM_RE =
  /<div class="num\b[^"]*"[^>]*>[^<]*<span\b[^>]*\bdata-count="([^"]+)"/;

function attr(attrs, name) {
  const m = new RegExp(`\\b${name}="([^"]*)"`).exec(attrs);
  return m ? m[1] : null;
}

/**
 * The slides of a rendered deck, in order: kind, hold time (the same rule
 * the page uses), background colour and the big number, when there is one.
 */
export function readSlides(html) {
  const text = String(html ?? "");
  const starts = [...text.matchAll(SLIDE_RE)];
  return starts.map((m, i) => {
    // Slide markup never nests sections, so the first close ends the slide.
    const next = i + 1 < starts.length ? starts[i + 1].index : text.length;
    const close = text.indexOf("</section>", m.index);
    const end = close >= 0 && close < next ? close + 10 : next;
    const segment = text.slice(m.index, end);
    const attrs = m[1];
    const style = attr(attrs, "style") ?? "";
    const bg = /--bg:\s*(#[0-9a-fA-F]{6})/.exec(style)?.[1] ?? "#000000";
    const num = NUM_RE.exec(segment);
    const value = num ? Number(num[1]) : null;
    return {
      index: i,
      kind: attr(attrs, "data-kind") ?? "custom",
      trailer: attr(attrs, "data-trailer") === "true",
      durationMs: Math.max(
        1000,
        Number(attr(attrs, "data-dur")) || FALLBACK_HOLD_MS,
      ),
      bg: bg.toLowerCase(),
      number: Number.isFinite(value) ? value : null,
      html: segment,
    };
  });
}

/**
 * Scales hold times down so they add up to at most `capMs`, keeping every
 * slide on screen for at least `floorMs`. Times already under the cap stay.
 */
export function scaleDurations(
  durations,
  { capMs = FULL_CAP_MS, floorMs = MIN_SLIDE_MS } = {},
) {
  const list = durations.map((d) => Math.max(0, Number(d) || 0));
  const total = list.reduce((a, b) => a + b, 0);
  if (total <= capMs) return list;
  if (list.length * floorMs >= capMs)
    return list.map(() => capMs / list.length);
  const pinned = new Set();
  for (;;) {
    const free = list.map((_, i) => i).filter((i) => !pinned.has(i));
    const budget = capMs - pinned.size * floorMs;
    const freeSum = free.reduce((a, i) => a + list[i], 0);
    const factor = budget / freeSum;
    const under = free.filter((i) => list[i] * factor < floorMs);
    if (!under.length)
      return list.map((d, i) => (pinned.has(i) ? floorMs : d * factor));
    for (const i of under) pinned.add(i);
  }
}

/** The most slides the short cut holds: six at the 2 s floor fit its cap with room to spare. */
export const SHORT_CUT_SLIDES = 6;
/**
 * The behavioural slides an Act III clue may come from, the sharpest first:
 * the year's chapters, then the hour, the streak, the week and the agents.
 */
const MIRROR_KINDS = ["eras", "hour", "streak", "week", "agents"];
const CAP_RE = /<p\b[^>]*\bclass="cap\b[^"]*"[^>]*>([\s\S]*?)<\/p>/;

/** A persona reveal: the persona kind, or an older deck's `custom` slide captioned `$ whoami`. */
export function isPersonaSlide(slide) {
  if (slide.kind === "persona") return true;
  if (slide.kind !== "custom") return false;
  const cap = CAP_RE.exec(String(slide.html ?? ""));
  return Boolean(cap && /whoami/.test(cap[1].replace(/<[^>]+>/g, "")));
}

/**
 * The short cut the deck chose with `"trailer": true` on its slides, or null
 * when it marked none: the opener first, then the marked slides and the
 * persona reveal in deck order, then the last receipt (each end and the
 * reveal only when the deck has it). More than SHORT_CUT_SLIDES in all is
 * refused, naming the slides.
 */
export function markedTrailerSlides(slides) {
  if (!slides.some((s) => s.trailer)) return null;
  const opener = slides.find((s) => s.kind === "opener");
  const receipt = [...slides].reverse().find((s) => s.kind === "receipt");
  const persona = slides.find(isPersonaSlide);
  const picks = [
    opener,
    ...slides.filter(
      (s) => (s.trailer || s === persona) && s !== opener && s !== receipt,
    ),
    receipt,
  ].filter(Boolean);
  if (picks.length > SHORT_CUT_SLIDES)
    throw new Error(
      `The ${formatCap(SHORT_CAP_MS)} trailer holds at most ${SHORT_CUT_SLIDES} slides, the opener, the persona and the receipt included, and this deck's has ${picks.length}: ${picks.map((s) => `slide ${s.index + 1} (${s.kind})`).join(", ")}. Take "trailer": true off ${picks.length - SHORT_CUT_SLIDES} of the marked slides and render again`,
    );
  return picks.map((s) => s.index);
}

/**
 * Picks the short cut: the slides the deck marked (markedTrailerSlides), else
 * a five-act trailer in deck order (at most six slides):
 * the opener; the Act I hook (benchmark, else ytd, else contributions, else a custom slide before
 * the first build, else shipped); the top build; the sharpest behavioural
 * clue (eras, hour, streak, week, agents, else a custom slide after the
 * builds); the persona reveal; and the last receipt. A deck without a persona
 * or a hook fills the free places with its biggest remaining numbers.
 */
export function shortCutSlides(slides) {
  const marked = markedTrailerSlides(slides);
  if (marked) return marked;
  const picked = new Set();
  const free = (s) => s && !picked.has(s.index);
  const take = (s) => {
    if (free(s) && picked.size < SHORT_CUT_SLIDES) picked.add(s.index);
  };
  const ofKind = (kind) => slides.find((s) => s.kind === kind && free(s));

  const opener = slides.find((s) => s.kind === "opener") ?? slides[0];
  const receipt = [...slides].reverse().find((s) => s.kind === "receipt");
  const persona = slides.find(isPersonaSlide);
  // The ends and the reveal are held first, so a long deck never loses them.
  take(opener);
  take(receipt);
  take(persona);
  const firstBuild = slides.find((s) => s.kind === "build")?.index ?? Infinity;
  const custom = (where) =>
    slides.find(
      (s) =>
        s.kind === "custom" && free(s) && !isPersonaSlide(s) && where(s.index),
    );
  take(
    ofKind("benchmark") ??
      ofKind("ytd") ??
      ofKind("contributions") ??
      custom((i) => i < firstBuild) ??
      ofKind("shipped"),
  );
  take(ofKind("build"));
  take(MIRROR_KINDS.map(ofKind).find(Boolean) ?? custom((i) => i > firstBuild));
  const numbers = slides
    .filter(
      (s) =>
        s.number !== null &&
        !["opener", "build", "receipt"].includes(s.kind) &&
        free(s),
    )
    .sort((a, b) => b.number - a.number || a.index - b.index);
  for (const s of numbers) take(s);
  return [...picked].sort((a, b) => a - b);
}

/**
 * Maps a moment of a slide's video hold to the slide's own time. Entrances
 * play at their natural speed; when the hold is shorter than the page's, the
 * rest of the slide runs faster so its progress bar still fills.
 */
export function slideTimeAt(showMs, holdMs, pageMs) {
  if (holdMs >= pageMs) return showMs;
  const e = Math.min(ENTRANCE_MS, holdMs / 2);
  if (showMs <= e) return showMs;
  return e + ((showMs - e) * (pageMs - e)) / (holdMs - e);
}

/**
 * Whole frames per hold: each gets the frames it fully covers, and the
 * frames left over go to the largest remainders, so no slide loses a frame
 * below its hold and the total is exactly round(sum * fps / 1000).
 */
export function framesFor(holds, fps = DEFAULT_FPS) {
  const exact = holds.map((h) => (h * fps) / 1000);
  const frames = exact.map((x) => Math.max(1, Math.floor(x + 1e-9)));
  const target = Math.round(exact.reduce((a, b) => a + b, 0));
  const order = exact
    .map((x, i) => ({ i, r: x - Math.floor(x + 1e-9) }))
    .sort((a, b) => b.r - a.r || a.i - b.i);
  let left = target - frames.reduce((a, b) => a + b, 0);
  for (let k = 0; left > 0 && order.length; k = (k + 1) % order.length) {
    frames[order[k].i] += 1;
    left -= 1;
  }
  return frames;
}

/**
 * Whole frames per hold with each slide's first frame on its exact start:
 * every boundary is the nearest frame to the running total, so a slide that
 * starts on a bar line of the music starts within half a frame of it.
 */
export function framesOnGrid(holds, fps = DEFAULT_FPS) {
  const frames = [];
  let at = 0;
  let prev = 0;
  for (const h of holds) {
    at += h;
    const edge = Math.round((at * fps) / 1000);
    frames.push(Math.max(1, edge - prev));
    prev += frames[frames.length - 1];
  }
  return frames;
}

/**
 * The frame plan of one cut. `holds` are the shown times per picked slide, in
 * ms. With `grid`, each slide's first frame is the nearest to its exact start
 * (holds from the music's bar grid); otherwise no slide loses a frame below
 * its hold.
 */
export function planFrames({
  slides,
  picks,
  holds,
  fps = DEFAULT_FPS,
  grid = false,
}) {
  const segments = [];
  const counts = grid ? framesOnGrid(holds, fps) : framesFor(holds, fps);
  let frame = 0;
  picks.forEach((slideIndex, k) => {
    const frames = counts[k];
    const pageMs = slides[slideIndex].durationMs;
    const holdMs = (frames * 1000) / fps;
    const times = [];
    for (let f = 0; f < frames; f += 1)
      times.push(Math.round(slideTimeAt((f * 1000) / fps, holdMs, pageMs)));
    segments.push({
      slide: slideIndex,
      kind: slides[slideIndex].kind,
      bg: slides[slideIndex].bg,
      firstFrame: frame,
      frames,
      times,
    });
    frame += frames;
  });
  return { fps, frames: frame, durationMs: (frame * 1000) / fps, segments };
}

/** The longest a cut may run, in ms. */
export function cutCapMs(cut) {
  return cut === "short" ? SHORT_CAP_MS : FULL_CAP_MS;
}

/**
 * The full cut (every slide, up to FULL_CAP_MS) or the short cut (up to
 * SHORT_CAP_MS). Each hold is the slide's own, scaled down to fit the cap
 * with a MIN_SLIDE_MS floor. Pass `holds`
 * (one per picked slide, in ms) to use the music's bar-grid holds instead:
 * the plan then puts each slide's first frame on its bar line.
 */
export function cutPlan(slides, cut, { fps = DEFAULT_FPS, holds } = {}) {
  if (!slides.length) throw new Error("the deck has no slides");
  const picks =
    cut === "short" ? shortCutSlides(slides) : slides.map((s) => s.index);
  if (holds) {
    if (holds.length !== picks.length)
      throw new Error(
        `${holds.length} holds for the ${picks.length} slides of the ${cut} cut`,
      );
    return {
      cut,
      picks,
      ...planFrames({ slides, picks, holds, fps, grid: true }),
    };
  }
  const scaled = scaleDurations(
    picks.map((i) => slides[i].durationMs),
    { capMs: cutCapMs(cut), floorMs: MIN_SLIDE_MS },
  );
  return { cut, picks, ...planFrames({ slides, picks, holds: scaled, fps }) };
}
