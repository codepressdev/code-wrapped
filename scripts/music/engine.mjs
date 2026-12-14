// Original music for Code Wrapped: a small score, composed from a deck's slide
// structure and rendered to samples by plain arithmetic. Nothing is sampled,
// downloaded or looked up.
//
// This file is portable on purpose, so the deck can later carry the very same
// text inside its one script:
//   - no imports and no host objects: only the language's own built-ins;
//   - no clock, no randomness (the seeded generator below is the only source),
//     no file or network access, so one score always renders to the same samples;
//   - top-level `function` and `const` declarations only, and every `export`
//     starts its line, so a caller can strip the word and run the text anywhere.
//
// The flow:
//   composeScore(structure, {mood, seed})  ->  a score (numbers and short names)
//   renderSection / createSectionRenderer  ->  one slide's audio plus its own tail
//   renderTrackRaw -> masterTrack          ->  the whole track at the score's level
//   calibrateScore                         ->  measures the track and sets master.gainDb
//
// `structure` is only [{ kind, startMs, durationMs, hasNumber }]: what each slide
// is called, when it starts, how long it is held and whether it counts a number
// up. Music never sees a name, a number's value or a word of the deck.

export const SCORE_VERSION = 1;
export const SAMPLE_RATE = 48000;
export const MOODS = ["bright", "warm", "night", "punchy"];
export const KEYS = [
  "C",
  "C#",
  "D",
  "Eb",
  "E",
  "F",
  "F#",
  "G",
  "Ab",
  "A",
  "Bb",
  "B",
];
export const MODES = ["major", "minor", "dorian", "mixolydian", "lydian"];
export const LAYERS = ["kick", "hat", "bass", "pad", "arp", "lead", "tick"];
export const ROLES = ["opener", "body", "closer"];
export const ACCENT_TYPES = ["sting", "tick", "riser", "hit", "cadence"];
export const TARGET_LUFS = -14;
export const PEAK_CEILING_DB = -2;
export const MAX_SCORE_BYTES = 65536;
/** Nothing starts in the last 500 ms of the track. */
export const ENDING_QUIET_MS = 500;
export const MAX_SECTIONS = 96;
export const MAX_TRACK_MS = 300000;
const MAX_BEATS = 1024;
const MIN_SLIDE_MS = 400;
const TAIL_S = 2.2;
const CHUNK = 1024;

// ------------------------------------------------------------------ random

export function createRng(seed) {
  return { s: seed >>> 0 };
}

/** The next number in [0, 1): mulberry32. */
export function rngNext(r) {
  r.s = (r.s + 0x6d2b79f5) >>> 0;
  let t = r.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function rngInt(r, n) {
  return Math.floor(rngNext(r) * n);
}

function pick(r, list) {
  return list[rngInt(r, list.length)];
}

function mixSeed(seed, salt) {
  let h = (seed ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function hashByte(h, byte) {
  return Math.imul(h ^ (byte & 255), 16777619) >>> 0;
}

/**
 * A hash of the slide kinds, hold times and which slides count a number up.
 * It picks the default seed and mood, so a deck always gets the same music.
 */
export function structureHash(structure) {
  let h = 2166136261;
  for (let i = 0; i < structure.length; i += 1) {
    const s = structure[i];
    const kind = typeof s.kind === "string" ? s.kind : "custom";
    for (let j = 0; j < kind.length; j += 1)
      h = hashByte(h, kind.charCodeAt(j));
    const d = Math.round(s.durationMs);
    h = hashByte(h, d);
    h = hashByte(h, d >>> 8);
    h = hashByte(h, d >>> 16);
    h = hashByte(h, s.hasNumber ? 1 : 0);
    h = hashByte(h, 255);
  }
  return h >>> 0;
}

// ------------------------------------------------------------------ tables

const TABLE_N = 2048;

function makeTable(harmonics) {
  const t = new Float64Array(TABLE_N + 1);
  let peak = 0;
  for (let i = 0; i < TABLE_N; i += 1) {
    let x = 0;
    for (let h = 0; h < harmonics.length; h += 1)
      x +=
        harmonics[h][1] *
        Math.sin((2 * Math.PI * harmonics[h][0] * i) / TABLE_N);
    t[i] = x;
    if (Math.abs(x) > peak) peak = Math.abs(x);
  }
  for (let i = 0; i < TABLE_N; i += 1) t[i] /= peak;
  t[TABLE_N] = t[0];
  return t;
}

function series(count, step, amp) {
  const list = [];
  for (let n = 1; n <= count; n += step) list.push([n, amp(n)]);
  return list;
}

// Sine, and three waves with only a few harmonics, so a note never reaches
// the harsh top of the spectrum and nothing aliases.
const SINE = makeTable([[1, 1]]);
const TRI = makeTable(
  series(9, 2, (n) => (((n - 1) / 2) % 2 === 0 ? 1 : -1) / (n * n)),
);
const SAW = makeTable(series(8, 1, (n) => 1 / n));
const SQR = makeTable(series(7, 2, (n) => 1 / n));

// ------------------------------------------------------------------ theory

const KEY_PC = {
  C: 0,
  "C#": 1,
  D: 2,
  Eb: 3,
  E: 4,
  F: 5,
  "F#": 6,
  G: 7,
  Ab: 8,
  A: 9,
  Bb: 10,
  B: 11,
};
const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
};

/** The MIDI note of scale step `idx` counted from the key's tonic (step 0, near middle C). */
function stepMidi(score, idx) {
  const oct = Math.floor(idx / 7);
  return 60 + KEY_PC[score.key] + SCALES[score.mode][idx - oct * 7] + 12 * oct;
}

function midiHz(m) {
  return 440 * Math.pow(2, (m - 69) / 12);
}

function fold(m, lo, hi) {
  let x = m;
  while (x < lo) x += 12;
  while (x >= hi) x -= 12;
  return x;
}

function lpCoef(fc, rate) {
  return 1 - Math.exp((-2 * Math.PI * Math.min(fc, rate * 0.45)) / rate);
}

// ---------------------------------------------------------------- palettes

function tone(wa, wb, rb, mb, att, dec, sus, rel, lp, snd) {
  return { wa, wb, rb, mb, att, dec, sus, rel, lp, snd };
}

// A mood is a key and mode choice, a tempo range, chord progressions (scale
// degrees, all diatonic) and an instrument palette: the same few oscillators
// with different waves, envelopes, filters and levels.
const PALETTES = {
  bright: {
    keys: ["C", "D", "G", "A", "F"],
    modes: ["major", "lydian"],
    tempo: [116, 128],
    progs: [
      [1, 5, 6, 4],
      [1, 4, 6, 5],
      [1, 6, 4, 5],
      [1, 3, 4, 5],
    ],
    maxDensity: 2,
    pad: tone(SAW, TRI, 1.004, 0.55, 0.09, 0, 1, 0.2, 2200, 0.35),
    padAmp: 0.1,
    padVoicing: [0, 2, 4, 8],
    arp: tone(TRI, SINE, 2, 0.25, 0.004, 0.2, 0, 0.05, 4200, 0.5),
    arpAmp: 0.09,
    lead: tone(SINE, TRI, 2, 0.25, 0.012, 0.9, 0.55, 0.12, 3800, 0.55),
    leadAmp: 0.13,
    bass: tone(SINE, TRI, 1, 0.3, 0.01, 0.4, 0.6, 0.06, 520, 0),
    bassAmp: 0.3,
    bassStyle: 1,
    bell: tone(SINE, SINE, 2, 0.3, 0.003, 0.6, 0, 0.1, 5200, 0.65),
    kickStyle: 2,
    kickAmp: 0.55,
    hatStyle: 0,
    hatAmp: 0.05,
  },
  warm: {
    keys: ["F", "Bb", "Eb", "G", "C"],
    modes: ["major", "mixolydian"],
    tempo: [90, 102],
    progs: [
      [1, 6, 4, 5],
      [1, 6, 2, 5],
      [4, 1, 5, 6],
      [1, 5, 4, 5],
    ],
    maxDensity: 2,
    pad: tone(TRI, SAW, 1.003, 0.25, 0.16, 0, 1, 0.3, 1500, 0.4),
    padAmp: 0.13,
    padVoicing: [0, 2, 4, 8],
    arp: tone(SINE, TRI, 2, 0.18, 0.006, 0.34, 0, 0.08, 3000, 0.55),
    arpAmp: 0.1,
    lead: tone(TRI, SINE, 1.003, 0.5, 0.03, 1.1, 0.6, 0.18, 2600, 0.6),
    leadAmp: 0.12,
    bass: tone(SINE, TRI, 1, 0.2, 0.02, 0.9, 0.8, 0.1, 380, 0),
    bassAmp: 0.3,
    bassStyle: 0,
    bell: tone(SINE, TRI, 2, 0.25, 0.004, 0.8, 0, 0.14, 3800, 0.7),
    kickStyle: 1,
    kickAmp: 0.42,
    hatStyle: 1,
    hatAmp: 0.04,
  },
  night: {
    keys: ["A", "D", "E", "C#", "F#"],
    modes: ["minor", "dorian"],
    tempo: [80, 94],
    progs: [
      [1, 6, 3, 7],
      [1, 4, 7, 3],
      [1, 6, 4, 5],
      [1, 7, 6, 7],
    ],
    maxDensity: 2,
    pad: tone(SAW, SINE, 1.005, 0.7, 0.35, 0, 1, 0.45, 1000, 0.5),
    padAmp: 0.12,
    padVoicing: [0, 2, 4, 8],
    arp: tone(SINE, TRI, 2, 0.15, 0.006, 0.5, 0, 0.1, 2800, 0.6),
    arpAmp: 0.09,
    lead: tone(SINE, SINE, 2, 0.18, 0.04, 1.3, 0.5, 0.25, 2400, 0.7),
    leadAmp: 0.12,
    bass: tone(SINE, SINE, 2, 0.12, 0.03, 1.2, 0.85, 0.12, 300, 0),
    bassAmp: 0.34,
    bassStyle: 0,
    bell: tone(SINE, SINE, 2, 0.28, 0.004, 1, 0, 0.2, 3600, 0.75),
    kickStyle: 3,
    kickAmp: 0.4,
    hatStyle: 2,
    hatAmp: 0.035,
  },
  punchy: {
    keys: ["E", "G", "A", "D", "B"],
    modes: ["minor", "mixolydian"],
    tempo: [124, 136],
    progs: [
      [1, 6, 3, 7],
      [1, 5, 6, 4],
      [1, 7, 6, 7],
      [6, 7, 1, 1],
    ],
    maxDensity: 3,
    pad: tone(SAW, SQR, 1.003, 0.3, 0.02, 0.5, 0.55, 0.12, 2000, 0.3),
    padAmp: 0.1,
    padVoicing: [0, 2, 4],
    arp: tone(TRI, SQR, 1, 0.2, 0.003, 0.14, 0, 0.04, 3600, 0.4),
    arpAmp: 0.085,
    lead: tone(TRI, SAW, 1.003, 0.3, 0.008, 0.5, 0.6, 0.08, 3000, 0.45),
    leadAmp: 0.13,
    bass: tone(SAW, SINE, 1, 0.8, 0.006, 0.18, 0.5, 0.05, 480, 0),
    bassAmp: 0.26,
    bassStyle: 3,
    bell: tone(TRI, SINE, 2, 0.4, 0.002, 0.45, 0, 0.08, 4200, 0.5),
    kickStyle: 2,
    kickAmp: 0.7,
    hatStyle: 0,
    hatAmp: 0.06,
  },
};

// ----------------------------------------------------------------- compose

function structureProblem(structure) {
  if (!Array.isArray(structure) || structure.length < 1)
    return "the structure needs at least one slide";
  if (structure.length > MAX_SECTIONS)
    return "the structure has more than " + MAX_SECTIONS + " slides";
  let total = 0;
  for (let i = 0; i < structure.length; i += 1) {
    const s = structure[i];
    if (s === null || typeof s !== "object")
      return "slide " + i + " is not an object";
    if (typeof s.durationMs !== "number" || !(s.durationMs >= MIN_SLIDE_MS))
      return "slide " + i + " needs a durationMs of at least " + MIN_SLIDE_MS;
    if (s.startMs !== undefined && !Number.isFinite(s.startMs))
      return "slide " + i + " has a startMs that is not a number";
    total += s.durationMs;
  }
  if (total > MAX_TRACK_MS)
    return "the slides add up to more than " + MAX_TRACK_MS / 1000 + " s";
  return "";
}

/** The whole beats (even, at least 2) a slide of `durMs` gets at base tempo `bpm`, and its local tempo. */
function fitSection(durMs, bpm) {
  const x = (durMs * bpm) / 60000;
  const lo2 = 2 * Math.floor(x / 2);
  const lo4 = 4 * Math.floor(x / 4);
  const cands = [lo2, lo2 + 2, lo4, lo4 + 4];
  let best = null;
  for (let i = 0; i < cands.length; i += 1) {
    const n = Math.max(2, cands[i]);
    if (n > MAX_BEATS) continue;
    const local = (n * 60000) / durMs;
    const dev = Math.abs(Math.log(local / bpm)) + (n % 4 === 0 ? 0 : 0.03);
    if (best === null || dev < best.dev) best = { beats: n, bpm: local, dev };
  }
  return best;
}

/** The base tempo in the mood's range that asks the slides for the least tempo flex. */
function fitTempo(durations, lo, hi) {
  const mid = (lo + hi) / 2;
  let best = lo;
  let bestCost = Infinity;
  for (let b = lo; b <= hi; b += 1) {
    let cost = 0;
    for (let i = 0; i < durations.length; i += 1) {
      const f = fitSection(durations[i], b);
      if (f === null) {
        cost = Infinity;
        break;
      }
      cost += f.dev * f.dev;
    }
    cost += Math.abs(b - mid) * 1e-6;
    if (cost < bestCost) {
      bestCost = cost;
      best = b;
    }
  }
  return best;
}

function composeMotif(r) {
  const templates = [
    [
      [0, 1],
      [1, 0.5],
      [1.5, 0.5],
      [2, 1.5],
      [3.5, 0.5],
    ],
    [
      [0, 1.5],
      [1.5, 0.5],
      [2, 1],
      [3, 1],
    ],
    [
      [0, 0.5],
      [0.5, 0.5],
      [1, 1],
      [2, 2],
    ],
    [
      [0, 1],
      [1, 1],
      [2, 0.5],
      [2.5, 0.5],
      [3, 1],
    ],
  ];
  const t = pick(r, templates);
  const tones = [0, 2, 4, 7, 9];
  const notes = [];
  let prev = pick(r, [4, 7, 2]);
  for (let i = 0; i < t.length; i += 1) {
    const at = t[i][0];
    let step;
    if (at % 1 === 0) {
      // On a beat the note belongs to the chord, so it never clashes.
      let bestScore = Infinity;
      step = tones[0];
      for (let j = 0; j < tones.length; j += 1) {
        const sc = Math.abs(tones[j] - prev) + rngNext(r) * 2.5;
        if (sc < bestScore) {
          bestScore = sc;
          step = tones[j];
        }
      }
      if (i === t.length - 1 && at % 1 === 0) step = pick(r, [4, 2, 7]);
    } else {
      // Between beats a short passing note moves a step.
      step = Math.max(0, Math.min(10, prev + (rngNext(r) < 0.5 ? 1 : -1)));
    }
    notes.push({ step, at, len: t[i][1] });
    prev = step;
  }
  return notes;
}

function roundTo(x, places) {
  const m = Math.pow(10, places);
  return Math.round(x * m) / m;
}

function layersFor(role, energy, mood, hasNumber, maxDensity) {
  let layers;
  if (role === "closer") layers = [];
  else if (role === "opener")
    layers = mood === "night" ? ["pad", "arp"] : ["pad", "arp", "lead"];
  else if (energy <= 1) layers = ["pad", "arp"];
  else if (energy === 2) {
    layers = ["pad", "bass", "arp", "hat"];
    if (mood === "bright" || mood === "punchy") layers.push("kick");
    if (mood === "warm") layers.push("lead");
  } else layers = ["pad", "bass", "arp", "hat", "kick", "lead"];
  if (role === "body" && (hasNumber || mood === "night")) layers.push("tick");
  return { layers, density: Math.max(1, Math.min(maxDensity, energy)) };
}

/**
 * Composes a score for a deck's slides. `structure` is
 * [{ kind, startMs, durationMs, hasNumber }]. Same structure, mood and seed
 * always give the same score; mood and seed default to a hash of the structure.
 */
export function composeScore(structure, options) {
  const opt = options || {};
  const problem = structureProblem(structure);
  if (problem) throw new Error(problem);
  const hash = structureHash(structure);
  const mood =
    opt.mood === undefined || opt.mood === null
      ? MOODS[(hash >>> 11) % MOODS.length]
      : opt.mood;
  if (MOODS.indexOf(mood) < 0)
    throw new Error("mood must be one of " + MOODS.join(", "));
  const seed = opt.seed === undefined || opt.seed === null ? hash : opt.seed;
  if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295)
    throw new Error("seed must be a whole number from 0 to 4294967295");
  const pal = PALETTES[mood];
  const r = createRng(mixSeed(seed, MOODS.indexOf(mood) + 1));
  const key = pick(r, pal.keys);
  const mode = pick(r, pal.modes);
  const durations = structure.map((s) => s.durationMs);
  const base = fitTempo(durations, pal.tempo[0], pal.tempo[1]);
  const motif = composeMotif(r);
  const count = structure.length;

  const blocks = [];
  function progFor(bar) {
    const b = Math.floor(bar / 8);
    while (blocks.length <= b) blocks.push(pick(r, pal.progs));
    return blocks[b];
  }

  const sections = [];
  let bar = 0;
  for (let k = 0; k < count; k += 1) {
    const slide = structure[k];
    const fit = fitSection(slide.durationMs, base);
    const isLast = k === count - 1;
    const role = isLast ? "closer" : k === 0 ? "opener" : "body";
    const p = count > 1 ? k / (count - 1) : 0;
    const energy =
      p < 0.75
        ? 1 + Math.round((2 * p) / 0.75)
        : 3 - Math.round((p - 0.75) / 0.25);
    const hasNumber = slide.hasNumber === true;
    const { layers, density } = layersFor(
      role,
      energy,
      mood,
      hasNumber,
      pal.maxDensity,
    );
    const bars = Math.ceil(fit.beats / 4);
    const chords = [];
    for (let b = 0; b < bars; b += 1) {
      const prog = progFor(bar + b);
      chords.push(prog[(bar + b) % 4]);
    }
    if (k === 0) chords[0] = 1;
    if (isLast) for (let b = 0; b < bars; b += 1) chords[b] = 1;
    else if (k === count - 2) chords[bars - 1] = 5;
    bar += bars;

    const accents = [];
    const hold = slide.durationMs;
    if (isLast) accents.push({ type: "cadence", atMs: 0, lenMs: 0, level: 1 });
    else if (role === "opener")
      accents.push({ type: "sting", atMs: 0, lenMs: 0, level: 1 });
    else accents.push({ type: "tick", atMs: 0, lenMs: 0, level: 0.6 });
    if (hasNumber) {
      const at = Math.round(Math.min(2000, hold / 2));
      if (!isLast) {
        accents.push({ type: "riser", atMs: 0, lenMs: at, level: 0.6 });
        accents.push({ type: "hit", atMs: at, lenMs: 0, level: 1 });
      } else if (at < hold - ENDING_QUIET_MS - 1) {
        accents.push({ type: "hit", atMs: at, lenMs: 0, level: 0.45 });
      }
    }
    sections.push({
      role,
      beats: fit.beats,
      bpm: roundTo((fit.beats * 60000) / hold, 3),
      chords,
      layers,
      density,
      accents,
    });
  }
  return {
    version: SCORE_VERSION,
    seed,
    mood,
    key,
    mode,
    bpm: base,
    motif,
    master: { gainDb: 0, ceilingDb: PEAK_CEILING_DB },
    sections,
  };
}

// -------------------------------------------------------------- validation

function isPlainObject(x) {
  return x !== null && typeof x === "object" && !Array.isArray(x);
}

/**
 * Checks a score. A score holds numbers and short names from fixed lists, and
 * nothing else: any other key, any other text, or more than 64 KB is refused.
 * Returns { ok, errors }; an error names where, never the value found.
 */
export function validateScore(score) {
  const errors = [];
  function bad(path, message) {
    if (errors.length < 24) errors.push(path + ": " + message);
  }
  function keysOk(obj, allowed, path) {
    const keys = Object.keys(obj);
    for (let i = 0; i < keys.length; i += 1)
      if (allowed.indexOf(keys[i]) < 0)
        bad(path, "has a key that is not part of the score format");
    for (let i = 0; i < allowed.length; i += 1)
      if (!(allowed[i] in obj)) bad(path, "is missing " + allowed[i]);
  }
  function numberIn(v, lo, hi, path, whole) {
    if (
      typeof v !== "number" ||
      !Number.isFinite(v) ||
      v < lo ||
      v > hi ||
      (whole && !Number.isInteger(v))
    )
      bad(
        path,
        "must be " +
          (whole ? "a whole number" : "a number") +
          " from " +
          lo +
          " to " +
          hi,
      );
  }
  function oneOf(v, list, path) {
    if (typeof v !== "string" || list.indexOf(v) < 0)
      bad(path, "must be one of " + list.join(", "));
  }

  if (!isPlainObject(score))
    return { ok: false, errors: ["score: must be an object"] };
  let size = 0;
  try {
    size = JSON.stringify(score).length;
  } catch {
    return { ok: false, errors: ["score: must be plain JSON"] };
  }
  if (size > MAX_SCORE_BYTES)
    return { ok: false, errors: ["score: is larger than 64 KB"] };

  keysOk(
    score,
    [
      "version",
      "seed",
      "mood",
      "key",
      "mode",
      "bpm",
      "motif",
      "master",
      "sections",
    ],
    "score",
  );
  if (score.version !== SCORE_VERSION)
    bad("version", "must be " + SCORE_VERSION);
  numberIn(score.seed, 0, 4294967295, "seed", true);
  oneOf(score.mood, MOODS, "mood");
  oneOf(score.key, KEYS, "key");
  oneOf(score.mode, MODES, "mode");
  numberIn(score.bpm, 40, 240, "bpm", false);

  if (
    !Array.isArray(score.motif) ||
    score.motif.length < 1 ||
    score.motif.length > 16
  )
    bad("motif", "must list 1 to 16 notes");
  else
    for (let i = 0; i < score.motif.length; i += 1) {
      const n = score.motif[i];
      const path = "motif[" + i + "]";
      if (!isPlainObject(n)) {
        bad(path, "must be an object");
        continue;
      }
      keysOk(n, ["step", "at", "len"], path);
      numberIn(n.step, -7, 14, path + ".step", true);
      numberIn(n.at, 0, 8, path + ".at", false);
      numberIn(n.len, 0.25, 8, path + ".len", false);
    }

  if (!isPlainObject(score.master)) bad("master", "must be an object");
  else {
    keysOk(score.master, ["gainDb", "ceilingDb"], "master");
    numberIn(score.master.gainDb, -60, 60, "master.gainDb", false);
    numberIn(score.master.ceilingDb, -6, -2, "master.ceilingDb", false);
  }

  if (
    !Array.isArray(score.sections) ||
    score.sections.length < 1 ||
    score.sections.length > MAX_SECTIONS
  )
    bad("sections", "must list 1 to " + MAX_SECTIONS + " sections");
  else {
    let total = 0;
    for (let k = 0; k < score.sections.length; k += 1) {
      const s = score.sections[k];
      const path = "sections[" + k + "]";
      if (!isPlainObject(s)) {
        bad(path, "must be an object");
        continue;
      }
      keysOk(
        s,
        ["role", "beats", "bpm", "chords", "layers", "density", "accents"],
        path,
      );
      oneOf(s.role, ROLES, path + ".role");
      numberIn(s.beats, 2, MAX_BEATS, path + ".beats", true);
      if (Number.isInteger(s.beats) && s.beats % 2 !== 0)
        bad(path + ".beats", "must be even");
      numberIn(s.bpm, 20, 300, path + ".bpm", false);
      numberIn(s.density, 1, 3, path + ".density", true);
      const ms =
        Number.isFinite(s.beats) && Number.isFinite(s.bpm) && s.bpm > 0
          ? (s.beats * 60000) / s.bpm
          : 0;
      total += ms;
      if (!Array.isArray(s.chords)) bad(path + ".chords", "must be a list");
      else {
        if (
          Number.isInteger(s.beats) &&
          s.chords.length !== Math.ceil(s.beats / 4)
        )
          bad(path + ".chords", "needs one chord for each bar of four beats");
        for (let i = 0; i < s.chords.length && i < 300; i += 1)
          numberIn(s.chords[i], 1, 7, path + ".chords[" + i + "]", true);
      }
      if (!Array.isArray(s.layers) || s.layers.length > LAYERS.length)
        bad(path + ".layers", "must be a short list");
      else
        for (let i = 0; i < s.layers.length; i += 1) {
          oneOf(s.layers[i], LAYERS, path + ".layers[" + i + "]");
          if (s.layers.indexOf(s.layers[i]) !== i)
            bad(path + ".layers", "lists a layer twice");
        }
      if (!Array.isArray(s.accents) || s.accents.length > 12)
        bad(path + ".accents", "must list at most 12 accents");
      else
        for (let i = 0; i < s.accents.length; i += 1) {
          const a = s.accents[i];
          const ap = path + ".accents[" + i + "]";
          if (!isPlainObject(a)) {
            bad(ap, "must be an object");
            continue;
          }
          keysOk(a, ["type", "atMs", "lenMs", "level"], ap);
          oneOf(a.type, ACCENT_TYPES, ap + ".type");
          numberIn(a.atMs, 0, ms, ap + ".atMs", false);
          numberIn(a.lenMs, 0, ms, ap + ".lenMs", false);
          numberIn(a.level, 0, 1, ap + ".level", false);
        }
    }
    if (total > MAX_TRACK_MS)
      bad("sections", "add up to more than " + MAX_TRACK_MS / 1000 + " s");
  }
  return { ok: errors.length === 0, errors };
}

/** Throws an Error naming the first problems when the score is not valid. */
export function assertScore(score) {
  const result = validateScore(score);
  if (!result.ok)
    throw new Error("invalid score: " + result.errors.slice(0, 6).join("; "));
  return score;
}

// ---------------------------------------------------------------- timeline

/**
 * Where each section sits, in ms and in samples at `rate`. Slides are
 * back to back, each beats * 60000 / bpm long, so every slide start is the
 * downbeat of its own section.
 */
export function scoreTimeline(score, rate) {
  const sr = rate || SAMPLE_RATE;
  const n = score.sections.length;
  const startMs = [];
  const durMs = [];
  const starts = [];
  const lens = [];
  let ms = 0;
  for (let k = 0; k < n; k += 1) {
    const s = score.sections[k];
    const d = (s.beats * 60000) / s.bpm;
    startMs.push(ms);
    durMs.push(d);
    ms += d;
  }
  for (let k = 0; k < n; k += 1) {
    const a = Math.round((startMs[k] * sr) / 1000);
    const b = Math.round(((startMs[k] + durMs[k]) * sr) / 1000);
    starts.push(a);
    lens.push(b - a);
  }
  return {
    rate: sr,
    startMs,
    durMs,
    starts,
    lens,
    totalMs: ms,
    totalSamples: Math.round((ms * sr) / 1000),
  };
}

// ------------------------------------------------------------------ voices

function newVoice(kind, s, g) {
  return {
    kind,
    s,
    g,
    f: 0,
    fm: 1,
    fl: 0,
    wa: SINE,
    wb: SINE,
    rb: 1,
    mb: 0,
    pa: 0,
    pb: 0,
    att: 1,
    dec: 1,
    sus: 1,
    rel: 0.99,
    e: 0,
    st: 0,
    lp: 1,
    y: 0,
    amp: 0,
    pl: 0.7,
    pr: 0.7,
    snd: 0,
    ns: 1,
    c1: 0,
    y1: 0,
    c2: 1,
    y2: 0,
    c2m: 1,
    c2l: 1,
    done: false,
  };
}

function panGains(v, pan) {
  const a = ((pan + 1) * Math.PI) / 4;
  v.pl = Math.cos(a);
  v.pr = Math.sin(a);
}

function decayFactor(tau, rate) {
  return tau > 0 ? Math.exp(-1 / (tau * rate)) : 1;
}

/** A pitched note. `p` is a tone() record; `amp` and `pan` (-1 to 1) place it. */
function addTone(c, s, g, hz, p, amp, pan) {
  if (!c.keep(s) || s >= c.len || amp <= 0) return null;
  const v = newVoice(0, s, Math.min(g, c.len));
  v.f = hz;
  v.wa = p.wa;
  v.wb = p.wb;
  v.rb = p.rb;
  v.mb = p.mb;
  v.pa = rngNext(c.r);
  v.pb = rngNext(c.r);
  v.att = 1 / Math.max(2, p.att * c.rate);
  v.dec = decayFactor(p.dec, c.rate);
  v.sus = p.sus;
  v.rel = decayFactor(Math.max(0.004, p.rel), c.rate);
  v.lp = lpCoef(p.lp, c.rate);
  v.amp = amp;
  v.snd = p.snd * c.wet;
  panGains(v, pan);
  c.voices.push(v);
  return v;
}

/** A sine that glides from `f0` to `f1` Hz: kicks, booms and risers. */
function addSweep(c, s, g, f0, f1, glideS, p, amp, pan) {
  if (!c.keep(s) || s >= c.len || amp <= 0) return null;
  const v = newVoice(0, s, Math.min(g, c.len));
  v.f = f0;
  v.fl = f1;
  v.fm = Math.pow(f1 / f0, 1 / Math.max(1, glideS * c.rate));
  v.wa = SINE;
  v.wb = TRI;
  v.rb = 1;
  v.mb = p.mb;
  v.pa = 0;
  v.pb = 0;
  v.att = 1 / Math.max(2, p.att * c.rate);
  v.dec = decayFactor(p.dec, c.rate);
  v.sus = p.sus;
  v.rel = decayFactor(Math.max(0.004, p.rel), c.rate);
  v.lp = lpCoef(p.lp, c.rate);
  v.amp = amp;
  v.snd = p.snd * c.wet;
  panGains(v, pan);
  c.voices.push(v);
  return v;
}

/**
 * Shaped noise. `lowHz` splits off the rumble (0 keeps it), `highHz` is the
 * top the noise may reach, and sweepHz glides that top over `sweepS`.
 */
function addNoise(c, s, g, p, amp, pan) {
  if (!c.keep(s) || s >= c.len || amp <= 0) return null;
  const v = newVoice(1, s, Math.min(g, c.len));
  v.ns = (Math.floor(rngNext(c.r) * 4294967294) + 1) | 0;
  v.att = 1 / Math.max(2, p.att * c.rate);
  v.dec = decayFactor(p.dec, c.rate);
  v.sus = p.sus;
  v.rel = decayFactor(Math.max(0.004, p.rel), c.rate);
  v.c1 = p.lowHz > 0 ? lpCoef(p.lowHz, c.rate) : 0;
  v.c2 = lpCoef(p.highHz, c.rate);
  if (p.sweepHz > 0) {
    v.c2l = lpCoef(p.sweepHz, c.rate);
    v.c2m = Math.pow(v.c2l / v.c2, 1 / Math.max(1, p.sweepS * c.rate));
  }
  v.amp = amp;
  v.snd = p.snd * c.wet;
  panGains(v, pan);
  c.voices.push(v);
  return v;
}

const KICK = {
  att: 0.002,
  dec: 0.17,
  sus: 0,
  rel: 0.02,
  lp: 900,
  mb: 0.25,
  snd: 0,
};
const BOOM = {
  att: 0.004,
  dec: 0.3,
  sus: 0,
  rel: 0.05,
  lp: 500,
  mb: 0.1,
  snd: 0.15,
};
const HAT = {
  att: 0.002,
  dec: 0.03,
  sus: 0,
  rel: 0.01,
  lowHz: 3500,
  highHz: 8500,
  sweepHz: 0,
  sweepS: 0,
  snd: 0.1,
};
const SHAKER = {
  att: 0.012,
  dec: 0.05,
  sus: 0,
  rel: 0.02,
  lowHz: 2500,
  highHz: 6500,
  sweepHz: 0,
  sweepS: 0,
  snd: 0.25,
};
const BURST = {
  att: 0.003,
  dec: 0.09,
  sus: 0,
  rel: 0.03,
  lowHz: 0,
  highHz: 2400,
  sweepHz: 0,
  sweepS: 0,
  snd: 0.4,
};
const TICK = tone(SINE, TRI, 3, 0.2, 0.001, 0.012, 0, 0.004, 5000, 0.15);
const PLUCK = tone(SINE, TRI, 2, 0.3, 0.002, 0.09, 0, 0.03, 4200, 0.4);

function bar(c, b) {
  const b0 = b * 4;
  return { b0, b1: Math.min(b0 + 4, c.beats), chord: c.chords[b] };
}

function beatSample(c, beat) {
  return Math.round(beat * c.spb);
}

function layerPad(c) {
  const pal = c.pal;
  const pans = [-0.45, 0.45, -0.2, 0.2];
  for (let b = 0; b < c.chords.length; b += 1) {
    const { b0, b1, chord } = bar(c, b);
    const r = chord - 1;
    const s = beatSample(c, b0);
    const g = beatSample(c, b1) + Math.round(0.05 * c.rate);
    for (let j = 0; j < pal.padVoicing.length; j += 1) {
      const m = fold(stepMidi(c.score, r + pal.padVoicing[j]), 52, 76);
      addTone(
        c,
        s,
        g,
        midiHz(m),
        pal.pad,
        pal.padAmp * (j === 0 ? 1 : 0.8),
        pans[j],
      );
    }
  }
}

const ARP_PATTERNS = [
  [0, 1, 2, 3, 2, 1, 0, 1],
  [0, 2, 1, 3, 2, 3, 1, 2],
  [0, 1, 2, 1, 3, 2, 1, 2],
  [3, 2, 1, 0, 1, 2, 3, 2],
];

function layerArp(c, sec) {
  const pal = c.pal;
  const step = sec.density >= 3 ? 0.25 : sec.density === 2 ? 0.5 : 1;
  const pattern = pick(c.r, ARP_PATTERNS);
  let n = 0;
  for (let b = 0; b < c.chords.length; b += 1) {
    const { b0, b1, chord } = bar(c, b);
    const r = chord - 1;
    const notes = [r, r + 2, r + 4, r + 7];
    for (let t = b0; t < b1 - 1e-9; t += step) {
      const m = fold(
        stepMidi(c.score, notes[pattern[n % pattern.length]]),
        62,
        86,
      );
      const accent = t === b0 ? 1.15 : t % 1 === 0 ? 1 : 0.8;
      addTone(
        c,
        beatSample(c, t),
        beatSample(c, t + step * 0.9),
        midiHz(m),
        pal.arp,
        pal.arpAmp * accent,
        n % 2 === 0 ? -0.3 : 0.3,
      );
      n += 1;
    }
  }
}

function layerLead(c, sec) {
  const pal = c.pal;
  const motif = c.score.motif;
  for (let b = 0; b < c.chords.length; b += 1) {
    const { b0, b1, chord } = bar(c, b);
    if (b % 2 === 1 && sec.density < 2) continue;
    const r = chord - 1;
    for (let i = 0; i < motif.length; i += 1) {
      const t = b0 + motif[i].at;
      if (t >= b1) continue;
      const m = fold(stepMidi(c.score, r + motif[i].step + 7), 64, 88);
      addTone(
        c,
        beatSample(c, t),
        beatSample(c, Math.min(b1, t + motif[i].len * 0.95)),
        midiHz(m),
        pal.lead,
        pal.leadAmp,
        0.15,
      );
    }
  }
}

const BASS_PATTERNS = {
  0: [[0, 3.9, 0]],
  1: [
    [0, 1.5, 0],
    [2, 1, 0],
    [3, 1, 4],
  ],
  3: [
    [0, 0.5, 0],
    [0.5, 0.5, 0],
    [1, 0.5, 7],
    [1.5, 0.5, 0],
    [2, 0.5, 0],
    [2.5, 0.5, 0],
    [3, 0.5, 7],
    [3.5, 0.5, 4],
  ],
};

function layerBass(c) {
  const pal = c.pal;
  const pattern = BASS_PATTERNS[pal.bassStyle];
  for (let b = 0; b < c.chords.length; b += 1) {
    const { b0, b1, chord } = bar(c, b);
    for (let i = 0; i < pattern.length; i += 1) {
      const t = b0 + pattern[i][0];
      if (t >= b1) continue;
      const m = fold(stepMidi(c.score, chord - 1 + pattern[i][2]), 33, 45);
      const s = beatSample(c, t);
      if (s < c.groove) continue;
      addTone(
        c,
        s,
        beatSample(c, Math.min(b1, t + pattern[i][1])),
        midiHz(m),
        pal.bass,
        pal.bassAmp * (i === 0 ? 1.1 : 0.9),
        0,
      );
    }
  }
}

function addKick(c, t, level) {
  const s = beatSample(c, t);
  if (s < c.groove) return;
  addSweep(
    c,
    s,
    s + Math.round(0.25 * c.rate),
    125,
    46,
    0.05,
    KICK,
    c.pal.kickAmp * level,
    0,
  );
}

function layerKick(c) {
  const style = c.pal.kickStyle;
  for (let b = 0; b < c.chords.length; b += 1) {
    const { b0, b1 } = bar(c, b);
    const hits =
      style === 2 ? [0, 1, 2, 3] : style === 1 ? [0, 2.5] : [0, 1.75, 2.5];
    for (let i = 0; i < hits.length; i += 1)
      if (b0 + hits[i] < b1) addKick(c, b0 + hits[i], hits[i] === 0 ? 1 : 0.8);
  }
}

function layerHat(c) {
  const style = c.pal.hatStyle;
  for (let b = 0; b < c.chords.length; b += 1) {
    const { b0, b1 } = bar(c, b);
    let n = 0;
    const times = [];
    if (style === 0) for (let i = 0; i < 4; i += 1) times.push(i + 0.5);
    else if (style === 1)
      for (let i = 0; i < 8; i += 1) times.push(i * 0.5 + 0.25);
    else times.push(2.5);
    for (let i = 0; i < times.length; i += 1) {
      const t = b0 + times[i];
      if (t >= b1) continue;
      const s = beatSample(c, t);
      if (s < c.groove) continue;
      addNoise(
        c,
        s,
        s + Math.round(0.04 * c.rate),
        style === 1 ? SHAKER : HAT,
        c.pal.hatAmp * (n % 2 === 0 ? 1 : 0.7),
        n % 2 === 0 ? 0.35 : -0.35,
      );
      n += 1;
    }
  }
}

function layerTick(c) {
  for (let b = 0; b < c.chords.length; b += 1) {
    const { b0, b1, chord } = bar(c, b);
    const m = fold(stepMidi(c.score, chord - 1 + 4), 84, 96);
    for (let i = 1; i < 4; i += 2) {
      const t = b0 + i;
      if (t >= b1) continue;
      const s = beatSample(c, t);
      addTone(c, s, s + 1, midiHz(m), TICK, 0.07, i === 1 ? -0.4 : 0.4);
    }
  }
}

function chordOf(c, atMs) {
  const beat = (atMs * c.bpm) / 60000;
  const b = Math.min(c.chords.length - 1, Math.floor(beat / 4));
  return c.chords[b] - 1;
}

function bellChord(c, s, r, level, strum) {
  const idxs = [0, 4, 7, 9];
  for (let j = 0; j < idxs.length; j += 1) {
    const m = fold(stepMidi(c.score, r + idxs[j]), 62, 88);
    addTone(
      c,
      s + Math.round(strum * j * c.rate),
      s + Math.round(1.2 * c.rate),
      midiHz(m),
      c.pal.bell,
      0.14 * level,
      -0.35 + 0.23 * j,
    );
  }
}

function accentSting(c, a) {
  const s = Math.round((a.atMs * c.rate) / 1000);
  bellChord(c, s, 0, a.level, 0.04);
  addSweep(
    c,
    s,
    s + Math.round(0.4 * c.rate),
    90,
    38,
    0.2,
    BOOM,
    0.5 * a.level,
    0,
  );
}

function accentTick(c, a) {
  const s = Math.round((a.atMs * c.rate) / 1000);
  const r = chordOf(c, a.atMs);
  const m = fold(stepMidi(c.score, r + 4), 72, 84);
  addTone(
    c,
    s,
    s + Math.round(0.03 * c.rate),
    midiHz(m),
    PLUCK,
    0.2 * a.level,
    0.1,
  );
}

function accentRiser(c, a) {
  const s = Math.round((a.atMs * c.rate) / 1000);
  const len = Math.max(1, Math.round((a.lenMs * c.rate) / 1000));
  const lenS = a.lenMs / 1000;
  const g = s + len;
  const r = chordOf(c, a.atMs);
  const f0 = midiHz(fold(stepMidi(c.score, r + 4), 48, 60));
  const rise = {
    att: lenS,
    dec: 0,
    sus: 1,
    rel: 0.04,
    lowHz: 0,
    highHz: 450,
    sweepHz: 3200,
    sweepS: lenS,
    snd: 0.3,
  };
  addNoise(c, s, g, rise, 0.13 * a.level, 0);
  const v = addSweep(
    c,
    s,
    g,
    f0,
    f0 * 2,
    lenS,
    { att: lenS, dec: 0, sus: 1, rel: 0.04, lp: 2400, mb: 0.3, snd: 0.3 },
    0.1 * a.level,
    0,
  );
  if (v) v.pb = 0.25;
  // Soft ticks counting up while the number climbs.
  const steps = Math.floor(lenS / (60 / c.bpm / 2));
  const m = fold(stepMidi(c.score, r + 7), 84, 96);
  for (let i = 0; i < steps; i += 1) {
    const ts = s + beatSample(c, i * 0.5);
    if (ts >= g) break;
    addTone(
      c,
      ts,
      ts + 1,
      midiHz(m),
      TICK,
      (0.05 + (0.1 * i) / Math.max(1, steps)) * a.level,
      i % 2 === 0 ? -0.3 : 0.3,
    );
  }
}

function accentHit(c, a) {
  const s = Math.round((a.atMs * c.rate) / 1000);
  const r = chordOf(c, a.atMs);
  bellChord(c, s, r, a.level, 0.012);
  addSweep(
    c,
    s,
    s + Math.round(0.4 * c.rate),
    100,
    40,
    0.12,
    BOOM,
    0.45 * a.level,
    0,
  );
  addNoise(c, s, s + Math.round(0.1 * c.rate), BURST, 0.07 * a.level, 0);
}

function accentCadence(c, a) {
  const s = Math.round((a.atMs * c.rate) / 1000);
  const pal = c.pal;
  // The tonic chord, spread wide, landing on the downbeat and then ringing out.
  const idxs = [0, 4, 7, 9];
  const pans = [-0.4, 0.4, -0.2, 0.2];
  const hold = c.len + Math.round(c.rate);
  for (let j = 0; j < idxs.length; j += 1) {
    const m = fold(stepMidi(c.score, idxs[j]), 50, 78);
    addTone(
      c,
      s,
      hold,
      midiHz(m),
      {
        wa: SAW,
        wb: TRI,
        rb: 1.003,
        mb: 0.5,
        att: 0.02,
        dec: 0,
        sus: 1,
        rel: 0.3,
        lp: 1800,
        snd: 0.45,
      },
      0.13 * a.level,
      pans[j],
    );
  }
  addTone(
    c,
    s,
    hold,
    midiHz(fold(stepMidi(c.score, 0), 33, 45)),
    pal.bass,
    pal.bassAmp * a.level,
    0,
  );
  bellChord(c, s, 0, a.level * 0.8, 0.03);
  addSweep(
    c,
    s,
    s + Math.round(0.4 * c.rate),
    80,
    40,
    0.15,
    BOOM,
    0.4 * a.level,
    0,
  );
}

function buildVoices(c, sec) {
  const layers = sec.layers;
  const has = (name) => layers.indexOf(name) >= 0;
  if (has("pad")) layerPad(c);
  if (has("arp")) layerArp(c, sec);
  if (has("lead")) layerLead(c, sec);
  if (has("bass")) layerBass(c);
  if (has("kick")) layerKick(c);
  if (has("hat")) layerHat(c);
  if (has("tick")) layerTick(c);
  for (let i = 0; i < sec.accents.length; i += 1) {
    const a = sec.accents[i];
    if (a.type === "sting") accentSting(c, a);
    else if (a.type === "tick") accentTick(c, a);
    else if (a.type === "riser") accentRiser(c, a);
    else if (a.type === "hit") accentHit(c, a);
    else accentCadence(c, a);
  }
  c.voices.sort((a, b) => a.s - b.s);
}

// ----------------------------------------------------------------- kernels

function runTonal(v, bl, br, sd, base, a, b, rateInv) {
  let f = v.f;
  let pa = v.pa;
  let pb = v.pb;
  let e = v.e;
  let st = v.st;
  let y = v.y;
  const fm = v.fm;
  const fl = v.fl;
  const wa = v.wa;
  const wb = v.wb;
  const rb = v.rb;
  const mb = v.mb;
  const att = v.att;
  const dec = v.dec;
  const sus = v.sus;
  const rel = v.rel;
  const lp = v.lp;
  const amp = v.amp;
  const pl = v.pl * amp;
  const pr = v.pr * amp;
  const snd = v.snd * amp;
  const g = v.g;
  for (let i = a; i < b; i += 1) {
    if (st === 0) {
      e += att;
      if (e >= 1) {
        e = 1;
        st = 1;
      }
    } else if (st === 1) e = sus + (e - sus) * dec;
    if (st < 2 && base + i >= g) st = 2;
    if (st === 2) e *= rel;
    if (st !== 0 && e < 0.0001 && (st === 2 || sus < 0.0001)) {
      v.done = true;
      break;
    }
    const qa = pa * 2048;
    const ja = qa | 0;
    let x = wa[ja] + (wa[ja + 1] - wa[ja]) * (qa - ja);
    pa += f * rateInv;
    if (pa >= 1) pa -= 1;
    if (mb !== 0) {
      const qb = pb * 2048;
      const jb = qb | 0;
      x += mb * (wb[jb] + (wb[jb + 1] - wb[jb]) * (qb - jb));
      pb += f * rb * rateInv;
      if (pb >= 1) pb -= 1;
    }
    if (fm !== 1) {
      f *= fm;
      if (fm < 1) {
        if (f < fl) f = fl;
      } else if (f > fl) f = fl;
    }
    y += lp * (x - y);
    const o = y * e;
    bl[i] += o * pl;
    br[i] += o * pr;
    sd[i] += o * snd;
  }
  v.f = f;
  v.pa = pa;
  v.pb = pb;
  v.e = e;
  v.st = st;
  v.y = y;
}

function runNoise(v, bl, br, sd, base, a, b) {
  let ns = v.ns;
  let e = v.e;
  let st = v.st;
  let y1 = v.y1;
  let y2 = v.y2;
  let c2 = v.c2;
  const c1 = v.c1;
  const c2m = v.c2m;
  const c2l = v.c2l;
  const att = v.att;
  const dec = v.dec;
  const sus = v.sus;
  const rel = v.rel;
  const amp = v.amp;
  const pl = v.pl * amp;
  const pr = v.pr * amp;
  const snd = v.snd * amp;
  const g = v.g;
  for (let i = a; i < b; i += 1) {
    if (st === 0) {
      e += att;
      if (e >= 1) {
        e = 1;
        st = 1;
      }
    } else if (st === 1) e = sus + (e - sus) * dec;
    if (st < 2 && base + i >= g) st = 2;
    if (st === 2) e *= rel;
    if (st !== 0 && e < 0.0001 && (st === 2 || sus < 0.0001)) {
      v.done = true;
      break;
    }
    ns ^= ns << 13;
    ns ^= ns >>> 17;
    ns ^= ns << 5;
    const w = ns * 4.656612873077393e-10;
    y1 += c1 * (w - y1);
    y2 += c2 * (w - y1 - y2);
    if (c2m !== 1) {
      c2 *= c2m;
      if (c2m > 1 ? c2 > c2l : c2 < c2l) c2 = c2l;
    }
    const o = y2 * e;
    bl[i] += o * pl;
    br[i] += o * pr;
    sd[i] += o * snd;
  }
  v.ns = ns;
  v.e = e;
  v.st = st;
  v.y1 = y1;
  v.y2 = y2;
  v.c2 = c2;
}

// ------------------------------------------------------------------ reverb

const COMB_L = [1557, 1617, 1491, 1422];
const COMB_R = [1580, 1640, 1514, 1445];
const ALLPASS = [225, 556];

/** A small Schroeder reverb: four damped combs and two allpasses a side. */
function createReverb(rate) {
  const sc = rate / 44100;
  const rt = 1.7;
  function side(lens) {
    const combs = [];
    const fb = new Float64Array(4);
    for (let j = 0; j < 4; j += 1) {
      const n = Math.max(8, Math.round(lens[j] * sc));
      combs.push(new Float32Array(n));
      fb[j] = Math.pow(10, (-3 * n) / (rate * rt));
    }
    const aps = [];
    for (let j = 0; j < 2; j += 1)
      aps.push(new Float32Array(Math.max(4, Math.round(ALLPASS[j] * sc))));
    return {
      combs,
      fb,
      pos: new Int32Array(4),
      damp: new Float64Array(4),
      aps,
      apos: new Int32Array(2),
    };
  }
  return { l: side(COMB_L), r: side(COMB_R) };
}

function reverbSample(sd, x) {
  let sum = 0;
  for (let j = 0; j < 4; j += 1) {
    const buf = sd.combs[j];
    const p = sd.pos[j];
    const y = buf[p];
    const d = y * 0.65 + sd.damp[j] * 0.35;
    sd.damp[j] = d;
    buf[p] = x + d * sd.fb[j];
    sd.pos[j] = p + 1 >= buf.length ? 0 : p + 1;
    sum += y;
  }
  let out = sum * 0.25;
  for (let j = 0; j < 2; j += 1) {
    const buf = sd.aps[j];
    const p = sd.apos[j];
    const held = buf[p];
    const v = out - 0.5 * held;
    buf[p] = v;
    out = held + 0.5 * v;
    sd.apos[j] = p + 1 >= buf.length ? 0 : p + 1;
  }
  return out;
}

// -------------------------------------------------------- section renderer

/**
 * The ring-out: the last slide's sound decays smoothly to -62 dB by 250 ms
 * before the track ends, after a short hold, so the track ends in silence
 * whatever the last hold is. It is a function of time alone, so every
 * section applies it to its own samples.
 */
function ringPlan(tl) {
  const k = tl.starts.length - 1;
  const lastMs = tl.durMs[k];
  const quiet = Math.max(1, lastMs - 250);
  const holdMs = Math.min(600, quiet / 3);
  const decaySamples = ((quiet - holdMs) * tl.rate) / 1000;
  return {
    start: tl.starts[k],
    holdSamples: Math.round((holdMs * tl.rate) / 1000),
    k: Math.log(Math.pow(10, 62 / 20)) / Math.max(1, decaySamples),
  };
}

/**
 * A streaming renderer for one slide's section: `render(left, right, count)`
 * writes the next `count` samples (or fewer at the end), so a caller can render
 * in small slices. The section covers its slide plus its own reverb and release
 * tail; `offset` is where it starts in the track, `length` how long it is.
 */
export function createSectionRenderer(score, k, rate) {
  const sr = rate || SAMPLE_RATE;
  const tl = scoreTimeline(score, sr);
  const sec = score.sections[k];
  const isLast = k === score.sections.length - 1;
  const len = tl.lens[k];
  const tail = isLast ? 0 : Math.round(TAIL_S * sr);
  const pal = PALETTES[score.mood];
  const endQuietMs = tl.totalMs - ENDING_QUIET_MS;
  const c = {
    score,
    pal,
    rate: sr,
    len,
    beats: sec.beats,
    bpm: sec.bpm,
    spb: (sr * 60) / sec.bpm,
    chords: sec.chords,
    voices: [],
    groove: 0,
    wet: 1,
    r: createRng(mixSeed(score.seed, 7919 * (k + 1))),
    keep(s) {
      return tl.startMs[k] + (s * 1000) / sr < endQuietMs;
    },
  };
  for (let i = 0; i < sec.accents.length; i += 1) {
    const a = sec.accents[i];
    if (a.type === "riser")
      c.groove = Math.max(
        c.groove,
        Math.round(((a.atMs + a.lenMs) * sr) / 1000),
      );
  }
  buildVoices(c, sec);
  return {
    offset: tl.starts[k],
    length: len + tail,
    rate: sr,
    pos: 0,
    next: 0,
    active: [],
    voices: c.voices,
    dryLength: len,
    ring: ringPlan(tl),
    reverb: createReverb(sr),
    bl: new Float64Array(CHUNK),
    br: new Float64Array(CHUNK),
    sd: new Float64Array(CHUNK),
    render(left, right, count) {
      return renderSlice(this, left, right, count);
    },
  };
}

function renderSlice(r, left, right, count) {
  const n = Math.min(count, r.length - r.pos);
  const rateInv = 1 / r.rate;
  let done = 0;
  while (done < n) {
    const m = Math.min(CHUNK, n - done);
    const t0 = r.pos;
    const t1 = t0 + m;
    const bl = r.bl;
    const br = r.br;
    const sd = r.sd;
    bl.fill(0, 0, m);
    br.fill(0, 0, m);
    sd.fill(0, 0, m);
    while (r.next < r.voices.length && r.voices[r.next].s < t1) {
      r.active.push(r.voices[r.next]);
      r.next += 1;
    }
    let keep = 0;
    for (let j = 0; j < r.active.length; j += 1) {
      const v = r.active[j];
      const a = Math.max(0, v.s - t0);
      if (v.kind === 0) runTonal(v, bl, br, sd, t0, a, m, rateInv);
      else runNoise(v, bl, br, sd, t0, a, m);
      if (!v.done) r.active[keep++] = v;
    }
    r.active.length = keep;
    const rv = r.reverb;
    const ring = r.ring;
    for (let i = 0; i < m; i += 1) {
      const x = sd[i];
      let l = bl[i] + reverbSample(rv.l, x);
      let rr = br[i] + reverbSample(rv.r, x);
      const abs = r.offset + t0 + i;
      if (abs >= ring.start + ring.holdSamples) {
        const gain = Math.exp(-ring.k * (abs - ring.start - ring.holdSamples));
        l *= gain;
        rr *= gain;
      }
      left[done + i] = l;
      right[done + i] = rr;
    }
    r.pos = t1;
    done += m;
  }
  return n;
}

/** One slide's section, whole: { left, right, offset, length } (Float32Array). */
export function renderSection(score, k, rate) {
  const r = createSectionRenderer(score, k, rate);
  const left = new Float32Array(r.length);
  const right = new Float32Array(r.length);
  r.render(left, right, r.length);
  return { left, right, offset: r.offset, length: r.length };
}

// ------------------------------------------------------------------ master

/** The track before the master gain and limiter: sections added up, cut at the end. */
export function renderTrackRaw(score, rate) {
  const sr = rate || SAMPLE_RATE;
  const tl = scoreTimeline(score, sr);
  const left = new Float32Array(tl.totalSamples);
  const right = new Float32Array(tl.totalSamples);
  const l = new Float32Array(CHUNK);
  const r = new Float32Array(CHUNK);
  for (let k = 0; k < score.sections.length; k += 1) {
    const sec = createSectionRenderer(score, k, sr);
    const end = Math.min(sec.length, tl.totalSamples - sec.offset);
    let at = 0;
    while (at < end) {
      const got = sec.render(l, r, Math.min(CHUNK, end - at));
      for (let i = 0; i < got; i += 1) {
        left[sec.offset + at + i] += l[i];
        right[sec.offset + at + i] += r[i];
      }
      at += got;
    }
  }
  return { left, right };
}

/**
 * A look-ahead limiter, in place: no sample ends above `ceilingDb`. The gain
 * eases down over `lookaheadMs` before a peak and back up over `releaseMs`.
 * Returns the deepest gain reduction in dB.
 */
export function limit(left, right, rate, ceilingDb, lookaheadMs, releaseMs) {
  const sr = rate || SAMPLE_RATE;
  const n = left.length;
  const ceil = Math.pow(
    10,
    (ceilingDb === undefined ? PEAK_CEILING_DB : ceilingDb) / 20,
  );
  let over = false;
  for (let i = 0; i < n; i += 1)
    if (Math.abs(left[i]) > ceil || Math.abs(right[i]) > ceil) {
      over = true;
      break;
    }
  if (!over) return 0;
  const la = Math.max(1, Math.round((sr * (lookaheadMs || 6)) / 1000));
  function need(i) {
    const p = Math.max(Math.abs(left[i]), Math.abs(right[i]));
    return p > ceil ? ceil / p : 1;
  }
  // The lowest requirement in the window [i, i + la], found with a ring of indices.
  const low = new Float32Array(n);
  const ring = new Int32Array(la + 2);
  const lowAt = new Float64Array(la + 2);
  const size = la + 2;
  let head = 0;
  let count = 0;
  for (let i = n - 1; i >= 0; i -= 1) {
    const here = need(i);
    while (count > 0 && lowAt[(head + count - 1) % size] >= here) count -= 1;
    ring[(head + count) % size] = i;
    lowAt[(head + count) % size] = here;
    count += 1;
    while (count > 0 && ring[head] > i + la) {
      head = (head + 1) % size;
      count -= 1;
    }
    low[i] = lowAt[head];
  }
  // The window's average eases the gain in; it is never above the requirement.
  const relCoef = 1 - Math.exp(-1 / ((sr * (releaseMs || 80)) / 1000));
  let run = 0;
  let g = 1;
  let worst = 1;
  for (let i = 0; i < n; i += 1) {
    run += low[i];
    if (i > la) run -= low[i - la - 1];
    const avg = run / Math.min(i + 1, la + 1);
    g = avg < g ? avg : g + (avg - g) * relCoef;
    if (g < worst) worst = g;
    left[i] *= g;
    right[i] *= g;
  }
  return -20 * Math.log10(worst);
}

/** Applies the score's gain, then the limiter, in place. */
export function masterTrack(left, right, score, rate) {
  const gain = Math.pow(10, score.master.gainDb / 20);
  for (let i = 0; i < left.length; i += 1) {
    left[i] *= gain;
    right[i] *= gain;
  }
  limit(left, right, rate, score.master.ceilingDb, 6, 80);
}

/** The finished track at the score's own level: { left, right } (Float32Array). */
export function renderTrack(score, rate) {
  const t = renderTrackRaw(score, rate);
  masterTrack(t.left, t.right, score, rate);
  return t;
}

// ---------------------------------------------------------------- loudness

function biquadK(rate) {
  // ITU-R BS.1770 K-weighting: a high shelf, then a high pass.
  const f1 = 1681.974450955533;
  const g1 = 3.999843853973347;
  const q1 = 0.7071752369554196;
  const k1 = Math.tan((Math.PI * f1) / rate);
  const vh = Math.pow(10, g1 / 20);
  const vb = Math.pow(vh, 0.4996667741545416);
  const a0 = 1 + k1 / q1 + k1 * k1;
  const shelf = {
    b0: (vh + (vb * k1) / q1 + k1 * k1) / a0,
    b1: (2 * (k1 * k1 - vh)) / a0,
    b2: (vh - (vb * k1) / q1 + k1 * k1) / a0,
    a1: (2 * (k1 * k1 - 1)) / a0,
    a2: (1 - k1 / q1 + k1 * k1) / a0,
  };
  const f2 = 38.13547087602444;
  const q2 = 0.5003270373238773;
  const k2 = Math.tan((Math.PI * f2) / rate);
  const c0 = 1 + k2 / q2 + k2 * k2;
  const high = {
    b0: 1,
    b1: -2,
    b2: 1,
    a1: (2 * (k2 * k2 - 1)) / c0,
    a2: (1 - k2 / q2 + k2 * k2) / c0,
  };
  return [shelf, high];
}

function hopEnergies(x, sums, hop, rate) {
  const f = biquadK(rate);
  const s = f[0];
  const h = f[1];
  let s1 = 0;
  let s2 = 0;
  let h1 = 0;
  let h2 = 0;
  const n = x.length;
  let acc = 0;
  for (let i = 0; i < n; i += 1) {
    const v = x[i];
    const w = v - s.a1 * s1 - s.a2 * s2;
    const y = s.b0 * w + s.b1 * s1 + s.b2 * s2;
    s2 = s1;
    s1 = w;
    const u = y - h.a1 * h1 - h.a2 * h2;
    const z = h.b0 * u + h.b1 * h1 + h.b2 * h2;
    h2 = h1;
    h1 = u;
    acc += z * z;
    if ((i + 1) % hop === 0) {
      sums[(i + 1) / hop - 1] += acc;
      acc = 0;
    }
  }
}

/**
 * Integrated loudness in LUFS (ITU-R BS.1770 K-weighting, 400 ms blocks every
 * 100 ms, the absolute gate at -70 LUFS and the relative gate 10 LU below).
 * Returns -Infinity for silence. A signal under 400 ms is measured whole.
 */
export function measureLufs(left, right, rate) {
  const sr = rate || SAMPLE_RATE;
  const n = Math.min(left.length, right.length);
  const hop = Math.round(sr * 0.1);
  const hops = Math.floor(n / hop);
  if (n === 0) return -Infinity;
  const sums = new Float64Array(Math.max(1, hops));
  hopEnergies(left.subarray ? left.subarray(0, n) : left, sums, hop, sr);
  hopEnergies(right.subarray ? right.subarray(0, n) : right, sums, hop, sr);
  const z = [];
  if (hops >= 4) {
    for (let i = 0; i + 4 <= hops; i += 1)
      z.push((sums[i] + sums[i + 1] + sums[i + 2] + sums[i + 3]) / (4 * hop));
  } else {
    let total = 0;
    for (let i = 0; i < hops; i += 1) total += sums[i];
    z.push(total / Math.max(1, hops * hop));
  }
  const lufs = (v) => -0.691 + 10 * Math.log10(v);
  let sum = 0;
  let cnt = 0;
  for (let i = 0; i < z.length; i += 1)
    if (z[i] > 0 && lufs(z[i]) > -70) {
      sum += z[i];
      cnt += 1;
    }
  if (cnt === 0) return -Infinity;
  const gate = lufs(sum / cnt) - 10;
  sum = 0;
  cnt = 0;
  for (let i = 0; i < z.length; i += 1)
    if (z[i] > 0 && lufs(z[i]) > gate && lufs(z[i]) > -70) {
      sum += z[i];
      cnt += 1;
    }
  return cnt === 0 ? -Infinity : lufs(sum / cnt);
}

/** The highest absolute sample over both channels. */
export function samplePeak(left, right) {
  let p = 0;
  for (let i = 0; i < left.length; i += 1) {
    const a = Math.abs(left[i]);
    const b = Math.abs(right[i]);
    if (a > p) p = a;
    if (b > p) p = b;
  }
  return p;
}

/**
 * Renders the score, measures it and sets one gain (master.gainDb) that puts
 * the finished, limited track at -14 LUFS. Returns the score with that gain
 * and the finished samples: { score, left, right, lufs, peakDb }.
 */
export function calibrateScore(score, rate, targetLufs) {
  const sr = rate || SAMPLE_RATE;
  const target = targetLufs === undefined ? TARGET_LUFS : targetLufs;
  assertScore(score);
  const raw = renderTrackRaw(score, sr);
  const first = measureLufs(raw.left, raw.right, sr);
  if (!Number.isFinite(first)) throw new Error("the score renders to silence");
  const out = JSON.parse(JSON.stringify(score));
  let gain = Math.round((target - first) * 100) / 100;
  const left = new Float32Array(raw.left.length);
  const right = new Float32Array(raw.right.length);
  let result = null;
  for (let pass = 0; pass < 6; pass += 1) {
    out.master.gainDb = gain;
    left.set(raw.left);
    right.set(raw.right);
    masterTrack(left, right, out, sr);
    const lufs = measureLufs(left, right, sr);
    result = { score: out, left, right, lufs };
    const err = target - lufs;
    if (Math.abs(err) < 0.05) break;
    gain = Math.round((gain + err) * 100) / 100;
  }
  result.peakDb =
    20 * Math.log10(Math.max(1e-9, samplePeak(result.left, result.right)));
  return result;
}
