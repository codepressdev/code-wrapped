/**
 * caption.txt: a post caption, alt text and hashtags, made only from words
 * already on the deck's slides. Nothing is read from attributes, data or
 * the stats file, so the caption can say nothing the deck does not show.
 */

import { isPersonaSlide } from "./schedule.mjs";

/** X's limit for a standard post, the shortest of the big networks. */
export const CAPTION_MAX = 280;
export const ALT_TEXT_MAX = 1000;
/** Where the deck points viewers to make their own: the skill's public home. */
export const CREDIT_ADDRESS = "github.com/codepressdev/code-wrapped";
/** The caption's line for a deck that carries the credit. */
export const CREDIT_LINE = `Make yours: ${CREDIT_ADDRESS}`;
/** A rendered slide carries the credit when it has the deck's credit line. */
const CREDIT_SRC = String.raw`<p\b[^>]*\bclass="credit\b[^"]*"[^>]*>[\s\S]*?<\/p>`;

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decode(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#")
      return String.fromCodePoint(
        e[1] === "x" || e[1] === "X"
          ? parseInt(e.slice(2), 16)
          : Number(e.slice(1)),
      );
    return NAMED[e.toLowerCase()] ?? m;
  });
}

const INLINE = "span|b|i|em|strong|small|mark|sub|sup|code|kbd|a|tspan";

/** The inner HTML of the slide's text block (`<div class="txt">`), matched to its closing tag. */
function textBlock(slideHtml) {
  const html = String(slideHtml ?? "");
  const open = /<div\b[^>]*\bclass="txt\b[^"]*"[^>]*>/.exec(html);
  if (!open) return null;
  const re = /<(\/?)div\b[^>]*>/g;
  re.lastIndex = open.index + open[0].length;
  let depth = 1;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(open.index + open[0].length, m.index);
  }
  return html.slice(open.index + open[0].length);
}

function toLines(html, inlineSep) {
  const text = String(html ?? "")
    .replace(/<(svg|canvas|video|script|style)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(new RegExp(`<\\/?(?:${INLINE})\\b[^>]*>`, "gi"), inlineSep)
    .replace(/<[^>]+>/g, "\n");
  return decode(text)
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

/**
 * The words a slide says, one line per block: its text block (lead, big
 * number, sentence), or for a slide without one (the opener) all its text
 * but its caption line and its drawn art; the receipt, whose text block is
 * empty, reads as its heading and rows.
 * Chart labels and chips inside visuals are left out. Inline tags join
 * without a space, as the eye reads them.
 */
export function slideText(slideHtml) {
  const block = textBlock(slideHtml);
  const lines = toLines(
    block ?? withoutCredit(withoutCaptionLine(withoutArt(slideHtml))),
    "",
  );
  return lines.length ? lines : receiptText(slideHtml);
}

/**
 * The opener's drawn art is decoration (aria-hidden): the words are its title
 * card. The art sits before the slide's body, so it ends where the body begins.
 */
const withoutArt = (html) =>
  html.replace(
    /<div\b[^>]*\bdata-art="opener"[^>]*>[\s\S]*?(?=<div class="body">)/,
    "",
  );

const words = (h) => toLines(h, "").join(" ").replace(/^✓\s*/, "");

/**
 * The receipt's Builder Archetype banner as one line ("Builder Archetype: The
 * Second Shift (Top <1%)"), or null on a receipt without a persona.
 */
function bannerText(html) {
  const banner =
    /<div class="ci-persona"><div class="cp-t">([\s\S]*?)<\/div>(?:<span class="cp-b"[^>]*>([\s\S]*?)<\/span>)?<\/div>/.exec(
      String(html ?? ""),
    );
  if (!banner) return null;
  const head = /<small>([\s\S]*?)<\/small>/.exec(banner[1]);
  const label = words(banner[1].replace(/<small>[\s\S]*?<\/small>/, ""));
  if (!label) return null;
  const badge = banner[2] ? words(banner[2]) : "";
  const title = head ? words(head[1]) : "";
  return `${title ? `${title}: ` : ""}${label}${badge ? ` (${badge})` : ""}`;
}

/**
 * The receipt has no text block: its words are its Builder Archetype banner,
 * when it has one, then its heading and its rows, each a label and a value
 * ("merged PRs 12").
 */
function receiptText(html) {
  const head = /<div class="ci-h">([\s\S]*?)<\/div>/.exec(html);
  if (!head) return [];
  const rows = [
    ...html.matchAll(
      /<div class="cr\b[^"]*"[^>]*><span>([\s\S]*?)<\/span><span>([\s\S]*?)<\/span><\/div>/g,
    ),
  ].map((m) => `${words(m[1])} ${words(m[2])}`);
  const title = words(head[1]);
  const banner = bannerText(html);
  return [
    ...(banner ? [`${banner}.`] : []),
    rows.length ? `${title}: ${rows.join(", ")}` : title,
  ];
}

/** A slide's monospace caption line (`$ wrapped --year 2026`) is decoration, not words for a post. */
const withoutCaptionLine = (html) =>
  html.replace(/<p\b[^>]*\bclass="cap\b[^"]*"[^>]*>[\s\S]*?<\/p>/g, "");

/** The credit line points to the skill; the caption says it once, on its own line. */
const withoutCredit = (html) => html.replace(new RegExp(CREDIT_SRC, "g"), "");

/**
 * The same words with every tag removed and nothing between them, for the
 * leak scan. A slide whose text block is empty (the receipt) reads as all its
 * words, the Builder Archetype banner included.
 */
export function slideTextJoined(slideHtml) {
  const html = String(slideHtml ?? "");
  const block = textBlock(html);
  const lines = toLines(block ?? html, "");
  if (block !== null && !lines.length)
    lines.push(...toLines(withoutCredit(withoutCaptionLine(html)), ""));
  return lines.join("");
}

/**
 * The persona reveal as one sentence: the persona slide's lead and title
 * ("Based on your shipping rhythm, you are The Second Shift."), and its line
 * apart; else an older deck's `$ whoami` slide; else the receipt's banner.
 */
function personaReveal(slides) {
  const slide = slides.find(isPersonaSlide);
  if (slide) {
    const block = textBlock(slide.html) ?? "";
    const title =
      /<p\b[^>]*\bclass="persona-title\b[^"]*"[^>]*>([\s\S]*?)<\/p>/.exec(
        block,
      );
    if (!title) return { reveal: sentence(slideText(slide.html)), line: "" };
    const before = toLines(block.slice(0, title.index), "");
    const after = toLines(block.slice(title.index + title[0].length), "");
    const name = toLines(title[1], "")
      .join(" ")
      .replace(/[.!?…]+$/, "");
    return {
      reveal: sentence([...before, name]),
      line: sentence(after),
    };
  }
  const receipt = [...slides].reverse().find((s) => s.kind === "receipt");
  const banner = receipt ? bannerText(receipt.html) : null;
  return {
    reveal: banner ? sentence([banner.replace(/ \(.*\)$/, "")]) : "",
    line: "",
  };
}

/** The slides the caption's Act I hook may come from, in the order it prefers them. */
const HOOK_KINDS = ["benchmark", "ytd", "contributions"];

/**
 * "An" before a count spoken with a vowel sound (8, 11, 18, 80–89, 800–899,
 * 11,000…), else "A": the count's leading group of three digits decides.
 */
export function countArticle(n) {
  let lead = Math.floor(Math.abs(Number(n) || 0));
  while (lead >= 1000) lead = Math.floor(lead / 1000);
  return lead === 11 || lead === 18 || String(lead)[0] === "8" ? "An" : "A";
}

function clipWords(text, max) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:]+$/, "")}…`;
}

const sentence = (lines) => {
  const s = lines.join(" ").replace(/\s+/g, " ").trim();
  return s && !/[.!?…]$/.test(s) ? `${s}.` : s;
};

/**
 * Builds caption.txt from the slides readSlides() found.
 * Returns { text, caption, altText, hashtags, scanText }.
 *
 * The caption is the slides' words in trailer order: the opener, the Builder
 * Archetype reveal, the Act I hook (a hook slide marked for the trailer, else
 * benchmark, else ytd, else contributions), the persona's line, then what
 * shipped and the top build. Then, when the deck carries the credit, the line
 * with its address, then the hashtags, in at most CAPTION_MAX characters.
 * Hashtags go from the end until the first sentence fits; a sentence that
 * still does not fit is left out and the next one tried. When none fits,
 * hashtags go before any words are clipped.
 */
export function buildCaption(slides, { year = null } = {}) {
  const lines = slides.map((s) => ({ kind: s.kind, lines: slideText(s.html) }));
  const first = (kind) => lines.find((l) => l.kind === kind)?.lines ?? [];
  const opener = sentence(first("opener"));
  const yearTag = /^\d{4}$/.test(String(year ?? "")) ? `#Wrapped${year}` : null;
  const hashtags = [
    "#CodeWrapped",
    "#YearInCode",
    yearTag,
    "#BuildInPublic",
  ].filter(Boolean);
  const tagLine = hashtags.join(" ");
  const credit = slides.some((s) =>
    new RegExp(CREDIT_SRC).test(String(s.html ?? "")),
  );
  const creditLine = credit ? CREDIT_LINE : "";

  const persona = personaReveal(slides);
  const personaSlide = slides.find(isPersonaSlide);
  // The Act I hook: the first slide of a hook kind marked for the trailer,
  // else benchmark, else ytd, else contributions.
  const marked = lines.find(
    (l, i) => slides[i].trailer && HOOK_KINDS.includes(l.kind),
  );
  const hook = sentence(
    marked?.lines ?? HOOK_KINDS.map(first).find((l) => l.length) ?? [],
  );
  const parts = [
    opener,
    persona.reveal,
    hook,
    persona.line,
    sentence(first("shipped")),
    sentence(first("build")),
  ].filter(Boolean);
  const roomFor = (list) => {
    const tail = [creditLine, list.join(" ")].filter(Boolean).join("\n\n");
    return CAPTION_MAX - (tail ? tail.length + 2 : 0);
  };
  // Whole sentences in order: one that does not fit is skipped, and a
  // shorter one after it may still fit.
  const fill = (room) => {
    let out = "";
    for (const p of parts) {
      const next = out ? `${out} ${p}` : p;
      if (next.length <= room) out = next;
    }
    return out;
  };
  let tags = hashtags.slice();
  // The lead is worth more than hashtags: they go from the end until it
  // fits. A lead too long even without them is skipped like any sentence.
  if (parts.length && parts[0].length <= roomFor([]))
    while (parts[0].length > roomFor(tags)) tags = tags.slice(0, -1);
  let body = fill(roomFor(tags));
  while (!body && parts.length && tags.length) {
    tags = tags.slice(0, -1);
    body = fill(roomFor(tags));
  }
  if (!body && parts.length) body = clipWords(parts[0], roomFor(tags));
  const caption = [body, creditLine, tags.join(" ")]
    .filter(Boolean)
    .join("\n\n");

  const slideSummaries = lines
    .map((l, i) => {
      // The persona reads as its reveal, then its line, each a sentence.
      const words =
        slides[i] === personaSlide && persona.reveal
          ? [persona.reveal, persona.line].filter(Boolean).join(" ")
          : sentence(l.lines);
      const shows = /<img\b/i.test(slides[i].html)
        ? " (a screenshot)"
        : /<video\b/i.test(slides[i].html)
          ? " (a short clip)"
          : "";
      return words ? `${words.replace(/\.$/, "")}${shows}.` : "";
    })
    .filter(Boolean)
    .map((s, i) => `${i + 1}. ${s}`);
  const altText = clipWords(
    `${countArticle(slides.length)} ${slides.length}-slide story video. ${slideSummaries.join(" ")}`,
    ALT_TEXT_MAX,
  );

  const text = [
    "Caption",
    caption,
    "",
    "Alt text (for the video)",
    altText,
    "",
    "Hashtags",
    tagLine,
    "",
  ].join("\n");
  // What the leak scan reads: the file, plus the source words with tags removed.
  const scanText = [text, ...slides.map((s) => slideTextJoined(s.html))].join(
    "\n",
  );
  return { text, caption, altText, hashtags, scanText };
}
