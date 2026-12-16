/**
 * What `publish` uploads: the hosted copy of the deck (link-preview tags and
 * the list of cuts the Download video button offers) and the two archives
 * the guest-sites API takes.
 *
 * - source: `guest-source.json` (version 1, `static_html_v1`), `index.html`
 *   and `favicon.svg`; the editable part of the site, never a video;
 * - output: `website-manifest.json` (version 1: origin, root route, each
 *   file's size, SHA-256 and MIME type) and every file served.
 */

import crypto from "node:crypto";

import { storedZip } from "./zip.mjs";

/** The cuts a hosted deck may offer, in the Download sheet's order. */
export const HOSTED_VIDEO_FILES = Object.freeze([
  "wrapped-9x16.mp4",
  "wrapped-9x16-short.mp4",
  "wrapped-4x5.mp4",
]);
export const HOSTED_COVER_FILE = "cover.png";
export const SOURCE_FILES = Object.freeze(["index.html", "favicon.svg"]);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".mp4": "video/mp4",
};

function sha256(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function mimeOf(name) {
  const type = MIME[name.slice(name.lastIndexOf("."))];
  if (!type) throw new Error(`no hosted type for ${name}`);
  return type;
}

function escapeAttr(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function decodeText(value) {
  return String(value).replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
    (whole, name) => {
      if (name[0] === "#")
        return String.fromCodePoint(
          name[1] === "x" || name[1] === "X"
            ? parseInt(name.slice(2), 16)
            : Number(name.slice(1)),
        );
      return NAMED[name.toLowerCase()] ?? whole;
    },
  );
}

/** A guest origin is a bare http(s) origin: scheme, host, optional port. */
export function checkOrigin(origin) {
  const value = String(origin ?? "");
  if (!/^https?:\/\/[a-z0-9.-]+(?::\d{1,5})?$/i.test(value))
    throw new Error("the server gave a site address this command cannot use");
  return value;
}

/**
 * The hosted copy of a rendered deck. Adds Open Graph and Twitter card tags
 * built from the deck's own <title> and description, `og:image` pointing at
 * the uploaded cover when there is one, and `data-videos` on <html> naming
 * the uploaded cuts, which turns on the Download video button.
 *
 * @param {string} html the audited deck
 * @param {{origin: string, videos?: string[], cover?: boolean}} options
 */
export function hostedDeckHtml(html, { origin, videos = [], cover = false }) {
  const text = String(html);
  if (!/<\/head>/i.test(text) || !/<html\b[^>]*>/i.test(text))
    throw new Error(
      "the deck has no <html> or </head> to add link-preview tags to",
    );
  const unknown = videos.filter((v) => !HOSTED_VIDEO_FILES.includes(v));
  if (unknown.length)
    throw new Error(`not a hosted cut: ${unknown.join(", ")}`);
  const title = decodeText(
    /<title>([\s\S]*?)<\/title>/i.exec(text)?.[1] ?? "",
  ).trim();
  const description = decodeText(
    /<meta\s+name="description"\s+content="([^"]*)"/i.exec(text)?.[1] ?? "",
  ).trim();
  const tags = [
    `<meta property="og:type" content="website" />`,
    title && `<meta property="og:title" content="${escapeAttr(title)}" />`,
    description &&
      `<meta property="og:description" content="${escapeAttr(description)}" />`,
    cover &&
      `<meta property="og:image" content="${escapeAttr(`${checkOrigin(origin)}/${HOSTED_COVER_FILE}`)}" />`,
    cover && `<meta property="og:image:width" content="1080" />`,
    cover && `<meta property="og:image:height" content="1920" />`,
    `<meta name="twitter:card" content="${cover ? "summary_large_image" : "summary"}" />`,
    title && `<meta name="twitter:title" content="${escapeAttr(title)}" />`,
  ].filter(Boolean);
  const ordered = HOSTED_VIDEO_FILES.filter((v) => videos.includes(v));
  let out = text.replace(/<html\b([^>]*)>/i, (whole, attrs) => {
    const kept = attrs.replace(
      /\s+data-videos\s*=\s*("[^"]*"|'[^']*'|[^\s>]*)/gi,
      "",
    );
    return ordered.length
      ? `<html${kept} data-videos="${ordered.join(" ")}">`
      : `<html${kept}>`;
  });
  out = out.replace(/<\/head>/i, `  ${tags.join("\n    ")}\n  </head>`);
  return out;
}

/**
 * Both archives for one release.
 * @param {{origin: string, files: Record<string, Buffer>}} options every
 *   file served, by its name; `index.html` and `favicon.svg` also form the
 *   source
 */
export function siteArchives({ origin, files }) {
  checkOrigin(origin);
  const names = Object.keys(files).sort();
  if (!files["index.html"]) throw new Error("the site needs index.html");
  const sourceNames = SOURCE_FILES.filter((n) => files[n]);
  const sourceManifest = Buffer.from(
    `${JSON.stringify(
      {
        version: 1,
        adapter: "static_html_v1",
        files: Object.fromEntries(
          sourceNames.map((n) => [
            n,
            { size: files[n].length, sha256: sha256(files[n]) },
          ]),
        ),
      },
      null,
      2,
    )}\n`,
  );
  const sourceEntries = [
    { name: "guest-source.json", data: sourceManifest },
    ...sourceNames.map((n) => ({ name: n, data: files[n] })),
  ];
  const websiteManifest = Buffer.from(
    `${JSON.stringify(
      {
        version: 1,
        origin,
        routes: [{ path: "/", file: "index.html", status: 200 }],
        not_found: "index.html",
        files: Object.fromEntries(
          names.map((n) => [
            n,
            {
              size: files[n].length,
              sha256: sha256(files[n]),
              content_type: mimeOf(n),
            },
          ]),
        ),
      },
      null,
      2,
    )}\n`,
  );
  const outputEntries = [
    { name: "website-manifest.json", data: websiteManifest },
    ...names.map((n) => ({ name: n, data: files[n] })),
  ];
  const expanded = (entries) =>
    entries.reduce((sum, e) => sum + e.data.length, 0);
  const source = storedZip(sourceEntries);
  const output = storedZip(outputEntries);
  return {
    source,
    output,
    sourceBytes: expanded(sourceEntries),
    outputBytes: expanded(outputEntries),
    sourceSha256: sha256(source),
    outputSha256: sha256(output),
    sourceNames: sourceEntries.map((e) => e.name).sort(),
    outputNames: outputEntries.map((e) => e.name).sort(),
  };
}
