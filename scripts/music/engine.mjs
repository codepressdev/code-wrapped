// Original music for Code Wrapped: one composed track per cut, from a deck's
// slide structure, rendered to samples by plain arithmetic. Nothing is
// sampled, downloaded or looked up.
//
// This file is portable on purpose, so the deck can carry the very same text
// inside its one script:
//   - no imports and no host objects: only the language's own built-ins;
//   - no clock and no randomness but the seeded generator below, no file or
//     network access, so one score always renders to the same samples;
//   - top-level `function` and `const` declarations only, and every `export`
//     starts its line, so a caller can strip the word and run the text anywhere.
//
// The flow:
//   composeScore(structure, {mood, seed, capMs, floorMs})
//       -> a score: one tempo, and per slide a whole number of 4/4 bars, an
//          arrangement part, chords, layers and accents
//   createTrackRenderer(score, rate, {fromSample})
//       -> the whole track as one stream: voices sustain across slide
//          changes and share one effects bus; it renders in slices
//   renderTrackRaw -> masterTrack   ->  the track at the score's level
//   calibrateScore                  ->  measures the track and sets master.gainDb
//
// `structure` is only [{ kind, startMs, durationMs, hasNumber }]: what each slide
// is called, when it starts, how long it is held and whether it counts a number
// up. Music never sees a name, a number's value or a word of the deck.

export const SCORE_VERSION = 2;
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
/** Arrangement parts: each sets which layers play and how hard. */
export const PARTS = ["intro", "build", "drop", "breakdown", "outro"];
export const LAYERS = [
  "kick",
  "snare",
  "hat",
  "perc",
  "bass",
  "pad",
  "keys",
  "arp",
  "lead",
];
export const ROLES = ["opener", "body", "closer"];
export const ACCENT_TYPES = ["sting", "impact", "fill", "hit", "cadence"];
export const TARGET_LUFS = -14;
export const PEAK_CEILING_DB = -2;
export const MAX_SCORE_BYTES = 65536;
/** Nothing starts in the last 500 ms of the track. */
export const ENDING_QUIET_MS = 500;
export const MAX_SECTIONS = 96;
export const MAX_TRACK_MS = 300000;
/** The smallest step of a section's length: a sixteenth of a bar (one beat is 0.25). */
export const BAR_STEP = 0.0625;
const MAX_BARS = 256;
const MIN_SLIDE_MS = 400;
const CHUNK = 1024;
/** A renderer that starts mid-track runs its effects this long first, unheard. */
const WARM_S = 0.4;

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

// ------------------------------------------------------------------ tables

const TN = 2048;

function makeSine() {
  const t = new Float64Array(TN + 1);
  for (let i = 0; i <= TN; i += 1) t[i] = Math.sin((2 * Math.PI * i) / TN);
  t[TN] = t[0];
  return t;
}

const SIN = makeSine();
/** Band-limited waves, made on first use: saw (1), square (2), triangle (3). */
const WAVE_CACHE = {};
const HARMONIC_STEPS = [
  1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 256,
];

function harmonicTable(kind, count) {
  const t = new Float64Array(TN + 1);
  for (let h = 1; h <= count; h += 1) {
    let a = 0;
    if (kind === 1) a = 1 / h;
    else if (h % 2 === 1)
      a = kind === 2 ? 1 / h : (((h - 1) / 2) % 2 === 0 ? 1 : -1) / (h * h);
    if (a === 0) continue;
    for (let i = 0; i < TN; i += 1) t[i] += a * SIN[(h * i) & (TN - 1)];
  }
  const scale = kind === 1 ? 0.54 : kind === 2 ? 1.05 : 0.81;
  for (let i = 0; i < TN; i += 1) t[i] *= scale;
  t[TN] = t[0];
  return t;
}

/** The table of wave `kind` (0 sine) with as many harmonics as `hz` allows at `rate`. */
function tableFor(kind, hz, rate) {
  if (kind === 0) return SIN;
  const most = Math.floor((0.42 * rate) / Math.max(1, hz));
  let count = 1;
  for (let i = 0; i < HARMONIC_STEPS.length; i += 1)
    if (HARMONIC_STEPS[i] <= most) count = HARMONIC_STEPS[i];
  const name = kind + ":" + count;
  if (!WAVE_CACHE[name]) WAVE_CACHE[name] = harmonicTable(kind, count);
  return WAVE_CACHE[name];
}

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

/** The score's scale: its mode's, or the style's own (semitones from the tonic). */
function scaleOf(score) {
  return score.mode === "scale" ? score.style.scale : SCALES[score.mode];
}

/** The MIDI note of scale step `idx` counted from the key's tonic (step 0, near middle C). */
function stepMidi(score, idx) {
  const scale = scaleOf(score);
  const n = scale.length;
  const oct = Math.floor(idx / n);
  return 60 + KEY_PC[score.key] + scale[idx - oct * n] + 12 * oct;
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

/** The scale step of chord degree `root` (0-6) moved by octaves so it sounds in [lo, lo + 12). */
function anchor(score, root, lo) {
  const n = scaleOf(score).length;
  let idx = root;
  while (stepMidi(score, idx) < lo) idx += n;
  while (stepMidi(score, idx) >= lo + 12) idx -= n;
  return idx;
}

/** Close-position chord: `steps` above degree `root`, each folded into [lo, lo + 12), sorted. */
function voicing(score, root, steps, lo) {
  const notes = [];
  for (let i = 0; i < steps.length; i += 1) {
    let m = fold(stepMidi(score, root + steps[i]), lo, lo + 12);
    while (notes.indexOf(m) >= 0) m += 12;
    notes.push(m);
  }
  notes.sort((a, b) => a - b);
  return notes;
}

function isMinorish(mode, scale) {
  if (mode === "scale") return scale.indexOf(3) >= 0 && scale.indexOf(4) < 0;
  return mode === "minor" || mode === "dorian";
}

// ---------------------------------------------------------------- patches

/**
 * A subtractive voice: up to three oscillators ([wave, semitones, cents,
 * gain]), an amp envelope, a resonant low-pass with its own envelope (in
 * octaves above `cut`), vibrato, level, and sends.
 */
function synth(o) {
  return {
    type: 0,
    osc: o.osc,
    a: o.a ?? 0.005,
    d: o.d ?? 0.3,
    s: o.s ?? 0.7,
    r: o.r ?? 0.12,
    cut: o.cut ?? 2000,
    res: o.res ?? 0.15,
    fa: o.fa ?? 0,
    fd: o.fd ?? 0.2,
    key: o.key ?? 0.5,
    vib: o.vib ?? 0,
    vibHz: o.vibHz ?? 5,
    vibDelay: o.vibDelay ?? 0.25,
    amp: o.amp ?? 0.1,
    rv: o.rv ?? 0.15,
    dl: o.dl ?? 0,
    duck: o.duck ?? 0,
  };
}

/** A two-operator FM voice (electric piano, bells): carrier, modulator, and a short bright tine. */
function fm(o) {
  return {
    type: 1,
    ratio: o.ratio ?? 1,
    i0: o.i0 ?? 0.3,
    i1: o.i1 ?? 0.05,
    id: o.id ?? 0.4,
    tine: o.tine ?? 0,
    tineRatio: o.tineRatio ?? 14,
    tineD: o.tineD ?? 0.05,
    a: o.a ?? 0.002,
    d: o.d ?? 1,
    s: o.s ?? 0.2,
    r: o.r ?? 0.2,
    lp: o.lp ?? 6000,
    vib: o.vib ?? 0,
    vibHz: o.vibHz ?? 0.7,
    amp: o.amp ?? 0.08,
    rv: o.rv ?? 0.2,
    dl: o.dl ?? 0,
    duck: o.duck ?? 0,
  };
}

/** A kick: a sine falling from f0 to f1, a click, and soft drive. */
function kickPatch(o) {
  return {
    f0: o.f0 ?? 150,
    f1: o.f1 ?? 48,
    pd: o.pd ?? 0.035,
    dec: o.dec ?? 0.3,
    click: o.click ?? 0.25,
    drive: o.drive ?? 1.4,
    amp: o.amp ?? 0.5,
  };
}

/**
 * Shaped noise through a state-variable filter (mode 0 low, 1 band, 2 high),
 * with an optional pitched body and clap bursts: snares, claps, hats,
 * cymbals, swells.
 */
function noisePatch(o) {
  return {
    mode: o.mode ?? 2,
    cut: o.cut ?? 7000,
    to: o.to ?? 0,
    q: o.q ?? 0.8,
    a: o.a ?? 0.001,
    d: o.d ?? 0.05,
    s: o.s ?? 0,
    r: o.r ?? 0.02,
    tone: o.tone ?? 0,
    toneHz: o.toneHz ?? 190,
    toneEnd: o.toneEnd ?? 0,
    toneD: o.toneD ?? 0.06,
    bursts: o.bursts ?? 1,
    gap: o.gap ?? 0.011,
    amp: o.amp ?? 0.1,
    rv: o.rv ?? 0.1,
    dl: o.dl ?? 0,
  };
}

// ------------------------------------------------------------------ styles

// A style is everything a track's sound is made of, as plain data: a key and
// mode choice (or a scale of its own), a tempo range, chord progressions
// (scale degrees), which layers each part plays, the instruments, the grooves
// and the room they sit in. It holds numbers, `true`/`false` and names from
// the fixed lists only, so it can carry no words. A seed picks the key, mode,
// tempo, progressions and groove variations within it.
//
// The four moods are the built-in styles below. A person's agent can write
// its own style (start from `music --print-style <mood>`); validateStyle says
// what is allowed, field by field.
//
// The built-in moods keep their tempo at most 120 bpm, so a bar lasts at
// least 2 s; a faster style gives each slide of a video cut enough whole bars
// to meet the 2 s floor (see snapBars).
const STYLES = {
  // Synth-pop: wide detuned saws, a plucked arpeggio, octave-pumping bass,
  // four on the floor with a clap, open hats on the off-beats.
  bright: {
    tonics: ["C", "D", "E", "F", "G", "A"],
    modes: ["major", "lydian"],
    tempo: [108, 118],
    swing: 0,
    human: 0.002,
    progs: [
      [1, 5, 6, 4],
      [1, 6, 4, 5],
      [1, 4, 6, 5],
      [1, 3, 4, 5],
    ],
    alts: [
      [4, 5, 3, 6],
      [6, 4, 1, 5],
      [4, 1, 5, 5],
    ],
    maxDensity: 3,
    parts: {
      intro: ["pad", "arp", "hat", "bass"],
      build: ["pad", "arp", "hat", "kick", "bass", "perc"],
      drop: [
        "pad",
        "arp",
        "hat",
        "kick",
        "snare",
        "bass",
        "keys",
        "lead",
        "perc",
      ],
      breakdown: ["pad", "arp", "keys", "lead", "hat", "bass", "perc"],
      outro: ["pad"],
    },
    openParts: ["build", "drop"],
    crackle: false,
    pad: {
      type: "synth",
      osc: [
        [1, 0, -9, 0.5],
        [1, 0, 9, 0.5],
        [1, 12, 4, 0.22],
      ],
      a: 0.18,
      d: 0.8,
      s: 0.85,
      r: 0.45,
      cut: 1500,
      res: 0.15,
      fa: 1.1,
      fd: 0.9,
      amp: 0.093,
      rv: 0.45,
      dl: 0.04,
      duck: 1,
    },
    padSteps: [0, 2, 4, 7],
    padLo: 55,
    arp: {
      type: "synth",
      osc: [
        [1, 0, -6, 0.55],
        [2, 0, 6, 0.45],
      ],
      a: 0.002,
      d: 0.16,
      s: 0,
      r: 0.06,
      cut: 700,
      res: 0.35,
      fa: 3.2,
      fd: 0.1,
      amp: 0.098,
      rv: 0.25,
      dl: 0.32,
      duck: 0.6,
    },
    arpSteps: [0, 2, 4, 7, 9, 7, 4, 2],
    arpLo: 64,
    bass: {
      type: "synth",
      osc: [
        [1, 0, 0, 0.65],
        [0, -12, 0, 0.6],
      ],
      a: 0.003,
      d: 0.2,
      s: 0.55,
      r: 0.05,
      cut: 260,
      res: 0.3,
      fa: 2.2,
      fd: 0.09,
      amp: 0.2,
      rv: 0,
      duck: 1,
    },
    bassPat: [
      [0, 0.45, 0, 1],
      [0.5, 0.4, 7, 0.75],
      [1, 0.45, 0, 0.9],
      [1.5, 0.4, 7, 0.75],
      [2, 0.45, 0, 0.95],
      [2.5, 0.4, 7, 0.75],
      [3, 0.45, 0, 0.9],
      [3.5, 0.5, 99, 0.8],
    ],
    keys: {
      type: "fm",
      ratio: 1,
      i0: 0.5,
      i1: 0.06,
      id: 0.25,
      tine: 0.12,
      a: 0.002,
      d: 0.5,
      s: 0.15,
      r: 0.12,
      lp: 5000,
      amp: 0.065,
      rv: 0.3,
      dl: 0.12,
      duck: 1,
    },
    keysPat: [
      [0, 0.4, 1],
      [0.75, 0.25, 0.65],
      [1.5, 0.4, 0.85],
      [2.5, 0.4, 0.9],
      [3.25, 0.5, 0.7],
    ],
    keysSteps: [0, 2, 4, 7],
    keysLo: 60,
    lead: {
      type: "synth",
      osc: [
        [2, 0, -5, 0.55],
        [1, 0, 6, 0.45],
      ],
      a: 0.008,
      d: 0.3,
      s: 0.65,
      r: 0.14,
      cut: 2600,
      res: 0.2,
      fa: 1,
      fd: 0.18,
      vib: 0.0045,
      vibHz: 5.5,
      amp: 0.09,
      rv: 0.3,
      dl: 0.3,
    },
    leadLo: 67,
    bell: {
      type: "fm",
      ratio: 3.5,
      i0: 0.6,
      i1: 0.02,
      id: 0.3,
      d: 1.2,
      s: 0,
      r: 0.3,
      amp: 0.07,
      rv: 0.4,
      dl: 0.2,
    },
    kick: {
      type: "kick",
      f0: 155,
      f1: 50,
      pd: 0.03,
      dec: 0.15,
      click: 0.25,
      drive: 1.6,
      amp: 0.3,
    },
    kickPat: [
      [
        [0, 1],
        [1, 0.95],
        [2, 1],
        [3, 0.95],
      ],
    ],
    snare: {
      type: "noise",
      mode: 1,
      cut: 1400,
      q: 0.9,
      d: 0.16,
      bursts: 3,
      gap: 0.009,
      tone: 0.15,
      toneHz: 210,
      amp: 0.48,
      rv: 0.25,
    },
    snarePat: [
      [1, 1],
      [3, 1],
    ],
    hat: {
      type: "noise",
      mode: 2,
      cut: 7500,
      q: 1,
      d: 0.035,
      amp: 0.06,
      rv: 0.05,
    },
    open: {
      type: "noise",
      mode: 2,
      cut: 7000,
      q: 1,
      d: 0.22,
      amp: 0.05,
      rv: 0.12,
    },
    hatPats: [
      [[0.5, 1]],
      [
        [0, 0.6],
        [0.5, 1],
      ],
      [
        [0, 0.6],
        [0.25, 0.35],
        [0.5, 1],
        [0.75, 0.35],
      ],
    ],
    openPat: [[0.5, 1]],
    perc: {
      type: "noise",
      mode: 1,
      cut: 6000,
      q: 1.2,
      a: 0.004,
      d: 0.05,
      amp: 0.035,
      rv: 0.1,
    },
    percPat: [
      [0.25, 0.7],
      [0.75, 1],
      [1.25, 0.7],
      [1.75, 0.9],
      [2.25, 0.7],
      [2.75, 1],
      [3.25, 0.7],
      [3.75, 0.9],
    ],
    crash: {
      type: "noise",
      mode: 2,
      cut: 5000,
      q: 0.7,
      d: 0.55,
      amp: 0.07,
      rv: 0.35,
    },
    room: 0.82,
    damp: 0.35,
    wet: 0.9,
    delayBeats: 0.75,
    fb: 0.35,
    duck: 0.5,
    duckS: 0.12,
    tone: 0,
    comp: 0.3,
  },
  // Lo-fi hip hop: swung drums, a dusty snare, an electric piano with tape
  // wobble, a round bass that walks into each chord, soft vinyl crackle.
  warm: {
    tonics: ["F", "Bb", "Eb", "G", "C", "D"],
    modes: ["major", "dorian"],
    tempo: [82, 92],
    swing: 0.32,
    human: 0.006,
    progs: [
      [1, 6, 2, 5],
      [1, 4, 3, 6],
      [1, 6, 4, 5],
      [1, 3, 4, 4],
    ],
    alts: [
      [4, 3, 2, 5],
      [2, 5, 1, 6],
      [4, 4, 1, 1],
    ],
    maxDensity: 2,
    parts: {
      intro: ["keys", "pad", "perc", "bass"],
      build: ["keys", "pad", "perc", "kick", "bass", "hat"],
      drop: ["keys", "pad", "kick", "snare", "hat", "perc", "bass", "lead"],
      breakdown: ["keys", "pad", "perc", "lead", "bass", "hat"],
      outro: ["pad"],
    },
    openParts: ["build", "drop"],
    crackle: true,
    pad: {
      type: "synth",
      osc: [
        [3, 0, -6, 0.6],
        [1, 0, 7, 0.35],
      ],
      a: 0.6,
      d: 1,
      s: 0.9,
      r: 0.7,
      cut: 800,
      res: 0.05,
      fa: 0.4,
      fd: 1.5,
      amp: 0.076,
      rv: 0.5,
      duck: 0.4,
    },
    padSteps: [0, 2, 4, 6],
    padLo: 53,
    arp: {
      type: "synth",
      osc: [[3, 0, 0, 1]],
      a: 0.003,
      d: 0.3,
      s: 0,
      r: 0.1,
      cut: 1500,
      fa: 1,
      fd: 0.1,
      amp: 0.065,
      rv: 0.3,
      dl: 0.2,
    },
    arpSteps: [0, 4, 7, 9],
    arpLo: 64,
    bass: {
      type: "synth",
      osc: [
        [0, 0, 0, 0.85],
        [3, 12, 0, 0.18],
      ],
      a: 0.01,
      d: 0.6,
      s: 0.65,
      r: 0.08,
      cut: 700,
      res: 0.05,
      fa: 0.6,
      fd: 0.1,
      amp: 0.3,
      rv: 0,
      duck: 0.4,
    },
    bassPat: [
      [0, 1.4, 0, 1],
      [1.5, 0.45, 0, 0.7],
      [2.5, 0.9, 4, 0.85],
      [3.5, 0.5, 99, 0.75],
    ],
    keys: {
      type: "fm",
      ratio: 1,
      i0: 0.42,
      i1: 0.08,
      id: 0.55,
      tine: 0.18,
      tineRatio: 14,
      tineD: 0.04,
      a: 0.003,
      d: 2.2,
      s: 0.3,
      r: 0.3,
      lp: 3200,
      vib: 0.0035,
      vibHz: 0.55,
      amp: 0.07,
      rv: 0.35,
      dl: 0.05,
      duck: 0.4,
    },
    keysPat: [
      [0, 1.4, 1],
      [1.75, 0.5, 0.7],
      [2.5, 1.3, 0.85],
    ],
    keysSteps: [0, 2, 4, 6, 8],
    keysLo: 55,
    lead: {
      type: "synth",
      osc: [
        [3, 0, 0, 0.8],
        [0, 12, 0, 0.25],
      ],
      a: 0.04,
      d: 0.4,
      s: 0.75,
      r: 0.25,
      cut: 2000,
      res: 0.05,
      fa: 0.3,
      fd: 0.3,
      vib: 0.006,
      vibHz: 4.6,
      vibDelay: 0.3,
      amp: 0.083,
      rv: 0.4,
      dl: 0.25,
    },
    leadLo: 64,
    bell: {
      type: "fm",
      ratio: 2,
      i0: 0.4,
      i1: 0.03,
      id: 0.4,
      d: 1.4,
      s: 0,
      r: 0.3,
      lp: 4000,
      amp: 0.06,
      rv: 0.45,
      dl: 0.15,
    },
    kick: {
      type: "kick",
      f0: 115,
      f1: 46,
      pd: 0.04,
      dec: 0.17,
      click: 0.08,
      drive: 1.3,
      amp: 0.26,
    },
    kickPat: [
      [
        [0, 1],
        [1.75, 0.6],
        [2.5, 0.9],
      ],
      [
        [0, 1],
        [2.25, 0.7],
        [2.5, 0.85],
      ],
    ],
    snare: {
      type: "noise",
      mode: 1,
      cut: 1900,
      q: 0.7,
      d: 0.14,
      tone: 0.35,
      toneHz: 185,
      toneEnd: 170,
      toneD: 0.05,
      amp: 0.48,
      rv: 0.25,
    },
    snarePat: [
      [1, 1],
      [3, 1],
      [3.75, 0.25],
    ],
    hat: {
      type: "noise",
      mode: 2,
      cut: 7000,
      q: 0.9,
      a: 0.002,
      d: 0.03,
      amp: 0.05,
      rv: 0.05,
    },
    open: {
      type: "noise",
      mode: 2,
      cut: 6500,
      q: 0.9,
      d: 0.16,
      amp: 0.035,
      rv: 0.1,
    },
    hatPats: [
      [
        [0, 0.8],
        [0.5, 1],
      ],
      [
        [0, 0.8],
        [0.5, 1],
        [0.75, 0.3],
      ],
      [
        [0, 0.8],
        [0.25, 0.35],
        [0.5, 1],
        [0.75, 0.35],
      ],
    ],
    openPat: [],
    perc: {
      type: "noise",
      mode: 1,
      cut: 5200,
      q: 1.1,
      a: 0.008,
      d: 0.045,
      amp: 0.03,
      rv: 0.12,
    },
    percPat: [
      [0.5, 0.8],
      [1.25, 0.5],
      [1.5, 1],
      [2.5, 0.8],
      [3.5, 1],
      [3.75, 0.5],
    ],
    crash: {
      type: "noise",
      mode: 2,
      cut: 4200,
      q: 0.6,
      d: 0.6,
      amp: 0.035,
      rv: 0.4,
    },
    room: 0.8,
    damp: 0.5,
    wet: 0.85,
    delayBeats: 0.75,
    fb: 0.3,
    duck: 0.22,
    duckS: 0.14,
    tone: 7500,
    comp: 0.35,
  },
  // Midnight synthwave: a dark detuned pad, the classic sixteenth arpeggio
  // through a ping-pong delay, a rolling bass, a half-time snare in a big room.
  night: {
    tonics: ["A", "D", "E", "C#", "F#", "B"],
    modes: ["minor", "dorian"],
    tempo: [80, 90],
    swing: 0.08,
    human: 0.002,
    progs: [
      [1, 6, 3, 7],
      [1, 6, 7, 5],
      [1, 4, 6, 7],
      [1, 7, 6, 7],
    ],
    alts: [
      [6, 7, 1, 1],
      [4, 6, 7, 7],
      [6, 3, 7, 4],
    ],
    maxDensity: 3,
    parts: {
      intro: ["pad", "arp", "bass"],
      build: ["pad", "arp", "bass", "hat", "kick"],
      drop: ["pad", "arp", "bass", "kick", "snare", "hat", "lead", "perc"],
      breakdown: ["pad", "arp", "lead", "keys", "bass"],
      outro: ["pad"],
    },
    openParts: ["build", "drop"],
    crackle: false,
    pad: {
      type: "synth",
      osc: [
        [1, 0, -12, 0.5],
        [1, 0, 12, 0.5],
        [2, -12, 0, 0.25],
      ],
      a: 0.5,
      d: 1.5,
      s: 0.9,
      r: 0.9,
      cut: 900,
      res: 0.2,
      fa: 0.9,
      fd: 2.2,
      amp: 0.085,
      rv: 0.6,
      dl: 0.05,
      duck: 0.7,
    },
    padSteps: [0, 2, 4, 7],
    padLo: 53,
    arp: {
      type: "synth",
      osc: [
        [1, 0, -4, 0.6],
        [1, 12, 4, 0.25],
      ],
      a: 0.002,
      d: 0.14,
      s: 0,
      r: 0.06,
      cut: 600,
      res: 0.45,
      fa: 3.4,
      fd: 0.085,
      amp: 0.098,
      rv: 0.35,
      dl: 0.45,
      duck: 0.5,
    },
    arpSteps: [0, 4, 7, 9, 7, 4, 2, 4],
    arpLo: 60,
    bass: {
      type: "synth",
      osc: [
        [1, 0, -5, 0.5],
        [1, 0, 5, 0.5],
        [0, -12, 0, 0.5],
      ],
      a: 0.003,
      d: 0.18,
      s: 0.5,
      r: 0.05,
      cut: 240,
      res: 0.25,
      fa: 1.8,
      fd: 0.08,
      amp: 0.18,
      rv: 0,
      duck: 1,
    },
    bassPat: [
      [0, 0.45, 0, 1],
      [0.5, 0.45, 0, 0.7],
      [1, 0.45, 0, 0.85],
      [1.5, 0.45, 0, 0.7],
      [2, 0.45, 0, 0.9],
      [2.5, 0.45, 0, 0.7],
      [3, 0.45, 7, 0.85],
      [3.5, 0.5, 4, 0.75],
    ],
    keys: {
      type: "fm",
      ratio: 3.01,
      i0: 0.35,
      i1: 0.02,
      id: 0.5,
      a: 0.003,
      d: 1.6,
      s: 0,
      r: 0.4,
      lp: 4500,
      amp: 0.05,
      rv: 0.6,
      dl: 0.35,
    },
    keysPat: [
      [0, 2, 1],
      [2.5, 1.5, 0.7],
    ],
    keysSteps: [0, 4, 7, 9],
    keysLo: 67,
    lead: {
      type: "synth",
      osc: [
        [1, 0, -7, 0.5],
        [1, 0, 7, 0.5],
      ],
      a: 0.03,
      d: 0.5,
      s: 0.8,
      r: 0.35,
      cut: 2200,
      res: 0.2,
      fa: 0.7,
      fd: 0.3,
      vib: 0.005,
      vibHz: 5,
      vibDelay: 0.35,
      amp: 0.075,
      rv: 0.5,
      dl: 0.45,
    },
    leadLo: 64,
    bell: {
      type: "fm",
      ratio: 3.01,
      i0: 0.5,
      i1: 0.02,
      id: 0.5,
      d: 2,
      s: 0,
      r: 0.5,
      amp: 0.06,
      rv: 0.6,
      dl: 0.35,
    },
    kick: {
      type: "kick",
      f0: 140,
      f1: 45,
      pd: 0.035,
      dec: 0.2,
      click: 0.15,
      drive: 1.5,
      amp: 0.32,
    },
    kickPat: [
      [
        [0, 1],
        [2.5, 0.8],
      ],
      [
        [0, 1],
        [1.5, 0.6],
        [2.5, 0.8],
      ],
    ],
    snare: {
      type: "noise",
      mode: 1,
      cut: 1500,
      q: 0.6,
      d: 0.24,
      tone: 0.3,
      toneHz: 180,
      toneEnd: 160,
      toneD: 0.07,
      amp: 0.576,
      rv: 0.7,
    },
    snarePat: [[2, 1]],
    hat: {
      type: "noise",
      mode: 2,
      cut: 8000,
      q: 1,
      d: 0.03,
      amp: 0.045,
      rv: 0.1,
    },
    open: {
      type: "noise",
      mode: 2,
      cut: 7500,
      q: 1,
      d: 0.2,
      amp: 0.03,
      rv: 0.2,
    },
    hatPats: [
      [[0.5, 1]],
      [
        [0, 0.7],
        [0.5, 1],
      ],
      [
        [0, 0.7],
        [0.25, 0.4],
        [0.5, 1],
        [0.75, 0.4],
      ],
    ],
    openPat: [[3.5, 1]],
    perc: {
      type: "noise",
      mode: 1,
      cut: 3000,
      q: 1.4,
      d: 0.06,
      amp: 0.03,
      rv: 0.4,
      dl: 0.3,
    },
    percPat: [
      [1.75, 1],
      [3.25, 0.7],
    ],
    crash: {
      type: "noise",
      mode: 2,
      cut: 4500,
      q: 0.6,
      d: 0.8,
      amp: 0.06,
      rv: 0.6,
    },
    room: 0.9,
    damp: 0.4,
    wet: 1.1,
    delayBeats: 0.75,
    fb: 0.45,
    duck: 0.4,
    duckS: 0.16,
    tone: 0,
    comp: 0.3,
  },
  // House: a hard kick on every beat, a clap, open hats on the off-beats, a
  // resonant off-beat bass and chord stabs.
  punchy: {
    tonics: ["E", "G", "A", "D", "B", "F"],
    modes: ["minor", "dorian"],
    tempo: [118, 120],
    swing: 0.06,
    human: 0.0015,
    progs: [
      [1, 6, 7, 1],
      [1, 7, 6, 7],
      [1, 4, 6, 5],
      [1, 6, 3, 7],
    ],
    alts: [
      [6, 7, 1, 1],
      [4, 5, 6, 6],
      [6, 4, 7, 7],
    ],
    maxDensity: 3,
    parts: {
      intro: ["pad", "keys", "hat", "kick"],
      build: ["kick", "hat", "perc", "bass", "pad", "keys"],
      drop: ["kick", "snare", "hat", "perc", "bass", "keys", "pad", "lead"],
      breakdown: ["pad", "keys", "arp", "lead", "hat", "perc", "bass", "kick"],
      outro: ["pad"],
    },
    openParts: ["intro", "build", "drop", "breakdown", "outro"],
    crackle: false,
    pad: {
      type: "synth",
      osc: [
        [1, 0, -10, 0.5],
        [1, 0, 10, 0.5],
      ],
      a: 0.3,
      d: 1,
      s: 0.85,
      r: 0.5,
      cut: 900,
      res: 0.15,
      fa: 0.6,
      fd: 1,
      amp: 0.068,
      rv: 0.45,
      duck: 1,
    },
    padSteps: [0, 2, 4, 7],
    padLo: 55,
    arp: {
      type: "synth",
      osc: [[2, 0, 0, 1]],
      a: 0.002,
      d: 0.12,
      s: 0,
      r: 0.05,
      cut: 900,
      res: 0.4,
      fa: 2.6,
      fd: 0.08,
      amp: 0.072,
      rv: 0.25,
      dl: 0.35,
      duck: 0.6,
    },
    arpSteps: [0, 7, 4, 9, 2, 7, 4, 11],
    arpLo: 64,
    bass: {
      type: "synth",
      osc: [
        [2, 0, 0, 0.55],
        [1, 0, 7, 0.35],
        [0, -12, 0, 0.55],
      ],
      a: 0.002,
      d: 0.17,
      s: 0.45,
      r: 0.04,
      cut: 220,
      res: 0.5,
      fa: 2.6,
      fd: 0.07,
      amp: 0.19,
      rv: 0,
      duck: 1,
    },
    bassPat: [
      [0.5, 0.35, 0, 1],
      [1.5, 0.35, 0, 0.9],
      [2.5, 0.35, 0, 1],
      [3.25, 0.2, 7, 0.6],
      [3.5, 0.5, 0, 0.9],
    ],
    keys: {
      type: "synth",
      osc: [
        [1, 0, -10, 0.45],
        [1, 0, 10, 0.45],
        [2, 12, 0, 0.15],
      ],
      a: 0.002,
      d: 0.22,
      s: 0.05,
      r: 0.08,
      cut: 800,
      res: 0.3,
      fa: 2,
      fd: 0.1,
      amp: 0.05,
      rv: 0.35,
      dl: 0.28,
      duck: 1,
    },
    keysPat: [
      [0.5, 0.25, 0.8],
      [1.25, 0.25, 0.6],
      [2, 0.25, 0.7],
      [2.75, 0.25, 0.9],
      [3.5, 0.25, 0.6],
    ],
    keysSteps: [0, 2, 4, 6],
    keysLo: 58,
    lead: {
      type: "synth",
      osc: [
        [1, 0, -6, 0.5],
        [2, 0, 6, 0.4],
      ],
      a: 0.003,
      d: 0.25,
      s: 0.35,
      r: 0.1,
      cut: 1400,
      res: 0.3,
      fa: 1.8,
      fd: 0.14,
      vib: 0.003,
      vibHz: 5.5,
      amp: 0.075,
      rv: 0.3,
      dl: 0.32,
    },
    leadLo: 67,
    bell: {
      type: "fm",
      ratio: 2.01,
      i0: 0.7,
      i1: 0.03,
      id: 0.25,
      d: 0.9,
      s: 0,
      r: 0.2,
      amp: 0.06,
      rv: 0.35,
      dl: 0.25,
    },
    kick: {
      type: "kick",
      f0: 170,
      f1: 50,
      pd: 0.028,
      dec: 0.15,
      click: 0.35,
      drive: 1.8,
      amp: 0.32,
    },
    kickPat: [
      [
        [0, 1],
        [1, 1],
        [2, 1],
        [3, 1],
      ],
    ],
    snare: {
      type: "noise",
      mode: 1,
      cut: 1250,
      q: 0.9,
      d: 0.17,
      bursts: 4,
      gap: 0.01,
      amp: 0.528,
      rv: 0.25,
    },
    snarePat: [
      [1, 1],
      [3, 1],
    ],
    hat: {
      type: "noise",
      mode: 2,
      cut: 8500,
      q: 1.1,
      d: 0.025,
      amp: 0.045,
      rv: 0.04,
    },
    open: {
      type: "noise",
      mode: 2,
      cut: 7500,
      q: 1,
      d: 0.2,
      amp: 0.06,
      rv: 0.08,
    },
    hatPats: [
      [],
      [
        [0, 0.5],
        [0.25, 0.8],
        [0.75, 0.6],
      ],
      [
        [0, 0.5],
        [0.25, 0.8],
        [0.5, 0.4],
        [0.75, 0.8],
      ],
    ],
    openPat: [
      [0.5, 1],
      [1.5, 1],
      [2.5, 1],
      [3.5, 1],
    ],
    perc: {
      type: "noise",
      mode: 1,
      cut: 2200,
      q: 2,
      a: 0.001,
      d: 0.04,
      tone: 0.5,
      toneHz: 420,
      toneEnd: 380,
      toneD: 0.04,
      amp: 0.05,
      rv: 0.15,
    },
    percPat: [
      [0.75, 0.8],
      [2.25, 1],
      [3.75, 0.7],
    ],
    crash: {
      type: "noise",
      mode: 2,
      cut: 5500,
      q: 0.7,
      d: 0.5,
      amp: 0.07,
      rv: 0.3,
    },
    room: 0.78,
    damp: 0.4,
    wet: 0.75,
    delayBeats: 0.75,
    fb: 0.32,
    duck: 0.6,
    duckS: 0.11,
    tone: 0,
    comp: 0.4,
  },
};

/** The instrument kinds a style can use: subtractive, two-operator FM, kick drum, shaped noise. */
export const PATCH_TYPES = ["synth", "fm", "kick", "noise"];
/** An oscillator's wave, by index: 0 sine, 1 saw, 2 square, 3 triangle. */
export const WAVES = ["sine", "saw", "square", "triangle"];

// Each instrument kind's fields: [lowest, highest, whole number]. A field a
// style leaves out takes the engine's default (`music --print-style` shows
// every one). A synth also has `osc`: 1 to 4 oscillators, each
// [wave index, semitones, cents, level].
const PATCH_FIELDS = {
  synth: {
    a: [0, 4],
    d: [0, 8],
    s: [0, 1],
    r: [0, 4],
    cut: [20, 12000],
    res: [0, 1],
    fa: [0, 6],
    fd: [0, 8],
    key: [0, 1],
    vib: [0, 0.02],
    vibHz: [0, 12],
    vibDelay: [0, 4],
    amp: [0, 0.5],
    rv: [0, 1],
    dl: [0, 1],
    duck: [0, 1],
  },
  fm: {
    ratio: [0.25, 16],
    i0: [0, 4],
    i1: [0, 4],
    id: [0, 8],
    tine: [0, 1],
    tineRatio: [1, 32],
    tineD: [0, 2],
    a: [0, 4],
    d: [0, 8],
    s: [0, 1],
    r: [0, 4],
    lp: [200, 20000],
    vib: [0, 0.02],
    vibHz: [0, 12],
    amp: [0, 0.5],
    rv: [0, 1],
    dl: [0, 1],
    duck: [0, 1],
  },
  kick: {
    f0: [30, 400],
    f1: [20, 200],
    pd: [0, 0.5],
    dec: [0.01, 2],
    click: [0, 1],
    drive: [0.5, 4],
    amp: [0, 1],
  },
  noise: {
    mode: [0, 2, true],
    cut: [20, 20000],
    q: [0.1, 4],
    a: [0, 1],
    d: [0, 2],
    r: [0, 2],
    tone: [0, 1],
    toneHz: [20, 2000],
    toneEnd: [0, 2000],
    toneD: [0, 2],
    bursts: [1, 8, true],
    gap: [0.001, 0.05],
    amp: [0, 1],
    rv: [0, 1],
    dl: [0, 1],
  },
};
/** Which kinds each instrument of a style may be. */
const PATCH_SLOTS = {
  pad: ["synth"],
  arp: ["synth"],
  bass: ["synth"],
  keys: ["synth", "fm"],
  lead: ["synth"],
  bell: ["fm"],
  kick: ["kick"],
  snare: ["noise"],
  hat: ["noise"],
  open: ["noise"],
  perc: ["noise"],
  crash: ["noise"],
};
/** Every key of a style, in the order `normalizeStyle` writes them. */
const STYLE_KEYS = [
  "tonics",
  "modes",
  "scale",
  "tempo",
  "swing",
  "human",
  "progs",
  "alts",
  "maxDensity",
  "parts",
  "openParts",
  "crackle",
  "pad",
  "padSteps",
  "padLo",
  "arp",
  "arpSteps",
  "arpLo",
  "bass",
  "bassPat",
  "keys",
  "keysPat",
  "keysSteps",
  "keysLo",
  "lead",
  "leadLo",
  "bell",
  "kick",
  "kickPat",
  "snare",
  "snarePat",
  "hat",
  "open",
  "hatPats",
  "openPat",
  "perc",
  "percPat",
  "crash",
  "room",
  "damp",
  "wet",
  "delayBeats",
  "fb",
  "duck",
  "duckS",
  "tone",
  "comp",
];
/** The fastest and slowest tempo a style may ask for. */
export const STYLE_TEMPO = [60, 180];
/** Where a pattern's hits may sit: a 32-step bar (eighths of a beat). */
const HIT_GRID = 0.125;
const MAX_HITS = 32;

/**
 * A checker that collects problems, each naming where it is and never the
 * value found there, up to `max`.
 */
function makeChecker(max) {
  const errors = [];
  let more = 0;
  const c = {
    errors,
    bad(path, message) {
      if (errors.length < max) errors.push(path + ": " + message);
      else more += 1;
    },
    more() {
      return more;
    },
    keysOk(obj, allowed, path, optional) {
      const keys = Object.keys(obj);
      for (let i = 0; i < keys.length; i += 1)
        if (allowed.indexOf(keys[i]) < 0)
          c.bad(
            path,
            "has a key that is not part of the " +
              (path.slice(0, 5) === "style" ? "style" : "score") +
              " format",
          );
      for (let i = 0; i < allowed.length; i += 1)
        if (
          !Object.prototype.hasOwnProperty.call(obj, allowed[i]) &&
          (!optional || optional.indexOf(allowed[i]) < 0)
        )
          c.bad(path, "is missing " + allowed[i]);
    },
    numberIn(v, lo, hi, path, whole) {
      if (
        typeof v !== "number" ||
        !Number.isFinite(v) ||
        v < lo ||
        v > hi ||
        (whole && !Number.isInteger(v))
      ) {
        c.bad(
          path,
          "must be " +
            (whole ? "a whole number" : "a number") +
            " from " +
            lo +
            " to " +
            hi,
        );
        return false;
      }
      return true;
    },
    oneOf(v, list, path) {
      if (typeof v !== "string" || list.indexOf(v) < 0) {
        c.bad(path, "must be one of " + list.join(", "));
        return false;
      }
      return true;
    },
    listOf(v, lo, hi, path, what) {
      if (!Array.isArray(v) || v.length < lo || v.length > hi) {
        c.bad(
          path,
          "must list " + (lo === hi ? lo : lo + " to " + hi) + " " + what,
        );
        return false;
      }
      return true;
    },
  };
  return c;
}

function onStep(v, step) {
  return (
    typeof v === "number" && Math.abs(v / step - Math.round(v / step)) < 1e-9
  );
}

/** A list of distinct names from `list`. */
function checkNames(c, v, list, lo, hi, path) {
  if (!c.listOf(v, lo, hi, path, "names")) return;
  for (let i = 0; i < v.length; i += 1) {
    c.oneOf(v[i], list, path + "[" + i + "]");
    if (v.indexOf(v[i]) !== i) c.bad(path, "lists a name twice");
  }
}

/** A list of whole numbers in [lo, hi]. */
function checkSteps(c, v, count, lo, hi, path) {
  if (!c.listOf(v, count[0], count[1], path, "whole numbers")) return;
  for (let i = 0; i < v.length; i += 1)
    c.numberIn(v[i], lo, hi, path + "[" + i + "]", true);
}

/**
 * A pattern: up to `most` hits, each [position, ...rest]: the position in
 * beats on the 32-step grid, from 0 to below `span`, then one number per
 * `rest` entry, [lowest, highest, whole, also allowed].
 */
function checkHits(c, v, most, span, rest, path) {
  if (!c.listOf(v, 0, most, path, "hits")) return;
  for (let i = 0; i < v.length; i += 1) {
    const h = v[i];
    const hp = path + "[" + i + "]";
    if (!Array.isArray(h) || h.length !== rest.length + 1) {
      c.bad(hp, "must be a list of " + (rest.length + 1) + " numbers");
      continue;
    }
    if (c.numberIn(h[0], 0, span - HIT_GRID, hp + "[0]", false))
      if (!onStep(h[0], HIT_GRID))
        c.bad(hp + "[0]", "must sit on the grid (eighths of a beat)");
    for (let j = 0; j < rest.length; j += 1) {
      const spec = rest[j];
      if (spec[3] !== undefined && h[j + 1] === spec[3]) continue;
      c.numberIn(h[j + 1], spec[0], spec[1], hp + "[" + (j + 1) + "]", spec[2]);
    }
  }
}

/** One instrument: a kind from the slot's list and that kind's fields. */
function checkPatch(c, p, slot, path) {
  if (!isPlainObject(p)) {
    c.bad(path, "must be an object");
    return;
  }
  if (!c.oneOf(p.type, PATCH_SLOTS[slot], path + ".type")) return;
  const fields = PATCH_FIELDS[p.type];
  const keys = Object.keys(p);
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i];
    if (k === "type" || (k === "osc" && p.type === "synth")) continue;
    if (!Object.prototype.hasOwnProperty.call(fields, k)) {
      c.bad(path, "has a key that is not part of the style format");
      continue;
    }
    const f = fields[k];
    c.numberIn(p[k], f[0], f[1], path + "." + k, f[2] === true);
  }
  if (p.type !== "synth") return;
  if (!c.listOf(p.osc, 1, 4, path + ".osc", "oscillators")) return;
  for (let i = 0; i < p.osc.length; i += 1) {
    const o = p.osc[i];
    const op = path + ".osc[" + i + "]";
    if (!Array.isArray(o) || o.length !== 4) {
      c.bad(op, "must be [wave index, semitones, cents, level]");
      continue;
    }
    c.numberIn(o[0], 0, WAVES.length - 1, op + "[0]", true);
    c.numberIn(o[1], -36, 36, op + "[1]", false);
    c.numberIn(o[2], -100, 100, op + "[2]", false);
    c.numberIn(o[3], 0, 1, op + "[3]", false);
  }
}

/** Checks a style into checker `c`, every problem under `path`. */
function checkStyle(c, style, path) {
  if (!isPlainObject(style)) {
    c.bad(path, "must be an object");
    return;
  }
  let size = 0;
  try {
    size = JSON.stringify(style).length;
  } catch {
    c.bad(path, "must be plain JSON");
    return;
  }
  if (size > MAX_SCORE_BYTES) {
    c.bad(path, "is larger than 64 KB");
    return;
  }
  const keys = Object.keys(style);
  for (let i = 0; i < keys.length; i += 1)
    if (STYLE_KEYS.indexOf(keys[i]) < 0)
      c.bad(path, "has a key that is not part of the style format");
  for (let i = 0; i < STYLE_KEYS.length; i += 1) {
    const k = STYLE_KEYS[i];
    if (k !== "modes" && k !== "scale" && !(k in style))
      c.bad(path, "is missing " + k);
  }
  const p = (k) => path + "." + k;
  const has = (k) => Object.prototype.hasOwnProperty.call(style, k);

  // Harmony.
  checkNames(c, style.tonics, KEYS, 1, KEYS.length, p("tonics"));
  if (has("modes") === has("scale"))
    c.bad(path, "needs modes or a scale, not both");
  if (has("modes"))
    checkNames(c, style.modes, MODES, 1, MODES.length, p("modes"));
  if (has("scale") && c.listOf(style.scale, 5, 8, p("scale"), "semitones")) {
    for (let i = 0; i < style.scale.length; i += 1)
      c.numberIn(style.scale[i], 0, 11, p("scale") + "[" + i + "]", true);
    if (style.scale[0] !== 0) c.bad(p("scale"), "must start at 0");
    for (let i = 1; i < style.scale.length; i += 1)
      if (!(style.scale[i] > style.scale[i - 1]))
        c.bad(p("scale"), "must rise from step to step");
  }
  for (const k of ["progs", "alts"])
    if (c.listOf(style[k], 1, 8, p(k), "progressions"))
      for (let i = 0; i < style[k].length; i += 1)
        checkSteps(c, style[k][i], [2, 8], 1, 7, p(k) + "[" + i + "]");

  // Time.
  if (c.listOf(style.tempo, 2, 2, p("tempo"), "numbers (slowest, fastest)")) {
    const a = c.numberIn(
      style.tempo[0],
      STYLE_TEMPO[0],
      STYLE_TEMPO[1],
      p("tempo") + "[0]",
      true,
    );
    const b = c.numberIn(
      style.tempo[1],
      STYLE_TEMPO[0],
      STYLE_TEMPO[1],
      p("tempo") + "[1]",
      true,
    );
    if (a && b && style.tempo[0] > style.tempo[1])
      c.bad(p("tempo"), "must be [slowest, fastest]");
  }
  c.numberIn(style.swing, 0, 0.5, p("swing"), false);
  c.numberIn(style.human, 0, 0.02, p("human"), false);

  // Arrangement.
  if (!isPlainObject(style.parts)) c.bad(p("parts"), "must be an object");
  else {
    c.keysOk(style.parts, PARTS, p("parts"));
    for (let i = 0; i < PARTS.length; i += 1)
      if (PARTS[i] in style.parts)
        checkNames(
          c,
          style.parts[PARTS[i]],
          LAYERS,
          0,
          LAYERS.length,
          p("parts") + "." + PARTS[i],
        );
  }
  checkNames(c, style.openParts, PARTS, 0, PARTS.length, p("openParts"));
  c.numberIn(style.maxDensity, 1, 3, p("maxDensity"), true);
  if (typeof style.crackle !== "boolean")
    c.bad(p("crackle"), "must be true or false");

  // Instruments.
  const slots = Object.keys(PATCH_SLOTS);
  for (let i = 0; i < slots.length; i += 1)
    if (slots[i] in style)
      checkPatch(c, style[slots[i]], slots[i], p(slots[i]));

  // Patterns and voicings.
  checkSteps(c, style.padSteps, [1, 6], 0, 14, p("padSteps"));
  checkSteps(c, style.keysSteps, [1, 6], 0, 14, p("keysSteps"));
  checkSteps(c, style.arpSteps, [1, 16], 0, 14, p("arpSteps"));
  for (const k of ["padLo", "arpLo", "keysLo", "leadLo"])
    c.numberIn(style[k], 36, 84, p(k), true);
  const vel = [0, 1];
  const len = [BAR_STEP, 4];
  checkHits(
    c,
    style.bassPat,
    MAX_HITS,
    4,
    [len, [-7, 14, true, 99], vel],
    p("bassPat"),
  );
  checkHits(c, style.keysPat, MAX_HITS, 4, [len, vel], p("keysPat"));
  if (c.listOf(style.kickPat, 1, 2, p("kickPat"), "patterns"))
    for (let i = 0; i < style.kickPat.length; i += 1)
      checkHits(
        c,
        style.kickPat[i],
        MAX_HITS,
        4,
        [vel],
        p("kickPat") + "[" + i + "]",
      );
  if (c.listOf(style.hatPats, 1, 3, p("hatPats"), "patterns"))
    for (let i = 0; i < style.hatPats.length; i += 1)
      checkHits(c, style.hatPats[i], 8, 1, [vel], p("hatPats") + "[" + i + "]");
  for (const k of ["snarePat", "openPat", "percPat"])
    checkHits(c, style[k], MAX_HITS, 4, [vel], p(k));

  // Room.
  c.numberIn(style.room, 0, 0.95, p("room"), false);
  c.numberIn(style.damp, 0, 1, p("damp"), false);
  c.numberIn(style.wet, 0, 2, p("wet"), false);
  c.numberIn(style.delayBeats, 0.125, 2, p("delayBeats"), false);
  c.numberIn(style.fb, 0, 0.9, p("fb"), false);
  c.numberIn(style.duck, 0, 1, p("duck"), false);
  c.numberIn(style.duckS, 0.01, 1, p("duckS"), false);
  c.numberIn(style.tone, 0, 16000, p("tone"), false);
  c.numberIn(style.comp, 0.05, 1, p("comp"), false);
}

/**
 * Checks a style: every problem, each naming the field (`style.pad.cut`),
 * never the value found there. Returns { ok, errors }.
 */
export function validateStyle(style) {
  const c = makeChecker(200);
  checkStyle(c, style, "style");
  if (c.more()) c.errors.push("style: and " + c.more() + " more problems");
  return { ok: c.errors.length === 0, errors: c.errors };
}

function makePatch(p) {
  if (p.type === "fm") return fm(p);
  if (p.type === "kick") return kickPatch(p);
  if (p.type === "noise") return noisePatch(p);
  return synth(p);
}

/** A valid style written out in full: every field, in a fixed order, defaults filled in. */
export function normalizeStyle(style) {
  const out = {};
  for (let i = 0; i < STYLE_KEYS.length; i += 1) {
    const k = STYLE_KEYS[i];
    if (!Object.prototype.hasOwnProperty.call(style, k)) continue;
    const v = style[k];
    if (PATCH_SLOTS[k] !== undefined) {
      const full = makePatch(v);
      const p = { type: v.type };
      if (v.type === "synth") p.osc = JSON.parse(JSON.stringify(v.osc));
      const fields = Object.keys(PATCH_FIELDS[v.type]);
      for (let j = 0; j < fields.length; j += 1) p[fields[j]] = full[fields[j]];
      out[k] = p;
    } else if (k === "parts") {
      out.parts = {};
      for (let j = 0; j < PARTS.length; j += 1)
        out.parts[PARTS[j]] = v[PARTS[j]].slice();
    } else out[k] = JSON.parse(JSON.stringify(v));
  }
  return out;
}

/** A built-in mood as a style, in full: a starting point for one's own. */
export function builtinStyle(mood) {
  if (MOODS.indexOf(mood) < 0)
    throw new Error("mood must be one of " + MOODS.join(", "));
  return normalizeStyle(STYLES[mood]);
}

/** The style's instruments made ready to play. */
function compileStyle(style) {
  const pal = {};
  const keys = Object.keys(style);
  for (let i = 0; i < keys.length; i += 1) pal[keys[i]] = style[keys[i]];
  const slots = Object.keys(PATCH_SLOTS);
  for (let i = 0; i < slots.length; i += 1)
    pal[slots[i]] = makePatch(style[slots[i]]);
  return pal;
}

const BUILTIN_TEXT = {};

/**
 * The index of the built-in mood a style is exactly (so a printed mood
 * played back as a style sounds the same, seed for seed), or -1.
 */
function styleMood(style) {
  const text = JSON.stringify(normalizeStyle(style));
  for (let i = 0; i < MOODS.length; i += 1) {
    const m = MOODS[i];
    if (BUILTIN_TEXT[m] === undefined)
      BUILTIN_TEXT[m] = JSON.stringify(normalizeStyle(STYLES[m]));
    if (BUILTIN_TEXT[m] === text) return i;
  }
  return -1;
}

/** Which built-in a score plays as (its mood, or the mood its style is), or -1. */
function moodIndex(score) {
  return score.style ? styleMood(score.style) : MOODS.indexOf(score.mood);
}

/** The instruments, grooves and room a score plays with. */
function paletteOf(score) {
  return compileStyle(score.style ? score.style : STYLES[score.mood]);
}

/** How hard each part plays: velocity and filter openness. */
const PART_LEVEL = {
  intro: 0.8,
  build: 0.88,
  drop: 1,
  breakdown: 0.85,
  outro: 0.8,
};
const PART_OPEN = {
  intro: 0.6,
  build: 0.75,
  drop: 1,
  breakdown: 0.6,
  outro: 0.7,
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

/** One 4/4 bar at `bpm`, in ms. */
export function barMs(bpm) {
  return 240000 / bpm;
}

/**
 * Whole bars per hold at `bpm`: each hold rounded to the nearest bar, never
 * under `floorMs` (or one bar), and the total never over `capMs` (bars come
 * off the holds that were rounded up the most). Above 120 bpm a bar is under
 * 2 s, so the floor can take more than one bar. Holds that add up to the cap
 * come within one bar of it: bars left over go to the holds that lost the
 * most to rounding. When the floor's whole bars do not all fit in the cap,
 * the floor is met in whole beats instead; when even that does not fit, the
 * least is one bar. When even one bar a slide is over the cap, every slide
 * gets the same share in sixteenths of a bar.
 */
export function snapBars(durations, bpm, capMs, floorMs) {
  const bar = barMs(bpm);
  const n = durations.length;
  const cap = (capMs === undefined ? MAX_TRACK_MS : capMs) + 0.5;
  if (n * bar > cap) {
    const share = Math.max(1, Math.floor((cap / n / bar) * 16)) / 16;
    return durations.map(() => share);
  }
  let least = Math.max(1, Math.ceil((floorMs || 0) / bar - 1e-9));
  if (n * least * bar > cap) {
    const beats = Math.ceil(((floorMs || 0) / bar) * 4 - 1e-9) / 4;
    least = n * beats * bar <= cap ? Math.max(1, beats) : 1;
  }
  const bars = durations.map((d) => Math.max(least, Math.round(d / bar)));
  let total = 0;
  for (let i = 0; i < n; i += 1) total += bars[i];
  while (total * bar > cap + 1e-9) {
    let best = -1;
    let bestOver = -Infinity;
    for (let i = 0; i < n; i += 1) {
      if (bars[i] <= least + 1e-9) continue;
      const over = bars[i] - durations[i] / bar;
      if (over > bestOver + 1e-9) {
        bestOver = over;
        best = i;
      }
    }
    if (best < 0) break;
    // A whole bar comes off, or what is left above the floor.
    const off = Math.min(1, bars[best] - least);
    bars[best] -= off;
    total -= off;
  }
  // Holds that were scaled to fill the cap still fill it: rounding down
  // leaves bars over, and each goes to the hold that lost the most.
  let wish = 0;
  for (let i = 0; i < n; i += 1) wish += durations[i];
  if (wish >= cap - 1)
    while ((total + 1) * bar <= cap) {
      let best = 0;
      let bestShort = -Infinity;
      for (let i = 0; i < n; i += 1) {
        const short = durations[i] / bar - bars[i];
        if (short > bestShort + 1e-9) {
          bestShort = short;
          best = i;
        }
      }
      bars[best] += 1;
      total += 1;
    }
  // A hold met in beats rather than whole bars hands its part bar to the last
  // slide when that leaves the last one its floor: every slide change then
  // stays on a bar line, and only the track's end falls between bar lines.
  for (let i = 0; i < n - 1; i += 1) {
    const give = Math.ceil(bars[i] - 1e-9) - bars[i];
    if (give > 1e-9 && bars[n - 1] - give >= least - 1e-9) {
      bars[i] += give;
      bars[n - 1] -= give;
    }
  }
  return bars;
}

/**
 * The longest cut that is a trailer, and the short video cut's cap: its slides
 * hold only a few bars each. It lives here because this file imports nothing;
 * the video schedule's SHORT_CAP_MS and the music's CUT_LIMITS read it.
 */
export const TRAILER_MAX_MS = 30_000;
/** The closing cadence's level after a short last body in a trailer. */
const SOFT_CADENCE = 0.7;
/**
 * In a trailer, a last body under two bars has no room to build up to the
 * closer, so the cadence enters softer and the change stays within 6 dB.
 * Longer cuts keep the full cadence.
 */
function softCadence(capMs, barsBefore) {
  return (
    typeof capMs === "number" &&
    capMs <= TRAILER_MAX_MS &&
    typeof barsBefore === "number" &&
    barsBefore < 2
  );
}

/** The arrangement: an intro, a build, drops, one breakdown in a longer deck, an outro. */
function arrange(bars) {
  const n = bars.length;
  if (n === 1) return ["outro"];
  let total = 0;
  for (let i = 0; i < n; i += 1) total += bars[i];
  const pos = [];
  let at = 0;
  for (let i = 0; i < n; i += 1) {
    pos.push(at / total);
    at += bars[i];
  }
  const parts = [];
  for (let k = 0; k < n; k += 1) {
    if (k === 0) parts.push("intro");
    else if (k === n - 1) parts.push("outro");
    else parts.push(pos[k] < 0.2 ? "build" : "drop");
  }
  if (n >= 4 && parts[1] !== "build") parts[1] = "build";
  if (n >= 4 && parts.indexOf("drop") < 0) parts[n - 2] = "drop";
  if (n === 3) parts[1] = "drop";
  if (n >= 7) {
    let best = -1;
    for (let k = 3; k <= n - 3; k += 1)
      if (best < 0 || Math.abs(pos[k] - 0.6) < Math.abs(pos[best] - 0.6))
        best = k;
    if (best > 0) parts[best] = "breakdown";
  }
  return parts;
}

// Two-bar motifs: [beat, length]. A note on a beat (or held past one) is a
// chord tone; a short note between beats may pass by step.
const RHYTHMS = [
  [
    [0, 1],
    [1, 0.5],
    [1.5, 0.5],
    [2, 1.5],
    [3.5, 0.5],
    [4, 1],
    [5, 1],
    [6, 2],
  ],
  [
    [0, 1.5],
    [1.5, 0.5],
    [2, 1],
    [3, 1],
    [4, 0.5],
    [4.5, 0.5],
    [5, 1],
    [6, 1.5],
  ],
  [
    [0.5, 0.5],
    [1, 0.5],
    [1.5, 1],
    [2.5, 0.5],
    [3, 1],
    [4.5, 0.5],
    [5, 0.5],
    [5.5, 0.5],
    [6, 2],
  ],
  [
    [0, 0.75],
    [0.75, 0.75],
    [1.5, 1],
    [2.5, 0.5],
    [3, 1],
    [4, 0.75],
    [4.75, 0.75],
    [5.5, 2],
  ],
  [
    [0, 0.5],
    [0.5, 1],
    [1.5, 0.5],
    [2, 2],
    [4, 0.5],
    [4.5, 0.5],
    [5, 0.5],
    [5.5, 0.5],
    [6, 1.5],
  ],
  [
    [0, 2],
    [2, 0.5],
    [2.5, 0.5],
    [3, 1],
    [4.5, 1],
    [5.5, 0.5],
    [6, 2],
  ],
];
const CHORD_TONES = [0, 2, 4, 7];

function composeMotif(r) {
  // A rhythm from the list, some of its longer notes split in two.
  const rhythm = [];
  const base = pick(r, RHYTHMS);
  for (let i = 0; i < base.length; i += 1) {
    const at = base[i][0];
    const len = base[i][1];
    if (len >= 1 && len % 0.5 === 0 && rngNext(r) < 0.3) {
      rhythm.push([at, len / 2]);
      rhythm.push([at + len / 2, len / 2]);
    } else rhythm.push([at, len]);
  }
  const notes = [];
  let prev = pick(r, CHORD_TONES);
  const peak = 1 + rngInt(r, 4);
  for (let i = 0; i < rhythm.length; i += 1) {
    const at = rhythm[i][0];
    const len = rhythm[i][1];
    let step;
    if (at % 1 !== 0 && len <= 0.5) {
      step = Math.max(0, Math.min(9, prev + (rngNext(r) < 0.5 ? 1 : -1)));
    } else {
      // An arch: rising to the peak note, then falling back.
      const lean = i < peak ? 1 : -1;
      let best = Infinity;
      step = CHORD_TONES[0];
      for (let j = 0; j < CHORD_TONES.length; j += 1) {
        const t = CHORD_TONES[j];
        const move = t - prev;
        const sc = Math.abs(move) + (move * lean < 0 ? 2 : 0) + rngNext(r) * 4;
        if (sc < best) {
          best = sc;
          step = t;
        }
      }
    }
    notes.push({ step, at, len });
    prev = step;
  }
  notes[notes.length - 1].step = pick(r, [0, 2, 4]);
  return notes;
}

/**
 * Composes a score for a deck's slides. `structure` is
 * [{ kind, startMs, durationMs, hasNumber }]; each hold is snapped to whole
 * bars of the score's one tempo, within `capMs` and not under `floorMs`. Same
 * structure, mood and seed always give the same score; both must be given.
 */
export function composeScore(structure, options) {
  const opt = options || {};
  const problem = structureProblem(structure);
  if (problem) throw new Error(problem);
  // The take: the caller picks the mood or style, and the seed (a Wrapped
  // draws its own at random); the engine never guesses one, so it stays a
  // pure function.
  const mood = opt.mood;
  const given = opt.style;
  let style = null;
  if (given !== undefined && given !== null) {
    if (mood !== undefined) throw new Error("give a mood or a style, not both");
    const check = validateStyle(given);
    if (!check.ok)
      throw new Error("invalid style: " + check.errors.slice(0, 6).join("; "));
    style = normalizeStyle(given);
  } else if (MOODS.indexOf(mood) < 0)
    throw new Error("mood must be one of " + MOODS.join(", "));
  const seed = opt.seed;
  if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295)
    throw new Error("seed must be a whole number from 0 to 4294967295");
  const pal = compileStyle(style ?? STYLES[mood]);
  // A style that is exactly a built-in mood plays as that mood, seed for seed.
  const salt = (style ? styleMood(style) : MOODS.indexOf(mood)) + 1;
  const r = createRng(mixSeed(seed, salt));
  const key = pick(r, pal.tonics);
  const mode = pal.modes ? pick(r, pal.modes) : "scale";
  const bpm = pal.tempo[0] + rngInt(r, pal.tempo[1] - pal.tempo[0] + 1);
  const motif = composeMotif(r);
  const main = pick(r, pal.progs);
  const alt = pick(r, pal.alts);
  const n = structure.length;
  const bars = snapBars(
    structure.map((s) => s.durationMs),
    bpm,
    opt.capMs,
    opt.floorMs,
  );
  const parts = arrange(bars);
  const beatMs = 60000 / bpm;
  const cadence = isMinorish(mode, pal.scale) ? 7 : 5;
  const levelInto = {
    intro: 0.3,
    build: 0.5,
    drop: 0.85,
    breakdown: 0.45,
    outro: 0.7,
  };

  const sections = [];
  let barAt = 0;
  let seenBreakdown = false;
  for (let k = 0; k < n; k += 1) {
    const part = parts[k];
    const isLast = k === n - 1;
    const role = isLast ? "closer" : k === 0 ? "opener" : "body";
    const count = Math.max(1, Math.ceil(bars[k] - 1e-9));
    const chords = [];
    for (let b = 0; b < count; b += 1) {
      const prog = part === "breakdown" ? alt : main;
      chords.push(prog[Math.floor(barAt + b + 1e-9) % prog.length]);
    }
    if (k === 0) chords[0] = 1;
    if (isLast) for (let b = 0; b < count; b += 1) chords[b] = 1;
    else if (k === n - 2) chords[count - 1] = cadence;
    if (part === "breakdown") seenBreakdown = true;
    const layers = pal.parts[part].slice();
    const density =
      part === "drop"
        ? Math.min(pal.maxDensity, seenBreakdown ? 3 : 2)
        : part === "build"
          ? 2
          : 1;

    const beats = bars[k] * 4;
    const accents = [];
    if (role === "closer")
      accents.push({
        type: "cadence",
        beat: 0,
        level: softCadence(opt.capMs, bars[k - 1]) ? SOFT_CADENCE : 1,
      });
    else if (role === "opener")
      accents.push({ type: "sting", beat: 0, level: 1 });
    else accents.push({ type: "impact", beat: 0, level: levelInto[part] });
    const fillAt = Math.floor(beats - 1);
    if (!isLast && fillAt >= 1)
      accents.push({
        type: "fill",
        beat: fillAt,
        level: levelInto[parts[k + 1]],
      });
    if (structure[k].hasNumber === true && beats >= 2) {
      // The count-up lands on a beat near min(2 s, half the hold).
      let at = Math.round(Math.min(2000, (beats * beatMs) / 2) / beatMs);
      at = Math.max(1, Math.min(Math.floor(beats - 1), at));
      if (!isLast && at === fillAt && at > 1) at -= 1;
      const quietBeats = (ENDING_QUIET_MS + 1) / beatMs;
      if (!isLast || at < beats - quietBeats)
        accents.push({ type: "hit", beat: at, level: isLast ? 0.5 : 1 });
    }
    sections.push({
      role,
      part,
      bars: bars[k],
      chords,
      layers,
      density,
      accents,
    });
    barAt += bars[k];
  }
  const score = { version: SCORE_VERSION, seed };
  if (style) score.style = style;
  else score.mood = mood;
  return Object.assign(score, {
    key,
    mode,
    bpm,
    motif,
    master: { gainDb: 0, ceilingDb: PEAK_CEILING_DB },
    sections,
  });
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
  const c = makeChecker(48);
  const errors = c.errors;
  const bad = c.bad;
  const keysOk = c.keysOk;
  const numberIn = c.numberIn;
  const oneOf = c.oneOf;
  const stepOf = onStep;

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
  if (score.version === 1)
    return {
      ok: false,
      errors: [
        "version: this is a version 1 score from an older release; print a fresh score with `music --print-score` and edit that",
      ],
    };

  keysOk(
    score,
    [
      "version",
      "seed",
      "mood",
      "style",
      "key",
      "mode",
      "bpm",
      "motif",
      "master",
      "sections",
    ],
    "score",
    ["mood", "style"],
  );
  if (score.version !== SCORE_VERSION)
    bad("version", "must be " + SCORE_VERSION);
  numberIn(score.seed, 0, 4294967295, "seed", true);
  // The sound: a built-in mood by name, or a style of its own.
  const hasStyle = Object.prototype.hasOwnProperty.call(score, "style");
  if (hasStyle === Object.prototype.hasOwnProperty.call(score, "mood"))
    bad("score", "needs a mood or a style, not both");
  else if (hasStyle) checkStyle(c, score.style, "style");
  else oneOf(score.mood, MOODS, "mood");
  oneOf(score.key, KEYS, "key");
  const ownScale =
    hasStyle &&
    isPlainObject(score.style) &&
    Object.prototype.hasOwnProperty.call(score.style, "scale");
  if (ownScale) {
    if (score.mode !== "scale")
      bad("mode", "must be scale: the style has its own scale");
  } else oneOf(score.mode, MODES, "mode");
  numberIn(score.bpm, 60, 200, "bpm", false);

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
      numberIn(n.at, 0, 7.75, path + ".at", false);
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
    const beatMs =
      typeof score.bpm === "number" && score.bpm > 0 ? 60000 / score.bpm : 0;
    for (let k = 0; k < score.sections.length; k += 1) {
      const s = score.sections[k];
      const path = "sections[" + k + "]";
      if (!isPlainObject(s)) {
        bad(path, "must be an object");
        continue;
      }
      keysOk(
        s,
        ["role", "part", "bars", "chords", "layers", "density", "accents"],
        path,
      );
      oneOf(s.role, ROLES, path + ".role");
      oneOf(s.part, PARTS, path + ".part");
      numberIn(s.bars, BAR_STEP, MAX_BARS, path + ".bars", false);
      if (Number.isFinite(s.bars) && !stepOf(s.bars, BAR_STEP))
        bad(path + ".bars", "must be whole bars (or sixteenths of a bar)");
      numberIn(s.density, 1, 3, path + ".density", true);
      const beats = Number.isFinite(s.bars) ? s.bars * 4 : 0;
      total += beats * beatMs;
      if (!Array.isArray(s.chords)) bad(path + ".chords", "must be a list");
      else {
        if (
          Number.isFinite(s.bars) &&
          s.chords.length !== Math.max(1, Math.ceil(s.bars - 1e-9))
        )
          bad(path + ".chords", "needs one chord for each bar");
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
          keysOk(a, ["type", "beat", "level"], ap);
          oneOf(a.type, ACCENT_TYPES, ap + ".type");
          numberIn(a.beat, 0, Math.max(0, beats - 0.25), ap + ".beat", false);
          if (Number.isFinite(a.beat) && !stepOf(a.beat, 0.25))
            bad(ap + ".beat", "must be on a sixteenth note");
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
 * Where each section sits: in beats from the track's start, in ms and in
 * samples at `rate`. Sections are back to back on one tempo, so every slide
 * starts on the bar grid.
 */
export function scoreTimeline(score, rate) {
  const sr = rate || SAMPLE_RATE;
  const n = score.sections.length;
  const beatMs = 60000 / score.bpm;
  const startBeat = [];
  const startMs = [];
  const durMs = [];
  const starts = [];
  const lens = [];
  let beat = 0;
  for (let k = 0; k < n; k += 1) {
    const beats = score.sections[k].bars * 4;
    startBeat.push(beat);
    startMs.push(beat * beatMs);
    durMs.push(beats * beatMs);
    beat += beats;
  }
  const totalMs = beat * beatMs;
  for (let k = 0; k < n; k += 1) {
    const a = Math.round((startMs[k] * sr) / 1000);
    const b = Math.round(((startMs[k] + durMs[k]) * sr) / 1000);
    starts.push(a);
    lens.push(b - a);
  }
  return {
    rate: sr,
    bpm: score.bpm,
    beats: beat,
    startBeat,
    startMs,
    durMs,
    starts,
    lens,
    totalMs,
    totalSamples: Math.round((totalMs * sr) / 1000),
  };
}

// ------------------------------------------------------------------ voices

function decayFactor(tau, rate) {
  return tau > 0 ? Math.exp(-1 / (tau * rate)) : 0;
}

/** Fills a voice's envelope, pan, sends and its last audible sample. */
function setEnvelope(v, p, c, amp, pan) {
  const sr = c.rate;
  v.att = 1 / Math.max(2, p.a * sr);
  v.dec = decayFactor(p.d, sr);
  v.sus = p.s;
  // `r` is the time the release takes to fall 60 dB.
  v.rel = decayFactor(Math.max(0.004, p.r) / 6.9, sr);
  v.amp = amp;
  const ang = ((Math.max(-1, Math.min(1, pan)) + 1) * Math.PI) / 4;
  v.pl = Math.cos(ang) * Math.SQRT2;
  v.pr = Math.sin(ang) * Math.SQRT2;
  v.srv = p.rv || 0;
  v.sdl = p.dl || 0;
  v.relEnd = Math.ceil(Math.max(0.004, p.r) * sr) + 1;
  v.decEnd = p.s < 1e-4 ? Math.ceil(p.a * sr + 6.9 * p.d * sr) + 1 : Infinity;
  endOf(v);
}

function endOf(v) {
  v.end = Math.min(v.g, v.s + v.decEnd) + v.relEnd;
}

function baseVoice(kind, s, g) {
  return {
    kind,
    s,
    g,
    end: 0,
    e: 0,
    st: 0,
    cnt: 0,
    done: false,
    duck: 0,
  };
}

/** A pitched subtractive note. `open` (0-1) scales the filter for the part. */
function addSynth(c, s, g, hz, p, amp, pan, open) {
  if (!c.keep(s) || amp <= 0) return null;
  const v = baseVoice(0, s, Math.max(s + 1, g));
  const n = p.osc.length;
  v.n = n;
  v.ph = new Float64Array(n);
  v.inc = new Float64Array(n);
  v.gn = new Float64Array(n);
  v.tb = [];
  for (let j = 0; j < n; j += 1) {
    const o = p.osc[j];
    const f = hz * Math.pow(2, (o[1] + o[2] / 100) / 12);
    // An oscillator at or above half the sample rate (with its vibrato) could
    // only alias, and its phase would outrun the table: it stays silent.
    const audible = f * (1 + p.vib * 2) < c.rate / 2;
    v.inc[j] = audible ? f / c.rate : 0;
    v.gn[j] = audible ? o[3] : 0;
    v.ph[j] = rngNext(c.r);
    v.tb.push(tableFor(o[0], f * (1 + p.vib * 2), c.rate));
  }
  const track = Math.pow(hz / 261.6, p.key);
  v.cut = p.cut * track * (0.35 + 0.65 * (open === undefined ? 1 : open));
  v.fmax = c.rate * 0.16;
  v.fa = p.fa;
  v.fe = 1;
  v.fd16 = Math.pow(decayFactor(p.fd, c.rate), 16);
  v.q = 1.5 - 1.3 * p.res;
  v.inv = 1 / c.rate;
  v.f = 0;
  v.low = 0;
  v.band = 0;
  v.mul = 1;
  v.vd = p.vib;
  v.vi = (p.vibHz * 16) / c.rate;
  v.vp = 0;
  v.vdel = Math.max(1, Math.round(p.vibDelay * c.rate));
  v.duck = p.duck;
  setEnvelope(v, p, c, amp, pan);
  c.voices.push(v);
  return v;
}

/** An FM note: electric piano or bell. */
function addFm(c, s, g, hz, p, amp, pan) {
  if (!c.keep(s) || amp <= 0) return null;
  const v = baseVoice(1, s, Math.max(s + 1, g));
  v.fc = hz / c.rate;
  v.ratio = p.ratio;
  v.pc = rngNext(c.r);
  v.pm = 0;
  v.pt = 0;
  v.i0 = p.i0;
  v.i1 = p.i1;
  v.ie = 1;
  v.idec = decayFactor(p.id, c.rate);
  v.tine = p.tine;
  v.tr = p.tineRatio;
  v.te = 1;
  v.tdec = decayFactor(p.tineD, c.rate);
  v.lp = 1 - Math.exp((-2 * Math.PI * Math.min(p.lp, c.rate * 0.45)) / c.rate);
  v.y = 0;
  v.vd = p.vib;
  v.vi = (p.vibHz * 16) / c.rate;
  v.vp = rngNext(c.r);
  v.mul = 1;
  v.duck = p.duck;
  setEnvelope(v, p, c, amp, pan);
  c.voices.push(v);
  return v;
}

/** A kick drum hit; it also ducks the mix under it. */
function addKick(c, s, p, level) {
  if (!c.keep(s) || level <= 0) return null;
  const v = baseVoice(2, s, s + 1);
  v.f0 = p.f0 / c.rate;
  v.f1 = p.f1 / c.rate;
  v.pe = 1;
  v.pd = decayFactor(p.pd, c.rate);
  v.dec = decayFactor(p.dec, c.rate);
  v.ph = 0;
  v.ns = (Math.floor(rngNext(c.r) * 4294967294) + 1) | 0;
  v.clickN = Math.round(0.003 * c.rate);
  v.click = p.click;
  v.drive = p.drive;
  v.ain = 1 / Math.max(2, 0.0008 * c.rate);
  v.amp = p.amp * level;
  v.end = s + Math.ceil(6.9 * p.dec * c.rate) + 2;
  c.voices.push(v);
  c.kicks.push(s);
  return v;
}

/** A noise hit (snare, clap, hat, cymbal, swell). `len` holds it (0: decay only). */
function addNoise(c, s, len, p, amp, pan) {
  if (!c.keep(s) || amp <= 0) return null;
  const v = baseVoice(3, s, s + Math.max(1, len));
  v.ns = (Math.floor(rngNext(c.r) * 4294967294) + 1) | 0;
  // The state-variable filter is stable only while f * f + 2 * f * q < 4.
  const fMax = 0.98 * (Math.sqrt(p.q * p.q + 4) - p.q);
  const fOf = (hz) =>
    Math.min(
      2 * Math.sin((Math.PI * Math.min(hz, c.rate * 0.2)) / c.rate),
      fMax,
    );
  v.f = fOf(p.cut);
  v.fto = p.to > 0 ? fOf(p.to) : v.f;
  v.fm = p.to > 0 ? Math.pow(v.fto / v.f, 1 / Math.max(1, len)) : 1;
  v.q = p.q;
  v.mode = p.mode;
  v.low = 0;
  v.band = 0;
  v.tone = p.tone;
  v.tf0 = p.toneHz / c.rate;
  v.tf1 = (p.toneEnd || p.toneHz) / c.rate;
  v.tpe = 1;
  v.tpd = decayFactor(0.02, c.rate);
  v.te = 1;
  v.tdec = decayFactor(p.toneD, c.rate);
  v.tph = 0;
  v.bursts = p.bursts;
  v.gapN = Math.max(1, Math.round(p.gap * c.rate));
  v.be = 0;
  v.bdec = decayFactor(p.gap * 0.6, c.rate);
  setEnvelope(v, p, c, amp, pan);
  if (len <= 0) v.g = Infinity;
  v.end = (len > 0 ? s + len : v.s + v.decEnd) + v.relEnd + v.bursts * v.gapN;
  c.voices.push(v);
  return v;
}

// ----------------------------------------------------------------- kernels

function runSynth(v, B, base, a, b) {
  const n = v.n;
  const ph = v.ph;
  const t0 = v.tb[0];
  const t1 = n > 1 ? v.tb[1] : t0;
  const t2 = n > 2 ? v.tb[2] : t0;
  const t3 = n > 3 ? v.tb[3] : t0;
  const g0 = v.gn[0];
  const g1 = n > 1 ? v.gn[1] : 0;
  const g2 = n > 2 ? v.gn[2] : 0;
  const g3 = n > 3 ? v.gn[3] : 0;
  const i0 = v.inc[0];
  const i1 = n > 1 ? v.inc[1] : 0;
  const i2 = n > 2 ? v.inc[2] : 0;
  const i3 = n > 3 ? v.inc[3] : 0;
  let p0 = ph[0];
  let p1 = n > 1 ? ph[1] : 0;
  let p2 = n > 2 ? ph[2] : 0;
  let p3 = n > 3 ? ph[3] : 0;
  let e = v.e;
  let st = v.st;
  let low = v.low;
  let band = v.band;
  let f = v.f;
  let mul = v.mul;
  let cnt = v.cnt;
  let fe = v.fe;
  let vp = v.vp;
  const att = v.att;
  const dec = v.dec;
  const sus = v.sus;
  const rel = v.rel;
  const g = v.g;
  const q = v.q;
  const amp = v.amp;
  // The share of the voice that ducks under the kick, and the share that does not.
  const du = v.duck;
  const ul = v.pl * amp * du;
  const ur = v.pr * amp * du;
  const xl = v.pl * amp * (1 - du);
  const xr = v.pr * amp * (1 - du);
  const sr = v.srv * amp;
  const sd = v.sdl * amp;
  const UL = B.ul;
  const UR = B.ur;
  const DL = B.dl;
  const DR = B.dr;
  const RV = B.rv;
  const DE = B.de;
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
    if (st !== 0 && e < 0.001 && (st === 2 || sus < 0.001)) {
      v.done = true;
      break;
    }
    if ((cnt & 15) === 0) {
      if (fe > 0.0005 || cnt === 0) {
        let fc = v.cut * Math.pow(2, v.fa * fe);
        if (fc > v.fmax) fc = v.fmax;
        f = 2 * Math.sin(Math.PI * fc * v.inv);
      }
      fe *= v.fd16;
      if (v.vd > 0) {
        vp += v.vi;
        if (vp >= 1) vp -= 1;
        const depth = cnt >= v.vdel ? v.vd : (v.vd * cnt) / v.vdel;
        mul = 1 + depth * SIN[(vp * TN) | 0];
      }
    }
    cnt += 1;
    p0 += i0 * mul;
    if (p0 >= 1) p0 -= 1;
    let qp = p0 * TN;
    let k = qp | 0;
    let x = g0 * (t0[k] + (t0[k + 1] - t0[k]) * (qp - k));
    if (n > 1) {
      p1 += i1 * mul;
      if (p1 >= 1) p1 -= 1;
      qp = p1 * TN;
      k = qp | 0;
      x += g1 * (t1[k] + (t1[k + 1] - t1[k]) * (qp - k));
      if (n > 2) {
        p2 += i2 * mul;
        if (p2 >= 1) p2 -= 1;
        qp = p2 * TN;
        k = qp | 0;
        x += g2 * (t2[k] + (t2[k + 1] - t2[k]) * (qp - k));
        if (n > 3) {
          p3 += i3 * mul;
          if (p3 >= 1) p3 -= 1;
          qp = p3 * TN;
          k = qp | 0;
          x += g3 * (t3[k] + (t3[k + 1] - t3[k]) * (qp - k));
        }
      }
    }
    low += f * band;
    band += f * (x - low - q * band);
    const o = low * e;
    UL[i] += o * ul;
    UR[i] += o * ur;
    DL[i] += o * xl;
    DR[i] += o * xr;
    RV[i] += o * sr;
    DE[i] += o * sd;
  }
  ph[0] = p0;
  if (n > 1) ph[1] = p1;
  if (n > 2) ph[2] = p2;
  if (n > 3) ph[3] = p3;
  v.e = e;
  v.st = st;
  v.low = low;
  v.band = band;
  v.f = f;
  v.mul = mul;
  v.cnt = cnt;
  v.fe = fe;
  v.vp = vp;
}

function runFm(v, B, base, a, b) {
  const outL = v.duck ? B.ul : B.dl;
  const outR = v.duck ? B.ur : B.dr;
  const rvb = B.rv;
  const dlb = B.de;
  let e = v.e;
  let st = v.st;
  let pc = v.pc;
  let pm = v.pm;
  let pt = v.pt;
  let ie = v.ie;
  let te = v.te;
  let y = v.y;
  let cnt = v.cnt;
  let mul = v.mul;
  let vp = v.vp;
  const att = v.att;
  const dec = v.dec;
  const sus = v.sus;
  const rel = v.rel;
  const g = v.g;
  const fc = v.fc;
  const ratio = v.ratio;
  const i0 = v.i0;
  const i1 = v.i1;
  const idec = v.idec;
  const tine = v.tine;
  const tr = v.tr;
  const tdec = v.tdec;
  const lp = v.lp;
  const amp = v.amp;
  const pl = v.pl * amp;
  const pr = v.pr * amp;
  const sr = v.srv * amp;
  const sd = v.sdl * amp;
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
    if (st !== 0 && e < 0.001 && (st === 2 || sus < 0.001)) {
      v.done = true;
      break;
    }
    if (v.vd > 0 && (cnt & 15) === 0) {
      vp += v.vi;
      if (vp >= 1) vp -= 1;
      mul = 1 + v.vd * SIN[(vp * TN) | 0];
    }
    cnt += 1;
    pm += fc * ratio * mul;
    if (pm >= 1) pm -= 1;
    const idx = i1 + (i0 - i1) * ie;
    ie *= idec;
    const p = pc + idx * SIN[(pm * TN) | 0];
    pc += fc * mul;
    if (pc >= 1) pc -= 1;
    let x = SIN[((p + 2) * TN) & (TN - 1)];
    if (tine > 0 && te > 0.0005) {
      pt += fc * tr;
      if (pt >= 1) pt -= Math.floor(pt);
      x += tine * te * SIN[(pt * TN) | 0];
      te *= tdec;
    }
    y += lp * (x - y);
    const o = y * e;
    outL[i] += o * pl;
    outR[i] += o * pr;
    rvb[i] += o * sr;
    dlb[i] += o * sd;
  }
  v.e = e;
  v.st = st;
  v.pc = pc;
  v.pm = pm;
  v.pt = pt;
  v.ie = ie;
  v.te = te;
  v.y = y;
  v.cnt = cnt;
  v.mul = mul;
  v.vp = vp;
}

function runKick(v, B, a, b) {
  let pe = v.pe;
  let ph = v.ph;
  let e = v.e;
  let ns = v.ns;
  let cnt = v.cnt;
  const f0 = v.f0;
  const f1 = v.f1;
  const pd = v.pd;
  const dec = v.dec;
  const drive = v.drive;
  const amp = v.amp;
  const dl = B.dl;
  const dr = B.dr;
  const rv = B.rv;
  for (let i = a; i < b; i += 1) {
    // A short ramp in, then an exponential decay; `e` carries both.
    if (cnt < 1 / v.ain) e = cnt * v.ain;
    else e = cnt === Math.ceil(1 / v.ain) ? 1 : e * dec;
    if (cnt > 8 && e < 0.001) {
      v.done = true;
      break;
    }
    ph += f1 + (f0 - f1) * pe;
    pe *= pd;
    if (ph >= 1) ph -= 1;
    let x = SIN[(ph * TN) | 0];
    if (cnt < v.clickN) {
      ns ^= ns << 13;
      ns ^= ns >>> 17;
      ns ^= ns << 5;
      x += v.click * ns * 4.656612873077393e-10 * (1 - cnt / v.clickN);
    }
    cnt += 1;
    let o = x * e * drive;
    o = o / (1 + Math.abs(o) * (1 - 1 / drive));
    o *= amp;
    dl[i] += o;
    dr[i] += o;
    rv[i] += o * 0.04;
  }
  v.pe = pe;
  v.ph = ph;
  v.e = e;
  v.ns = ns;
  v.cnt = cnt;
}

function runNoise(v, B, base, a, b) {
  let ns = v.ns;
  let e = v.e;
  let st = v.st;
  let low = v.low;
  let band = v.band;
  let f = v.f;
  let te = v.te;
  let tpe = v.tpe;
  let tph = v.tph;
  let be = v.be;
  let cnt = v.cnt;
  const fm = v.fm;
  const fto = v.fto;
  const q = v.q;
  const mode = v.mode;
  const att = v.att;
  const dec = v.dec;
  const sus = v.sus;
  const rel = v.rel;
  const g = v.g;
  const amp = v.amp;
  const pl = v.pl * amp;
  const pr = v.pr * amp;
  const sr = v.srv * amp;
  const sd = v.sdl * amp;
  const burstsN = v.bursts > 1 ? (v.bursts - 1) * v.gapN : 0;
  const dl = B.dl;
  const dr = B.dr;
  const rvb = B.rv;
  const dlb = B.de;
  for (let i = a; i < b; i += 1) {
    let env;
    if (cnt < burstsN) {
      // Clap: quick bursts before the body.
      be = cnt % v.gapN === 0 ? 1 : be * v.bdec;
      env = be;
    } else {
      if (st === 0) {
        e += att;
        if (e >= 1) {
          e = 1;
          st = 1;
        }
      } else if (st === 1) e = sus + (e - sus) * dec;
      if (st < 2 && base + i >= g) st = 2;
      if (st === 2) e *= rel;
      if (st !== 0 && e < 0.001 && (st === 2 || sus < 0.001)) {
        v.done = true;
        break;
      }
      env = e;
    }
    cnt += 1;
    ns ^= ns << 13;
    ns ^= ns >>> 17;
    ns ^= ns << 5;
    const w = ns * 4.656612873077393e-10;
    low += f * band;
    const hi = w - low - q * band;
    band += f * hi;
    if (fm !== 1) {
      f *= fm;
      if (fm > 1 ? f > fto : f < fto) f = fto;
    }
    let x = mode === 0 ? low : mode === 1 ? band : hi;
    if (v.tone > 0) {
      tph += v.tf1 + (v.tf0 - v.tf1) * tpe;
      tpe *= v.tpd;
      if (tph >= 1) tph -= 1;
      x += v.tone * te * SIN[(tph * TN) | 0];
      te *= v.tdec;
    }
    const o = x * env;
    dl[i] += o * pl;
    dr[i] += o * pr;
    rvb[i] += o * sr;
    dlb[i] += o * sd;
  }
  v.ns = ns;
  v.e = e;
  v.st = st;
  v.low = low;
  v.band = band;
  v.f = f;
  v.te = te;
  v.tpe = tpe;
  v.tph = tph;
  v.be = be;
  v.cnt = cnt;
}

function runVoice(v, B, base, a, b) {
  if (v.kind === 0) runSynth(v, B, base, a, b);
  else if (v.kind === 1) runFm(v, B, base, a, b);
  else if (v.kind === 2) runKick(v, B, a, b);
  else runNoise(v, B, base, a, b);
}

// ----------------------------------------------------------------- arrange

/** The building context: what every layer reads to place its notes. */
function buildContext(score, sr, tl) {
  const pal = paletteOf(score);
  const endQuiet = Math.round(((tl.totalMs - ENDING_QUIET_MS) * sr) / 1000);
  const spb = (sr * 60) / score.bpm;
  const chordAt = [];
  for (let k = 0; k < score.sections.length; k += 1) {
    const sec = score.sections[k];
    for (let b = 0; b < sec.chords.length; b += 1)
      chordAt.push({ beat: tl.startBeat[k] + 4 * b, chord: sec.chords[b] });
  }
  return {
    score,
    pal,
    rate: sr,
    spb,
    tl,
    voices: [],
    kicks: [],
    r: createRng(mixSeed(score.seed, 7919)),
    groove: grooveOf(score, pal),
    padOpen: new Map(),
    keep(s) {
      return s >= 0 && s < endQuiet;
    },
    /** The sample of global beat `beat`, swung and humanized. */
    at(beat, loose) {
      let x = beat;
      const q = x * 4;
      const qi = Math.round(q);
      if (pal.swing && Math.abs(q - qi) < 1e-6 && (qi & 1) === 1)
        x += pal.swing * 0.25;
      let s = x * spb;
      if (loose) s += (rngNext(this.r) * 2 - 1) * pal.human * sr;
      return Math.max(0, Math.round(s));
    },
    /** The chord degree (1-7) sounding at global beat `beat`. */
    chord(beat) {
      let c = chordAt.length ? chordAt[0].chord : 1;
      for (let i = 0; i < chordAt.length; i += 1) {
        if (chordAt[i].beat > beat + 1e-9) break;
        c = chordAt[i].chord;
      }
      return c;
    },
  };
}

/**
 * The seed's own groove: the mood's bass, kick and hat patterns, each in one
 * of a few variations, so two takes of a mood do not share a rhythm section.
 */
function grooveOf(score, pal) {
  const r = createRng(mixSeed(score.seed, 4243 + moodIndex(score)));
  const bassV = rngInt(r, 3);
  const kickV = rngInt(r, 2);
  const hatV = rngInt(r, 2);
  let bass = pal.bassPat;
  if (bassV === 1)
    // Every other note jumps the octave.
    bass = bass.map((h, i) =>
      i % 2 === 1 && (h[2] === 0 || h[2] === 7)
        ? [h[0], h[1], 7 - h[2], h[3]]
        : h,
    );
  else if (bassV === 2)
    // A push: the note on beat 2 comes a sixteenth early.
    bass = bass.map((h) => (h[0] === 2 ? [1.75, h[1] + 0.25, h[2], h[3]] : h));
  let kick = pal.kickPat;
  if (kickV === 1)
    kick = kick.map((pat, i) =>
      i === kick.length - 1 || kick.length === 1
        ? pat.concat([[3.75, 0.45]])
        : pat,
    );
  let hats = pal.hatPats;
  if (hatV === 1)
    // A sixteenth pickup before every other beat.
    hats = hats.map((pat) =>
      pat.length && !pat.some((h) => h[0] === 0.75)
        ? pat.concat([[0.75, 0.3]])
        : pat,
    );
  return { bass, kick, hats };
}

/** Calls fn(globalBeat, localBar, chord, velocity) for every pattern hit inside the section. */
function eachHit(c, k, pattern, fn) {
  const sec = c.score.sections[k];
  const beats = sec.bars * 4;
  const b0 = c.tl.startBeat[k];
  for (let lb = 0; lb * 4 < beats - 1e-9; lb += 1) {
    for (let i = 0; i < pattern.length; i += 1) {
      const t = lb * 4 + pattern[i][0];
      if (t >= beats - 1e-9) continue;
      fn(b0 + t, lb, sec.chords[lb], pattern[i], t);
    }
  }
}

function humanVel(c, v) {
  return v * (0.92 + rngNext(c.r) * 0.16);
}

function layerPad(c, k, info) {
  const pal = c.pal;
  const sec = c.score.sections[k];
  const beats = sec.bars * 4;
  const b0 = c.tl.startBeat[k];
  const pans = [-0.55, 0.55, -0.25, 0.25, 0];
  let open = c.padOpen;
  for (let lb = 0; lb * 4 < beats - 1e-9; lb += 1) {
    const t0 = b0 + lb * 4;
    const t1 = b0 + Math.min(beats, lb * 4 + 4);
    const s = c.at(t0, false);
    const g = c.at(t1, false);
    const notes = voicing(c.score, sec.chords[lb] - 1, pal.padSteps, pal.padLo);
    const next = new Map();
    for (let j = 0; j < notes.length; j += 1) {
      const m = notes[j];
      const held = open.get(m);
      if (held && held.g === s) {
        held.g = g;
        endOf(held);
        next.set(m, held);
        continue;
      }
      const v = addSynth(
        c,
        s,
        g,
        midiHz(m),
        pal.pad,
        pal.pad.amp * info.level * (j === 0 ? 1 : 0.85),
        pans[j % pans.length],
        info.op(t0),
      );
      if (v) next.set(m, v);
    }
    open = next;
  }
  c.padOpen = open;
}

function layerKeys(c, k, info) {
  const pal = c.pal;
  const p = pal.keys;
  eachHit(c, k, pal.keysPat, (beat, lb, chord, hit) => {
    const notes = voicing(c.score, chord - 1, pal.keysSteps, pal.keysLo);
    const s = c.at(beat, true);
    const g = c.at(beat + hit[1], false);
    const vel = humanVel(c, hit[2]) * info.level;
    for (let j = 0; j < notes.length; j += 1) {
      const strum = Math.round(
        j * 0.006 * c.rate * (pal.swing > 0.2 ? 1.6 : 0.6),
      );
      const hz = midiHz(notes[j]);
      const pan = -0.3 + (0.6 * j) / Math.max(1, notes.length - 1);
      if (p.type === 1) addFm(c, s + strum, g, hz, p, p.amp * vel, pan);
      else addSynth(c, s + strum, g, hz, p, p.amp * vel, pan, info.op(beat));
    }
  });
}

function layerArp(c, k, info) {
  const pal = c.pal;
  const sec = c.score.sections[k];
  const step = sec.density >= 3 ? 0.25 : sec.density === 2 ? 0.5 : 0.5;
  const beats = sec.bars * 4;
  const b0 = c.tl.startBeat[k];
  const quiet = sec.density === 1 ? 0.75 : 1;
  for (let t = 0; t < beats - 1e-9; t += step) {
    const beat = b0 + t;
    const chord = c.chord(beat);
    const n = Math.round(beat / step);
    const root = anchor(c.score, chord - 1, pal.arpLo);
    const m = stepMidi(c.score, root + pal.arpSteps[n % pal.arpSteps.length]);
    const accent = Math.abs(beat - Math.round(beat)) < 1e-6 ? 1 : 0.8;
    addSynth(
      c,
      c.at(beat, true),
      c.at(beat + step * 0.6, false),
      midiHz(m),
      pal.arp,
      pal.arp.amp * accent * quiet * info.level,
      n % 2 === 0 ? -0.45 : 0.45,
      info.op(beat),
    );
  }
}

function layerBass(c, k, info) {
  const pal = c.pal;
  eachHit(c, k, c.groove.bass, (beat, lb, chord, hit) => {
    let deg = chord - 1;
    let step = hit[2];
    if (step === 99) {
      // One scale step towards the next bar's chord root.
      const nextRoot = c.chord(beat + 1) - 1;
      if (nextRoot === deg) step = 4;
      else {
        deg = nextRoot;
        step = nextRoot > chord - 1 ? -1 : 1;
      }
    }
    const root = anchor(c.score, chord - 1, 36);
    const idx = root + (deg - (chord - 1)) + step;
    let m = stepMidi(c.score, idx);
    while (m < 31) m += 12;
    while (m > 55) m -= 12;
    addSynth(
      c,
      c.at(beat, true),
      c.at(beat + hit[1], false),
      midiHz(m),
      pal.bass,
      pal.bass.amp * humanVel(c, hit[3]) * info.level,
      0,
      info.op(beat),
    );
  });
}

function layerKick(c, k, info) {
  const pal = c.pal;
  const sec = c.score.sections[k];
  const pats = c.groove.kick;
  const b0 = c.tl.startBeat[k];
  const beats = sec.bars * 4;
  for (let lb = 0; lb * 4 < beats - 1e-9; lb += 1) {
    const pat = pats[(Math.floor((b0 + lb * 4) / 4 + 1e-9) & 1) % pats.length];
    for (let i = 0; i < pat.length; i += 1) {
      const t = lb * 4 + pat[i][0];
      if (t >= beats - 1e-9) continue;
      // The fill's beat before a change leaves the kick out but the first.
      addKick(c, c.at(b0 + t, false), pal.kick, pat[i][1] * info.lv(b0 + t));
    }
  }
}

function layerSnare(c, k, info) {
  const pal = c.pal;
  eachHit(c, k, pal.snarePat, (beat, lb, chord, hit) => {
    addNoise(
      c,
      c.at(beat, true),
      0,
      pal.snare,
      pal.snare.amp * humanVel(c, hit[1]) * info.lv(beat),
      0.05,
    );
  });
}

function layerHat(c, k, info) {
  const pal = c.pal;
  const sec = c.score.sections[k];
  const hats = c.groove.hats;
  const pat = hats[Math.min(hats.length, sec.density) - 1];
  const beat4 = [];
  for (let b = 0; b < 4; b += 1)
    for (let i = 0; i < pat.length; i += 1)
      beat4.push([b + pat[i][0], pat[i][1]]);
  let n = 0;
  eachHit(c, k, beat4, (beat, lb, chord, hit) => {
    addNoise(
      c,
      c.at(beat, true),
      0,
      pal.hat,
      pal.hat.amp * humanVel(c, hit[1]) * info.lv(beat),
      n++ % 2 ? 0.3 : -0.2,
    );
  });
  if (pal.openParts.indexOf(sec.part) >= 0)
    eachHit(c, k, pal.openPat, (beat, lb, chord, hit) => {
      addNoise(
        c,
        c.at(beat, true),
        0,
        pal.open,
        pal.open.amp * humanVel(c, hit[1]) * info.lv(beat),
        0.25,
      );
    });
}

function layerPerc(c, k, info) {
  const pal = c.pal;
  eachHit(c, k, pal.percPat, (beat, lb, chord, hit) => {
    addNoise(
      c,
      c.at(beat, true),
      0,
      pal.perc,
      pal.perc.amp * humanVel(c, hit[1]) * info.lv(beat),
      rngNext(c.r) * 1.2 - 0.6,
    );
  });
  if (pal.crackle) {
    // Vinyl dust: tiny random clicks, a few each beat.
    const sec = c.score.sections[k];
    const b0 = c.tl.startBeat[k];
    const beats = sec.bars * 4;
    const dust = noisePatch({
      mode: 2,
      cut: 3000,
      q: 1,
      a: 0.0002,
      d: 0.0015,
      amp: 0.05,
      rv: 0,
    });
    for (let t = 0; t < beats; t += 0.25) {
      if (rngNext(c.r) < 0.45) continue;
      const beat = b0 + t + rngNext(c.r) * 0.25;
      addNoise(
        c,
        Math.round(beat * c.spb),
        0,
        dust,
        dust.amp * (0.3 + rngNext(c.r)),
        rngNext(c.r) * 1.6 - 0.8,
      );
    }
  }
}

/** The lead plays one phrase every four bars: the motif, varied, then an answer. */
function phraseNotes(score, phrase) {
  const shift = phrase % 2 === 1 ? 2 : 0;
  const out = [];
  const motif = score.motif;
  for (let i = 0; i < motif.length; i += 1)
    out.push({
      at: motif[i].at,
      len: motif[i].len,
      step: motif[i].step + shift,
    });
  // The answer: the first bar's rhythm mirrored in pitch, then a long resolving note.
  for (let i = 0; i < motif.length; i += 1) {
    if (motif[i].at >= 4) break;
    const s = motif[i].step;
    const mirror = CHORD_TONES.indexOf(s) >= 0 ? 7 - s : Math.max(0, 7 - s);
    out.push({ at: 8 + motif[i].at, len: motif[i].len, step: mirror });
  }
  out.push({ at: 12, len: 2.5, step: shift ? 2 : 0 });
  out.push({ at: 15, len: 0.5, step: 1 });
  out.push({ at: 15.5, len: 0.5, step: 3 });
  return out;
}

function layerLead(c, k, info) {
  const pal = c.pal;
  const sec = c.score.sections[k];
  const b0 = c.tl.startBeat[k];
  const beats = sec.bars * 4;
  const soft = sec.part === "breakdown";
  // An octave in scale steps: the lead sits one above its anchor, two in a dense drop.
  const octave = scaleOf(c.score).length;
  const lift = sec.density >= 3 ? octave : 0;
  for (let t = 0; t < beats - 1e-9;) {
    const beat = b0 + t;
    const phrase = Math.floor(beat / 16 + 1e-9);
    const p0 = phrase * 16;
    const notes = phraseNotes(c.score, phrase);
    let nextT = beats;
    for (let i = 0; i < notes.length; i += 1) {
      const nb = p0 + notes[i].at;
      if (nb < beat - 1e-9 || nb >= b0 + beats - 1e-9) continue;
      if (soft && notes[i].len < 1) continue;
      const chord = c.chord(nb);
      const root = anchor(c.score, chord - 1, pal.leadLo - 7);
      let m = stepMidi(c.score, root + octave + notes[i].step + lift);
      while (m > 93) m -= 12;
      addSynth(
        c,
        c.at(nb, true),
        c.at(nb + notes[i].len * 0.92, false),
        midiHz(m),
        pal.lead,
        pal.lead.amp *
          (soft ? 0.75 : 1) *
          info.level *
          (notes[i].len >= 1 ? 1 : 0.85),
        0.1,
        info.op(nb),
      );
    }
    t = Math.min(nextT, (phrase + 1) * 16 - b0);
  }
}

function bellChord(c, s, chord, level, strum) {
  const pal = c.pal;
  const notes = voicing(c.score, chord - 1, [0, 2, 4, 7], 67);
  for (let j = 0; j < notes.length; j += 1)
    addFm(
      c,
      s + Math.round(strum * j * c.rate),
      s + Math.round(0.3 * c.rate),
      midiHz(notes[j]),
      pal.bell,
      pal.bell.amp * level,
      -0.4 + (0.8 * j) / (notes.length - 1),
    );
}

function boom(c, s, level) {
  if (
    addKick(
      c,
      s,
      { f0: 90, f1: 40, pd: 0.08, dec: 0.35, click: 0, drive: 1.1, amp: 0.45 },
      level,
    )
  )
    c.kicks.pop();
}

function accentAt(c, k, a) {
  const pal = c.pal;
  const b0 = c.tl.startBeat[k];
  const beat = b0 + a.beat;
  const s = c.at(beat, false);
  const chord = c.chord(beat);
  if (a.type === "sting") {
    bellChord(c, s, chord, a.level, 0.035);
    boom(c, s, 0.6 * a.level);
    addNoise(c, s, 0, pal.crash, pal.crash.amp * 0.5 * a.level, 0);
  } else if (a.type === "impact") {
    addNoise(c, s, 0, pal.crash, pal.crash.amp * a.level, -0.15);
  } else if (a.type === "fill") {
    // A swell into the change, the next chord played backwards (it rises
    // over the beat and stops on the bar line) and, when drums are playing,
    // a short roll.
    const len = Math.round(c.spb);
    const sec0 = c.score.sections[k];
    const next = c.chord(b0 + sec0.bars * 4);
    const reverse = synth({
      osc: pal.pad.osc,
      a: (0.97 * len) / c.rate,
      d: 1,
      s: 1,
      r: 0.04,
      cut: 1800,
      res: 0.1,
      amp: pal.pad.amp * 1.3,
      rv: 0.1,
    });
    const notes = voicing(c.score, next - 1, [0, 2, 4, 7], pal.padLo + 5);
    for (let j = 0; j < notes.length; j += 1)
      addSynth(
        c,
        s,
        s + len,
        midiHz(notes[j]),
        reverse,
        reverse.amp * a.level,
        -0.5 + j / 3,
        1,
      );
    const swell = noisePatch({
      mode: 2,
      cut: 1200,
      to: 9000,
      q: 0.8,
      a: (0.95 * len) / c.rate,
      d: 0.05,
      s: 1,
      r: 0.03,
      amp: 0.06,
      rv: 0.08,
    });
    addNoise(c, s, len, swell, swell.amp * (0.5 + a.level), 0);
    const sec = c.score.sections[k];
    const drums =
      sec.layers.indexOf("snare") >= 0 || sec.layers.indexOf("kick") >= 0;
    for (let i = drums ? 0 : 1; i < 4; i += 1)
      addNoise(
        c,
        c.at(beat + i * 0.25, false),
        0,
        pal.snare,
        pal.snare.amp * (0.3 + 0.15 * i) * a.level * (drums ? 1 : 0.85),
        i % 2 ? 0.2 : -0.2,
      );
  } else if (a.type === "hit") {
    bellChord(c, s, chord, a.level, 0.012);
    addNoise(c, s, 0, pal.snare, pal.snare.amp * 0.6 * a.level, 0);
  } else {
    // Cadence: the tonic, spread wide, landing on the downbeat and ringing out.
    const pad = synth({
      osc: [
        [1, 0, -8, 0.5],
        [1, 0, 8, 0.5],
      ],
      a: 0.02,
      d: 2,
      s: 0.8,
      r: 0.6,
      cut: 1600,
      fa: 0.8,
      fd: 0.6,
      amp: 0.05,
      rv: 0.6,
    });
    const end = c.tl.totalSamples + c.rate;
    const notes = voicing(c.score, 0, [0, 2, 4, 7], 52);
    for (let j = 0; j < notes.length; j += 1)
      addSynth(
        c,
        s,
        end,
        midiHz(notes[j]),
        pad,
        pad.amp * a.level,
        -0.5 + j / 3,
        1,
      );
    const low = anchor(c.score, 0, 36);
    addSynth(
      c,
      s,
      end,
      midiHz(stepMidi(c.score, low)),
      pal.bass,
      pal.bass.amp * 0.8 * a.level,
      0,
      0.6,
    );
    bellChord(c, s, 1, 0.8 * a.level, 0.03);
    boom(c, s, 0.6 * a.level);
    addNoise(c, s, 0, pal.crash, pal.crash.amp * 0.8 * a.level, 0.1);
  }
}

const LAYER_FNS = {
  pad: layerPad,
  keys: layerKeys,
  arp: layerArp,
  bass: layerBass,
  kick: layerKick,
  snare: layerSnare,
  hat: layerHat,
  perc: layerPerc,
  lead: layerLead,
};

/**
 * How a section plays: its part's level and filter openness. A run of build
 * sections rises as one: drums come up and filters open from its first beat
 * to its last.
 */
function partInfo(score, tl, k) {
  const part = score.sections[k].part;
  let a = k;
  let b = k;
  while (a > 0 && score.sections[a - 1].part === part) a -= 1;
  while (b < score.sections.length - 1 && score.sections[b + 1].part === part)
    b += 1;
  const from = tl.startBeat[a];
  const span = Math.max(1, tl.startBeat[b] + score.sections[b].bars * 4 - from);
  const level = PART_LEVEL[part];
  const open = PART_OPEN[part];
  const rise = (beat) => Math.max(0, Math.min(1, (beat - from) / span));
  return {
    level,
    open,
    lv: (beat) => (part === "build" ? level * (0.6 + 0.4 * rise(beat)) : level),
    op: (beat) => (part === "build" ? 0.45 + 0.55 * rise(beat) : open),
  };
}

/**
 * At most MAX_VOICES notes are held at once (a stolen one still fades for
 * STEAL_S, and a loop seam overlaps two passes), so any style renders in bounded
 * time: a note past the limit takes the place of the one that started first
 * (a kick last), which fades out in STEAL_S. The built-in moods stay well
 * under it. It is settled before any sample is rendered, so every slice of
 * the track still equals the whole.
 */
const MAX_VOICES = 64;
const STEAL_S = 0.02;

function limitVoices(voices, rate) {
  const active = [];
  for (let i = 0; i < voices.length; i += 1) {
    const v = voices[i];
    let keep = 0;
    for (let j = 0; j < active.length; j += 1)
      if (active[j].end > v.s) active[keep++] = active[j];
    active.length = keep;
    if (active.length >= MAX_VOICES) {
      let at = 0;
      for (let j = 1; j < active.length; j += 1) {
        const a = active[j];
        const b = active[at];
        if (
          b.kind === 2 ? a.kind !== 2 || a.s < b.s : a.kind !== 2 && a.s < b.s
        )
          at = j;
      }
      steal(active[at], v.s, rate);
      active.splice(at, 1);
    }
    active.push(v);
  }
}

/** Ends a note early: from sample `at` (or its own release, if sooner) it fades out in STEAL_S. */
function steal(v, at, rate) {
  const fade = Math.ceil(STEAL_S * rate) + 1;
  if (v.kind === 2) {
    v.dec = Math.min(v.dec, decayFactor(STEAL_S / 6.9, rate));
    v.end = Math.min(v.end, v.s + fade + 2);
    return;
  }
  v.g = Math.min(v.g, Math.max(v.s + 1, at));
  v.rel = Math.min(v.rel, decayFactor(STEAL_S / 6.9, rate));
  v.relEnd = Math.min(v.relEnd, fade);
  const bursts = v.kind === 3 ? v.bursts * v.gapN : 0;
  v.end = Math.min(v.end, Math.min(v.g, v.s + v.decEnd) + v.relEnd + bursts);
}

/** Every note of the track, sorted by start, and the kick times that duck the mix. */
function buildTrack(score, sr, tl) {
  const c = buildContext(score, sr, tl);
  for (let k = 0; k < score.sections.length; k += 1) {
    const sec = score.sections[k];
    const info = partInfo(score, tl, k);
    if (sec.layers.indexOf("pad") < 0) c.padOpen = new Map();
    for (let i = 0; i < LAYERS.length; i += 1)
      if (sec.layers.indexOf(LAYERS[i]) >= 0) LAYER_FNS[LAYERS[i]](c, k, info);
    for (let i = 0; i < sec.accents.length; i += 1)
      accentAt(c, k, sec.accents[i]);
  }
  c.voices.sort((a, b) => a.s - b.s);
  c.kicks.sort((a, b) => a - b);
  limitVoices(c.voices, sr);
  return { voices: c.voices, kicks: c.kicks, pal: c.pal, spb: c.spb };
}

// --------------------------------------------------------------------- bus

const COMBS = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
const ALLPASSES = [556, 441, 341, 225];

function reverbSide(sr, spread, room, damp) {
  const sc = sr / 44100;
  const combs = [];
  for (let j = 0; j < COMBS.length; j += 1)
    combs.push(
      new Float64Array(Math.max(8, Math.round((COMBS[j] + spread) * sc))),
    );
  const aps = [];
  for (let j = 0; j < ALLPASSES.length; j += 1)
    aps.push(
      new Float64Array(Math.max(4, Math.round((ALLPASSES[j] + spread) * sc))),
    );
  return {
    combs,
    cpos: new Int32Array(COMBS.length),
    store: new Float64Array(COMBS.length),
    aps,
    apos: new Int32Array(ALLPASSES.length),
    room,
    damp,
  };
}

function reverbStep(sd, x) {
  let sum = 0;
  const combs = sd.combs;
  const room = sd.room;
  const d1 = sd.damp;
  const d2 = 1 - d1;
  for (let j = 0; j < 8; j += 1) {
    const buf = combs[j];
    const p = sd.cpos[j];
    const y = buf[p];
    const st = y * d2 + sd.store[j] * d1;
    sd.store[j] = st;
    buf[p] = x + st * room;
    sd.cpos[j] = p + 1 === buf.length ? 0 : p + 1;
    sum += y;
  }
  let out = sum;
  for (let j = 0; j < 4; j += 1) {
    const buf = sd.aps[j];
    const p = sd.apos[j];
    const held = buf[p];
    buf[p] = out + held * 0.5;
    out = held - out;
    sd.apos[j] = p + 1 === buf.length ? 0 : p + 1;
  }
  return out;
}

/**
 * The bus's air filter: a Butterworth low-pass at 16 kHz, so the hiss and
 * fizz above hearing (noise voices, detuned saws) neither counts toward the
 * loudness calibration nor vanishes in a video's AAC encode, which keeps
 * little above 16 kHz. Below 40 kHz there is no room above it: none.
 */
const AIR_HZ = 16000;

function airFilter(sr) {
  if (sr < 40000) return null;
  const w = Math.tan((Math.PI * AIR_HZ) / sr);
  const n = 1 / (1 + Math.SQRT2 * w + w * w);
  return {
    b0: w * w * n,
    a1: 2 * (w * w - 1) * n,
    a2: (1 - Math.SQRT2 * w + w * w) * n,
  };
}

/** One shared effects bus: ducking under the kick, delay, reverb, tone, air, gentle compression. */
function createBus(score, sr, tl, track) {
  const pal = track.pal;
  const dlen = Math.max(1, Math.round(pal.delayBeats * track.spb));
  const pre = Math.max(1, Math.round(0.022 * sr));
  return {
    sr,
    kicks: track.kicks,
    ki: 0,
    lastKick: -Infinity,
    dk: 0,
    dkMul: decayFactor(pal.duckS, sr),
    duckDepth: pal.duck,
    duckIn: 1 / Math.max(1, 0.004 * sr),
    dbl: new Float64Array(dlen),
    dbr: new Float64Array(dlen),
    dp: 0,
    fb: pal.fb,
    fl: 0,
    fr: 0,
    dlp: 1 - Math.exp((-2 * Math.PI * 3200) / sr),
    pre: new Float64Array(pre),
    pp: 0,
    rl: reverbSide(sr, 0, pal.room, pal.damp),
    rr: reverbSide(sr, 23, pal.room, pal.damp),
    wet: pal.wet * 0.06,
    tone: pal.tone > 0 ? 1 - Math.exp((-2 * Math.PI * pal.tone) / sr) : 0,
    tl: 0,
    tr: 0,
    air: airFilter(sr),
    al1: 0,
    al2: 0,
    ar1: 0,
    ar2: 0,
    hpx: 0,
    hpy: 0,
    hpxr: 0,
    hpyr: 0,
    hp: Math.exp((-2 * Math.PI * 28) / sr),
    env: 0,
    cg: 1,
    catk: 1 - Math.exp(-1 / (0.008 * sr)),
    crel: 1 - Math.exp(-1 / (0.18 * sr)),
    cthr: pal.comp,
    ring: ringPlan(tl),
  };
}

/**
 * The ring-out: the last slide's sound decays smoothly to -62 dB by 250 ms
 * before the track ends, after a short hold, so the track ends in silence
 * whatever the last hold is. It is a function of time alone.
 */
function ringPlan(tl) {
  const k = tl.starts.length - 1;
  const lastMs = tl.durMs[k];
  const quiet = Math.max(1, lastMs - 250);
  const holdMs = Math.min(600, quiet / 3);
  const decaySamples = ((quiet - holdMs) * tl.rate) / 1000;
  return {
    start: tl.starts[k] + Math.round((holdMs * tl.rate) / 1000),
    k: Math.log(Math.pow(10, 62 / 20)) / Math.max(1, decaySamples),
  };
}

function busChunk(bus, B, t0, m, outL, outR) {
  const kicks = bus.kicks;
  const dbl = bus.dbl;
  const dbr = bus.dbr;
  const dlen = dbl.length;
  const pre = bus.pre;
  const plen = pre.length;
  const ring = bus.ring;
  const wet = bus.wet;
  const tone = bus.tone;
  const hp = bus.hp;
  let ki = bus.ki;
  let lastKick = bus.lastKick;
  let dk = bus.dk;
  let dp = bus.dp;
  let pp = bus.pp;
  let fl = bus.fl;
  let fr = bus.fr;
  let env = bus.env;
  let cg = bus.cg;
  for (let i = 0; i < m; i += 1) {
    const abs = t0 + i;
    while (ki < kicks.length && kicks[ki] <= abs) {
      lastKick = kicks[ki];
      dk = 1;
      ki += 1;
    }
    const since = abs - lastKick;
    const duck =
      1 -
      bus.duckDepth * dk * (since < 1 / bus.duckIn ? since * bus.duckIn : 1);
    dk *= bus.dkMul;
    // Ping-pong delay with a darker feedback path.
    const yl = dbl[dp];
    const yr = dbr[dp];
    fl += bus.dlp * (yl - fl);
    fr += bus.dlp * (yr - fr);
    dbl[dp] = B.de[i] + bus.fb * fr;
    dbr[dp] = bus.fb * fl;
    dp = dp + 1 === dlen ? 0 : dp + 1;
    // Reverb, after a short pre-delay.
    const rin = pre[pp];
    pre[pp] = B.rv[i] + 0.2 * (yl + yr);
    pp = pp + 1 === plen ? 0 : pp + 1;
    const rvl = reverbStep(bus.rl, rin);
    const rvr = reverbStep(bus.rr, rin);
    let l = B.dl[i] + B.ul[i] * duck + yl * 0.55 + rvl * wet;
    let r = B.dr[i] + B.ur[i] * duck + yr * 0.55 + rvr * wet;
    if (tone > 0) {
      bus.tl += tone * (l - bus.tl);
      bus.tr += tone * (r - bus.tr);
      l = bus.tl;
      r = bus.tr;
    }
    const air = bus.air;
    if (air !== null) {
      // Transposed direct form II; b1 = 2 b0 and b2 = b0 for a low-pass.
      const ol = air.b0 * l + bus.al1;
      bus.al1 = 2 * air.b0 * l - air.a1 * ol + bus.al2;
      bus.al2 = air.b0 * l - air.a2 * ol;
      const or = air.b0 * r + bus.ar1;
      bus.ar1 = 2 * air.b0 * r - air.a1 * or + bus.ar2;
      bus.ar2 = air.b0 * r - air.a2 * or;
      l = ol;
      r = or;
    }
    // Low cut at 28 Hz.
    const hl = l - bus.hpx + hp * bus.hpy;
    bus.hpx = l;
    bus.hpy = hl;
    const hr = r - bus.hpxr + hp * bus.hpyr;
    bus.hpxr = r;
    bus.hpyr = hr;
    l = hl;
    r = hr;
    // Gentle bus compression (2:1 above the mood's threshold).
    const lvl = Math.max(Math.abs(l), Math.abs(r));
    env += (lvl > env ? bus.catk : bus.crel) * (lvl - env);
    if ((abs & 31) === 0) {
      const want = env > bus.cthr ? Math.sqrt(bus.cthr / env) : 1;
      cg = want;
    }
    l *= cg;
    r *= cg;
    if (abs >= ring.start) {
      const gain = Math.exp(-ring.k * (abs - ring.start));
      l *= gain;
      r *= gain;
    }
    outL[i] = l;
    outR[i] = r;
  }
  bus.ki = ki;
  bus.lastKick = lastKick;
  bus.dk = dk;
  bus.dp = dp;
  bus.pp = pp;
  bus.fl = fl;
  bus.fr = fr;
  bus.env = env;
  bus.cg = cg;
}

// ---------------------------------------------------------- track renderer

function newBuffers() {
  return {
    dl: new Float64Array(CHUNK),
    dr: new Float64Array(CHUNK),
    ul: new Float64Array(CHUNK),
    ur: new Float64Array(CHUNK),
    rv: new Float64Array(CHUNK),
    de: new Float64Array(CHUNK),
  };
}

function clearBuffers(B, m) {
  B.dl.fill(0, 0, m);
  B.dr.fill(0, 0, m);
  B.ul.fill(0, 0, m);
  B.ur.fill(0, 0, m);
  B.rv.fill(0, 0, m);
  B.de.fill(0, 0, m);
}

/** Renders the next `m` (at most CHUNK) samples of the track into the renderer's own output. */
function trackChunk(r, m) {
  const t0 = r.pos;
  const t1 = t0 + m;
  const B = r.bufs;
  clearBuffers(B, m);
  if (r.loop) feedLoop(r, t1);
  while (r.next < r.voices.length && r.voices[r.next].s < t1) {
    r.active.push(r.voices[r.next]);
    r.next += 1;
  }
  let keep = 0;
  for (let j = 0; j < r.active.length; j += 1) {
    const v = r.active[j];
    const a = Math.max(0, v.s - t0);
    runVoice(v, B, t0, a, m);
    if (!v.done) r.active[keep++] = v;
  }
  r.active.length = keep;
  busChunk(r.bus, B, t0, m, r.outL, r.outR);
  r.pos = t1;
}

/**
 * A streaming renderer for the whole track: `render(left, right, count)`
 * writes the next `count` samples (fewer at the end) and returns how many,
 * so a caller can render in small slices; any slicing gives the same samples.
 * `fromSample` starts it mid-track: notes already sounding there are carried
 * in, and the effects run a moment first, unheard. `offset` is where it
 * starts, `length` how many samples are left; `voices` lists every note of
 * the track, `s` its start sample.
 *
 * `loop: true` makes it endless, for the deck: past the end of the body
 * (`loopRegion`) it plays the body again and again, on its bar lines, with
 * the notes and effects of one pass ringing into the next, and no ring-out.
 * A sample number then counts on through the passes, and `fromSample` may be
 * any of them.
 */
export function createTrackRenderer(score, rate, options) {
  const sr = rate || SAMPLE_RATE;
  const tl = scoreTimeline(score, sr);
  const opt = options || {};
  const loop = opt.loop ? loopRegion(score, sr) : null;
  const want = Math.max(0, Math.round(opt.fromSample || 0));
  const from = loop ? want : Math.min(tl.totalSamples, want);
  const track = buildTrack(score, sr, tl);
  const r = {
    offset: from,
    length: loop ? Infinity : tl.totalSamples - from,
    rate: sr,
    starts: tl.starts,
    voices: track.voices,
    pos: 0,
    end: loop ? Infinity : tl.totalSamples,
    next: 0,
    active: [],
    bus: createBus(score, sr, tl, track),
    bufs: newBuffers(),
    outL: new Float64Array(CHUNK),
    outR: new Float64Array(CHUNK),
    loop,
    render(left, right, count) {
      return renderSlice(this, left, right, count);
    },
  };
  if (loop) prepareLoop(r, track.kicks);
  if (from > 0) warmTo(r, from);
  return r;
}

/** Moves a fresh renderer to `from`: carried notes catch up, then the effects run in. */
function warmTo(r, from) {
  const start = Math.max(0, from - Math.round(WARM_S * r.rate));
  if (r.loop) {
    // Passes that ended long before `start` cannot ring into it.
    const L = r.loop.end - r.loop.start;
    const skip = Math.floor((start - r.loop.end) / L) - 2;
    if (skip > 0) {
      r.voices = [];
      r.bus.kicks = [];
      r.loopAt = r.loop.end + skip * L;
    }
    feedLoop(r, start);
  }
  const scratch = newBuffers();
  const voices = r.voices;
  let i = 0;
  for (; i < voices.length && voices[i].s < start; i += 1) {
    const v = voices[i];
    if (v.end <= start) continue;
    let t = v.s;
    while (t < start && !v.done) {
      const m = Math.min(CHUNK, start - t);
      runVoice(v, scratch, t, 0, m);
      t += m;
    }
    if (!v.done) r.active.push(v);
  }
  r.next = i;
  const bus = r.bus;
  while (bus.ki < bus.kicks.length && bus.kicks[bus.ki] <= start) {
    bus.lastKick = bus.kicks[bus.ki];
    bus.ki += 1;
  }
  if (bus.lastKick > -Infinity)
    bus.dk = Math.pow(bus.dkMul, start - bus.lastKick);
  r.pos = start;
  while (r.pos < from) trackChunk(r, Math.min(CHUNK, from - r.pos));
}

function renderSlice(r, left, right, count) {
  const n = Math.max(0, Math.min(count, r.end - r.pos));
  let done = 0;
  while (done < n) {
    const m = Math.min(CHUNK, n - done);
    trackChunk(r, m);
    for (let i = 0; i < m; i += 1) {
      left[done + i] = r.outL[i];
      right[done + i] = r.outR[i];
    }
    done += m;
  }
  return n;
}

// ------------------------------------------------------------ deck stream

/**
 * The part of the track the deck repeats once it has played past the body:
 * `{ start, end }` in samples at `rate`, both on bar lines. It is the body's
 * last bars before the closing slide (up to about 8, starting on a 4-bar
 * phrase when the body allows), never the opener's sting. A track too short
 * for that loops what it has.
 */
export function loopRegion(score, rate) {
  const tl = scoreTimeline(score, rate);
  const bar = (4 * 60 * tl.rate) / score.bpm;
  const n = score.sections.length;
  const bars = tl.beats / 4;
  const line = (b) => Math.round(b * bar);
  let lo = n > 1 ? Math.ceil(tl.startBeat[1] / 4 - 1e-9) : 1;
  let hi = n > 1 ? Math.floor(tl.startBeat[n - 1] / 4 + 1e-9) : 0;
  // No body between the opener and the closer: loop the closer's bars.
  if (hi - lo < 1) hi = Math.floor(bars + 1e-9);
  if (hi - lo < 1) lo = 0;
  if (hi - lo < 1) return { start: 0, end: tl.totalSamples };
  let start = Math.max(lo, hi - 8);
  let best = -1;
  for (let b = Math.max(lo, hi - 12); b <= hi - 4; b += 1)
    if (
      b % 4 === 0 &&
      (best < 0 || Math.abs(hi - 8 - b) < Math.abs(hi - 8 - best))
    )
      best = b;
  if (best >= 0) start = best;
  return { start: line(start), end: line(hi) };
}

/** A fresh copy of a voice that has not run yet, `shift` samples later. */
function cloneVoice(v, shift) {
  const w = {};
  for (const k in v) {
    const x = v[k];
    w[k] = x instanceof Float64Array ? x.slice() : x;
  }
  w.s += shift;
  w.g += shift;
  w.end += shift;
  return w;
}

/** Lets a held note go at `end` at the latest. */
function gateBy(v, end) {
  if (!(v.g > end) || v.g === Infinity) return;
  v.g = end;
  if (v.kind === 3) v.end = v.g + v.relEnd + v.bursts * v.gapN;
  else if (v.kind < 2) endOf(v);
}

/**
 * Sets an endless renderer up: the notes of one pass of the loop (a note
 * held into its start plays again from there), every note let go by the
 * loop's end, nothing after it, and no ring-out.
 */
function prepareLoop(r, kicks) {
  const a = r.loop.start;
  const b = r.loop.end;
  const pass = [];
  for (let i = 0; i < r.voices.length; i += 1) {
    const v = r.voices[i];
    if (v.s >= a && v.s < b) pass.push(cloneVoice(v, 0));
    else if (v.s < a && v.g > a && v.g !== Infinity && v.kind < 2) {
      const w = cloneVoice(v, 0);
      w.s = a;
      endOf(w);
      pass.push(w);
    }
  }
  pass.sort((x, y) => x.s - y.s);
  r.voices = r.voices.filter((v) => v.s < b);
  for (let i = 0; i < r.voices.length; i += 1) gateBy(r.voices[i], b);
  for (let i = 0; i < pass.length; i += 1) gateBy(pass[i], b);
  r.pass = pass;
  r.passKicks = kicks.filter((k) => k >= a && k < b);
  r.loopAt = b;
  r.bus.kicks = kicks.filter((k) => k < b);
  r.bus.ring = { start: Infinity, k: 0 };
}

/** Queues the passes that start before `upTo`, dropping notes already played. */
function feedLoop(r, upTo) {
  const L = r.loop.end - r.loop.start;
  while (r.loopAt < upTo) {
    const shift = r.loopAt - r.loop.start;
    const voices = r.voices.slice(r.next);
    for (let i = 0; i < r.pass.length; i += 1)
      voices.push(cloneVoice(r.pass[i], shift));
    r.voices = voices;
    r.next = 0;
    const bus = r.bus;
    const k = bus.kicks.slice(bus.ki);
    for (let i = 0; i < r.passKicks.length; i += 1)
      k.push(r.passKicks[i] + shift);
    bus.kicks = k;
    bus.ki = 0;
    r.loopAt += L;
  }
}

export const ACCENT_MS = 1000;

/**
 * A short accent in the score's own sound, for the deck to lay on a beat when
 * the viewer changes slide: one bell note on the key's tonic and a light hat,
 * through the mood's effects. `{ left, right }`, ACCENT_MS long, at the
 * track's level before the master gain, fading to silence at its end.
 */
export function renderAccent(score, rate, level) {
  const sr = rate || SAMPLE_RATE;
  const tl = scoreTimeline(score, sr);
  const c = buildContext(score, sr, tl);
  c.keep = () => true;
  const lv = level === undefined ? 1 : level;
  const pal = c.pal;
  const note = stepMidi(score, anchor(score, 0, 72));
  addFm(
    c,
    0,
    Math.round(0.25 * sr),
    midiHz(note),
    pal.bell,
    pal.bell.amp * 0.8 * lv,
    0.15,
  );
  addNoise(c, 0, 0, pal.hat, pal.hat.amp * 0.8 * lv, -0.15);
  const bus = createBus(score, sr, tl, {
    voices: c.voices,
    kicks: [],
    pal,
    spb: c.spb,
  });
  bus.ring = { start: Infinity, k: 0 };
  const len = Math.round((ACCENT_MS * sr) / 1000);
  const left = new Float32Array(len);
  const right = new Float32Array(len);
  const B = newBuffers();
  const outL = new Float64Array(CHUNK);
  const outR = new Float64Array(CHUNK);
  for (let t = 0; t < len; t += CHUNK) {
    const m = Math.min(CHUNK, len - t);
    clearBuffers(B, m);
    for (let i = 0; i < c.voices.length; i += 1)
      if (!c.voices[i].done) runVoice(c.voices[i], B, t, 0, m);
    busChunk(bus, B, t, m, outL, outR);
    for (let i = 0; i < m; i += 1) {
      left[t + i] = outL[i];
      right[t + i] = outR[i];
    }
  }
  // The last 30% fades out, so the accent ends in silence.
  const fade = Math.round(len * 0.3);
  for (let i = 0; i < fade; i += 1) {
    const g = 1 - (i + 1) / fade;
    left[len - fade + i] *= g;
    right[len - fade + i] *= g;
  }
  return { left, right };
}

// ------------------------------------------------------------------ master

/** The track before the master gain and limiter, in one piece. */
export function renderTrackRaw(score, rate) {
  const r = createTrackRenderer(score, rate);
  const left = new Float32Array(r.length);
  const right = new Float32Array(r.length);
  r.render(left, right, r.length);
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
  let lastGain = 0;
  let lastLufs = first;
  for (let pass = 0; pass < 12; pass += 1) {
    out.master.gainDb = gain;
    left.set(raw.left);
    right.set(raw.right);
    masterTrack(left, right, out, sr);
    const lufs = measureLufs(left, right, sr);
    result = { score: out, left, right, lufs };
    const err = target - lufs;
    if (Math.abs(err) < 0.05) break;
    // Where the limiter works hard, a dB of gain adds less than a dB of
    // loudness: step by the slope the last two passes measured.
    let slope = gain !== lastGain ? (lufs - lastLufs) / (gain - lastGain) : 1;
    slope = Math.max(0.15, Math.min(1, slope));
    lastGain = gain;
    lastLufs = lufs;
    gain = Math.round((gain + err / slope) * 100) / 100;
  }
  result.peakDb =
    20 * Math.log10(Math.max(1e-9, samplePeak(result.left, result.right)));
  return result;
}
