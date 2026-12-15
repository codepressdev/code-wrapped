/**
 * The deck's theme: the colours, type and corners of what the person built.
 *
 * - scanBrand reads a short, fixed list of files in one local clone for brand
 *   tokens (Tailwind theme colours, CSS custom properties, a web manifest's
 *   theme colour, <meta name="theme-color">, a logo's fills, font-family
 *   declarations). It is static: no network, nothing executed, every file
 *   size-capped.
 * - validateTheme keeps only 3- or 6-digit hex colours and the listed enums.
 * - resolveTheme picks the deck's theme: stories.json's `theme`, else the main
 *   track's top candidates, else the fallback theme.
 * - slidePalette turns a theme into one slide's colours, nudging text and
 *   accents until the sentence keeps 4.5:1 and the big number 3:1 against the
 *   surface and every point of its glow.
 */
import fs from "node:fs";
import path from "node:path";

// ------------------------------------------------------------------ colour

const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** "#abc" or "#aabbcc" as lowercase "#aabbcc"; anything else is null. */
export function normalizeHex(value) {
  if (typeof value !== "string" || !HEX_RE.test(value.trim())) return null;
  const h = value.trim().slice(1).toLowerCase();
  return `#${h.length === 3 ? [...h].map((c) => c + c).join("") : h}`;
}

function rgb(hex) {
  const h = normalizeHex(hex).slice(1);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

function toHex([r, g, b]) {
  return `#${[r, g, b]
    .map((v) =>
      Math.round(Math.max(0, Math.min(255, v)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** WCAG relative luminance of a hex colour. */
export function luminance(hex) {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two hex colours (1 to 21). */
export function contrastRatio(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** a mixed toward b by t (0 = a, 1 = b), in sRGB, as the page's rgba() overlay is. */
export function mix(a, b, t) {
  const x = rgb(a);
  const y = rgb(b);
  return toHex(x.map((v, i) => v + (y[i] - v) * t));
}

function toHsl(hex) {
  const [r, g, b] = rgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h =
    max === r
      ? (g - b) / d + (g < b ? 6 : 0)
      : max === g
        ? (b - r) / d + 2
        : (r - g) / d + 4;
  return [h * 60, s, l];
}

function fromHsl([h, s, l]) {
  const hue = (((h % 360) + 360) % 360) / 360;
  if (s === 0) return toHex([l * 255, l * 255, l * 255]);
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t) => {
    const u = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    if (u < 1 / 6) return p + (q - p) * 6 * u;
    if (u < 1 / 2) return q;
    if (u < 2 / 3) return p + (q - p) * (2 / 3 - u) * 6;
    return p;
  };
  return toHex([f(hue + 1 / 3) * 255, f(hue) * 255, f(hue - 1 / 3) * 255]);
}

/** The OKLCH hue of a colour, in degrees: the hue CSS blends in with `in oklch`. */
function oklchHue(hex) {
  const n = normalizeHex(hex).slice(1);
  const [r, g, b] = [0, 2, 4].map((k) => {
    const c = parseInt(n.slice(k, k + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360;
}

/** OKLCH hues from olive and lime to green, where a blend of warm and cool goes muddy. */
const GREEN_HUES = [95, 160];
const isGreen = (h) => h > GREEN_HUES[0] && h < GREEN_HUES[1];

/** Whether the shorter way round the hue wheel from `a` to `b` passes through green. */
function blendTurnsGreen(a, b) {
  const h1 = oklchHue(a);
  const h2 = oklchHue(b);
  if (isGreen(h1) || isGreen(h2)) return false;
  const d = ((h2 - h1 + 540) % 360) - 180;
  for (let k = 1; k < 36; k += 1)
    if (isGreen((((h1 + (d * k) / 36) % 360) + 360) % 360)) return true;
  return false;
}

/**
 * Where a gradient from the first accent ends: the second accent, unless the
 * blend to it would pass through green (orange to teal, say); then the third,
 * or the first again, a solid colour. A brand's own green is kept.
 */
export function gradientEnd(accents) {
  const [a1, a2, a3] = accents;
  if (!blendTurnsGreen(a1, a2)) return a2;
  if (a3 && !blendTurnsGreen(a1, a3)) return a3;
  return a1;
}

function hueDistance(a, b) {
  const d = Math.abs(toHsl(a)[0] - toHsl(b)[0]) % 360;
  return d > 180 ? 360 - d : d;
}

/**
 * Moves `hex` in lightness, toward white on a dark ground and black on a light
 * one, until it reaches `ratio` against every colour in `grounds`.
 */
export function nudgeForContrast(hex, grounds, ratio) {
  const worst = (c) => Math.min(...grounds.map((g) => contrastRatio(c, g)));
  if (worst(hex) >= ratio) return hex;
  const dark = luminance(grounds[0]) < 0.18;
  const [h, s, l0] = toHsl(hex);
  for (let k = 1; k <= 50; k += 1) {
    const l = dark ? l0 + ((1 - l0) * k) / 50 : l0 - (l0 * k) / 50;
    const c = fromHsl([h, s, l]);
    if (worst(c) >= ratio) return c;
  }
  return dark ? "#ffffff" : "#000000";
}

// ------------------------------------------------------------------- theme

export const TYPE_STYLES = ["sans", "serif", "mono", "rounded"];
export const CORNER_STYLES = ["round", "soft", "square"];

/** System font stacks only: a deck never loads a font file. */
export const FONT_STACKS = {
  sans: `ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`,
  serif: `ui-serif, "New York", "Iowan Old Style", Charter, Georgia, Cambria, "Times New Roman", serif`,
  mono: `ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace`,
  rounded: `ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Varela Round", Nunito, system-ui, sans-serif`,
};
/** Weight of the big number per type style. */
const NUMBER_WEIGHT = { sans: 900, serif: 600, mono: 800, rounded: 900 };
/** Corner radius scale per corner style (1 = the deck's round corners). */
const RADIUS_SCALE = { round: 1, soft: 0.5, square: 0.12 };

/** Used when nothing of the person's own brand was found. */
export const FALLBACK_THEME = Object.freeze({
  surface: "#17151f",
  paper: "#fbfaf8",
  accents: Object.freeze(["#00b9ff", "#fc83f5", "#f7cf1d"]),
  type: "sans",
  corners: "round",
});

const THEME_KEYS = ["surface", "paper", "accents", "type", "corners"];

/**
 * Keeps only the valid fields of one theme T: hex colours (3 or 6 digits),
 * 1–3 accents, and the listed type and corner styles. Everything else is
 * dropped and reported through warn(message).
 */
export function validateTheme(input, where = "theme", warn = () => {}) {
  if (input === undefined || input === null) return {};
  if (typeof input !== "object" || Array.isArray(input)) {
    warn(`${where} is not an object; ignored`);
    return {};
  }
  const out = {};
  for (const key of Object.keys(input))
    if (!THEME_KEYS.includes(key))
      warn(`${where}.${key} is not a theme field; ignored`);
  for (const key of ["surface", "paper"]) {
    if (input[key] === undefined) continue;
    const hex = normalizeHex(input[key]);
    if (hex) out[key] = hex;
    else warn(`${where}.${key} must be a hex colour like #1a2b3c; ignored`);
  }
  if (input.accents !== undefined) {
    const list = Array.isArray(input.accents) ? input.accents : [];
    if (!Array.isArray(input.accents))
      warn(`${where}.accents must be a list of 2–3 hex colours; ignored`);
    const good = [];
    for (const [i, c] of list.entries()) {
      const hex = normalizeHex(c);
      if (!hex) warn(`${where}.accents[${i}] must be a hex colour; ignored`);
      else if (good.length >= 3)
        warn(`${where}.accents[${i}]: at most 3 accents; ignored`);
      else good.push(hex);
    }
    if (good.length) out.accents = good;
  }
  if (input.type !== undefined) {
    if (TYPE_STYLES.includes(input.type)) out.type = input.type;
    else
      warn(`${where}.type must be one of ${TYPE_STYLES.join(", ")}; ignored`);
  }
  if (input.corners !== undefined) {
    if (CORNER_STYLES.includes(input.corners)) out.corners = input.corners;
    else
      warn(
        `${where}.corners must be one of ${CORNER_STYLES.join(", ")}; ignored`,
      );
  }
  return out;
}

const chroma = (hex) => {
  const [, s, l] = toHsl(hex);
  return s * (1 - Math.abs(2 * l - 1));
};

/**
 * A theme from one track's brand candidates (as scanBrand returns them), or
 * null when they hold no usable colour. Surfaces are the darkest and lightest
 * near-neutral colours; accents the first saturated ones of distinct hues.
 */
export function themeFromCandidates(cands) {
  const colors = (cands?.colors ?? [])
    .map((c) => normalizeHex(c.hex))
    .filter(Boolean);
  if (!colors.length) return null;
  const accents = [];
  for (const c of colors) {
    if (chroma(c) < 0.18) continue;
    if (
      accents.some(
        (a) =>
          hueDistance(a, c) < 22 &&
          Math.abs(luminance(a) - luminance(c)) < 0.15,
      )
    )
      continue;
    accents.push(c);
    if (accents.length === 3) break;
  }
  const darks = colors.filter((c) => luminance(c) < 0.06 && chroma(c) < 0.5);
  const lights = colors.filter((c) => luminance(c) > 0.82);
  const theme = {};
  if (accents.length) theme.accents = accents;
  if (darks.length) theme.surface = darks[0];
  if (lights.length) theme.paper = lights[0];
  if (!theme.accents && !theme.surface && !theme.paper) return null;
  if (TYPE_STYLES.includes(cands.type)) theme.type = cands.type;
  return theme;
}

/**
 * Fills a partial theme from `base`, then makes it whole: a dark and a light
 * surface that differ enough, and three accents (derived from the first when
 * the brand has fewer).
 */
export function completeTheme(partial, base = FALLBACK_THEME) {
  const t = { ...base, ...partial };
  const accents = [...(partial.accents ?? base.accents)];
  const a1 = accents[0];
  const [h, s] = toHsl(a1);
  while (accents.length < 3) {
    const shift = accents.length === 1 ? 38 : -38;
    accents.push(fromHsl([h + shift, Math.max(0.45, s), toHsl(a1)[2]]));
  }
  let dark = luminance(t.surface) <= luminance(t.paper) ? t.surface : t.paper;
  let light = dark === t.surface ? t.paper : t.surface;
  // A light-only or dark-only palette: make the missing side from the accent.
  if (contrastRatio(dark, light) < 7) {
    if (luminance(dark) > 0.18) dark = fromHsl([h, Math.min(0.35, s), 0.09]);
    else light = fromHsl([h, Math.min(0.45, s), 0.97]);
  }
  return {
    surface: dark,
    paper: light,
    accents,
    type: t.type,
    corners: t.corners,
    font: FONT_STACKS[t.type],
    numberWeight: NUMBER_WEIGHT[t.type],
    radius: RADIUS_SCALE[t.corners],
  };
}

/**
 * The deck's themes: { default, tracks: { <track id>: theme }, source }.
 * `storiesTheme` is stories.json's `theme` ({ default, tracks }), `candidates`
 * the edition's brand-candidates.json, `trackIds` the deck's named tracks.
 */
export function resolveTheme({
  storiesTheme,
  candidates,
  trackIds = [],
  warn = () => {},
}) {
  let base = FALLBACK_THEME;
  let source = "fallback";
  const main = candidates?.main ? candidates.tracks?.[candidates.main] : null;
  const scanned = main ? themeFromCandidates(main) : null;
  if (scanned) {
    base = { ...FALLBACK_THEME, ...scanned };
    source = "scan";
  }
  let chosen = {};
  const tracks = {};
  if (storiesTheme !== undefined && storiesTheme !== null) {
    if (typeof storiesTheme !== "object" || Array.isArray(storiesTheme)) {
      warn("stories.json theme must be an object; ignored");
    } else {
      for (const key of Object.keys(storiesTheme))
        if (key !== "default" && key !== "tracks")
          warn(`stories.json theme.${key} is not a theme field; ignored`);
      chosen = validateTheme(storiesTheme.default, "theme.default", warn);
      if (Object.keys(chosen).length) source = "stories";
      const given = storiesTheme.tracks;
      if (
        given !== undefined &&
        (typeof given !== "object" || Array.isArray(given) || given === null)
      )
        warn("stories.json theme.tracks must be an object; ignored");
      else
        for (const [id, value] of Object.entries(given ?? {})) {
          if (!trackIds.includes(id)) {
            warn(
              `theme.tracks.${id} is not a named track of this deck; ignored`,
            );
            continue;
          }
          const t = validateTheme(value, `theme.tracks.${id}`, warn);
          if (Object.keys(t).length) tracks[id] = t;
        }
    }
  }
  const whole = { ...base, ...chosen };
  const def = completeTheme(whole, FALLBACK_THEME);
  return {
    source,
    default: def,
    tracks: Object.fromEntries(
      Object.entries(tracks).map(([id, t]) => [
        id,
        completeTheme({ ...whole, ...t }, FALLBACK_THEME),
      ]),
    ),
  };
}

/** How strong each accent's glow is at its centre, per surface. */
export const GLOW_ALPHA = { dark: 0.34, light: 0.26 };
const WHITE = "#ffffff";

/**
 * A solid accent that carries text (a "Merged" pill, a check badge): white or
 * near-black text, whichever reads better, and the fill moved in lightness
 * until that text reaches 4.5:1. A mid-tone brand colour reaches neither as is.
 */
export function accentFill(accent) {
  const hex = normalizeHex(accent);
  const on =
    contrastRatio(hex, "#ffffff") >= contrastRatio(hex, "#111111")
      ? "#ffffff"
      : "#111111";
  return { fill: nudgeForContrast(hex, [on], 4.5), on };
}

/**
 * One slide's colours for a complete theme on its dark or light surface:
 * text at 4.5:1 and accents at 3:1 against the surface, both glow centres and
 * the panel behind a visual; the caption colour at 4.5:1 too.
 */
export function slidePalette(theme, mode = "dark") {
  const dark = mode === "dark";
  const bg = dark ? theme.surface : theme.paper;
  const glow = [theme.accents[0], theme.accents[1]].map((a) =>
    mix(bg, a, GLOW_ALPHA[dark ? "dark" : "light"]),
  );
  const panel = dark ? mix(bg, WHITE, 0.06) : mix(bg, WHITE, 0.72);
  const grounds = [bg, ...glow, panel];
  const text = nudgeForContrast(
    dark ? theme.paper : theme.surface,
    grounds,
    4.5,
  );
  const accents = theme.accents.map((a) => nudgeForContrast(a, grounds, 3));
  const caption = nudgeForContrast(theme.accents[0], grounds, 4.5);
  const { fill, on: onAccent } = accentFill(accents[0]);
  return {
    mode,
    bg,
    text,
    muted: nudgeForContrast(mix(text, bg, 0.38), grounds, 4.5),
    caption,
    accents,
    onAccent,
    fill,
    panel,
    line: mix(bg, text, dark ? 0.16 : 0.14),
    glow,
    glowAlpha: GLOW_ALPHA[dark ? "dark" : "light"],
    rawAccents: theme.accents,
  };
}

// -------------------------------------------------------------- brand scan

/** Each file read is at most this many bytes; bigger files are skipped. */
export const BRAND_FILE_CAP = 256 * 1024;
/** At most this many files are read in one clone. */
export const BRAND_FILE_LIMIT = 24;
/** A logo kept for the deck is at most this many bytes. */
export const LOGO_CAP = 12 * 1024;

const TAILWIND = [
  "tailwind.config.ts",
  "tailwind.config.js",
  "tailwind.config.mjs",
  "tailwind.config.cjs",
];
const MANIFESTS = [
  "public/manifest.json",
  "public/site.webmanifest",
  "public/manifest.webmanifest",
  "static/manifest.json",
  "static/site.webmanifest",
  "app/manifest.json",
  "manifest.json",
  "site.webmanifest",
];
const PAGES = [
  "index.html",
  "public/index.html",
  "src/index.html",
  "src/app.html",
];
const LOGOS = [
  "public/logo.svg",
  "public/icon.svg",
  "public/favicon.svg",
  "static/logo.svg",
  "static/favicon.svg",
  "src/assets/logo.svg",
  "src/logo.svg",
  "assets/logo.svg",
  "app/icon.svg",
  "logo.svg",
];
/** Folders whose own *.css files are read (not their subfolders). */
const CSS_DIRS = [
  "src/styles",
  "src/app",
  "src",
  "app",
  "styles",
  "assets/css",
  "docs",
  ".",
];
/** In a monorepo, these hold the apps; the first app with any token wins. */
const APP_PARENTS = ["apps", "packages", "sites"];

/**
 * Reads one file of a clone, or null. A symlink is never followed, and nor is
 * a file whose real path leaves the clone (through a linked folder), so a
 * clone cannot hand the deck a colour, a type or a logo from elsewhere.
 */
function readCapped(file, read, rootReal) {
  try {
    const st = fs.lstatSync(file);
    if (st.isSymbolicLink() || !st.isFile() || st.size > BRAND_FILE_CAP)
      return null;
    const real = fs.realpathSync(file);
    if (rootReal && !real.startsWith(rootReal + path.sep)) return null;
    return read(file);
  } catch {
    return null;
  }
}

const SERIF_FONTS =
  /\b(serif|georgia|times|garamond|merriweather|playfair|lora|fraunces|newsreader|charter|cambria|baskerville|caslon|crimson|libre baskerville|source serif|dm serif|ibm plex serif|noto serif|spectral|alegreya|instrument serif)\b/;
const ROUNDED_FONTS =
  /\b(nunito|quicksand|varela round|comfortaa|fredoka|rounded|baloo|m plus rounded|sf pro rounded|poppins)\b/;
const MONO_FONTS =
  /\b(mono|monospace|courier|consolas|menlo|fira code|jetbrains|source code|ibm plex mono|space mono|iosevka|hack|inconsolata|geist mono)\b/;

/** A type style for one font-family value: the first family named decides. */
export function typeStyleOf(fontFamily) {
  const first = String(fontFamily)
    .toLowerCase()
    .split(",")
    .map((f) => f.replace(/["'[\]]/g, "").trim())
    .find((f) => f && !/^var\(|^theme\(/.test(f));
  if (!first) return null;
  if (MONO_FONTS.test(first)) return "mono";
  if (/sans/.test(first)) return ROUNDED_FONTS.test(first) ? "rounded" : "sans";
  if (SERIF_FONTS.test(first)) return "serif";
  if (ROUNDED_FONTS.test(first)) return "rounded";
  return "sans";
}

const PRIORITY_NAME = /primary|brand|accent|theme|main|key|highlight/;

/**
 * The brand tokens of one folder (a clone, or one app of a monorepo):
 * { colors: [{ hex, source, file, name? }], type, logo, files }. Reads only
 * the fixed file list above, each at most BRAND_FILE_CAP bytes.
 */
function scanRoot(dir, read, budget, rootReal) {
  const colors = [];
  const types = [];
  const files = [];
  let logo = null;
  const take = (rel) => {
    if (budget.left <= 0) return null;
    const file = path.join(dir, rel);
    if (!fs.existsSync(file)) return null;
    budget.left -= 1;
    const text = readCapped(file, read, rootReal);
    if (text !== null) files.push(rel);
    return text;
  };
  const add = (hex, source, file, name = null, weight = 1) => {
    const h = normalizeHex(hex);
    if (h) colors.push({ hex: h, source, file, name, weight });
  };
  const fonts = (text) => {
    for (const m of text.matchAll(/font-family\s*:\s*([^;}\n]+)/gi))
      types.push(typeStyleOf(m[1]));
    for (const m of text.matchAll(/--font[\w-]*\s*:\s*([^;}\n]+)/gi))
      types.push(typeStyleOf(m[1]));
  };

  for (const rel of TAILWIND) {
    const text = take(rel);
    if (text === null) continue;
    for (const m of text.matchAll(
      /['"]?([\w-]+)['"]?\s*:\s*['"](#[0-9a-f]{3,6})['"]/gi,
    ))
      add(
        m[2],
        "tailwind",
        rel,
        m[1],
        PRIORITY_NAME.test(m[1].toLowerCase()) ? 3 : 1,
      );
    for (const m of text.matchAll(/fontFamily\s*:\s*\{([\s\S]*?)\}/g))
      for (const f of m[1].matchAll(/\[\s*['"]([^'"]+)['"]/g))
        types.push(typeStyleOf(f[1]));
    break;
  }
  const cssFiles = [];
  for (const sub of CSS_DIRS) {
    const folder = path.join(dir, sub);
    let names = [];
    try {
      names = fs
        .readdirSync(folder, { withFileTypes: true })
        .filter((e) => e.isFile() && /\.css$/i.test(e.name))
        .map((e) => e.name)
        .sort();
    } catch {
      continue;
    }
    for (const n of names) cssFiles.push(sub === "." ? n : `${sub}/${n}`);
  }
  for (const rel of cssFiles.slice(0, 8)) {
    const text = take(rel);
    if (text === null) continue;
    // Custom properties anywhere, @theme blocks included.
    for (const m of text.matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-f]{3,6})\b/gi))
      add(
        m[2],
        "css",
        rel,
        m[1],
        PRIORITY_NAME.test(m[1].toLowerCase()) ? 3 : 1,
      );
    fonts(text);
  }
  for (const rel of MANIFESTS) {
    const text = take(rel);
    if (text === null) continue;
    try {
      const json = JSON.parse(text);
      if (json && typeof json === "object") {
        add(json.theme_color, "manifest", rel, "theme_color", 4);
        add(json.background_color, "manifest", rel, "background_color", 2);
      }
    } catch {
      /* not JSON: skipped */
    }
    break;
  }
  for (const rel of PAGES) {
    const text = take(rel);
    if (text === null) continue;
    for (const m of text.matchAll(/<meta\b[^>]*>/gi)) {
      if (!/name\s*=\s*["']theme-color["']/i.test(m[0])) continue;
      const c = /content\s*=\s*["']([^"']+)["']/i.exec(m[0]);
      if (c) add(c[1], "meta", rel, "theme-color", 4);
    }
    break;
  }
  for (const rel of LOGOS) {
    const text = take(rel);
    if (text === null) continue;
    for (const m of text.matchAll(
      /(?:fill|stroke|stop-color)\s*[=:]\s*["']?(#[0-9a-f]{3,6})\b/gi,
    ))
      add(m[1], "logo", rel, null, 2);
    if (Buffer.byteLength(text) <= LOGO_CAP) logo = { file: rel, svg: text };
    break;
  }
  const votes = types.filter(Boolean);
  const type = votes.length
    ? TYPE_STYLES.map((t) => [t, votes.filter((v) => v === t).length]).sort(
        (a, b) => b[1] - a[1] || votes.indexOf(a[0]) - votes.indexOf(b[0]),
      )[0][0]
    : null;
  return { colors, type, logo, files };
}

/** Ranks found colours: weight summed per hex, the first sighting breaking ties. */
function rankColors(found) {
  const byHex = new Map();
  found.forEach((c, i) => {
    const cur = byHex.get(c.hex);
    if (cur) {
      cur.score += c.weight;
      if (!cur.sources.includes(c.source)) cur.sources.push(c.source);
    } else
      byHex.set(c.hex, {
        hex: c.hex,
        score: c.weight,
        first: i,
        source: c.source,
        sources: [c.source],
        file: c.file,
        name: c.name,
      });
  });
  return [...byHex.values()]
    .sort((a, b) => b.score - a.score || a.first - b.first)
    .slice(0, 16)
    .map(({ first: _first, ...rest }) => rest);
}

/**
 * Brand candidates of one local clone: { colors, type, logo, root, files }.
 * Looks at the clone's root, then (for a monorepo) its apps in name order,
 * and keeps the first folder with any colour. `deps.readFile` stands in for
 * fs.readFileSync(file, "utf8").
 */
export function scanBrand(dir, deps = {}) {
  const read = deps.readFile ?? ((f) => fs.readFileSync(f, "utf8"));
  const budget = { left: BRAND_FILE_LIMIT };
  let rootReal;
  try {
    rootReal = fs.realpathSync(dir);
  } catch {
    return { root: null, colors: [], type: null, logo: null };
  }
  const roots = ["."];
  for (const parent of APP_PARENTS) {
    try {
      const kids = fs
        .readdirSync(path.join(dir, parent), { withFileTypes: true })
        .filter((e) => e.isDirectory() && !e.name.startsWith("."))
        .map((e) => `${parent}/${e.name}`)
        .sort();
      roots.push(...kids.slice(0, 6));
    } catch {
      /* no such folder */
    }
  }
  for (const rel of roots) {
    const found = scanRoot(path.join(dir, rel), read, budget, rootReal);
    if (found.colors.length)
      return {
        root: rel,
        colors: rankColors(found.colors).map((c) => ({
          ...c,
          file: rel === "." ? c.file : `${rel}/${c.file}`,
        })),
        type: found.type,
        logo: found.logo
          ? {
              file: rel === "." ? found.logo.file : `${rel}/${found.logo.file}`,
              svg: found.logo.svg,
            }
          : null,
      };
    if (budget.left <= 0) break;
  }
  return { root: null, colors: [], type: null, logo: null };
}

/**
 * Scans every local repo that is not metrics-only. A metrics-only repo is
 * never opened. Returns { <repo id>: candidates } for repos with any colour.
 */
export function collectBrandCandidates(repos, deps = {}) {
  const out = {};
  for (const r of repos) {
    if (r.privacy === "metrics-only" || !r.path) continue;
    const c = scanBrand(r.path, deps);
    if (c.colors.length) out[r.id] = c;
  }
  return out;
}
