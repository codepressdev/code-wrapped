#!/usr/bin/env node
/**
 * Code Wrapped: a year of what you built and shipped, told as a 9:16 story.
 *
 * Node 24 ESM, zero dependencies, macOS / Linux / Windows. Every subcommand
 * is also an exported function, so the steps compose and test directly.
 *
 *   discover  find local git repos and GitHub repos you worked in this year
 *   collect   gather commits, merged PRs, releases and candidate builds into
 *             <run>/raw_context.json (local only, never embedded in a deck)
 *   sanitize  split into editions and apply each repo's privacy mode:
 *             deck-stats.json + redaction_manifest.json per edition
 *   media     pull screenshots and clips from merged PR descriptions,
 *             frost private ones, write media-manifest.json per edition
 *   render    template + stories.json + deck-stats.json -> dist/index.html
 *   audit     number parity, media gate and confidentiality leak scan
 *   video     re-audit a deck and record it as MP4s, a cover and a caption
 *             to post (helpers in scripts/video/)
 *
 * git, gh, ffmpeg and the browser always run with argument arrays, never a shell.
 */

import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { buildCaption } from "./video/caption.mjs";
import { findChrome, openDeck, toolGuidance } from "./video/chrome.mjs";
import { encodeArgs, SIZES as VIDEO_SIZES } from "./video/ffmpeg.mjs";
import {
  formatScore,
  MAX_SCORE_BYTES,
  MOODS,
  musicForStructure,
  structureFromPlan,
  structureFromSlides,
  validateScore,
  writeWav,
} from "./music/index.mjs";
import { recordCut, spawnEncoder, stripPngMetadata } from "./video/record.mjs";
import {
  COVER_AT_MS,
  cutPlan,
  DEFAULT_FPS,
  readSlides,
} from "./video/schedule.mjs";

export { buildCaption, slideText } from "./video/caption.mjs";
export {
  cdpClient,
  chromeArgs,
  findChrome,
  toolGuidance,
} from "./video/chrome.mjs";
export { audioLengthMs, encodeArgs } from "./video/ffmpeg.mjs";
export {
  frameList,
  recordCut,
  spawnEncoder,
  stripPngMetadata,
} from "./video/record.mjs";
export {
  cutPlan,
  framesFor,
  readSlides,
  scaleDurations,
  shortCutSlides,
  slideTimeAt,
} from "./video/schedule.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const SKILL_DIR = path.resolve(__dirname, "..");
export const TEMPLATE_PATH = path.join(SKILL_DIR, "assets", "template.html");

export const SCHEMA_VERSION = 1;
export const PRIVACY_MODES = ["full", "generalized", "metrics-only"];
export const AUDIT_FAIL_EXIT = 2;
export const DEFAULT_SIZE_CAP_BYTES = 15 * 1024 * 1024;
export const WEEKDAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/**
 * Known coding-agent identities, matched against Co-authored-by trailers.
 * `match` is tested against the lowercased "name <email>" of the trailer.
 */
export const AGENT_IDENTITIES = [
  { name: "Claude", match: /noreply@anthropic\.com|\bclaude\b/ },
  { name: "Codex", match: /\bcodex\b|noreply@openai\.com/ },
  {
    name: "Copilot",
    match: /\+copilot@users\.noreply\.github\.com|\bcopilot\b/,
  },
  { name: "Cursor", match: /cursoragent@cursor\.com|\bcursor agent\b/ },
  { name: "Devin", match: /devin-ai-integration|\bdevin\b/ },
  { name: "Aider", match: /\baider\b/ },
  { name: "Gemini", match: /\bgemini\b/ },
  { name: "Amp", match: /amp@ampcode\.com/ },
];

export class WrappedError extends Error {
  constructor(message, exitCode = 1) {
    super(message);
    this.name = "WrappedError";
    this.exitCode = exitCode;
  }
}

// ---------------------------------------------------------------- utilities

export function parseCsv(value) {
  if (value === undefined || value === null || value === true) return [];
  const list = Array.isArray(value) ? value : [value];
  return list
    .flatMap((v) => String(v).split(","))
    .map((s) => s.trim())
    .filter(Boolean);
}

export function slugify(value) {
  const slug = String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "edition";
}

export function sha256(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new WrappedError(`Cannot read JSON ${file}: ${error.message}`);
  }
}

export function writeJson(file, value) {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
  return file;
}

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** JSON safe to place inside an inline <script>: no tag, entity or line-break escapes. */
export function jsonForScript(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function uniq(list) {
  return [...new Set(list)];
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

function pct(part, whole) {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

// --------------------------------------------------------------- time zones

const OFFSET_RE = /^(?:utc|gmt|z)?\s*([+-])(\d{1,2})(?::?(\d{2}))?$/i;

/**
 * Returns a function mapping an ISO timestamp to local calendar parts in
 * `timezone` (an IANA zone such as "Europe/Berlin", an offset such as
 * "+05:30", or "UTC"). Weekday is 0 = Monday … 6 = Sunday.
 */
export function makeZoner(timezone) {
  const tz = timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (/^(utc|gmt|z)$/i.test(tz)) return makeOffsetZoner(0);
  const offset = OFFSET_RE.exec(tz);
  if (offset) {
    const minutes = Number(offset[2]) * 60 + Number(offset[3] || 0);
    return makeOffsetZoner(offset[1] === "-" ? -minutes : minutes);
  }
  let format;
  try {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
    });
  } catch {
    throw new WrappedError(`Unknown --timezone "${tz}"`);
  }
  return (iso) => {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return null;
    const parts = {};
    for (const p of format.formatToParts(date)) parts[p.type] = p.value;
    return partsFrom(
      Number(parts.year),
      Number(parts.month),
      Number(parts.day),
      Number(parts.hour) % 24,
    );
  };
}

function makeOffsetZoner(minutes) {
  return (iso) => {
    const t = new Date(iso).getTime();
    if (Number.isNaN(t)) return null;
    const d = new Date(t + minutes * 60000);
    return partsFrom(
      d.getUTCFullYear(),
      d.getUTCMonth() + 1,
      d.getUTCDate(),
      d.getUTCHours(),
    );
  };
}

function partsFrom(year, month, day, hour) {
  const weekday =
    (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7;
  return {
    year,
    month,
    day,
    hour,
    weekday,
    date: `${year}-${pad2(month)}-${pad2(day)}`,
    md: `${pad2(month)}-${pad2(day)}`,
  };
}

function dayOfYear(year, month, day) {
  return Math.round(
    (Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 1)) / 86400000,
  );
}

function daysInYear(year) {
  return dayOfYear(year, 12, 31) + 1;
}

function dateFromDoy(year, doy) {
  const d = new Date(Date.UTC(year, 0, 1) + doy * 86400000);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

function shortDate(dateStr) {
  const [, m, d] = dateStr.split("-").map(Number);
  return `${MONTH_NAMES[m - 1].slice(0, 3)} ${d}`;
}

export function hourLabel(hour) {
  const h = ((hour % 24) + 24) % 24;
  if (h === 0) return "12 am";
  if (h === 12) return "12 pm";
  return h < 12 ? `${h} am` : `${h - 12} pm`;
}

// ---------------------------------------------------------------- processes

/** Runs a binary with an argument array. Returns stdout as a string. */
export function runBinary(bin, args, options = {}) {
  return execFileSync(bin, args, {
    encoding: options.encoding ?? "utf8",
    maxBuffer: 512 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
    cwd: options.cwd,
    env: options.env ?? process.env,
    windowsHide: true,
  });
}

/** Finds an executable on PATH (PATHEXT aware on Windows), or null. */
export function findOnPath(name, env = process.env) {
  const dirs = (env.PATH || env.Path || "")
    .split(path.delimiter)
    .filter(Boolean);
  const exts =
    process.platform === "win32"
      ? [
          "",
          ...(env.PATHEXT || ".EXE;.CMD;.BAT")
            .split(";")
            .map((e) => e.toLowerCase()),
        ]
      : [""];
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, name + ext);
      try {
        if (fs.statSync(candidate).isFile()) return candidate;
      } catch {
        // not here
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------- git

function git(dir, args, runGit) {
  return (runGit ?? ((a) => runBinary("git", a)))(["-C", dir, ...args]);
}

function isGitRepo(dir) {
  try {
    return fs.existsSync(path.join(dir, ".git"));
  } catch {
    return false;
  }
}

/** The repositories under each path: the path itself when it is one, else its children. */
export function findLocalRepos(dirs) {
  const found = [];
  for (const raw of dirs) {
    const dir = path.resolve(raw);
    if (!fs.existsSync(dir))
      throw new WrappedError(`--dirs path does not exist: ${raw}`);
    if (isGitRepo(dir)) {
      found.push(dir);
      continue;
    }
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory() && isGitRepo(path.join(dir, entry.name))) {
        found.push(path.join(dir, entry.name));
      }
    }
  }
  return uniq(found).sort();
}

/** "owner/name" from a GitHub remote URL (https, ssh or scp form), or null. */
export function parseRemoteSlug(url) {
  const m = /github\.com[:/]+([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(
    String(url || "").trim(),
  );
  return m ? `${m[1]}/${m[2]}` : null;
}

function localSlug(dir, runGit) {
  let remote = "";
  try {
    remote = git(dir, ["remote", "get-url", "origin"], runGit).trim();
  } catch {
    remote = "";
  }
  return parseRemoteSlug(remote) ?? `local/${path.basename(dir)}`;
}

const COMMIT_FORMAT =
  "%x1e%H%x1f%an%x1f%ae%x1f%ce%x1f%aI%x1f%cI%x1f%P%x1f%s%x1f%b%x1d";

function parseGitLog(text) {
  const commits = [];
  for (const record of text.split("\x1e")) {
    if (!record.trim()) continue;
    const [header, numstat = ""] = record.split("\x1d");
    const [
      sha,
      authorName,
      authorEmail,
      committerEmail,
      authorDate,
      commitDate,
      parents,
      subject,
      body,
    ] = header.split("\x1f");
    const files = [];
    for (const line of numstat.split(/\r?\n/)) {
      const m = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(line.trim());
      if (!m) continue;
      files.push([
        normalizeRenamePath(m[3]),
        m[1] === "-" ? 0 : Number(m[1]),
        m[2] === "-" ? 0 : Number(m[2]),
      ]);
    }
    commits.push({
      sha: sha.trim(),
      author_name: authorName,
      author_email: (authorEmail || "").toLowerCase(),
      committer_email: (committerEmail || "").toLowerCase(),
      date: authorDate,
      commit_date: commitDate,
      parents: (parents || "").split(" ").filter(Boolean),
      subject: subject || "",
      body: body || "",
      files,
    });
  }
  return commits;
}

function normalizeRenamePath(p) {
  // "src/{old => new}/x.ts" or "old.ts => new.ts"
  const braced = p
    .replace(/\{[^{}]*? => ([^{}]*?)\}/g, "$1")
    .replace(/\/\//g, "/");
  const arrow = braced.split(" => ");
  return arrow[arrow.length - 1];
}

/** Reads one local repository's commits and tags for the given year window. */
export function readLocalRepo(dir, { since, until, authors = [] }, runGit) {
  const range = [`--since=${since}`, `--until=${until}`];
  const authorArgs = authors
    .filter((a) => a.includes("@") || a.length > 1)
    .map((a) => `--author=${a}`);
  const byAuthor = parseGitLog(
    git(
      dir,
      [
        "log",
        "HEAD",
        "--no-color",
        "--numstat",
        `--format=${COMMIT_FORMAT}`,
        ...range,
        ...authorArgs,
      ],
      runGit,
    ),
  );
  const seen = new Set(byAuthor.map((c) => c.sha));
  let coAuthored = [];
  const emails = authors.filter((a) => a.includes("@"));
  if (authorArgs.length && emails.length) {
    const grep = emails.map(
      (e) => `--grep=co-authored-by:.*${escapeRegExp(e)}`,
    );
    coAuthored = parseGitLog(
      git(
        dir,
        [
          "log",
          "HEAD",
          "--no-color",
          "--numstat",
          "-i",
          `--format=${COMMIT_FORMAT}`,
          ...range,
          ...grep,
        ],
        runGit,
      ),
    ).filter((c) => !seen.has(c.sha));
  }
  const tags = [];
  try {
    const out = git(
      dir,
      [
        "for-each-ref",
        "refs/tags",
        "--format=%(refname:short)%1f%(creatordate:iso-strict)",
      ],
      runGit,
    );
    for (const line of out.split(/\r?\n/)) {
      const [tag, date] = line.split("\x1f");
      if (tag && date) tags.push({ tag: tag.trim(), date: date.trim() });
    }
  } catch {
    // no tags
  }
  let defaultEmail = "";
  try {
    defaultEmail = git(dir, ["config", "user.email"], runGit)
      .trim()
      .toLowerCase();
  } catch {
    defaultEmail = "";
  }
  return { commits: [...byAuthor, ...coAuthored], tags, defaultEmail };
}

export function parseCoAuthors(message) {
  const out = [];
  const re = /^co-authored-by:\s*(.*?)\s*<([^>]+)>\s*$/gim;
  let m;
  while ((m = re.exec(message || "")))
    out.push({ name: m[1].trim(), email: m[2].trim().toLowerCase() });
  return out;
}

export function agentsIn(coAuthors) {
  const names = [];
  for (const ca of coAuthors) {
    const hay = `${ca.name} <${ca.email}>`.toLowerCase();
    const hit = AGENT_IDENTITIES.find((a) => a.match.test(hay));
    if (hit) names.push(hit.name);
  }
  return uniq(names);
}

// ------------------------------------------------------------------ identity

/**
 * Who "you" are: emails, GitHub logins and names. A GitHub noreply address
 * (12345+login@users.noreply.github.com) also yields its login.
 */
export function buildIdentity({
  authors = [],
  viewerLogin = null,
  defaultEmails = [],
} = {}) {
  const emails = new Set();
  const logins = new Set();
  for (const raw of [...authors, ...defaultEmails]) {
    const a = String(raw).trim().toLowerCase();
    if (!a) continue;
    if (a.includes("@")) {
      emails.add(a);
      const noreply = /^(?:\d+\+)?([^@]+)@users\.noreply\.github\.com$/.exec(a);
      if (noreply) logins.add(noreply[1]);
    } else {
      logins.add(a.replace(/^@/, ""));
    }
  }
  if (viewerLogin) logins.add(String(viewerLogin).toLowerCase());
  for (const login of logins) emails.add(`${login}@users.noreply.github.com`);
  const matchesEmail = (email) => {
    const e = String(email || "").toLowerCase();
    if (!e) return false;
    if (emails.has(e)) return true;
    const noreply = /^(?:\d+\+)?([^@]+)@users\.noreply\.github\.com$/.exec(e);
    return Boolean(noreply && logins.has(noreply[1]));
  };
  const matchesLogin = (login) =>
    Boolean(login) && logins.has(String(login).toLowerCase());
  return {
    emails: [...emails].sort(),
    logins: [...logins].sort(),
    matchesEmail,
    matchesLogin,
    matchesCommit(commit) {
      if (matchesEmail(commit.author_email)) return "author";
      if ((commit.author_logins || []).some(matchesLogin)) return "author";
      if (parseCoAuthors(commit.body).some((ca) => matchesEmail(ca.email)))
        return "co-author";
      return null;
    },
  };
}

// --------------------------------------------------------------- gh sources

const CONTRIBUTIONS_QUERY = `query($from:DateTime!,$to:DateTime!){viewer{login contributionsCollection(from:$from,to:$to){restrictedContributionsCount commitContributionsByRepository(maxRepositories:100){repository{nameWithOwner isPrivate owner{login} primaryLanguage{name}} contributions{totalCount}} pullRequestContributionsByRepository(maxRepositories:100){repository{nameWithOwner isPrivate owner{login} primaryLanguage{name}} contributions{totalCount}}}}}`;

const PR_SEARCH_QUERY = `query($q:String!,$after:String,$first:Int!){search(type:ISSUE,query:$q,first:$first,after:$after){issueCount pageInfo{hasNextPage endCursor} nodes{... on PullRequest{repository{nameWithOwner isPrivate owner{login} primaryLanguage{name}}}}}}`;

// Merged pull requests with what collect needs, 25 at a time. Lists are
// capped so a page stays cheap in GitHub's GraphQL points (about 12 a page):
// `gh pr list --json commits` asks for more nodes than it allows. Each commit
// carries only its author; co-authors come from Co-authored-by trailers in
// its message.
const PR_DETAIL_QUERY = `query($q:String!,$after:String){search(type:ISSUE,query:$q,first:25,after:$after){issueCount pageInfo{hasNextPage endCursor} nodes{... on PullRequest{number title body mergedAt headRefName author{login} mergedBy{login} labels(first:10){nodes{name}} milestone{title} files(first:40){nodes{path additions deletions}} commits(first:20){nodes{commit{oid messageHeadline messageBody authoredDate author{email name user{login}}}}}}}}}`;

/** A GitHub noreply address names its login: 12345+login@users.noreply.github.com. */
const noreplyLogin = (email) =>
  /^(?:\d+\+)?([^@]+)@users\.noreply\.github\.com$/i.exec(email ?? "")?.[1] ??
  null;

/**
 * A commit's authors as GitHub lists them: its author, then up to four
 * co-authors from its Co-authored-by trailers.
 */
function commitAuthors(c) {
  const authors = [];
  if (c.author)
    authors.push({
      email: c.author.email,
      name: c.author.name,
      login: c.author.user?.login ?? null,
    });
  for (const ca of parseCoAuthors(c.messageBody).slice(0, 4))
    authors.push({
      email: ca.email,
      name: ca.name,
      login: noreplyLogin(ca.email),
    });
  return authors;
}

/** A search node in the shape `gh pr list --json` gives. */
function prFromSearch(n) {
  return {
    number: n.number,
    title: n.title ?? "",
    body: n.body ?? "",
    mergedAt: n.mergedAt,
    headRefName: n.headRefName ?? "",
    author: n.author ? { login: n.author.login } : null,
    mergedBy: n.mergedBy ? { login: n.mergedBy.login } : null,
    labels: (n.labels?.nodes ?? []).map((l) => ({ name: l.name })),
    milestone: n.milestone ? { title: n.milestone.title } : null,
    files: n.files?.nodes ?? [],
    commits: (n.commits?.nodes ?? []).map(({ commit: c }) => ({
      oid: c.oid,
      messageHeadline: c.messageHeadline,
      messageBody: c.messageBody,
      authoredDate: c.authoredDate,
      authors: commitAuthors(c),
    })),
  };
}

/** A read-only GitHub source backed by the gh CLI. */
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

// What a failed gh call means, read from its error text.
const TRANSIENT_GH =
  /HTTP 5\d\d|timed? ?out|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|connection reset|stream error|unexpected EOF|unexpected end of JSON/i;
const SECONDARY_LIMIT_GH = /secondary rate limit|abuse/i;
const PRIMARY_LIMIT_GH =
  /API rate limit (?:already )?exceeded|"?RATE_LIMIT(?:ED)?\b/i;
const RETRY_AFTER_GH = /retry-after:?\s*(\d+)/i;
/** The longest wait for a used-up limit before giving up. */
export const GH_LIMIT_WAIT_CAP_MS = 65 * 60 * 1000;

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Sorts a failed gh call: "transient" (5xx, reset, timeout, a cut-off
 * answer), "secondary" (GitHub's abuse limit), "primary" (the hourly API
 * budget is used up), or null for an error retrying will not fix.
 */
export function classifyGhFailure(error) {
  if (error instanceof SyntaxError)
    return { kind: "transient", reason: "a cut-off answer" };
  const text = `${error?.stderr ?? ""}\n${error?.message ?? ""}`;
  const stdout = typeof error?.stdout === "string" ? error.stdout : "";
  if (
    SECONDARY_LIMIT_GH.test(text) ||
    (/HTTP 403/.test(text) && RETRY_AFTER_GH.test(text))
  ) {
    const after = RETRY_AFTER_GH.exec(text)?.[1];
    return {
      kind: "secondary",
      reason: "GitHub's secondary rate limit",
      retryAfterMs: after === undefined ? null : Number(after) * 1000,
    };
  }
  if (PRIMARY_LIMIT_GH.test(text) || /"RATE_LIMIT(?:ED)?"/.test(stdout))
    return { kind: "primary", reason: "GitHub's API rate limit" };
  const transient = text.match(TRANSIENT_GH);
  if (transient) return { kind: "transient", reason: transient[0] };
  return null;
}

const minuteUtc = (ms) =>
  `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;

/**
 * When the used-up API budget comes back, in ms, from one `gh api rate_limit`
 * call: the latest reset among the GraphQL, search and core budgets that
 * have nothing left. null when it cannot tell.
 */
function limitResetMs(runGh) {
  try {
    const resources = JSON.parse(runGh(["api", "rate_limit"]))?.resources;
    const spent = ["graphql", "search", "core"]
      .map((k) => resources?.[k])
      .filter((r) => r && r.remaining === 0 && Number(r.reset) > 0);
    return spent.length ? Math.max(...spent.map((r) => r.reset * 1000)) : null;
  } catch {
    return null;
  }
}

/**
 * gh with retries. GitHub answers heavy queries (a year of contributions on
 * a busy account) with 502/504 now and then, cuts answers off, and limits
 * how fast and how much one login may ask:
 * - transient failures wait 2 to 30 s, doubling, with jitter;
 * - the secondary limit waits for Retry-After, else 60 to 120 s;
 * - a used-up API budget waits until it resets plus 5 s, logging once a
 *   minute, and fails at once when that is more than 65 minutes away.
 * Anything else fails at once. With `parse`, the answer is parsed inside
 * the retried unit, so a cut-off answer is retried like any blip.
 * `before` runs ahead of every request (pacing).
 */
export function retryingGh(
  runGh,
  {
    attempts = 6,
    sleep = sleepSync,
    now = Date.now,
    random = Math.random,
    log = (line) => process.stderr.write(`${line}\n`),
  } = {},
) {
  const waitForLimit = (what) => {
    const reset = limitResetMs(runGh);
    if (reset === null) {
      sleep(60000 + Math.round(random() * 60000));
      return;
    }
    const until = reset + 5000;
    if (until - now() > GH_LIMIT_WAIT_CAP_MS)
      throw new WrappedError(
        `GitHub's API rate limit for this login is used up until ${minuteUtc(reset)} ("gh ${what}"). Run the same command again after that with the same --out: it resumes from the pages already fetched.`,
      );
    log(
      `GitHub's API rate limit is used up; waiting until ${minuteUtc(until)} (about ${Math.max(1, Math.ceil((until - now()) / 60000))} min), then going on.`,
    );
    for (let left = until - now(); left > 0; left = until - now()) {
      sleep(Math.min(60000, left));
      const rest = until - now();
      if (rest > 0)
        log(
          `Still waiting for GitHub's rate limit: about ${Math.ceil(rest / 60000)} min left.`,
        );
    }
  };
  return (args, { parse = false, before } = {}) => {
    const what = args.slice(0, 2).join(" ");
    for (let attempt = 1; ; attempt += 1) {
      try {
        before?.();
        const out = runGh(args);
        if (!parse) return out;
        const value = JSON.parse(out || "null");
        if (
          value?.errors?.some?.((e) => /^RATE_LIMIT(?:ED)?$/.test(e?.type)) &&
          !value.data
        )
          throw Object.assign(new Error("GraphQL: RATE_LIMITED"), {
            stderr: value.errors.map((e) => e.message).join("\n"),
          });
        return value;
      } catch (error) {
        if (error instanceof WrappedError) throw error;
        const failure = classifyGhFailure(error);
        if (!failure) throw error;
        if (attempt >= attempts)
          throw new WrappedError(
            `GitHub did not answer "gh ${what}" after ${attempts} tries (${failure.reason}). Try again in a minute: with the same --out it reuses what was already fetched. Or narrow the run with --repos.`,
          );
        if (failure.kind === "primary") waitForLimit(what);
        else if (failure.kind === "secondary")
          sleep(failure.retryAfterMs ?? 60000 + Math.round(random() * 60000));
        else {
          const step = Math.min(30000, 2000 * 2 ** (attempt - 1));
          sleep(Math.max(2000, Math.round(step * (0.75 + random() * 0.25))));
        }
      }
    }
  };
}

/**
 * Holds searches to `limit` in any rolling `windowMs`: GitHub allows 30
 * search requests a minute per login, shared with other tools.
 */
export function searchPacer({
  limit = 20,
  windowMs = 60000,
  sleep = sleepSync,
  now = Date.now,
} = {}) {
  const stamps = [];
  return () => {
    for (;;) {
      const t = now();
      while (stamps.length && stamps[0] <= t - windowMs) stamps.shift();
      if (stamps.length < limit) {
        stamps.push(t);
        return;
      }
      sleep(stamps[0] + windowMs - t);
    }
  };
}

/** Folder of GitHub answers a run keeps so a re-run can resume: local only. */
export const GH_CACHE_DIR = ".collect-cache";
/** A saved answer older than this is fetched again, so a later run sees new work. */
export const GH_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * GitHub answers saved one file each under `dir`, named by the sha256 of
 * the request (query and variables). Written to a temp file and renamed, so
 * a run killed mid-write leaves no half file. An unreadable file, or one
 * written more than a day before `now()`, is a miss.
 */
function answerCache(dir, now = Date.now) {
  const file = (args) =>
    path.join(
      dir,
      `${crypto.createHash("sha256").update(JSON.stringify(args)).digest("hex")}.json`,
    );
  return {
    get(args) {
      try {
        const target = file(args);
        if (now() - fs.statSync(target).mtimeMs > GH_CACHE_MAX_AGE_MS)
          return null;
        return { value: JSON.parse(fs.readFileSync(target, "utf8")) };
      } catch {
        return null;
      }
    },
    set(args, value) {
      fs.mkdirSync(dir, { recursive: true });
      const target = file(args);
      const temp = `${target}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
      fs.writeFileSync(temp, JSON.stringify(value));
      fs.renameSync(temp, target);
    },
  };
}

export function createGhCliSource(
  runGh = (args) => runBinary("gh", args),
  retry = {},
) {
  const log = retry.log ?? ((line) => process.stderr.write(`${line}\n`));
  const gh = retryingGh(runGh, { ...retry, log });
  const pace = searchPacer({ sleep: retry.sleep, now: retry.now });
  const cache = retry.cacheDir
    ? answerCache(retry.cacheDir, retry.now ?? Date.now)
    : null;
  let reused = false;
  // Answers are read from the cache before any request and saved after,
  // unless `fresh` (signed media links in HTML bodies expire within minutes).
  const json = (args, { search = false, fresh = false } = {}) => {
    const keep = cache && !fresh;
    const hit = keep ? cache.get(args) : null;
    if (hit) {
      if (!reused)
        log(
          `Reusing GitHub answers saved by an earlier run in ${retry.cacheDir}; add --fresh to fetch everything again.`,
        );
      reused = true;
      return hit.value;
    }
    const value = gh(args, { parse: true, before: search ? pace : undefined });
    if (keep && value !== null && !value?.errors) cache.set(args, value);
    return value;
  };
  const searchPage = (q, after, first = 100) =>
    json(
      [
        "api",
        "graphql",
        "-f",
        `query=${PR_SEARCH_QUERY}`,
        "-f",
        `q=${q}`,
        "-F",
        `after=${after ?? "null"}`,
        "-F",
        `first=${first}`,
      ],
      { search: true },
    )?.data?.search ?? { issueCount: 0, nodes: [], pageInfo: {} };
  // Every repo where `login` merged a pull request in [from, to], private
  // ones included. Search stops at 1,000 results, so a busy range excludes
  // its biggest repo and asks again, and splits in half when the query
  // would grow too long. Windows read in full give exact counts (acc.full);
  // repos left out somewhere (acc.partial) are counted on their own later.
  const searchRepos = (login, from, to, acc, depth = 0, inherited = []) => {
    const found = acc.found;
    // Repos left out of the parent stay out: they are counted on their own.
    const excluded = [...inherited];
    for (let round = 0; round < 40; round += 1) {
      // A fixed order, so paging neither skips nor repeats results.
      const q = `author:${login} is:pr is:merged merged:${from}..${to} sort:created-asc${excluded.map((s) => ` -repo:${s}`).join("")}`;
      let page = searchPage(q, null);
      const seen = new Map();
      const take = (nodes) => {
        for (const n of nodes ?? []) {
          const r = n?.repository;
          if (!r?.nameWithOwner) continue;
          seen.set(r.nameWithOwner, (seen.get(r.nameWithOwner) ?? 0) + 1);
          if (!found.has(r.nameWithOwner))
            found.set(r.nameWithOwner, {
              nameWithOwner: r.nameWithOwner,
              isPrivate: Boolean(r.isPrivate),
              owner: r.owner?.login,
              primaryLanguage: r.primaryLanguage?.name ?? null,
              contributions: null,
            });
        }
      };
      take(page.nodes);
      if (!page.issueCount) return;
      if (page.issueCount <= 1000) {
        while (page.pageInfo?.hasNextPage) {
          page = searchPage(q, page.pageInfo.endCursor);
          take(page.nodes);
        }
        for (const [slug, n] of seen)
          acc.full.set(slug, (acc.full.get(slug) ?? 0) + n);
        return;
      }
      const biggest = [...seen.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      if (biggest && q.length + biggest.length < 230) {
        excluded.push(biggest);
        acc.partial.add(biggest);
        continue;
      }
      const days = (Date.parse(to) - Date.parse(from)) / 86400000;
      if (days < 1 || depth > 8) {
        for (const slug of seen.keys()) acc.partial.add(slug);
        return;
      }
      const mid = isoDay(Date.parse(from) + Math.floor(days / 2) * 86400000);
      const next = isoDay(Date.parse(mid) + 86400000);
      searchRepos(login, from, mid, acc, depth + 1, excluded);
      searchRepos(login, next, to, acc, depth + 1, excluded);
      return;
    }
  };
  const prPage = (q, after) =>
    json(
      [
        "api",
        "graphql",
        "-f",
        `query=${PR_DETAIL_QUERY}`,
        "-f",
        `q=${q}`,
        "-F",
        `after=${after ?? "null"}`,
      ],
      { search: true },
    )?.data?.search ?? { issueCount: 0, nodes: [], pageInfo: {} };
  const mergedCount = (login, slug, year) =>
    searchPage(
      `author:${login} is:pr is:merged merged:${year}-01-01..${year}-12-31 repo:${slug}`,
      null,
      1,
    ).issueCount ?? 0;
  return {
    kind: "gh",
    viewer() {
      return json(["api", "user"]);
    },
    contributions(year) {
      // A quarter at a time: a whole year in one query times out on busy accounts.
      const repos = new Map();
      const lists = [];
      let restricted = 0;
      let login = null;
      for (const [from, to] of [
        ["01-01", "03-31"],
        ["04-01", "06-30"],
        ["07-01", "09-30"],
        ["10-01", "12-31"],
      ]) {
        const data = json([
          "api",
          "graphql",
          "-f",
          `query=${CONTRIBUTIONS_QUERY}`,
          "-f",
          `from=${year}-${from}T00:00:00Z`,
          "-f",
          `to=${year}-${to}T23:59:59Z`,
        ]);
        login = data?.data?.viewer?.login ?? login;
        const coll = data?.data?.viewer?.contributionsCollection ?? {};
        restricted += coll.restrictedContributionsCount ?? 0;
        lists.push(
          coll.commitContributionsByRepository,
          coll.pullRequestContributionsByRepository,
        );
      }
      for (const list of lists) {
        for (const item of list ?? []) {
          const r = item.repository;
          const prev = repos.get(r.nameWithOwner) ?? {
            nameWithOwner: r.nameWithOwner,
            isPrivate: r.isPrivate,
            owner: r.owner?.login,
            primaryLanguage: r.primaryLanguage?.name ?? null,
            contributions: 0,
          };
          prev.contributions += item.contributions?.totalCount ?? 0;
          repos.set(r.nameWithOwner, prev);
        }
      }
      // GitHub hides private contributions from this query when an
      // organization restricts it. Find those repos through search instead.
      if (restricted > 0 && login) {
        log(
          "GitHub hides some private work from its contribution counts; finding those repos through pull request search (this can take a minute).",
        );
        const acc = { found: new Map(), full: new Map(), partial: new Set() };
        searchRepos(login, `${year}-01-01`, `${year}-12-31`, acc);
        for (const r of acc.found.values()) {
          if (repos.has(r.nameWithOwner)) continue;
          const slug = r.nameWithOwner;
          r.contributions =
            acc.partial.has(slug) || !acc.full.has(slug)
              ? mergedCount(login, slug, year)
              : acc.full.get(slug);
          repos.set(slug, r);
        }
      }
      return [...repos.values()];
    },
    repo(slug) {
      return json([
        "repo",
        "view",
        slug,
        "--json",
        "nameWithOwner,isPrivate,owner,primaryLanguage",
      ]);
    },
    pulls(slug, { since, until, authors }) {
      const handles = authors.length ? authors : ["@me"];
      const out = new Map();
      // Search returns at most 1,000 results, so a window that holds more
      // is split in half until each one fits.
      const fetchRange = (handle, from, to, depth = 0) => {
        const q = `repo:${slug} author:${handle} is:pr is:merged merged:${from}..${to} sort:created-asc`;
        let page = prPage(q, null);
        if (!page.issueCount) return;
        if (page.issueCount > 1000 && from < to && depth < 12) {
          const days = (Date.parse(to) - Date.parse(from)) / 86400000;
          const mid = isoDay(
            Date.parse(from) + Math.floor(days / 2) * 86400000,
          );
          fetchRange(handle, from, mid, depth + 1);
          fetchRange(handle, isoDay(Date.parse(mid) + 86400000), to, depth + 1);
          return;
        }
        if (page.issueCount > 1000)
          log(
            `${slug}: more than 1,000 pull requests merged on ${from}; counting the first 1,000.`,
          );
        else if (page.issueCount > 300)
          log(
            `${slug}: reading ${page.issueCount} pull requests merged ${from} to ${to}`,
          );
        const take = (nodes) => {
          for (const n of nodes ?? [])
            if (n?.number) out.set(n.number, prFromSearch(n));
        };
        take(page.nodes);
        while (page.pageInfo?.hasNextPage) {
          page = prPage(q, page.pageInfo.endCursor);
          take(page.nodes);
        }
      };
      const first = Number(since.slice(0, 4));
      const last = Number(until.slice(0, 4));
      for (const handle of handles) {
        for (let y = first; y <= last; y += 1) {
          fetchRange(
            handle,
            y === first ? since : `${y}-01-01`,
            y === last ? until : `${y}-12-31`,
          );
        }
      }
      return [...out.values()];
    },
    releases(slug) {
      return json([
        "release",
        "list",
        "-R",
        slug,
        "--limit",
        "200",
        "--json",
        "tagName,publishedAt,name",
      ]);
    },
    pullHtml(slug, number) {
      return json(
        [
          "api",
          `repos/${slug}/pulls/${number}`,
          "-H",
          "Accept: application/vnd.github.full+json",
        ],
        { fresh: true },
      );
    },
    releaseHtml(slug, tag) {
      return json(
        [
          "api",
          `repos/${slug}/releases/tags/${tag}`,
          "-H",
          "Accept: application/vnd.github.full+json",
        ],
        { fresh: true },
      );
    },
    download(url) {
      return downloadMedia(url);
    },
  };
}

export const MEDIA_MAX_BYTES = 25 * 1024 * 1024;
export const MEDIA_MAX_REDIRECTS = 5;

/** PR and release media live on GitHub's own hosts; nothing else is fetched. */
export function isGithubMediaUrl(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password) return false;
  if (u.port && u.port !== "443") return false;
  const host = u.hostname.toLowerCase();
  return host === "github.com" || host.endsWith(".githubusercontent.com");
}

/**
 * Downloads one PR or release attachment: https on GitHub hosts only, every
 * redirect checked against the same rule, at most `maxRedirects` of them,
 * and the body streamed and cut off once it passes `maxBytes`.
 */
export async function downloadMedia(
  url,
  {
    fetchImpl = fetch,
    maxBytes = MEDIA_MAX_BYTES,
    maxRedirects = MEDIA_MAX_REDIRECTS,
    timeoutMs = 30000,
  } = {},
) {
  let current = url;
  for (let hop = 0; ; hop += 1) {
    if (!isGithubMediaUrl(current))
      throw new Error(
        hop
          ? "redirected off GitHub; only https GitHub hosts are fetched"
          : "not an https GitHub URL; only github.com and *.githubusercontent.com are fetched",
      );
    const response = await fetchImpl(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      await response.body?.cancel?.();
      if (!location)
        throw new Error(`HTTP ${response.status} without a location`);
      if (hop >= maxRedirects)
        throw new Error(`more than ${maxRedirects} redirects`);
      current = new URL(location, current).href;
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel?.();
      throw new Error(`HTTP ${response.status}`);
    }
    const declared = Number(response.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body?.cancel?.();
      throw new Error(`larger than ${Math.round(maxBytes / 1048576)} MB`);
    }
    const chunks = [];
    let total = 0;
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error(`larger than ${Math.round(maxBytes / 1048576)} MB`);
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks, total);
  }
}

/**
 * A GitHub source answered from a JSON fixture with the same shapes gh
 * returns, for deterministic tests and dry runs:
 * { viewer, repos[], pulls{slug:[...]}, releases{slug:[...]}, assets{url:{base64|file}} }
 */
export function createFixtureSource(fixture, baseDir = process.cwd()) {
  const lc = (o) =>
    Object.fromEntries(
      Object.entries(o ?? {}).map(([k, v]) => [k.toLowerCase(), v]),
    );
  const pulls = lc(fixture.pulls);
  const releases = lc(fixture.releases);
  const repos = fixture.repos ?? [];
  return {
    kind: "fixture",
    viewer: () => fixture.viewer ?? { login: null },
    contributions: () => repos,
    repo: (slug) =>
      repos.find((r) => r.nameWithOwner.toLowerCase() === slug.toLowerCase()) ??
      null,
    pulls: (slug, { since, until }) =>
      (pulls[slug.toLowerCase()] ?? []).filter(
        (p) =>
          p.mergedAt &&
          p.mergedAt.slice(0, 10) >= since &&
          p.mergedAt.slice(0, 10) <= until,
      ),
    releases: (slug) => releases[slug.toLowerCase()] ?? [],
    pullHtml: (slug, number) =>
      (pulls[slug.toLowerCase()] ?? []).find((p) => p.number === number) ??
      null,
    releaseHtml: (slug, tag) =>
      (releases[slug.toLowerCase()] ?? []).find((r) => r.tagName === tag) ??
      null,
    async download(url) {
      const asset = fixture.assets?.[url];
      if (!asset) throw new Error("not in fixture");
      if (asset.base64) return Buffer.from(asset.base64, "base64");
      return fs.readFileSync(path.resolve(baseDir, asset.file));
    },
  };
}

/** What a Code Wrapped stats export file says it is (references/stats-export.md). */
export const STATS_EXPORT_KIND = "code-wrapped-stats-export";
export const STATS_EXPORT_VERSION = 1;
/** An export whose data runs through a time older than this is called stale. */
export const STATS_EXPORT_STALE_MS = 24 * 60 * 60 * 1000;

const isTimestamp = (value) =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}/.test(value) &&
  !Number.isNaN(Date.parse(value));

/**
 * A GitHub source answered from a Code Wrapped stats export v1 file (see
 * references/stats-export.md), with the same interface as the gh and fixture
 * sources. viewer, contributions, repo, pulls and releases read only the
 * file: no gh call. pullHtml, releaseHtml and download (used by `media` for
 * a build's screenshots) go to GitHub through `ghSource()`, built on first
 * use. A repo whose visibility the store does not know (isPrivate null) is
 * treated as private. `coverage` says which dates the store holds.
 */
export function createStatsExportSource(file, { ghSource = null } = {}) {
  const where = typeof file === "string" ? file : "the stats export";
  const data = typeof file === "string" ? readJson(file) : file;
  if (data?.kind !== STATS_EXPORT_KIND)
    throw new WrappedError(
      `${where} is not a Code Wrapped stats export: its kind is ${JSON.stringify(data?.kind ?? null)}, not "${STATS_EXPORT_KIND}". Write it with export_github_stats_for_wrapped, or collect with --gh instead.`,
    );
  if (data.version !== STATS_EXPORT_VERSION)
    throw new WrappedError(
      `${where} is a stats export version ${JSON.stringify(data.version ?? null)}; this skill reads version ${STATS_EXPORT_VERSION}. Update the skill or write the export again, or collect with --gh instead.`,
    );
  const login = data.viewer?.login;
  if (typeof login !== "string" || !login)
    throw new WrappedError(`${where} has no viewer.login.`);
  const coverage = data.coverage ?? {};
  if (!isTimestamp(coverage.from) || !isTimestamp(coverage.through))
    throw new WrappedError(
      `${where} needs coverage.from and coverage.through as ISO dates.`,
    );
  const repos = (data.repos ?? [])
    .filter((r) => typeof r?.nameWithOwner === "string")
    .map((r) => ({
      nameWithOwner: r.nameWithOwner,
      // Unknown visibility is private: generalized by default, never "public".
      isPrivate: r.isPrivate !== false,
      visibility_unknown: r.isPrivate !== true && r.isPrivate !== false,
      owner: r.owner?.login ?? r.nameWithOwner.split("/")[0],
      primaryLanguage: r.primaryLanguage?.name ?? null,
    }));
  const lc = (o) =>
    new Map(
      Object.entries(o ?? {}).map(([k, v]) => [
        k.toLowerCase(),
        Array.isArray(v) ? v : [],
      ]),
    );
  const pulls = lc(data.pulls);
  const releases = lc(data.releases);
  const repoBySlug = new Map(
    repos.map((r) => [r.nameWithOwner.toLowerCase(), r]),
  );
  // A PR in the shape the gh source gives: each commit's authors are its
  // logins, then its Co-authored-by trailers (where agents come from).
  const toPull = (p) => ({
    number: p.number,
    title: p.title ?? "",
    body: "",
    mergedAt: p.mergedAt,
    headRefName: p.headRefName ?? "",
    author: p.author?.login ? { login: p.author.login } : { login },
    mergedBy: p.mergedBy?.login ? { login: p.mergedBy.login } : null,
    labels: (p.labels ?? [])
      .filter((l) => l?.name)
      .map((l) => ({ name: l.name })),
    milestone: p.milestone?.title ? { title: p.milestone.title } : null,
    files: (p.files ?? []).filter((f) => f?.path),
    commits: (p.commits ?? []).map((c) => ({
      oid: c.oid,
      messageHeadline: c.messageHeadline ?? "",
      messageBody: c.messageBody ?? "",
      authoredDate: c.authoredDate ?? p.mergedAt,
      authors: [
        ...(c.authors ?? []).map((a) => ({
          email: "",
          name: "",
          login: a?.login ?? null,
        })),
        ...parseCoAuthors(c.messageBody).map((ca) => ({
          email: ca.email,
          name: ca.name,
          login: noreplyLogin(ca.email),
        })),
      ],
    })),
  });
  let gh = null;
  const github = () => {
    gh ??= ghSource ? ghSource() : createGhCliSource();
    return gh;
  };
  return {
    kind: "stats-export",
    coverage: {
      from: coverage.from,
      through: coverage.through,
      prs: Number(coverage.prs ?? 0),
      prs_with_detail: Number(coverage.prs_with_detail ?? 0),
    },
    viewer: () => ({ login }),
    // Repos with a pull request merged in `year`, as the gh source lists
    // the repos you contributed to that year.
    contributions(year) {
      return repos
        .map((r) => ({
          ...r,
          contributions: (
            pulls.get(r.nameWithOwner.toLowerCase()) ?? []
          ).filter((p) => String(p?.mergedAt ?? "").startsWith(`${year}-`))
            .length,
        }))
        .filter((r) => r.contributions > 0);
    },
    repo: (slug) => repoBySlug.get(String(slug).toLowerCase()) ?? null,
    pulls: (slug, { since, until }) =>
      (pulls.get(slug.toLowerCase()) ?? [])
        .filter(
          (p) =>
            p?.mergedAt &&
            p.mergedAt.slice(0, 10) >= since &&
            p.mergedAt.slice(0, 10) <= until,
        )
        .map(toPull),
    releases: (slug) =>
      (releases.get(slug.toLowerCase()) ?? []).filter(
        (r) => r?.tagName && r.publishedAt,
      ),
    pullHtml: (slug, number) => github().pullHtml(slug, number),
    releaseHtml: (slug, tag) => github().releaseHtml(slug, tag),
    download: (url) => github().download(url),
  };
}

/**
 * A stats export covers the signed-in account only: --author handles other
 * than its viewer cannot be answered from it. Emails stay allowed (they
 * match commits in local clones under --dirs).
 */
function checkExportAuthors(authors, login) {
  const others = authors
    .filter((a) => !a.includes("@"))
    .map((a) => a.replace(/^@/, ""))
    .filter((a) => a.toLowerCase() !== login.toLowerCase());
  if (others.length)
    throw new WrappedError(
      `--author ${others.join(", ")}: a stats export covers only the signed-in account (${login}). Drop the other handles, or collect their work with --gh.`,
    );
}

/**
 * The year the store starts in, from coverage.from as written (its own
 * date, not shifted into --timezone, since the export is cut at local
 * midnight).
 */
const coverageYear = (from) => Number(String(from).slice(0, 4));

/**
 * The GitHub source a command asked for. With `runDir`, gh answers are saved
 * under <runDir>/.collect-cache so a re-run resumes; --fresh empties it first.
 */
function sourceFromOptions(options, deps, { runDir = null } = {}) {
  if (deps.ghSource) return deps.ghSource;
  if (options["stats-export"]) {
    if (options.gh || options["gh-fixture"])
      throw new WrappedError(
        "--stats-export reads GitHub data from the export file: use it without --gh or --gh-fixture.",
      );
    const file = path.resolve(String(options["stats-export"]));
    const source = createStatsExportSource(file, {
      // Media only, and never cached: signed media links expire.
      ghSource: () =>
        createGhCliSource(deps.runGh, { log: deps.log, ...deps.ghRetry }),
    });
    checkExportAuthors(parseCsv(options.author), source.viewer().login);
    return source;
  }
  if (options["gh-fixture"]) {
    const file = path.resolve(String(options["gh-fixture"]));
    return createFixtureSource(readJson(file), path.dirname(file));
  }
  if (!options.gh) return null;
  const cacheDir = runDir ? path.join(String(runDir), GH_CACHE_DIR) : null;
  if (cacheDir && options.fresh)
    fs.rmSync(cacheDir, { recursive: true, force: true });
  return createGhCliSource(deps.runGh, {
    log: deps.log,
    ...deps.ghRetry,
    cacheDir,
  });
}

function visibilityOf(isPrivate) {
  return isPrivate ? "private" : "public";
}

// ------------------------------------------------------------------ discover

/** Lists repos worth including: local clones under --dirs and GitHub repos you contributed to in --year. */
export function discover(options = {}, deps = {}) {
  const year = Number(options.year ?? new Date().getFullYear());
  const orgs = parseCsv(options.orgs).map((o) => o.toLowerCase());
  const authors = parseCsv(options.author);
  const repos = new Map();
  const source = sourceFromOptions(options, deps, { runDir: options.out });
  let viewerLogin = null;
  if (source) {
    viewerLogin = source.viewer()?.login ?? null;
    for (const r of source.contributions(year)) {
      const owner = (
        r.owner?.login ??
        r.owner ??
        r.nameWithOwner.split("/")[0]
      ).toLowerCase();
      if (orgs.length && !orgs.includes(owner)) continue;
      const visibility = visibilityOf(r.isPrivate);
      repos.set(r.nameWithOwner.toLowerCase(), {
        slug: r.nameWithOwner,
        name: r.nameWithOwner.split("/")[1],
        owner,
        path: null,
        visibility,
        // null: GitHub hid this repo's private activity; collect counts it.
        activity: r.contributions ?? null,
        suggested_group: suggestGroup(visibility, owner, viewerLogin),
      });
    }
  }
  for (const dir of findLocalRepos(parseCsv(options.dirs))) {
    const slug = localSlug(dir, deps.runGit);
    const key = slug.toLowerCase();
    let count = 0;
    try {
      const out = git(
        dir,
        [
          "log",
          "HEAD",
          "--format=%ae",
          `--since=${year}-01-01T00:00:00`,
          `--until=${year}-12-31T23:59:59`,
        ],
        deps.runGit,
      );
      const lines = out.split(/\r?\n/).filter(Boolean);
      const ids = buildIdentity({ authors, viewerLogin });
      count = authors.length
        ? lines.filter((e) => ids.matchesEmail(e)).length
        : lines.length;
    } catch {
      count = 0;
    }
    const existing = repos.get(key);
    if (existing) {
      existing.path = dir;
      existing.activity = Math.max(existing.activity ?? 0, count);
    } else {
      const owner = slug.startsWith("local/")
        ? null
        : slug.split("/")[0].toLowerCase();
      if (orgs.length && (!owner || !orgs.includes(owner))) continue;
      repos.set(key, {
        slug,
        name: slug.split("/")[1],
        owner,
        path: dir,
        visibility: "local",
        activity: count,
        suggested_group: "private",
      });
    }
  }
  return {
    year,
    viewer: viewerLogin,
    repos: [...repos.values()].sort(
      (a, b) =>
        (b.activity ?? -1) - (a.activity ?? -1) || a.slug.localeCompare(b.slug),
    ),
  };
}

function suggestGroup(visibility, owner, viewerLogin) {
  if (visibility === "public") return "public";
  if (owner && viewerLogin && owner !== viewerLogin.toLowerCase()) return owner;
  return "private";
}

// ------------------------------------------------------------------- groups

/**
 * Parses --group "name=selector[:privacy]". Selectors: public, private,
 * org:<org>, repo:<owner/name>, or a path prefix / glob. A trailing
 * :full|:generalized|:metrics-only sets the group's privacy.
 */
export function parseGroupSpec(spec) {
  const text = String(spec);
  const eq = text.indexOf("=");
  if (eq <= 0)
    throw new WrappedError(
      `--group must look like name=selector[:privacy], got "${text}"`,
    );
  const name = text.slice(0, eq).trim();
  let selector = text.slice(eq + 1).trim();
  let privacy = null;
  const colon = selector.lastIndexOf(":");
  if (colon > 0 && PRIVACY_MODES.includes(selector.slice(colon + 1))) {
    privacy = selector.slice(colon + 1);
    selector = selector.slice(0, colon);
  }
  if (!name || !selector)
    throw new WrappedError(`--group needs a name and a selector: "${text}"`);
  return { name, slug: slugify(name), selector, privacy };
}

function globToRegExp(glob) {
  const norm = glob.replace(/\\/g, "/");
  const re = norm
    .split("**")
    .map((part) => part.split("*").map(escapeRegExp).join("[^/]*"))
    .join(".*");
  return new RegExp(`^${re}`, process.platform === "win32" ? "i" : "");
}

export function matchSelector(selector, repo) {
  const sel = selector.trim();
  const lower = sel.toLowerCase();
  if (lower === "public") return repo.visibility === "public";
  if (lower === "private") return repo.visibility !== "public";
  if (lower.startsWith("org:"))
    return (repo.owner ?? "").toLowerCase() === lower.slice(4);
  if (lower.startsWith("repo:"))
    return repo.slug.toLowerCase() === lower.slice(5);
  if (lower === "*" || lower === "all") return true;
  if (!repo.path) return false;
  const repoPath = path.resolve(repo.path).replace(/\\/g, "/");
  if (sel.includes("*"))
    return globToRegExp(path.resolve(sel).replace(/\\/g, "/")).test(repoPath);
  const prefix = path.resolve(sel).replace(/\\/g, "/");
  return repoPath === prefix || repoPath.startsWith(`${prefix}/`);
}

// ------------------------------------------------------------------- collect

/**
 * Checks --group selectors against the repo list before any pull request is
 * fetched, so a bad one never throws away a long fetch. A repo belongs to
 * the first group that matches it. A group whose every repo an earlier group
 * already claims is left out (removed from `groups`) with a warning. A
 * selector that matches no repo at all fails: it is most likely a typo, and
 * leaving it out would quietly give its repos the default privacy.
 */
function resolveGroups(
  groups,
  repos,
  log = (line) => process.stderr.write(`${line}\n`),
) {
  const owner = repos.map((repo) =>
    groups.find((g) => matchSelector(g.selector, repo)),
  );
  for (const g of [...groups]) {
    if (owner.includes(g)) continue;
    const matched = repos.filter((r) => matchSelector(g.selector, r));
    if (!matched.length)
      throw new WrappedError(
        `Group "${g.name}" (${g.selector}) matches none of the ${repos.length} repos found. Check the selector against \`discover\`. Nothing was fetched yet.`,
      );
    const earlier = [
      ...new Set(matched.map((r) => owner[repos.indexOf(r)].name)),
    ];
    log(
      `warning: group "${g.name}" (${g.selector}) is left out: its ${matched.length} repo(s) already belong to group ${earlier.map((n) => `"${n}"`).join(", ")}, listed before it. Put it first to give them its privacy.`,
    );
    groups.splice(groups.indexOf(g), 1);
  }
}

function normalizePr(raw, repoId, source) {
  const commits = (raw.commits ?? []).map((c) => {
    const authors = c.authors ?? [];
    return {
      sha: c.oid,
      author_email: (authors[0]?.email ?? "").toLowerCase(),
      author_name: authors[0]?.name ?? "",
      author_logins: authors
        .map((a) => (a.login ?? "").toLowerCase())
        .filter(Boolean),
      extra_author_emails: authors
        .slice(1)
        .map((a) => (a.email ?? "").toLowerCase()),
      date: c.authoredDate ?? c.committedDate ?? raw.mergedAt,
      subject: c.messageHeadline ?? "",
      body: c.messageBody ?? "",
    };
  });
  return {
    repo: repoId,
    number: Number(raw.number),
    title: raw.title ?? "",
    merged_at: raw.mergedAt,
    author: (raw.author?.login ?? raw.author ?? "").toString().toLowerCase(),
    merged_by: (raw.mergedBy?.login ?? raw.mergedBy ?? "")
      .toString()
      .toLowerCase(),
    head_ref: raw.headRefName ?? "",
    labels: (raw.labels ?? [])
      .map((l) => (typeof l === "string" ? l : l.name))
      .filter(Boolean),
    milestone: raw.milestone?.title ?? null,
    body: raw.body ?? "",
    files: (raw.files ?? []).map((f) => [
      f.path,
      f.additions ?? 0,
      f.deletions ?? 0,
    ]),
    commits,
    source,
  };
}

const SQUASH_RE = /^(.*\S)\s+\(#(\d+)\)$/;
const MERGE_RE = /^Merge pull request #(\d+) from (\S+)/;

/** Pull requests visible in local history: squash commits "title (#12)" and merge commits. */
function prsFromLocal(commits, repoId) {
  const prs = [];
  for (const c of commits) {
    let m = SQUASH_RE.exec(c.subject);
    if (m) {
      prs.push({
        repo: repoId,
        number: Number(m[2]),
        title: m[1],
        merged_at: c.commit_date || c.date,
        author: "",
        merged_by: "",
        head_ref: "",
        labels: [],
        milestone: null,
        body: c.body,
        files: c.files,
        commits: [c],
        source: "git",
        local_author_email: c.author_email,
      });
      continue;
    }
    m = MERGE_RE.exec(c.subject);
    if (m) {
      prs.push({
        repo: repoId,
        number: Number(m[1]),
        title: c.body.split(/\r?\n/)[0] || m[2],
        merged_at: c.commit_date || c.date,
        author: "",
        merged_by: "",
        head_ref: m[2].replace(/^[^/]+\//, ""),
        labels: [],
        milestone: null,
        body: c.body,
        files: c.files,
        commits: [c],
        source: "git",
        local_author_email: c.author_email,
      });
    }
  }
  return prs;
}

/**
 * Gathers this person's work across local repos and/or GitHub into
 * <out>/raw_context.json. Local only: never copy it into a deck.
 */
export function collect(options = {}, deps = {}) {
  if (!options.out) throw new WrappedError("collect needs --out <run-dir>");
  const now = deps.now ? new Date(deps.now) : new Date();
  const year = Number(options.year ?? now.getFullYear());
  if (!Number.isInteger(year) || year < 2000 || year > 2100)
    throw new WrappedError(`Bad --year ${options.year}`);
  const log = deps.log ?? ((line) => process.stderr.write(`${line}\n`));
  const timezone =
    options.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zone = makeZoner(timezone);
  const authors = parseCsv(options.author);
  const source = sourceFromOptions(options, deps, { runDir: options.out });
  const viewerLogin = source ? (source.viewer()?.login ?? null) : null;
  // Three earlier years for the year-to-date comparison, but none the
  // source never collected: those are "not collected", never zero.
  let firstYear = year - 3;
  const coverage = source?.coverage ?? null;
  if (coverage) {
    const fromYear = coverageYear(coverage.from);
    if (fromYear > year)
      throw new WrappedError(
        `The stats export starts on ${coverage.from.slice(0, 10)}, after ${year}: it holds nothing from that year. Collect ${year} with --gh, or write the export again once the store covers it.`,
      );
    if (fromYear > firstYear) firstYear = fromYear;
    if (coverage.from.slice(5, 10) !== "01-01")
      log(
        `warning: the stats export starts on ${coverage.from.slice(0, 10)}, so ${fromYear} counts only from then and its totals are low.`,
      );
    if (coverage.prs_with_detail < coverage.prs)
      log(
        `warning: ${coverage.prs - coverage.prs_with_detail} of ${coverage.prs} pull requests in the stats export have no detail (branch, labels, files): builds group them by title only, and languages leave them out.`,
      );
    const age = now.getTime() - Date.parse(coverage.through);
    if (age > STATS_EXPORT_STALE_MS)
      log(
        `warning: the stats export's data runs through ${coverage.through} (${Math.floor(age / 3600000)} h ago): anything merged since is missing. Sync the stats and write the export again for a fresh count.`,
      );
  }
  const yearsNotCollected = [];
  for (let y = year - 3; y < firstYear; y += 1) yearsNotCollected.push(y);
  const groups = (
    Array.isArray(options.group)
      ? options.group
      : options.group
        ? [options.group]
        : []
  ).map(parseGroupSpec);
  const defaultPrivacy = options["default-privacy"] ?? null;
  if (defaultPrivacy && !PRIVACY_MODES.includes(defaultPrivacy)) {
    throw new WrappedError(
      `--default-privacy must be one of ${PRIVACY_MODES.join(", ")}`,
    );
  }

  // Repos: local clones first, then GitHub, merged by canonical slug.
  const repos = new Map();
  const localData = new Map();
  const defaultEmails = [];
  const since = `${firstYear - 1}-12-31`;
  const until = `${year + 1}-01-01`;
  for (const dir of findLocalRepos(parseCsv(options.dirs))) {
    const slug = localSlug(dir, deps.runGit);
    const id = slug.toLowerCase();
    const data = readLocalRepo(
      dir,
      { since: `${since}T00:00:00`, until: `${until}T23:59:59`, authors },
      deps.runGit,
    );
    if (data.defaultEmail) defaultEmails.push(data.defaultEmail);
    localData.set(id, data);
    repos.set(id, {
      id,
      slug,
      name: slug.split("/")[1],
      owner: slug.startsWith("local/")
        ? null
        : slug.split("/")[0].toLowerCase(),
      path: dir,
      visibility: "local",
      sources: ["git"],
    });
  }
  if (source) {
    const wanted = parseCsv(options.repos);
    const ghRepos = wanted.length
      ? wanted.map(
          (slug) =>
            source.repo(slug) ?? { nameWithOwner: slug, isPrivate: true },
        )
      : source.contributions(year);
    for (const r of ghRepos) {
      const id = r.nameWithOwner.toLowerCase();
      const owner = (
        r.owner?.login ??
        r.owner ??
        r.nameWithOwner.split("/")[0]
      ).toLowerCase();
      const prev = repos.get(id);
      if (prev) {
        prev.visibility = visibilityOf(r.isPrivate);
        prev.sources.push("gh");
      } else {
        repos.set(id, {
          id,
          slug: r.nameWithOwner,
          name: r.nameWithOwner.split("/")[1],
          owner,
          path: null,
          visibility: visibilityOf(r.isPrivate),
          sources: ["gh"],
        });
      }
    }
  } else if (parseCsv(options.repos).length) {
    // --repos without --gh narrows the local set.
    const keep = new Set(parseCsv(options.repos).map((s) => s.toLowerCase()));
    for (const id of [...repos.keys()]) if (!keep.has(id)) repos.delete(id);
  }
  if (!repos.size)
    throw new WrappedError(
      "No repositories: pass --dirs, --repos with --gh, or --gh.",
    );
  resolveGroups(groups, [...repos.values()], log);
  const unknown =
    source?.kind === "stats-export"
      ? [...repos.values()].filter(
          (r) => source.repo(r.slug)?.visibility_unknown,
        )
      : [];
  if (unknown.length)
    log(
      `${unknown.length} repo(s) in the stats export have no known visibility: treated as private, so generalized unless a --group says otherwise.`,
    );

  const identity = buildIdentity({
    authors,
    viewerLogin,
    defaultEmails: authors.length ? [] : defaultEmails,
  });

  // Commits (deduped by repo + sha) and PRs (deduped by repo + number).
  const commits = new Map();
  const prs = new Map();
  const releases = new Map();
  const emailsSeen = new Set();
  const inWindow = (iso) => {
    const z = zone(iso);
    return z && z.year >= firstYear && z.year <= year;
  };
  const addCommit = (repoId, c) => {
    const key = `${repoId}@${c.sha}`;
    if (commits.has(key) || !inWindow(c.date)) return;
    const coAuthors = parseCoAuthors(c.body);
    for (const e of [
      c.author_email,
      c.committer_email,
      ...(c.extra_author_emails ?? []),
      ...coAuthors.map((x) => x.email),
    ]) {
      if (e) emailsSeen.add(e);
    }
    const via =
      identity.matchesCommit(c) ??
      ((c.extra_author_emails ?? []).some(identity.matchesEmail)
        ? "co-author"
        : null);
    if (!via) return;
    commits.set(key, {
      repo: repoId,
      sha: c.sha,
      date: c.date,
      author_email: c.author_email,
      subject: c.subject,
      files: c.files ?? [],
      agents: agentsIn(coAuthors),
      via,
    });
  };
  const addPr = (pr) => {
    const key = `${pr.repo}#${pr.number}`;
    if (!pr.merged_at || !inWindow(pr.merged_at)) return;
    const prev = prs.get(key);
    const mine =
      identity.matchesLogin(pr.author) ||
      identity.matchesLogin(pr.merged_by) ||
      (pr.local_author_email && identity.matchesEmail(pr.local_author_email)) ||
      pr.commits.some((c) => identity.matchesCommit(c));
    if (!mine && !prev) return;
    const agentNames = uniq([
      ...pr.commits.flatMap((c) => agentsIn(parseCoAuthors(c.body))),
      ...agentsIn(parseCoAuthors(pr.body)),
    ]);
    if (prev) {
      // gh data wins over a local squash commit; keep the union of evidence.
      if (pr.source === "gh") {
        prs.set(key, {
          ...pr,
          agents: uniq([...prev.agents, ...agentNames]),
          commit_shas: uniq([
            ...prev.commit_shas,
            ...pr.commits.map((c) => c.sha),
          ]),
        });
      } else {
        prev.agents = uniq([...prev.agents, ...agentNames]);
        prev.commit_shas = uniq([
          ...prev.commit_shas,
          ...pr.commits.map((c) => c.sha),
        ]);
      }
      return;
    }
    prs.set(key, {
      ...pr,
      agents: agentNames,
      commit_shas: pr.commits.map((c) => c.sha),
    });
  };

  for (const [id, data] of localData) {
    for (const c of data.commits) addCommit(id, c);
    for (const pr of prsFromLocal(data.commits, id)) addPr(pr);
    for (const t of data.tags) {
      if (inWindow(t.date))
        releases.set(`${id}@${t.tag}`, {
          repo: id,
          tag: t.tag,
          date: t.date,
          source: "git",
        });
    }
  }
  if (source) {
    for (const repo of repos.values()) {
      if (!repo.sources.includes("gh")) continue;
      const handles = authors.filter((a) => !a.includes("@"));
      const raw = source.pulls(repo.slug, {
        since: `${firstYear}-01-01`,
        until: `${year}-12-31`,
        authors: handles,
      });
      for (const p of raw) {
        const pr = normalizePr(p, repo.id, "gh");
        addPr(pr);
        if (prs.has(`${repo.id}#${pr.number}`)) {
          for (const c of pr.commits) {
            addCommit(repo.id, {
              ...c,
              files: localData.has(repo.id) ? [] : [],
            });
          }
        }
      }
      for (const r of source.releases(repo.slug) ?? []) {
        if (r.publishedAt && inWindow(r.publishedAt)) {
          releases.set(`${repo.id}@${r.tagName}`, {
            repo: repo.id,
            tag: r.tagName,
            date: r.publishedAt,
            name: r.name ?? "",
            source: "gh",
          });
        }
      }
    }
  }

  // Languages come from local numstat when there is a clone, else from PR file lists.
  const prList = [...prs.values()].sort((a, b) =>
    a.merged_at.localeCompare(b.merged_at),
  );
  for (const pr of prList) {
    pr.files_from = localData.has(pr.repo) ? "git" : "gh";
  }

  // Cutoff: today for the current year, else the last activity in the year.
  let cutoff = options.cutoff ? String(options.cutoff) : null;
  if (cutoff && !/^\d{2}-\d{2}$/.test(cutoff))
    throw new WrappedError("--cutoff must be MM-DD");
  if (!cutoff) {
    if (year === zone(now.toISOString())?.year)
      cutoff = zone(now.toISOString()).md;
    else {
      const dates = [
        ...prList.map((p) => p.merged_at),
        ...[...commits.values()].map((c) => c.date),
      ]
        .map((d) => zone(d))
        .filter((z) => z && z.year === year)
        .map((z) => z.md)
        .sort();
      cutoff = dates.length ? dates[dates.length - 1] : "12-31";
    }
  }

  const repoList = [...repos.values()].sort((a, b) => a.id.localeCompare(b.id));
  for (const repo of repoList) {
    const group = groups.find((g) => matchSelector(g.selector, repo));
    repo.group = group?.slug ?? null;
    repo.privacy =
      group?.privacy ??
      defaultPrivacy ??
      (repo.visibility === "public" ? "full" : "generalized");
  }

  const raw = {
    schema_version: SCHEMA_VERSION,
    kind: "code-wrapped-raw-context",
    local_only: true,
    year,
    first_year: firstYear,
    // Earlier years the source holds nothing for: shown as not collected.
    years_not_collected: yearsNotCollected,
    cutoff,
    timezone,
    generated_at: now.toISOString(),
    identity: { emails: identity.emails, logins: identity.logins },
    groups,
    default_privacy: defaultPrivacy,
    redact_terms: parseCsv(options["redact-terms"]),
    repos: repoList,
    commits: [...commits.values()].sort((a, b) => a.date.localeCompare(b.date)),
    prs: prList.map((p) => ({
      repo: p.repo,
      number: p.number,
      title: p.title,
      merged_at: p.merged_at,
      author: p.author,
      merged_by: p.merged_by,
      head_ref: p.head_ref,
      labels: p.labels,
      milestone: p.milestone,
      files: p.files_from === "gh" ? p.files : [],
      commit_shas: p.commit_shas,
      agents: p.agents,
      source: p.source,
    })),
    releases: [...releases.values()].sort((a, b) =>
      a.date.localeCompare(b.date),
    ),
    emails_seen: [...emailsSeen].sort(),
  };
  raw.builds = clusterBuilds(raw, zone);
  ensureDir(options.out);
  writeJson(path.join(options.out, "raw_context.json"), raw);
  return raw;
}

// -------------------------------------------------------------- build clusters

const CONVENTIONAL_RE = /^(\w+)(?:\(([^)]+)\))?!?:\s*(.+)$/;
const GENERIC_LABELS = new Set([
  "bug",
  "enhancement",
  "feature",
  "chore",
  "documentation",
  "docs",
  "dependencies",
  "deps",
  "ci",
  "test",
  "tests",
  "refactor",
  "security",
  "good first issue",
  "help wanted",
  "wip",
  "ready",
  "automerge",
]);
const STOPWORDS = new Set(
  (
    "a an and the to of for in on at by with from into via add adds added fix fixes fixed update updates updated " +
    "remove removes removed use uses make makes when not no new more less support improve improves bump " +
    "refactor clean cleanup handle handles allow allows show shows set sets get gets move moves rename " +
    "it its is are be can should after before only also all any each per this that them their our your " +
    "test tests docs doc readme chore wip ci build release version deps dependency dependencies"
  ).split(" "),
);

function titleTokens(title) {
  return String(title)
    .toLowerCase()
    .replace(/[`'"()[\]{}#:.,!?]/g, " ")
    .split(/[\s/_-]+/)
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t) && !/^\d+$/.test(t));
}

/**
 * Groups this year's merged PRs into candidate shipped builds: by milestone,
 * conventional-commit scope, a specific label, or a shared title word, and
 * attaches the repo's release tags. Fix/chore singletons are not builds.
 */
export function clusterBuilds(raw, zone = makeZoner(raw.timezone)) {
  const year = raw.year;
  const thisYear = raw.prs.filter((p) => zone(p.merged_at)?.year === year);
  const byRepo = new Map();
  for (const pr of thisYear) {
    if (!byRepo.has(pr.repo)) byRepo.set(pr.repo, []);
    byRepo.get(pr.repo).push(pr);
  }
  const clusters = [];
  for (const [repo, list] of byRepo) {
    const freq = new Map();
    for (const pr of list)
      for (const t of uniq(
        titleTokens(pr.title.replace(CONVENTIONAL_RE, "$3")),
      ))
        freq.set(t, (freq.get(t) ?? 0) + 1);
    const map = new Map();
    for (const pr of list) {
      const conv = CONVENTIONAL_RE.exec(pr.title);
      const type = conv ? conv[1].toLowerCase() : null;
      const text = conv ? conv[3] : pr.title;
      const label = pr.labels.find((l) => !GENERIC_LABELS.has(l.toLowerCase()));
      let key;
      let keyLabel;
      if (pr.milestone)
        [key, keyLabel] = [
          `milestone:${pr.milestone.toLowerCase()}`,
          pr.milestone,
        ];
      else if (conv && conv[2])
        [key, keyLabel] = [`scope:${conv[2].toLowerCase()}`, conv[2]];
      else if (label) [key, keyLabel] = [`label:${label.toLowerCase()}`, label];
      else {
        const shared = titleTokens(text)
          .filter((t) => (freq.get(t) ?? 0) >= 2)
          .sort(
            (a, b) =>
              (freq.get(b) ?? 0) - (freq.get(a) ?? 0) || a.localeCompare(b),
          )[0];
        [key, keyLabel] = shared
          ? [`word:${shared}`, shared]
          : [`pr:${pr.number}`, text];
      }
      if (!map.has(key))
        map.set(key, {
          repo,
          key,
          key_label: keyLabel,
          prs: [],
          feats: 0,
          fixes: 0,
        });
      const c = map.get(key);
      c.prs.push(pr);
      if (
        type === "feat" ||
        (!type &&
          /^(add|build|ship|launch|introduce|new|create|implement|support)\b/i.test(
            text,
          ))
      )
        c.feats += 1;
      if (
        type === "fix" ||
        /^(fix|bump|chore|docs?|test|ci|refactor|revert)\b/i.test(text) ||
        (type && type !== "feat")
      )
        c.fixes += 1;
    }
    for (const c of map.values()) {
      if (c.prs.length < 2 && c.feats === 0) continue;
      clusters.push(c);
    }
  }
  const releasesThisYear = raw.releases.filter(
    (r) => zone(r.date)?.year === year,
  );
  const builds = clusters.map((c) => {
    const dates = c.prs.map((p) => p.merged_at).sort();
    const first = zone(dates[0]).date;
    const last = zone(dates[dates.length - 1]).date;
    const rel = releasesThisYear.filter(
      (r) =>
        r.repo === c.repo &&
        zone(r.date).date >= first &&
        zone(r.date).date <= addDays(last, 14),
    );
    const lead =
      c.prs.find(
        (p) => CONVENTIONAL_RE.exec(p.title)?.[1]?.toLowerCase() === "feat",
      ) ?? c.prs[0];
    return {
      repo: c.repo,
      key: c.key,
      key_label: c.key_label,
      title: lead.title.replace(CONVENTIONAL_RE, "$3"),
      pr_numbers: c.prs.map((p) => p.number),
      pr_titles: c.prs.map((p) => p.title),
      pr_count: c.prs.length,
      first,
      last,
      releases: rel.map((r) => r.tag),
      agent_prs: c.prs.filter((p) => p.agents.length).length,
      score: c.prs.length * 2 + c.feats + rel.length * 3,
    };
  });
  // A repo that ships by tags alone still gets a build.
  for (const repo of uniq(releasesThisYear.map((r) => r.repo))) {
    if (builds.some((b) => b.repo === repo)) continue;
    const rel = releasesThisYear.filter((r) => r.repo === repo);
    builds.push({
      repo,
      key: "releases",
      key_label: "releases",
      title: `${rel.length} releases`,
      pr_numbers: [],
      pr_titles: [],
      pr_count: 0,
      first: zone(rel[0].date).date,
      last: zone(rel[rel.length - 1].date).date,
      releases: rel.map((r) => r.tag),
      agent_prs: 0,
      score: rel.length * 3,
    });
  }
  builds.sort(
    (a, b) =>
      b.score - a.score ||
      a.first.localeCompare(b.first) ||
      a.repo.localeCompare(b.repo),
  );
  return builds.map((b, i) => ({ id: `b${i + 1}`, ...b }));
}

function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d) + n * 86400000);
  return `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())}`;
}

// --------------------------------------------------------------- languages

const LANGUAGE_BY_EXT = {
  ts: "TypeScript",
  tsx: "TypeScript",
  mts: "TypeScript",
  cts: "TypeScript",
  js: "JavaScript",
  jsx: "JavaScript",
  mjs: "JavaScript",
  cjs: "JavaScript",
  py: "Python",
  pyi: "Python",
  rb: "Ruby",
  go: "Go",
  rs: "Rust",
  java: "Java",
  kt: "Kotlin",
  kts: "Kotlin",
  swift: "Swift",
  m: "Objective-C",
  mm: "Objective-C",
  c: "C",
  h: "C",
  cc: "C++",
  cpp: "C++",
  hpp: "C++",
  cxx: "C++",
  cs: "C#",
  fs: "F#",
  php: "PHP",
  scala: "Scala",
  ex: "Elixir",
  exs: "Elixir",
  erl: "Erlang",
  clj: "Clojure",
  dart: "Dart",
  lua: "Lua",
  r: "R",
  jl: "Julia",
  hs: "Haskell",
  ml: "OCaml",
  zig: "Zig",
  nim: "Nim",
  sh: "Shell",
  bash: "Shell",
  zsh: "Shell",
  fish: "Shell",
  ps1: "PowerShell",
  css: "CSS",
  scss: "CSS",
  sass: "CSS",
  less: "CSS",
  html: "HTML",
  htm: "HTML",
  vue: "Vue",
  svelte: "Svelte",
  sql: "SQL",
  md: "Markdown",
  mdx: "Markdown",
  tf: "HCL",
  hcl: "HCL",
  sol: "Solidity",
};
const SKIP_PATHS =
  /(^|\/)(node_modules|vendor|dist|build|\.next|coverage)\/|(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|Cargo\.lock|poetry\.lock|uv\.lock|go\.sum)$|\.(min\.js|map|snap|lock|svg|png|jpe?g|gif|webp|ico|pdf|woff2?)$/i;

export function languageOf(filePath) {
  if (SKIP_PATHS.test(filePath)) return null;
  const base = filePath.split("/").pop() ?? "";
  if (/^Dockerfile/i.test(base)) return "Dockerfile";
  const ext = base.includes(".") ? base.split(".").pop().toLowerCase() : "";
  return LANGUAGE_BY_EXT[ext] ?? null;
}

// ------------------------------------------------------------ edition stats

function zoneEvents(list, key, zone) {
  return list.map((item) => ({ item, z: zone(item[key]) })).filter((e) => e.z);
}

/**
 * Aggregates for one edition. `edition.repos` maps repo id -> { privacy,
 * label } where label is the name shown (full), an alias (generalized) or
 * null (metrics-only).
 */
export function computeEditionStats(raw, edition) {
  const zone = makeZoner(raw.timezone);
  const Y = raw.year;
  const [cm, cd] = raw.cutoff.split("-").map(Number);
  const ids = new Set(Object.keys(edition.repos));
  const prs = zoneEvents(
    raw.prs.filter((p) => ids.has(p.repo)),
    "merged_at",
    zone,
  );
  const commits = zoneEvents(
    raw.commits.filter((c) => ids.has(c.repo)),
    "date",
    zone,
  );
  const releases = zoneEvents(
    raw.releases.filter((r) => ids.has(r.repo)),
    "date",
    zone,
  );
  const prsY = prs.filter((e) => e.z.year === Y);
  const commitsY = commits.filter((e) => e.z.year === Y);
  const unit = prsY.length ? "prs" : "commits";
  const events = unit === "prs" ? prs : commits;
  const eventsY = unit === "prs" ? prsY : commitsY;
  const inYtd = (z) => z.month < cm || (z.month === cm && z.day <= cd);

  // Same-date YTD across years.
  const byYear = {};
  for (let y = raw.first_year; y <= Y; y += 1)
    byYear[y] = events.filter((e) => e.z.year === y && inYtd(e.z)).length;
  const years = Object.keys(byYear).map(Number);
  while (years.length > 1 && byYear[years[0]] === 0)
    delete byYear[years.shift()];
  // Years the source never collected: no count, so nothing compares to them.
  const notCollected = (raw.years_not_collected ?? []).filter((y) => y < Y);
  const current = byYear[Y] ?? 0;
  const previous = notCollected.includes(Y - 1) ? null : (byYear[Y - 1] ?? 0);
  const cutoffDoy = dayOfYear(Y, cm, cd);

  // Calendar, streak, weekday, week, hour.
  const daily = Array.from({ length: daysInYear(Y) }, () => 0);
  const weekday = [0, 0, 0, 0, 0, 0, 0];
  const hours = Array.from({ length: 24 }, () => 0);
  const weeks = new Map();
  for (const e of eventsY) {
    const doy = dayOfYear(Y, e.z.month, e.z.day);
    daily[doy] += 1;
    weekday[e.z.weekday] += 1;
    hours[e.z.hour] += 1;
    const start = doy - e.z.weekday;
    if (!weeks.has(start)) weeks.set(start, [0, 0, 0, 0, 0, 0, 0]);
    weeks.get(start)[e.z.weekday] += 1;
  }
  let best = { days: 0, start: null, end: null };
  let run = 0;
  for (let d = 0; d < daily.length; d += 1) {
    run = daily[d] > 0 ? run + 1 : 0;
    if (run > best.days) best = { days: run, start: d - run + 1, end: d };
  }
  const topWeekday = weekday.indexOf(Math.max(...weekday));
  let bigWeek = { count: 0, start: null, by_day: [0, 0, 0, 0, 0, 0, 0] };
  for (const [start, byDay] of [...weeks.entries()].sort(
    (a, b) => a[0] - b[0],
  )) {
    const count = byDay.reduce((a, b) => a + b, 0);
    if (count > bigWeek.count) bigWeek = { count, start, by_day: byDay };
  }
  const peakHour = hours.indexOf(Math.max(...hours));
  const total = eventsY.length;

  // Languages: local numstat where there is a clone, else PR file lists.
  const lines = new Map();
  const addFiles = (files) => {
    for (const [file, add, del] of files ?? []) {
      const lang = languageOf(file);
      if (lang) lines.set(lang, (lines.get(lang) ?? 0) + add + del);
    }
  };
  for (const e of commitsY) addFiles(e.item.files);
  for (const e of prsY) addFiles(e.item.files);
  const totalLines = [...lines.values()].reduce((a, b) => a + b, 0);
  const langs = [...lines.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  );
  const topLangs = langs
    .slice(0, 5)
    .map(([name, n]) => ({ name, lines: n, share_pct: pct(n, totalLines) }));
  const restLines = langs.slice(5).reduce((a, [, n]) => a + n, 0);
  if (restLines > 0)
    topLangs.push({
      name: "Other",
      lines: restLines,
      share_pct: pct(restLines, totalLines),
    });

  // Agents.
  const agentPrs = prsY.filter((e) => e.item.agents.length);
  const agentCommits = commitsY.filter((e) => e.item.agents.length);
  const agentCounts = new Map();
  for (const e of [...agentPrs, ...agentCommits])
    for (const a of e.item.agents)
      agentCounts.set(a, (agentCounts.get(a) ?? 0) + 1);

  // Releases.
  const relY = releases.filter((e) => e.z.year === Y);
  const relByMonth = Array.from({ length: 12 }, () => 0);
  for (const e of relY) relByMonth[e.z.month - 1] += 1;
  const relLabels = relY
    .filter((e) => edition.repos[e.item.repo].privacy === "full")
    .map((e) => ({ tag: e.item.tag, month: e.z.month - 1 }));

  // Where the work went: named tracks, aliases, and one unnamed belt.
  const unitByRepo = new Map();
  for (const e of eventsY)
    unitByRepo.set(e.item.repo, (unitByRepo.get(e.item.repo) ?? 0) + 1);
  const tracks = [];
  let belt = 0;
  for (const [id, info] of Object.entries(edition.repos)) {
    const n = unitByRepo.get(id) ?? 0;
    if (!n) continue;
    if (info.privacy === "metrics-only") belt += n;
    else
      tracks.push({
        label: info.label,
        kind: info.privacy === "full" ? "named" : "alias",
        count: n,
        share_pct: pct(n, total),
      });
  }
  tracks.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  if (belt)
    tracks.push({
      label: null,
      kind: "belt",
      count: belt,
      share_pct: pct(belt, total),
    });
  tracks.forEach((t, i) => (t.id = `t${i + 1}`));

  // Builds: full keeps titles; generalized keeps only shape; metrics-only adds to the count only.
  const buildsY = raw.builds.filter((b) => ids.has(b.repo));
  const builds = buildsY
    .filter((b) => edition.repos[b.repo].privacy !== "metrics-only")
    .map((b) => {
      const info = edition.repos[b.repo];
      const full = info.privacy === "full";
      return {
        id: b.id,
        title: full ? cleanTitle(b.title) : null,
        label: full ? b.key_label : null,
        track: info.label,
        privacy: info.privacy,
        pr_count: b.pr_count,
        agent_prs: b.agent_prs,
        release_count: b.releases.length,
        releases: full ? b.releases : [],
        first: b.first,
        last: b.last,
        span_label: spanLabel(b.first, b.last),
      };
    });

  const top = tracks.find((t) => t.kind !== "belt");
  return {
    shipping_unit: unit,
    unit_label: unit === "prs" ? "pull requests" : "commits",
    totals: {
      merged_prs: prsY.length,
      commits: commitsY.length,
      shipped_builds: buildsY.length,
      releases: relY.length,
      codebases: unitByRepo.size,
      active_days: daily.filter((n) => n > 0).length,
    },
    ytd: {
      cutoff: raw.cutoff,
      by_year: byYear,
      not_collected: notCollected,
      current,
      previous,
      pace:
        previous !== null && previous > 0 ? round1(current / previous) : null,
      days_to_go: daysInYear(Y) - 1 - cutoffDoy,
    },
    releases: {
      total: relY.length,
      by_month: relByMonth,
      labels: relLabels,
      every_n_days: relY.length
        ? Math.max(1, Math.round((cutoffDoy + 1) / relY.length))
        : null,
    },
    streak: {
      days: best.days,
      start: best.start === null ? null : dateFromDoy(Y, best.start),
      end: best.end === null ? null : dateFromDoy(Y, best.end),
      start_label:
        best.start === null ? null : shortDate(dateFromDoy(Y, best.start)),
      end_label: best.end === null ? null : shortDate(dateFromDoy(Y, best.end)),
    },
    calendar: { daily },
    weekday: {
      counts: weekday,
      shares_pct: weekday.map((n) => pct(n, total)),
      top_index: topWeekday,
      top_name: WEEKDAY_NAMES[topWeekday],
      top_share_pct: pct(weekday[topWeekday], total),
    },
    biggest_week: {
      count: bigWeek.count,
      start: bigWeek.start === null ? null : dateFromDoy(Y, bigWeek.start),
      start_label:
        bigWeek.start === null
          ? null
          : shortDate(dateFromDoy(Y, bigWeek.start)),
      by_day: bigWeek.by_day,
    },
    hours: {
      counts: hours,
      peak_hour: peakHour,
      peak_label: hourLabel(peakHour),
      peak_share_pct: pct(hours[peakHour], total),
      after_9pm_pct: pct(
        hours.slice(21).reduce((a, b) => a + b, 0),
        total,
      ),
    },
    languages: {
      list: topLangs,
      top_name: topLangs[0]?.name ?? null,
      top_share_pct: topLangs[0]?.share_pct ?? 0,
      second_name: topLangs[1]?.name ?? null,
      second_share_pct: topLangs[1]?.share_pct ?? 0,
    },
    agents: {
      merged_prs_with_agent: agentPrs.length,
      share_pct: pct(agentPrs.length, prsY.length),
      commits_with_agent: agentCommits.length,
      commit_share_pct: pct(agentCommits.length, commitsY.length),
      names: [...agentCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([n]) => n),
    },
    tracks,
    where: {
      top_label: top?.label ?? null,
      top_share_pct: top?.share_pct ?? 0,
    },
    builds,
  };
}

/** PR and SHA references add nothing to a slide and trip the leak scan. */
function cleanTitle(title) {
  return String(title)
    .replace(/\s*\(?#\d+\)?/g, "")
    .replace(/\b[0-9a-f]{7,40}\b/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function spanLabel(first, last) {
  const a = Number(first.slice(5, 7)) - 1;
  const b = Number(last.slice(5, 7)) - 1;
  return a === b
    ? `in ${MONTH_NAMES[a]}`
    : `${MONTH_NAMES[a]} to ${MONTH_NAMES[b]}`;
}

// ------------------------------------------------------------------ sanitize

/** Short repo names too generic to forbid on their own (the slug is still forbidden). */
const GENERIC_NAMES = new Set(
  (
    "api app apps web www site website docs doc blog backend frontend server client infra core mobile ios android " +
    "cli sdk lib libs tools scripts monorepo platform service services worker workers ui design data dotfiles " +
    "config configs notes test tests demo example examples home main dev staging prod"
  ).split(" "),
);

export function termVariants(term) {
  const t = String(term).trim().toLowerCase();
  if (!t) return [];
  const words = t.split(/[-_\s.]+/).filter(Boolean);
  const out = new Set([t]);
  if (words.length > 1) {
    out.add(words.join("-"));
    out.add(words.join("_"));
    out.add(words.join(" "));
    out.add(words.join(""));
  }
  return [...out].filter((v) => v.length >= 3);
}

function aliasLetters(i) {
  return (
    String.fromCharCode(65 + (i % 26)) +
    (i >= 26 ? String(Math.floor(i / 26)) : "")
  );
}

function titleCase(s) {
  return String(s).replace(/(^|[\s-])(\w)/g, (_, a, b) => a + b.toUpperCase());
}

/** Plans the editions: one "all" edition, or one per group with --split-by-group. */
export function planEditions(raw, { splitByGroup = false } = {}) {
  const groups = raw.groups ?? [];
  const groupByRepo = new Map(raw.repos.map((r) => [r.id, r.group]));
  const sets = [];
  if (splitByGroup) {
    for (const g of groups) {
      const repos = raw.repos.filter((r) => groupByRepo.get(r.id) === g.slug);
      if (repos.length) sets.push({ slug: g.slug, name: g.name, repos });
    }
    const rest = raw.repos.filter((r) => !r.group);
    if (rest.length)
      sets.push({
        slug: groups.some((g) => g.slug === "other") ? "other-repos" : "other",
        name: "other",
        repos: rest,
      });
  } else {
    sets.push({ slug: "all", name: "all", repos: raw.repos });
  }
  return sets.map((set) => {
    const repos = {};
    const counts = new Map();
    for (const r of set.repos) {
      const key = r.group ?? "";
      counts.set(
        key,
        (counts.get(key) ?? 0) + (r.privacy === "generalized" ? 1 : 0),
      );
    }
    const activity = (id) =>
      raw.prs.filter((p) => p.repo === id).length +
      raw.commits.filter((c) => c.repo === id).length;
    const used = new Map();
    const names = set.repos.map((r) => r.name.toLowerCase());
    for (const r of [...set.repos].sort(
      (a, b) => activity(b.id) - activity(a.id) || a.id.localeCompare(b.id),
    )) {
      let label = null;
      if (r.privacy === "full")
        label =
          names.filter((n) => n === r.name.toLowerCase()).length > 1
            ? r.slug
            : r.name;
      if (r.privacy === "generalized") {
        const group = raw.groups.find((g) => g.slug === r.group);
        const key = r.group ?? "";
        const n = used.get(key) ?? 0;
        used.set(key, n + 1);
        if (group && counts.get(key) === 1) label = titleCase(group.name);
        else
          label = `${group ? titleCase(group.name) : "Track"} ${aliasLetters(n)}`;
      }
      repos[r.id] = {
        privacy: r.privacy,
        label,
        visibility: r.visibility,
        group: r.group,
      };
    }
    const all = Object.values(repos);
    const publicOnly =
      all.length > 0 && all.every((r) => r.visibility === "public");
    const modes = uniq(all.map((r) => r.privacy)).sort();
    const scopeHead =
      set.slug === "all"
        ? "ALL REPOS"
        : publicOnly
          ? "PUBLIC REPOS ONLY"
          : `${set.name.toUpperCase()} REPOS`;
    const scopeTail = modes.includes("generalized")
      ? "NAMES GENERALIZED"
      : modes.every((m) => m === "full")
        ? "FULL NAMES"
        : "COUNTS ONLY";
    return {
      slug: set.slug,
      name: set.name,
      repos,
      public_only: publicOnly,
      privacy_modes: modes,
      scope_line: `${scopeHead} · ${scopeTail}`,
    };
  });
}

const MAX_FORBIDDEN_PATHS = 20000;

/** Every token that must not appear in a deck for this edition. */
export function buildRedactionManifest(raw, edition) {
  const terms = new Map();
  const addTerm = (term, reason) => {
    for (const v of termVariants(term)) if (!terms.has(v)) terms.set(v, reason);
  };
  const inEdition = (id) => Boolean(edition.repos[id]);
  const fullRepos = raw.repos.filter(
    (r) => inEdition(r.id) && edition.repos[r.id].privacy === "full",
  );
  const hidden = raw.repos.filter(
    (r) => !inEdition(r.id) || edition.repos[r.id].privacy !== "full",
  );
  const fullOwners = new Set(fullRepos.map((r) => r.owner).filter(Boolean));
  const logins = new Set(raw.identity.logins);
  const skippedGeneric = [];
  for (const r of hidden) {
    const why = inEdition(r.id)
      ? `${edition.repos[r.id].privacy} repo`
      : "repo outside this edition";
    addTerm(r.slug, `${why} slug`);
    if (r.owner) addTerm(`${r.owner}-${r.name}`, `${why} slug`);
    if (GENERIC_NAMES.has(r.name.toLowerCase()))
      skippedGeneric.push(r.name.toLowerCase());
    else addTerm(r.name, `${why} name`);
    if (r.owner && !fullOwners.has(r.owner) && !logins.has(r.owner))
      addTerm(r.owner, "org of a hidden repo");
  }
  for (const t of raw.redact_terms ?? []) addTerm(t, "--redact-terms");

  // A term inside a name this edition shows on purpose cannot be enforced.
  const allowed = [
    ...fullRepos.flatMap((r) => [r.slug.toLowerCase(), r.name.toLowerCase()]),
    ...Object.values(edition.repos)
      .map((r) => (r.label ?? "").toLowerCase())
      .filter(Boolean),
  ];
  const dropped = [];
  for (const term of [...terms.keys()]) {
    if (terms.get(term) === "--redact-terms") continue;
    const re = new RegExp(`(?<![a-z0-9])${escapeRegExp(term)}(?![a-z0-9])`);
    if (allowed.some((a) => re.test(a))) {
      terms.delete(term);
      dropped.push(term);
    }
  }

  const emails = uniq(
    [...raw.identity.emails, ...raw.emails_seen].map((e) => e.toLowerCase()),
  ).sort();
  const absPaths = uniq(
    [...raw.repos.map((r) => r.path).filter(Boolean), os.homedir()].map((p) =>
      path.resolve(p).replace(/\\/g, "/").toLowerCase(),
    ),
  ).filter((p) => p.length > 3);
  const hiddenIds = new Set(hidden.map((r) => r.id));
  const files = new Set();
  for (const c of raw.commits)
    if (hiddenIds.has(c.repo))
      for (const [f] of c.files)
        if (f.includes("/")) files.add(f.toLowerCase());
  for (const p of raw.prs)
    if (hiddenIds.has(p.repo))
      for (const [f] of p.files)
        if (f.includes("/")) files.add(f.toLowerCase());
  const branchNames = uniq(
    raw.prs
      .filter(
        (p) =>
          hiddenIds.has(p.repo) &&
          p.head_ref.length >= 6 &&
          /[-/_]/.test(p.head_ref),
      )
      .map((p) => p.head_ref.toLowerCase()),
  );
  for (const b of branchNames)
    if (!terms.has(b)) terms.set(b, "branch name of a hidden repo");
  const shaPrefixes = uniq([
    ...raw.commits
      .filter((c) => hiddenIds.has(c.repo))
      .map((c) => c.sha.slice(0, 7).toLowerCase()),
    ...raw.prs
      .filter((p) => hiddenIds.has(p.repo))
      .flatMap((p) =>
        p.commit_shas.map((s) => String(s).slice(0, 7).toLowerCase()),
      ),
  ]).sort();
  const strict = edition.privacy_modes.some((m) => m !== "full");
  return {
    schema_version: SCHEMA_VERSION,
    edition: edition.slug,
    terms: [...terms.entries()]
      .map(([term, reason]) => ({ term, reason }))
      .sort((a, b) => a.term.localeCompare(b.term)),
    emails,
    paths: {
      absolute: absPaths,
      files: [...files].sort().slice(0, MAX_FORBIDDEN_PATHS),
    },
    sha_prefixes: shaPrefixes,
    regexes: strict
      ? [
          {
            name: "pr-number",
            pattern: "(?<![\\w&/#])#\\d{1,6}(?!\\w)",
            flags: "g",
          },
          {
            name: "git-sha",
            pattern:
              "(?<![\\w#])(?=[0-9a-f]*[a-f])(?=[0-9a-f]*\\d)[0-9a-f]{7,40}(?![\\w])",
            flags: "g",
          },
        ]
      : [],
    skipped_generic_names: uniq(skippedGeneric).sort(),
    dropped_overlapping_terms: dropped.sort(),
  };
}

/** Builds a scanner for one redaction manifest. scan(text, {where, colorSafe}) -> findings. */
export function createLeakScanner(manifest) {
  const termList = uniq(
    (manifest?.terms ?? []).map((t) => t.term.toLowerCase()),
  ).sort((a, b) => b.length - a.length);
  const reasons = new Map(
    (manifest?.terms ?? []).map((t) => [t.term.toLowerCase(), t.reason]),
  );
  const termRe = termList.length
    ? new RegExp(
        `(?<![a-z0-9])(?:${termList.map(escapeRegExp).join("|")})(?![a-z0-9])`,
        "gi",
      )
    : null;
  const emails = new Set((manifest?.emails ?? []).map((e) => e.toLowerCase()));
  const absPaths = manifest?.paths?.absolute ?? [];
  const files = new Set(manifest?.paths?.files ?? []);
  const shaPrefixes = new Set(manifest?.sha_prefixes ?? []);
  const regexes = (manifest?.regexes ?? []).map((r) => ({
    name: r.name,
    re: new RegExp(r.pattern, r.flags.includes("g") ? r.flags : `${r.flags}g`),
  }));
  return function scan(
    text,
    { where = "text", colorSafe = false, geometry = false } = {},
  ) {
    const findings = [];
    if (!text) return findings;
    const lower = text.toLowerCase();
    const add = (rule, match, detail) =>
      findings.push({ check: "leak", rule, match, where, detail });
    if (termRe)
      for (const m of text.matchAll(termRe))
        add("term", m[0], reasons.get(m[0].toLowerCase()) ?? "forbidden term");
    for (const m of text.matchAll(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)) {
      if (emails.has(m[0].toLowerCase()))
        add("email", m[0], "author or committer email");
    }
    const slashed = lower.replace(/\\/g, "/");
    for (const p of absPaths)
      if (slashed.includes(p)) add("path", p, "local filesystem path");
    if (files.size) {
      for (const m of slashed.matchAll(/[a-z0-9_.~-]+(?:\/[a-z0-9_.-]+)+/g)) {
        const token = m[0];
        const parts = token.split("/");
        for (let i = 0; i < parts.length - 1; i += 1) {
          const tail = parts.slice(i).join("/");
          if (files.has(tail)) {
            add("path", tail, "file path from a hidden repo");
            break;
          }
        }
      }
    }
    // Drawing coordinates (path data, points) are numbers, not references.
    const codeSafe = geometry
      ? ""
      : colorSafe
        ? text.replace(/#[0-9a-fA-F]{3,8}(?![\w])/g, " ")
        : text;
    for (const { name, re } of regexes) {
      re.lastIndex = 0;
      for (const m of codeSafe.matchAll(re))
        add(
          name,
          m[0],
          name === "pr-number" ? "pull request number" : "commit SHA",
        );
    }
    if (shaPrefixes.size) {
      for (const m of codeSafe.matchAll(/(?<![\w#])[0-9a-f]{7,40}(?![\w])/g)) {
        if (
          shaPrefixes.has(m[0].slice(0, 7)) &&
          !regexes.some((r) => r.name === "git-sha")
        )
          add("git-sha", m[0], "commit SHA from a hidden repo");
      }
    }
    return findings;
  };
}

function collectStrings(value, out = []) {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const v of value) collectStrings(v, out);
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      out.push(k);
      collectStrings(v, out);
    }
  }
  return out;
}

/**
 * Writes one isolated edition per group (or one "all" edition):
 * deck-stats.json, redaction_manifest.json and, when private work is
 * generalized, a local-only generalization_brief.json.
 */
export function sanitize(options = {}) {
  const runDir = options["run-dir"] ?? options.runDir;
  if (!runDir) throw new WrappedError("sanitize needs --run-dir <dir>");
  const raw = readJson(path.join(runDir, "raw_context.json"));
  const editions = planEditions(raw, {
    splitByGroup: Boolean(options["split-by-group"] ?? options.splitByGroup),
  });
  const results = [];
  for (const edition of editions) {
    const dir = path.join(runDir, "editions", edition.slug);
    ensureDir(dir);
    const manifest = buildRedactionManifest(raw, edition);
    const stats = {
      schema_version: SCHEMA_VERSION,
      kind: "code-wrapped-deck-stats",
      year: raw.year,
      cutoff: raw.cutoff,
      timezone: raw.timezone,
      edition: {
        slug: edition.slug,
        name: edition.name,
        scope_line: edition.scope_line,
        public_only: edition.public_only,
        privacy_modes: edition.privacy_modes,
      },
      ...computeEditionStats(raw, edition),
    };
    // Self-check: a leak in deck-stats.json is a bug in this script, not in the deck.
    const scan = createLeakScanner(manifest);
    const leaks = collectStrings(stats).flatMap((s) =>
      scan(s, { where: "deck-stats.json" }),
    );
    if (leaks.length) {
      throw new WrappedError(
        `sanitize produced a leaking deck-stats.json for "${edition.slug}": ${leaks.map((l) => l.match).join(", ")}`,
      );
    }
    writeJson(path.join(dir, "deck-stats.json"), stats);
    writeJson(path.join(dir, "redaction_manifest.json"), manifest);
    writeJson(path.join(dir, "edition_plan.json"), {
      local_only: true,
      slug: edition.slug,
      public_only: edition.public_only,
      repos: edition.repos,
    });
    const generalized = Object.entries(edition.repos).filter(
      ([, r]) => r.privacy === "generalized",
    );
    const briefPath = path.join(dir, "generalization_brief.json");
    if (generalized.length) {
      const ids = new Set(generalized.map(([id]) => id));
      writeJson(briefPath, {
        local_only: true,
        about:
          "Real names behind each alias, so you can describe what was built in plain, high-level words. Never copy a name, title, number, path or term from here into stories.json.",
        tracks: generalized.map(([id, r]) => ({
          alias: r.label,
          repo: raw.repos.find((x) => x.id === id).slug,
        })),
        builds: raw.builds
          .filter((b) => ids.has(b.repo))
          .map((b) => ({
            id: b.id,
            track: edition.repos[b.repo].label,
            real_title: b.title,
            key_label: b.key_label,
            pr_titles: b.pr_titles.slice(0, 25),
            releases: b.releases,
          })),
      });
    } else if (fs.existsSync(briefPath)) {
      fs.rmSync(briefPath);
    }
    results.push({
      slug: edition.slug,
      dir,
      scope_line: edition.scope_line,
      privacy_modes: edition.privacy_modes,
    });
  }
  return { editions: results };
}

// ------------------------------------------------------------ stat binding

/** Looks up "a.b.c" in deck-stats. An array segment matches an element's id, else its index. */
export function resolveStat(stats, statPath) {
  let cur = stats;
  for (const seg of String(statPath).split(".")) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur)) {
      const byId = cur.find((x) => x && typeof x === "object" && x.id === seg);
      cur = byId ?? (/^\d+$/.test(seg) ? cur[Number(seg)] : undefined);
    } else if (typeof cur === "object") {
      cur = Object.hasOwn(cur, seg) ? cur[seg] : undefined;
    } else return undefined;
  }
  return cur;
}

/** Copies the value at statPath from stats into target, keeping the same path shape. */
function projectStat(target, stats, statPath) {
  const segs = String(statPath).split(".");
  let src = stats;
  let dst = target;
  for (let i = 0; i < segs.length; i += 1) {
    const seg = segs[i];
    const last = i === segs.length - 1;
    if (Array.isArray(src)) {
      const idx = src.findIndex(
        (x) => x && typeof x === "object" && x.id === seg,
      );
      const index = idx >= 0 ? idx : Number(seg);
      const next = src[index];
      if (last) dst[index] = next;
      else {
        if (dst[index] === undefined || dst[index] === null)
          dst[index] = Array.isArray(next) ? [] : idx >= 0 ? { id: seg } : {};
        dst = dst[index];
      }
      src = next;
    } else {
      const next = src?.[seg];
      if (last) dst[seg] = next;
      else {
        if (dst[seg] === undefined) dst[seg] = Array.isArray(next) ? [] : {};
        dst = dst[seg];
      }
      src = next;
    }
  }
}

const COUNTABLE = new Set(["int", "pct", "x"]);
export const STAT_FORMATS = ["int", "pct", "x", "hour", "text"];

export function formatStat(value, format = "int") {
  if (value === null || value === undefined) return "";
  switch (format) {
    case "pct":
      return `${Math.round(Number(value))}%`;
    case "x":
      return `${Number(value).toFixed(1)}×`;
    case "hour":
      return hourLabel(Number(value));
    case "text":
      return String(value);
    default:
      return Math.round(Number(value)).toLocaleString("en-US");
  }
}

function bindSpan(
  ctx,
  statPath,
  format = "int",
  { offset = 0, cls = "" } = {},
) {
  if (!STAT_FORMATS.includes(format))
    throw new WrappedError(`Unknown number format "${format}" for ${statPath}`);
  const base = resolveStat(ctx.stats, statPath);
  if (base === undefined || base === null || typeof base === "object") {
    throw new WrappedError(
      `stories.json uses "${statPath}", which deck-stats.json does not have as a value`,
    );
  }
  ctx.used.add(statPath);
  const value = offset ? Number(base) + offset : base;
  const text = formatStat(value, format);
  const count =
    COUNTABLE.has(format) && typeof base === "number"
      ? ` data-count="${Number(value)}"`
      : "";
  const off = offset ? ` data-offset="${offset}"` : "";
  const c = cls ? ` class="${cls}"` : "";
  return `<span${c} data-stat="${escapeHtml(statPath)}" data-format="${format}"${off}${count}>${escapeHtml(text)}</span>`;
}

/** Escapes copy and turns {{path|format}} into bound, audited numbers. */
function richText(ctx, text) {
  const s = String(text ?? "");
  let out = "";
  let last = 0;
  for (const m of s.matchAll(/\{\{\s*([\w.-]+)\s*(?:\|\s*(\w+)\s*)?\}\}/g)) {
    out += escapeHtml(s.slice(last, m.index));
    out += bindSpan(ctx, m[1], m[2] ?? "int");
    last = m.index + m[0].length;
  }
  return out + escapeHtml(s.slice(last));
}

// --------------------------------------------------------- custom visuals

const ALLOWED_TAGS = new Set(
  (
    "svg g path rect circle ellipse line polyline polygon text tspan defs lineargradient radialgradient stop " +
    "clippath mask pattern use symbol title desc div span p b i em strong small br ul ol li figure figcaption " +
    "code pre kbd mark sub sup"
  ).split(" "),
);
const VOID_TAGS = new Set([
  "br",
  "img",
  "hr",
  "meta",
  "link",
  "input",
  "source",
]);

/**
 * Validates author-supplied slide visual HTML/SVG: an allow-list of tags, no
 * event handlers, scripts, styles blocks, external or javascript: URLs, and
 * balanced tags so it cannot break the slide's structure.
 */
export function validateVisualHtml(html) {
  const src = String(html ?? "");
  const stack = [];
  const re =
    /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>|<|>/g;
  let m;
  while ((m = re.exec(src))) {
    if (m[0] === "<")
      throw new WrappedError("Visual HTML has a stray '<': escape it as &lt;");
    if (m[0] === ">" || m[0].startsWith("<!--")) continue;
    const [, closing, rawTag, attrs, selfClose] = m;
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag))
      throw new WrappedError(`Visual HTML may not use <${tag}>`);
    if (closing) {
      if (stack.pop() !== tag)
        throw new WrappedError(`Visual HTML closes </${tag}> out of order`);
      continue;
    }
    for (const a of attrs.matchAll(
      /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g,
    )) {
      const name = a[1].toLowerCase();
      const value = decodeEntities(a[2] ?? a[3] ?? a[4] ?? "");
      if (name.startsWith("on"))
        throw new WrappedError(`Visual HTML may not use event handler ${name}`);
      if (["src", "srcset", "action", "formaction"].includes(name))
        throw new WrappedError(
          `Visual HTML may not use ${name}; use a media visual`,
        );
      if (/^(href|xlink:href)$/.test(name) && !value.trim().startsWith("#"))
        throw new WrappedError(
          `Visual HTML links must be #fragment refs, got ${name}="${value}"`,
        );
      if (
        /javascript:|expression\s*\(|@import|url\s*\(\s*['"]?\s*(?!#)/i.test(
          value,
        )
      )
        throw new WrappedError(
          `Visual HTML attribute ${name} has a disallowed value`,
        );
    }
    if (!selfClose && !VOID_TAGS.has(tag)) stack.push(tag);
  }
  if (stack.length)
    throw new WrappedError(`Visual HTML leaves <${stack.pop()}> open`);
  return src;
}

const ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  hellip: "…",
  middot: "·",
  times: "×",
  rsquo: "’",
  lsquo: "‘",
  ldquo: "“",
  rdquo: "”",
  mdash: "—",
  ndash: "–",
};
export function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
    if (e[0] === "#") {
      const code =
        e[1] === "x" || e[1] === "X"
          ? parseInt(e.slice(2), 16)
          : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : all;
    }
    return ENTITIES[e.toLowerCase()] ?? all;
  });
}

// ----------------------------------------------------------- drawn visuals

const svgArt = (viewBox, inner, cls = "") =>
  `<svg class="art ${cls}" viewBox="${viewBox}" preserveAspectRatio="${cls.includes("bottom") ? "xMidYMax" : cls.includes("full") ? "xMidYMid slice" : "xMidYMid"}${cls.includes("full") ? "" : " meet"}" aria-hidden="true">${inner}</svg>`;
const OUT = "#1b1712";

function seeded(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 10000) / 10000;
  };
}

/** Wrapping paper: code motifs on a tile, two ribbons. Drawn behind the tag. */
function giftwrapDeco() {
  const tile = `
    <g transform="translate(14 22) rotate(-14)"><text font-family="ui-monospace,Menlo,Consolas,monospace" font-weight="800" font-size="30" fill="#f6b04a">{ }</text></g>
    <g transform="translate(70 30) rotate(10)" fill="none" stroke="#7fd0ff" stroke-width="5" stroke-linecap="round"><path d="M0 0v26M0 26c0-10 18-8 18-22"/><circle cx="0" cy="-4" r="5" fill="#1f5130"/><circle cx="18" cy="-6" r="5" fill="#1f5130"/><circle cx="0" cy="31" r="5" fill="#1f5130"/></g>
    <g transform="translate(20 84)"><circle r="13" fill="#fffaf0" stroke="${OUT}" stroke-width="2.5"/><path d="M-6 0l4 5 9-10" fill="none" stroke="${OUT}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></g>
    <g transform="translate(62 82) rotate(8)"><text font-family="ui-monospace,Menlo,Consolas,monospace" font-weight="800" font-size="26" fill="#d4f53c">&gt;_</text></g>
    <g transform="translate(104 66) rotate(32)"><path d="M0-16c8 5 9 16 6 24h-12c-3-8-2-19 6-24z" fill="#fffaf0" stroke="${OUT}" stroke-width="2"/><circle cy="-3" r="3" fill="#7fd0ff" stroke="${OUT}" stroke-width="1.5"/><path d="M-6 8l-5 6h7zM6 8l5 6h-7z" fill="#ff5a36" stroke="${OUT}" stroke-width="1.5"/><path d="M-2 10h4l-2 7z" fill="#f6b04a"/></g>`;
  return `<div class="deco">${svgArt(
    "0 0 400 712",
    `<defs><pattern id="wrap-tile" width="124" height="118" patternUnits="userSpaceOnUse" patternTransform="rotate(-8)">${tile}</pattern></defs>
     <rect width="400" height="712" fill="#1f5130"/>
     <g class="an drift"><rect x="-140" y="-140" width="680" height="1000" fill="url(#wrap-tile)"/></g>
     <rect x="176" y="0" width="48" height="712" fill="#ff5a36"/><rect x="186" y="0" width="7" height="712" fill="#ff8a6b"/>
     <rect x="0" y="430" width="400" height="44" fill="#ff5a36"/><rect x="0" y="438" width="400" height="6" fill="#ff8a6b"/>`,
    "full",
  )}</div>`;
}

function parcelsArt(n) {
  const k = Math.max(1, Math.min(n, 15));
  let rows = 1;
  while ((rows * (rows + 1)) / 2 < k) rows += 1;
  const W = 60;
  const H = 46;
  const width = rows * W + 24;
  const height = rows * H + 30;
  let placed = 0;
  let boxes = "";
  for (let r = 0; r < rows && placed < k; r += 1) {
    const inRow = Math.min(rows - r, k - placed);
    const x0 = 12 + (width - 24 - inRow * W) / 2;
    for (let c = 0; c < inRow; c += 1) {
      const x = x0 + c * W + 2;
      const y = height - 22 - (r + 1) * H;
      const tilt = ((placed * 37) % 5) - 2;
      boxes += `<g transform="translate(${x} ${y}) rotate(${tilt * 0.8} 28 22)"><g class="an drop" style="--i:${placed}">
        <rect width="56" height="43" rx="3" fill="#d9a46c" stroke="${OUT}" stroke-width="2.2"/>
        <path d="M2 2h52v9H2z" fill="#c48a51"/><rect x="38" y="2" width="9" height="40" fill="#ecd3a6"/>
        <rect x="8" y="19" width="22" height="14" rx="2" fill="#fffaf0" stroke="${OUT}" stroke-width="1.6"/>
        <path d="M12 24h13M12 28h9" stroke="${OUT}" stroke-width="1.6" stroke-linecap="round"/></g></g>`;
      placed += 1;
    }
  }
  return svgArt(
    `0 0 ${width} ${height}`,
    `${boxes}<rect x="4" y="${height - 20}" width="${width - 8}" height="5" rx="2.5" fill="${OUT}"/>`,
  );
}

function yearBarsArt(ctx, ink) {
  const byYear = ctx.stats.ytd.by_year;
  const years = Object.keys(byYear).sort();
  // Years before the data starts: an empty dashed slot, never a zero bar.
  const missing = (ctx.stats.ytd.not_collected ?? [])
    .map(String)
    .filter((y) => !(y in byYear))
    .sort();
  const max = Math.max(1, ...years.map((y) => byYear[y]));
  const W = 70;
  const width = (missing.length + years.length) * W + 20;
  const H = 240;
  const gaps = missing
    .map((y, i) => {
      const x = 10 + i * W + 8;
      const mid = x + (W - 16) / 2;
      return `<rect x="${x}" y="${H - 26 - 54}" width="${W - 16}" height="54" rx="7" fill="none" stroke="${ink}" stroke-width="2" stroke-dasharray="5 4" opacity="0.4"/>
        <text x="${mid}" y="${H - 26 - 31}" text-anchor="middle" font-size="11" font-weight="700" fill="${ink}" opacity="0.6">not</text>
        <text x="${mid}" y="${H - 26 - 17}" text-anchor="middle" font-size="11" font-weight="700" fill="${ink}" opacity="0.6">collected</text>
        <text x="${mid}" y="${H - 6}" text-anchor="middle" font-size="14" font-weight="700" fill="${ink}" opacity="0.4">’${y.slice(2)}</text>`;
    })
    .join("");
  const bars = years
    .map((y, j) => {
      const i = missing.length + j;
      const cur = Number(y) === ctx.stats.year;
      const h = Math.max(4, (byYear[y] / max) * (H - 60));
      const x = 10 + i * W + 8;
      const label = bindSpan(ctx, `ytd.by_year.${y}`, "int")
        .replace(/^<span/, "<tspan")
        .replace(/<\/span>$/, "</tspan>");
      return `<g class="an grow" style="--i:${i}"><rect x="${x}" y="${H - 26 - h}" width="${W - 16}" height="${h}" rx="7" fill="${ink}" opacity="${cur ? 1 : 0.28}"/></g>
        <text class="an rise" style="--i:${i + 3}" x="${x + (W - 16) / 2}" y="${H - 32 - h}" text-anchor="middle" font-size="15" font-weight="800" fill="${ink}" opacity="${cur ? 1 : 0.7}">${label}</text>
        <text x="${x + (W - 16) / 2}" y="${H - 6}" text-anchor="middle" font-size="14" font-weight="${cur ? 900 : 700}" fill="${ink}" opacity="${cur ? 1 : 0.6}">’${y.slice(2)}</text>`;
    })
    .join("");
  return svgArt(`0 0 ${width} ${H}`, gaps + bars, "bottom");
}

function tagsArt(stats) {
  const byMonth = stats.releases.by_month;
  const labels = stats.releases.labels ?? [];
  const maxCol = Math.max(1, ...byMonth);
  const shown = Math.min(maxCol, 7);
  const width = 360;
  const colW = 28;
  const tagH = 15;
  const garland = (x) =>
    30 + 26 * Math.sin((Math.PI * (x - 12)) / (width - 24));
  const colors = ["#ff5a36", "#1d9a6c", "#3b2d8f", "#fffaf0"];
  let out = `<path d="M6 26 Q ${width / 2} 86 ${width - 6} 26" fill="none" stroke="${OUT}" stroke-width="3" stroke-linecap="round"/>`;
  let n = 0;
  for (let m = 0; m < 12; m += 1) {
    const x = 18 + m * colW + 6;
    const monthLabels = labels.filter((l) => l.month === m).map((l) => l.tag);
    const count = Math.min(byMonth[m], shown);
    for (let i = 0; i < count; i += 1) {
      const y = garland(x) + 10 + i * (tagH + 6);
      const fill = colors[(m + i) % colors.length];
      const text = monthLabels[i] ? escapeHtml(monthLabels[i].slice(0, 7)) : "";
      const textFill = fill === "#fffaf0" ? OUT : "#fffaf0";
      out += `<g transform="translate(${x} ${y})"><g class="an swing" style="--i:${n}">
        <line x1="0" y1="-8" x2="0" y2="0" stroke="${OUT}" stroke-width="1.4"/>
        <path d="M-11 0h22v${tagH}h-22z" fill="${fill}" stroke="${OUT}" stroke-width="1.6"/>
        <circle cx="0" cy="3.4" r="1.6" fill="${OUT}"/>
        ${text ? `<text x="0" y="${tagH - 2.6}" text-anchor="middle" font-size="5.4" font-weight="800" font-family="ui-monospace,Menlo,Consolas,monospace" fill="${textFill}">${text}</text>` : ""}</g></g>`;
      n += 1;
    }
  }
  const height = 30 + 26 + 10 + shown * (tagH + 6) + 12;
  return svgArt(`0 0 ${width} ${height}`, out);
}

function calendarArt(stats, ink) {
  const daily = stats.calendar.daily;
  const Y = stats.year;
  const s = stats.streak.start
    ? dayOfYear(
        Y,
        Number(stats.streak.start.slice(5, 7)),
        Number(stats.streak.start.slice(8, 10)),
      )
    : -1;
  const e = stats.streak.end
    ? dayOfYear(
        Y,
        Number(stats.streak.end.slice(5, 7)),
        Number(stats.streak.end.slice(8, 10)),
      )
    : -2;
  const max = Math.max(1, ...daily);
  const C = 9;
  let cells = "";
  let rings = "";
  for (let m = 0; m < 12; m += 1) {
    const y = 4 + m * (C + 4);
    cells += `<text x="0" y="${y + C - 1}" font-size="8" font-weight="800" fill="${ink}" opacity=".7">${"JFMAMJJASOND"[m]}</text>`;
    const days = new Date(Date.UTC(Y, m + 1, 0)).getUTCDate();
    let runStart = null;
    for (let d = 1; d <= days; d += 1) {
      const doy = dayOfYear(Y, m + 1, d);
      const x = 14 + (d - 1) * (C + 2);
      const v = daily[doy] ?? 0;
      const lit = doy >= s && doy <= e;
      const op = v
        ? 0.35 + 0.65 * Math.min(1, v / Math.max(2, max * 0.6))
        : 0.13;
      cells += `<rect class="${lit ? "an lit" : ""}" style="--i:${d}" x="${x}" y="${y}" width="${C}" height="${C}" rx="2" fill="${ink}" opacity="${lit ? 1 : op.toFixed(2)}"/>`;
      if (lit && runStart === null) runStart = x;
      const endsHere = lit && (doy === e || d === days);
      if (endsHere) {
        rings += `<rect class="an pop" style="--i:12" x="${runStart - 2.5}" y="${y - 2.5}" width="${x - runStart + C + 5}" height="${C + 5}" rx="4" fill="none" stroke="${ink}" stroke-width="2"/>`;
        runStart = null;
      }
    }
  }
  return svgArt(`0 0 ${14 + 31 * (C + 2)} ${4 + 12 * (C + 4)}`, cells + rings);
}

function weekdayBars(ctx) {
  const w = ctx.stats.weekday;
  const max = Math.max(1, ...w.shares_pct);
  return `<div class="wk">${WEEKDAY_NAMES.map((name, i) => {
    const top = i === w.top_index;
    return `<div class="wk-r an rise${top ? " top" : ""}" style="--i:${i};--w:${Math.max(18, Math.round((w.shares_pct[i] / max) * 100))}%"><span>${name.slice(0, 3)}</span>${bindSpan(ctx, `weekday.shares_pct.${i}`, "pct")}</div>`;
  }).join("")}</div>`;
}

function skylineArt(stats) {
  const by = stats.biggest_week.by_day;
  const max = Math.max(1, ...by);
  const per = Math.max(1, Math.ceil(max / 13));
  const top = by.indexOf(max);
  const W = 40;
  const gap = 8;
  const width = 7 * (W + gap) + 16;
  const floorH = 15;
  const height = 13 * floorH + 70;
  let out = `<g class="an twinkle"><path d="M${width - 46} 30a17 17 0 1 0 15 25a13 13 0 1 1 -15 -25z" fill="#ffd36b"/></g>`;
  by.forEach((count, d) => {
    const floors = Math.max(1, Math.ceil(count / per));
    const h = floors * floorH + 10;
    const x = 8 + d * (W + gap);
    const y = height - 26 - h;
    const hot = d === top;
    let win = "";
    for (let f = 0; f < floors; f += 1) {
      const lit = f < Math.ceil(count / per);
      for (const wx of [8, 23]) {
        win += `<rect class="${lit ? "an lamp" : ""}" style="--i:${f + d}" x="${x + wx}" y="${height - 26 - 12 - f * floorH}" width="9" height="8" rx="1.5" fill="${lit ? "#ffd36b" : "#3a2a48"}"/>`;
      }
    }
    out += `<g class="an grow" style="--i:${d}"><rect x="${x}" y="${y}" width="${W}" height="${h}" rx="3" fill="${hot ? "#ffa565" : "#5a3a6e"}" stroke="#140a1c" stroke-width="2"/></g>${win}`;
    if (hot)
      out += `<g class="an pop" style="--i:9"><line x1="${x + W / 2}" y1="${y}" x2="${x + W / 2}" y2="${y - 22}" stroke="#fffaf0" stroke-width="2"/><path d="M${x + W / 2} ${y - 22}h14l-4 5 4 5h-14z" fill="#d4f53c"/></g>`;
    out += `<text x="${x + W / 2}" y="${height - 6}" text-anchor="middle" font-size="12" font-weight="${hot ? 900 : 700}" fill="#fffaf0" opacity="${hot ? 1 : 0.65}">${"MTWTFSS"[d]}</text>`;
  });
  out += `<rect x="2" y="${height - 25}" width="${width - 4}" height="2.5" fill="#fffaf0" opacity=".5"/>`;
  return svgArt(`0 0 ${width} ${height}`, out, "bottom");
}

function cakeArt(ctx) {
  const list = ctx.stats.languages.list;
  const colors = [
    "#3a78d4",
    "#ffd24a",
    "#ff7a59",
    "#1d9a6c",
    "#a678f0",
    "#c7c0b4",
  ];
  const total = 210;
  const big = list
    .map((l, i) => ({ ...l, i }))
    .filter((l) => l.share_pct >= 8)
    .slice(0, 3);
  const small = list
    .map((l, i) => ({ ...l, i }))
    // A language that rounds to 0% would read as an error in the legend.
    .filter((l) => !big.some((b) => b.i === l.i) && l.share_pct >= 0.5);
  const sumBig = big.reduce((a, b) => a + b.share_pct, 0) || 1;
  let y = 70 + total;
  let layers = "";
  big.forEach((l, k) => {
    const h = Math.round(Math.max(30, (l.share_pct / sumBig) * total));
    y -= h;
    const label = `${escapeHtml(l.name)} ${bindSpan(
      ctx,
      `languages.list.${l.i}.share_pct`,
      "pct",
    )
      .replace(/^<span/, "<tspan")
      .replace(/<\/span>$/, "</tspan>")}`;
    const dark =
      colors[l.i % colors.length] === "#ffd24a" ||
      colors[l.i % colors.length] === "#c7c0b4";
    layers += `<g class="an rise" style="--i:${big.length - k}"><rect x="60" y="${y}" width="240" height="${h}" fill="${colors[l.i % colors.length]}" stroke="${OUT}" stroke-width="2.5"/>
      <text x="76" y="${y + Math.min(h / 2 + 7, 26)}" font-size="17" font-weight="800" fill="${dark ? OUT : "#fffaf0"}">${label}</text></g>`;
  });
  const topY = y;
  const legend = small
    .slice(0, 4)
    .map(
      (l, k) =>
        `<g class="an rise" style="--i:${6 + k}"><rect x="232" y="${8 + k * 16}" width="10" height="10" rx="2" fill="${colors[l.i % colors.length]}" stroke="${OUT}" stroke-width="1.4"/><text x="247" y="${17 + k * 16}" font-size="11" font-weight="800" fill="${OUT}">${escapeHtml(l.name)} ${bindSpan(
          ctx,
          `languages.list.${l.i}.share_pct`,
          "pct",
        )
          .replace(/^<span/, "<tspan")
          .replace(/<\/span>$/, "</tspan>")}</text></g>`,
    )
    .join("");
  const frosting = `<path d="M58 ${topY + 2} q 15 -14 30 0 t 30 0 t 30 0 t 30 0 t 30 0 t 30 0 t 30 0 t 30 0 v -8 h -244 z" fill="#fffaf0" stroke="${OUT}" stroke-width="2.5"/>`;
  const candle = `<g class="an pop" style="--i:8"><rect x="172" y="${topY - 46}" width="14" height="40" rx="3" fill="#ff5a36" stroke="${OUT}" stroke-width="2"/><g class="an flicker"><path d="M179 ${topY - 68}c8 9 7 17 0 20c-7-3-8-11 0-20z" fill="#ffd24a" stroke="${OUT}" stroke-width="1.6"/></g></g>`;
  return svgArt(
    `0 0 360 ${70 + total + 24}`,
    `${legend}${layers}${frosting}${candle}<rect x="40" y="${70 + total}" width="280" height="10" rx="5" fill="${OUT}"/>`,
  );
}

function clockArt(stats, ink) {
  const counts = stats.hours.counts;
  const max = Math.max(1, ...counts);
  const cx = 160;
  const cy = 160;
  let out = `<circle cx="${cx}" cy="${cy}" r="44" fill="none" stroke="${ink}" stroke-opacity=".25" stroke-width="2"/>`;
  counts.forEach((n, h) => {
    const a = ((h * 15 - 90) * Math.PI) / 180;
    const r0 = 54;
    const r1 = r0 + 8 + (n / max) * 92;
    const peak = h === stats.hours.peak_hour;
    out += `<line class="an draw" style="--i:${h}" pathLength="1" stroke-dasharray="1" x1="${(cx + r0 * Math.cos(a)).toFixed(1)}" y1="${(cy + r0 * Math.sin(a)).toFixed(1)}" x2="${(cx + r1 * Math.cos(a)).toFixed(1)}" y2="${(cy + r1 * Math.sin(a)).toFixed(1)}" stroke="${ink}" stroke-opacity="${peak ? 1 : 0.42}" stroke-width="${peak ? 11 : 8}" stroke-linecap="round"/>`;
  });
  for (const [h, t] of [
    [0, "12a"],
    [6, "6a"],
    [12, "12p"],
    [18, "6p"],
  ]) {
    const a = ((h * 15 - 90) * Math.PI) / 180;
    out += `<text x="${(cx + 30 * Math.cos(a)).toFixed(1)}" y="${(cy + 30 * Math.sin(a) + 4).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="800" fill="${ink}" opacity=".75">${t}</text>`;
  }
  out += `<path d="M${cx - 6} ${cy - 8}a9 9 0 1 0 10 13a7 7 0 1 1 -10 -13z" fill="${ink}"/>`;
  return svgArt("0 0 320 320", out);
}

function iconArrayArt(stats, ink) {
  const N = 50;
  const bots = Math.round((stats.agents.share_pct / 100) * N);
  let out = "";
  for (let i = 0; i < N; i += 1) {
    const x = (i % 10) * 34 + 17;
    const y = Math.floor(i / 10) * 40 + 22;
    const bot = i >= N - bots;
    const inner = bot
      ? `<line x1="0" y1="-15" x2="0" y2="-10" stroke="${OUT}" stroke-width="2"/><circle cx="0" cy="-16" r="2.4" fill="#ff5a36"/><rect x="-11" y="-10" width="22" height="18" rx="5" fill="${OUT}"/><circle cx="-4.5" cy="-1.5" r="2.6" fill="#7fd0ff"/><circle cx="4.5" cy="-1.5" r="2.6" fill="#7fd0ff"/><rect x="-8" y="10" width="16" height="6" rx="2" fill="${OUT}"/>`
      : `<circle cx="0" cy="-6" r="6.5" fill="none" stroke="${ink}" stroke-width="2.4"/><path d="M-11 15c0-9 5-12 11-12s11 3 11 12z" fill="none" stroke="${ink}" stroke-width="2.4" stroke-linejoin="round"/>`;
    out += `<g transform="translate(${x} ${y})"><g class="an pop" style="--i:${i}">${inner}</g></g>`;
  }
  return svgArt("0 0 340 210", out);
}

function orbitsArt(ctx) {
  const tracks = ctx.stats.tracks;
  const named = tracks.filter((t) => t.kind !== "belt").slice(0, 5);
  const belt = tracks.find((t) => t.kind === "belt");
  const cx = 170;
  const cy = 150;
  const gap = 30;
  const flat = 0.5;
  const colors = ["#7fd0ff", "#d4f53c", "#ff8fb1", "#ffa565", "#a678f0"];
  // Labels sit on a dark halo so a ring passing behind them never cuts the text.
  const halo = `stroke="${OUT}" stroke-width="4" stroke-linejoin="round" paint-order="stroke"`;
  let out = "";
  const rings = named.length + (belt ? 1 : 0);
  const maxRx = 52 + Math.max(0, rings - 1) * gap;
  // The drawing is cropped to what it covers: rings plus each label's width.
  let minX = cx - maxRx - 6;
  let maxX = cx + maxRx + 6;
  for (let i = 0; i < rings; i += 1) {
    const rx = 52 + i * gap;
    out += `<ellipse class="an orbit" cx="${cx}" cy="${cy}" rx="${rx}" ry="${rx * flat}" fill="none" stroke="#fffaf0" stroke-opacity=".28" stroke-width="1.5" stroke-dasharray="4 6"/>`;
  }
  out += `<circle cx="${cx}" cy="${cy}" r="24" fill="#d4f53c" stroke="${OUT}" stroke-width="2"/><text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="11" font-weight="900" fill="${OUT}">YOU</text>`;
  named.forEach((t, i) => {
    const rx = 52 + i * gap;
    const ang = (-150 + i * 67) * (Math.PI / 180);
    const x = cx + rx * Math.cos(ang);
    const y = cy + rx * flat * Math.sin(ang);
    const r = 5 + Math.sqrt(t.share_pct) * 1.9;
    const label = `${escapeHtml(t.label)}`;
    const share = bindSpan(ctx, `tracks.${t.id}.share_pct`, "pct")
      .replace(/^<span/, "<tspan")
      .replace(/<\/span>$/, "</tspan>");
    const lx = x < cx ? x - r - 5 : x + r + 5;
    const anchor = x < cx ? "end" : "start";
    const labelW = Math.max([...String(t.label)].length, 4) * 8 + 6;
    if (x < cx) minX = Math.min(minX, lx - labelW);
    else maxX = Math.max(maxX, lx + labelW);
    out += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><g class="an bob" style="--i:${i}"><circle r="${r.toFixed(1)}" fill="${colors[i % colors.length]}" stroke="${OUT}" stroke-width="2"/></g></g>
      <text class="an rise" style="--i:${i + 4}" x="${lx.toFixed(1)}" y="${(y - 2).toFixed(1)}" text-anchor="${anchor}" font-size="13" font-weight="800" fill="#fffaf0" ${halo}>${label}</text>
      <text x="${lx.toFixed(1)}" y="${(y + 13).toFixed(1)}" text-anchor="${anchor}" font-size="11.5" font-weight="700" fill="#c9c4bb" ${halo}>${share}</text>`;
  });
  let bottom = cy + maxRx * flat + 16;
  if (belt) {
    const rx = maxRx;
    const rand = seeded(7);
    for (let k = 0; k < 46; k += 1) {
      const a = (k / 46) * Math.PI * 2;
      const j = (rand() - 0.5) * 6;
      out += `<circle class="an twinkle" style="--i:${k % 9}" cx="${(cx + (rx + j) * Math.cos(a)).toFixed(1)}" cy="${(cy + (rx + j) * flat * Math.sin(a)).toFixed(1)}" r="${(1.4 + rand() * 1.6).toFixed(1)}" fill="#c7c0b4"/>`;
    }
    // Metrics-only work is never named, but it is still one of the codebases counted.
    const share = bindSpan(ctx, `tracks.${belt.id}.share_pct`, "pct")
      .replace(/^<span/, "<tspan")
      .replace(/<\/span>$/, "</tspan>");
    out += `<text class="an rise" style="--i:${named.length + 4}" x="${cx}" y="${(cy + maxRx * flat + 24).toFixed(1)}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#c9c4bb">unnamed · ${share}</text>`;
    bottom += 16;
  }
  const top = cy - maxRx * flat - 26;
  // Centered on YOU, wide enough for whichever side reaches further.
  const half = Math.max(cx - minX, maxX - cx);
  return svgArt(
    `${(cx - half).toFixed(1)} ${top.toFixed(1)} ${(half * 2).toFixed(1)} ${(bottom - top).toFixed(1)}`,
    out,
  );
}

function cratesArt(n) {
  const k = Math.max(2, Math.min(n, 6));
  const pos = [
    [0, 0],
    [1, 0],
    [2, 0],
    [0.5, 1],
    [1.5, 1],
    [1, 2],
  ].slice(0, k);
  const W = 86;
  let out = "";
  pos.forEach(([c, r], i) => {
    const x = 14 + c * (W + 4);
    const y = 200 - (r + 1) * 66;
    out += `<g transform="translate(${x} ${y})"><g class="an drop" style="--i:${i}"><rect width="${W}" height="62" rx="3" fill="#c9965e" stroke="${OUT}" stroke-width="2.4"/>
      <path d="M4 12h${W - 8}M4 31h${W - 8}M4 50h${W - 8}" stroke="#a5743f" stroke-width="5"/><path d="M6 6l${W - 12} 50M6 56l${W - 12} -50" stroke="#8c5f31" stroke-width="5" stroke-linecap="round"/>
      <rect x="${W / 2 - 15}" y="24" width="30" height="14" rx="2" fill="#fffaf0" stroke="${OUT}" stroke-width="1.6"/></g></g>`;
  });
  return svgArt(
    `0 0 ${14 * 2 + 3 * (W + 4)} 210`,
    `${out}<rect x="6" y="200" width="${14 * 2 + 3 * (W + 4) - 12}" height="5" rx="2.5" fill="${OUT}"/>`,
  );
}

/** A bespoke drawing for a build without showable media. Three moods, picked by index. */
function buildDrawing(index, ink, bg) {
  const v = index % 3;
  const soft = `fill="${ink}" fill-opacity=".14"`;
  if (v === 0) {
    let bars = "";
    for (let i = 0; i < 7; i += 1) {
      const h = 20 + ((i * 37) % 60);
      bars += `<g class="an grow" style="--i:${i}"><rect x="${140 + i * 22}" y="${190 - h}" width="14" height="${h}" rx="3" fill="${ink}" opacity="${i === 5 ? 1 : 0.45}"/></g>`;
    }
    return svgArt(
      "0 0 340 240",
      `<rect x="10" y="20" width="320" height="200" rx="14" fill="${bg}" stroke="${ink}" stroke-width="3"/>
       <path d="M10 48h320" stroke="${ink}" stroke-width="2.5"/><circle cx="30" cy="34" r="5" fill="#ff5a36"/><circle cx="46" cy="34" r="5" fill="#ffd24a"/><circle cx="62" cy="34" r="5" fill="#1d9a6c"/>
       <rect x="24" y="64" width="90" height="12" rx="6" ${soft}/><rect x="24" y="86" width="70" height="12" rx="6" ${soft}/><rect x="24" y="108" width="80" height="12" rx="6" ${soft}/><rect x="24" y="130" width="60" height="12" rx="6" ${soft}/>
       ${bars}<g class="an pop" style="--i:9"><circle cx="292" cy="78" r="22" fill="#d4f53c" stroke="${OUT}" stroke-width="2.5"/><path d="M282 78l7 7 13-14" fill="none" stroke="${OUT}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></g>`,
    );
  }
  if (v === 1) {
    return svgArt(
      "0 0 340 240",
      `<g class="an rise" style="--i:0"><rect x="14" y="40" width="230" height="150" rx="10" fill="${bg}" stroke="${ink}" stroke-width="3"/><path d="M14 62h230" stroke="${ink}" stroke-width="2.5"/>
       <rect x="30" y="78" width="120" height="10" rx="5" ${soft}/><rect x="30" y="98" width="190" height="34" rx="6" ${soft}/><rect x="30" y="142" width="150" height="34" rx="6" ${soft}/></g>
       <g class="an rise" style="--i:3"><rect x="228" y="70" width="92" height="160" rx="16" fill="${OUT}" stroke="${ink}" stroke-width="3"/><rect x="238" y="88" width="72" height="120" rx="6" fill="${bg}"/>
       <rect x="246" y="100" width="56" height="10" rx="5" ${soft}/><rect x="246" y="118" width="40" height="10" rx="5" ${soft}/><rect x="246" y="168" width="56" height="26" rx="8" fill="#d4f53c"/></g>
       <g class="an bob" style="--i:2"><path d="M180 30c20-18 50-18 66 4" fill="none" stroke="${ink}" stroke-width="3" stroke-dasharray="6 6" stroke-linecap="round"/></g>`,
    );
  }
  let rows = "";
  for (let i = 0; i < 5; i += 1) {
    rows += `<g transform="translate(40 ${52 + i * 34})"><g class="an tick" style="--i:${i}"><circle r="11" fill="#1d9a6c" stroke="${OUT}" stroke-width="2"/><path d="M-5 0l3.5 3.5 7-7" fill="none" stroke="#fffaf0" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></g>
      <rect x="22" y="-6" width="${150 + ((i * 41) % 80)}" height="12" rx="6" ${soft}/></g>`;
  }
  return svgArt(
    "0 0 340 240",
    `<rect x="10" y="22" width="320" height="200" rx="14" fill="${bg}" stroke="${ink}" stroke-width="3"/>${rows}`,
  );
}

// ------------------------------------------------------------- media visuals

function mediaTag(ctx, id, cls = "") {
  const m = ctx.media.get(id);
  if (!m) return null;
  ctx.usedMedia.add(id);
  const c = cls ? ` ${cls}` : "";
  // Frosted media says so, so a blur reads as private rather than broken.
  const badge =
    m.treatment === "frosted"
      ? `<span class="lock">${LOCK_ICON}Private</span>`
      : "";
  if (m.kind === "clip") {
    return `<video class="shot${c}" data-media-id="${escapeHtml(id)}" muted loop playsinline preload="auto" src="${m.dataUri}"></video>${badge}`;
  }
  return `<img class="shot${c}" data-media-id="${escapeHtml(id)}" alt="" src="${m.dataUri}">${badge}`;
}

const LOCK_ICON = `<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="8" rx="2" fill="currentColor"/><path d="M5 7V5a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" stroke-width="2"/></svg>`;

/**
 * Pixel size of an embedded image (PNG, JPEG, GIF, WebP) or MP4 clip, read
 * from its header; null when the format is not recognized.
 */
export function mediaSize(bytes) {
  const b = Buffer.from(bytes);
  if (b.length >= 24 && b.readUInt32BE(0) === 0x89504e47)
    return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.length >= 10 && b.toString("latin1", 0, 3) === "GIF")
    return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
  if (b.length >= 30 && b.toString("latin1", 8, 12) === "WEBP") {
    const chunk = b.toString("latin1", 12, 16);
    if (chunk === "VP8X")
      return {
        width: 1 + b.readUIntLE(24, 3),
        height: 1 + b.readUIntLE(27, 3),
      };
    if (chunk === "VP8L") {
      const v = b.readUInt32LE(21);
      return { width: 1 + (v & 0x3fff), height: 1 + ((v >> 14) & 0x3fff) };
    }
    if (chunk === "VP8 ")
      return {
        width: b.readUInt16LE(26) & 0x3fff,
        height: b.readUInt16LE(28) & 0x3fff,
      };
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      if (
        marker >= 0xc0 &&
        marker <= 0xcf &&
        marker !== 0xc4 &&
        marker !== 0xc8 &&
        marker !== 0xcc
      )
        return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
      i += 2 + b.readUInt16BE(i + 2);
    }
    return null;
  }
  // MP4: the first track header with a picture size.
  for (let i = b.indexOf("tkhd"); i > 0; i = b.indexOf("tkhd", i + 4)) {
    const at = i + 4 + (b[i + 4] === 1 ? 88 : 76);
    if (at + 8 > b.length) break;
    const width = b.readUInt32BE(at) >>> 16;
    const height = b.readUInt32BE(at + 4) >>> 16;
    if (width && height) return { width, height };
  }
  return null;
}

function browserFrame(inner, extra = "") {
  return `<div class="frame browser an rise"><div class="fbar"><i></i><i></i><i></i></div><div class="fview">${inner}${extra}</div></div>`;
}

function replayVisual(ctx, v) {
  const lines = (v.lines ?? []).slice(0, 8).map((l) => String(l).slice(0, 46));
  if (v.style === "checks") {
    return `<div class="frame checks an rise"><div class="ttl">${escapeHtml(String(v.title ?? "").slice(0, 60))}</div>${lines
      .map(
        (l, i) =>
          `<div class="ck" style="--i:${i}"><b class="dot"></b><span>${escapeHtml(l)}</span></div>`,
      )
      .join("")}</div>`;
  }
  return `<div class="frame term an rise"><div class="ttl"><b></b>${escapeHtml(String(v.title ?? "").slice(0, 60))}</div><div class="tbody">${lines
    .map(
      (l, i) =>
        `<div class="ln" style="--n:${Math.max(1, [...l].length)};--i:${i}">${escapeHtml(l)}</div>`,
    )
    .join(
      "",
    )}<div class="caret" style="--i:${lines.length}"></div></div></div>`;
}

function buildVisual(ctx, slide, index, ink, bg) {
  const v = slide.visual ?? {};
  const type = v.type ?? (v.html ? "html" : "drawing");
  if (type === "html")
    return `<div class="custom">${validateVisualHtml(v.html)}</div>`;
  if (type === "replay") return replayVisual(ctx, v);
  if (type === "frame" || type === "scan" || type === "clip") {
    const tag = mediaTag(ctx, v.media, type === "scan" ? "" : "pan");
    if (!tag) {
      ctx.warnings.push(
        `media "${v.media}" is not in media-manifest.json; drew a fallback for slide ${index + 1}`,
      );
      return buildDrawing(index, ink, bg);
    }
    const size = ctx.media.get(v.media)?.size;
    if (v.device === "phone" && size && size.width > size.height) {
      ctx.warnings.push(
        `media "${v.media}" is landscape (${size.width}×${size.height}); slide ${index + 1} shows it in a browser frame, not a phone`,
      );
    } else if (v.device === "phone")
      return `<div class="frame handset an rise"><div class="fview">${tag}</div></div>`;
    if (type === "scan")
      return browserFrame(
        tag,
        `<div class="scanline an"></div><div class="stamp an">PASS</div>`,
      );
    return browserFrame(tag);
  }
  return buildDrawing(index, ink, bg);
}

function wallVisual(ctx, slide, statsTotal) {
  const ids = (slide.media ?? []).filter((id) => ctx.media.has(id)).slice(0, 4);
  const missing = (slide.media ?? []).filter((id) => !ctx.media.has(id));
  if (missing.length)
    ctx.warnings.push(
      `wall media not in media-manifest.json: ${missing.join(", ")}`,
    );
  const captions = slide.captions ?? [];
  const chips = (slide.chips ?? []).slice(0, 6);
  const chipRow = chips.length
    ? `<div class="chips">${chips.map((c, i) => `<span class="chip an pop" style="--i:${i + 4}">${escapeHtml(clip(String(c), 28))}</span>`).join("")}</div>`
    : "";
  if (!ids.length)
    return `<div class="vis">${cratesArt(statsTotal)}</div>${chipRow}`;
  const cards = ids
    .map(
      (id, i) =>
        `<figure class="card" style="--k:${i}">${mediaTag(ctx, id)}${captions[i] ? `<figcaption>${escapeHtml(String(captions[i]).slice(0, 28))}</figcaption>` : ""}</figure>`,
    )
    .join("");
  return `<div class="vis"><div class="wall n${ids.length}">${cards}</div></div>${chipRow}`;
}

function beforeAfterVisual(ctx, slide) {
  const [a, b] = slide.media ?? [];
  const before = mediaTag(ctx, a);
  const after = mediaTag(ctx, b, "after");
  if (!before || !after) {
    ctx.warnings.push(
      "before-after needs two media ids from media-manifest.json; drew a fallback",
    );
    return buildDrawing(1, slide.ink ?? "#1b1340", slide.bg ?? "#e8e1ff");
  }
  return browserFrame(
    `${before}${after}<div class="wipe an"></div><span class="tagl">before</span><span class="tagr">after</span>`,
  );
}

function receiptVisual(ctx, name) {
  const s = ctx.stats;
  const weekCount = resolveStat(s, "biggest_week.count");
  const unitShort =
    s.shipping_unit === "prs"
      ? countNoun(weekCount, "PR", "PRS")
      : countNoun(weekCount, "COMMIT", "COMMITS");
  const rows = [
    [
      s.shipping_unit === "prs" ? "MERGED PRS" : "COMMITS",
      s.shipping_unit === "prs" ? "totals.merged_prs" : "totals.commits",
      "int",
    ],
    ["THINGS SHIPPED", "totals.shipped_builds", "int"],
    ["RELEASES", "totals.releases", "int"],
    [
      "LONGEST STREAK",
      "streak.days",
      "int",
      countNoun(resolveStat(s, "streak.days"), " DAY", " DAYS"),
    ],
    ["BIGGEST WEEK", "biggest_week.count", "int", ` ${unitShort}`],
    ["PEAK HOUR", "hours.peak_hour", "hour"],
    ["SHIPPING DAY", "weekday.top_name", "text"],
    [
      "TOP LANGUAGE",
      "languages.top_share_pct",
      "pct",
      "",
      "languages.top_name",
    ],
    ["WITH AN AGENT", "agents.share_pct", "pct"],
    ["CODEBASES", "totals.codebases", "int"],
  ].filter(([, p, , , pre]) => {
    const v = resolveStat(s, p);
    if (pre && !resolveStat(s, pre)) return false;
    return (
      v !== null &&
      v !== undefined &&
      !(p === "totals.releases" && v === 0) &&
      !(p === "agents.share_pct" && v === 0)
    );
  });
  const body = rows
    .map(([label, p, f, suffix = "", pre]) => {
      const lead = pre ? `${bindSpan(ctx, pre, "text")} ` : "";
      return `<div class="rr"><span>${label}</span><span>${lead}${bindSpan(ctx, p, f)}${suffix}</span></div>`;
    })
    .join("");
  const who = name ? `${escapeHtml(name.toUpperCase())} · ` : "";
  return `<div class="receipt an print"><div class="rh">${s.year} SHIPPING RECEIPT</div><div class="rs">${who}${escapeHtml(s.edition.scope_line)}</div><div class="rule"></div>${body}<div class="rule"></div><div class="rr tot"><span>YEAR SHIPPED</span><span>PAID ✓</span></div><div class="bar"></div></div>`;
}

// ---------------------------------------------------------------- slide kinds

const KIND_STYLE = {
  opener: ["#1f5130", "#fffaf0"],
  shipped: ["#d4f53c", "#141414"],
  build: [
    ["#14204a", "#ffffff"],
    ["#ff7a45", "#1a0f08"],
    ["#c4f0dc", "#0f2a1f"],
  ],
  more: ["#f3e9dc", "#1a1410"],
  "before-after": ["#e8e1ff", "#1b1340"],
  ytd: ["#161a3a", "#7fdcff"],
  releases: ["#ffd56b", "#2a1a05"],
  streak: ["#0f0f0f", "#d4f53c"],
  weekday: ["#ff8fb1", "#2a0614"],
  week: ["#2a1630", "#ffa565"],
  languages: ["#f5efe2", "#1a1a1a"],
  hour: ["#101c33", "#ffd166"],
  agents: ["#bfe1ff", "#0d1b2e"],
  codebases: ["#161616", "#d4f53c"],
  receipt: ["#ff5a36", "#1a1a1a"],
  custom: ["#111111", "#ffffff"],
};
/** Shortens text to at most `max` characters, at a word break, with an ellipsis. */
function clip(text, max) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export const SLIDE_KINDS = Object.keys(KIND_STYLE);

/** The noun for a count: one form for exactly 1, the other for anything else. */
const countNoun = (n, one, many) => (Number(n) === 1 ? one : many);

/** Sensible copy for each kind, used when stories.json leaves a slot out. */
function kindDefaults(kind, stats, slide, buildIndex) {
  const unitOf = (n) =>
    countNoun(n, stats.unit_label.replace(/s$/, ""), stats.unit_label);
  const count = (p) => resolveStat(stats, p);
  switch (kind) {
    case "shipped":
      return {
        lead: "This year you shipped",
        number: { stat: "totals.shipped_builds" },
        sentence: `${countNoun(count("totals.shipped_builds"), "thing", "things")} people can actually use.`,
      };
    case "build": {
      const b = resolveStat(stats, `builds.${slide.build}`);
      if (!b)
        throw new WrappedError(
          `stories.json build slide names "${slide.build}", which deck-stats.json does not list`,
        );
      return {
        lead: b.title
          ? `You built {{builds.${b.id}.title|text}}.`
          : `You built something new in {{builds.${b.id}.track|text}}.`,
        number: { stat: `builds.${b.id}.pr_count` },
        sentence: `${unitOf(b.pr_count)}, {{builds.${b.id}.span_label|text}}.`,
      };
    }
    case "more":
      return {
        number: {
          stat: "totals.shipped_builds",
          offset: -buildIndex,
          prefix: "+",
        },
        sentence: "more you shipped, from small fixes to whole features.",
      };
    case "ytd":
      return {
        number: { stat: "ytd.current" },
        sentence: stats.ytd.pace
          ? `${unitOf(count("ytd.current"))} merged by this date. {{ytd.pace|x}} your ${stats.year - 1} pace.`
          : `${unitOf(count("ytd.current"))} merged by this date.`,
      };
    case "releases":
      return {
        number: { stat: "totals.releases" },
        sentence: `${countNoun(count("totals.releases"), "release", "releases")} tagged.${
          !stats.releases.every_n_days
            ? ""
            : stats.releases.every_n_days === 1
              ? " One every day."
              : " One every {{releases.every_n_days}} days."
        }`,
      };
    case "streak":
      return {
        number: { stat: "streak.days" },
        sentence: `${countNoun(count("streak.days"), "day", "days")} in a row with something merged. {{streak.start_label|text}} to {{streak.end_label|text}}.`,
      };
    case "weekday":
      return {
        number: { stat: "weekday.top_name", format: "text" },
        sentence:
          "is your shipping day: {{weekday.top_share_pct|pct}} of everything you merged.",
      };
    case "week":
      return {
        number: { stat: "biggest_week.count" },
        sentence: `${unitOf(count("biggest_week.count"))} in one week, the week of {{biggest_week.start_label|text}}.`,
      };
    case "languages":
      return {
        number: { stat: "languages.top_share_pct", format: "pct" },
        sentence: stats.languages.second_name
          ? "{{languages.top_name|text}}. {{languages.second_name|text}} came second at {{languages.second_share_pct|pct}}."
          : "{{languages.top_name|text}}.",
      };
    case "hour":
      return {
        number: { stat: "hours.peak_hour", format: "hour" },
        sentence:
          "is when you merged most. {{hours.after_9pm_pct|pct}} landed after 9 pm.",
      };
    case "agents":
      return {
        number: { stat: "agents.share_pct", format: "pct" },
        sentence: "of your merged pull requests were co-written with an agent.",
      };
    case "codebases":
      return {
        number: { stat: "totals.codebases" },
        sentence: `${countNoun(count("totals.codebases"), "codebase", "codebases")}${
          stats.where.top_label
            ? ". Most of it went into {{where.top_label|text}}."
            : " this year."
        }`,
      };
    default:
      return {};
  }
}

function numberHtml(ctx, number) {
  if (!number) return "";
  const n = typeof number === "string" ? { stat: number } : number;
  const format =
    n.format ??
    (typeof resolveStat(ctx.stats, n.stat) === "string" ? "text" : "int");
  const span = bindSpan(ctx, n.stat, format, { offset: Number(n.offset ?? 0) });
  const prefix = escapeHtml(String(n.prefix ?? "").slice(0, 3));
  const suffix = escapeHtml(String(n.suffix ?? "").slice(0, 6));
  const value = resolveStat(ctx.stats, n.stat);
  const chars = (
    String(n.prefix ?? "") +
    formatStat(
      Number(n.offset ?? 0) ? Number(value) + Number(n.offset) : value,
      format,
    ) +
    String(n.suffix ?? "")
  ).length;
  const size =
    chars <= 2
      ? 36
      : chars === 3
        ? 30
        : chars === 4
          ? 25
          : chars === 5
            ? 21
            : chars === 6
              ? 19
              : chars <= 8
                ? 15.5
                : 13;
  return `<div class="num a" style="--d:2;--fs:${size}">${prefix}${span}${suffix}</div>`;
}

const COLOR_RE = /^#[0-9a-f]{6}$/i;

function slideHtml(ctx, slide, i, total) {
  const kind = slide.kind ?? "custom";
  if (!KIND_STYLE[kind])
    throw new WrappedError(
      `Unknown slide kind "${kind}" (slide ${i + 1}); kinds: ${SLIDE_KINDS.join(", ")}`,
    );
  let [bg, ink] = Array.isArray(KIND_STYLE[kind][0])
    ? KIND_STYLE[kind][ctx.buildCount % 3]
    : KIND_STYLE[kind];
  bg = slide.bg ?? bg;
  ink = slide.ink ?? ink;
  const textInk =
    slide.text_ink ??
    (["streak", "week", "hour", "ytd", "codebases"].includes(kind)
      ? "#ffffff"
      : ink);
  for (const c of [bg, ink, textInk])
    if (!COLOR_RE.test(c))
      throw new WrappedError(
        `Slide ${i + 1}: colors must be 6-digit hex like #1a2b3c, got "${c}"`,
      );
  const defaults = kindDefaults(kind, ctx.stats, slide, ctx.buildCount);
  const lead = slide.lead ?? defaults.lead;
  const sentence = slide.sentence ?? defaults.sentence;
  const number =
    slide.number === null ? null : (slide.number ?? defaults.number);
  const dur = Math.max(
    2500,
    Math.min(
      20000,
      Number(
        slide.duration_ms ??
          (kind === "opener"
            ? 5000
            : kind === "build" || kind === "receipt" || kind === "more"
              ? 9000
              : 7000),
      ),
    ),
  );
  let deco = "";
  let vis = "";
  let after = "";
  let cls = "";
  switch (kind) {
    case "opener":
      deco = giftwrapDeco();
      break;
    case "shipped":
      vis = parcelsArt(ctx.stats.totals.shipped_builds);
      break;
    case "build":
      vis = buildVisual(ctx, slide, ctx.buildCount, ink, bg);
      ctx.buildCount += 1;
      break;
    case "more": {
      const w = wallVisual(
        ctx,
        slide,
        Math.max(2, ctx.stats.totals.shipped_builds - ctx.buildCount),
      );
      after = w;
      break;
    }
    case "before-after":
      vis = beforeAfterVisual(ctx, { ...slide, bg, ink });
      break;
    case "ytd":
      vis = yearBarsArt(ctx, ink);
      break;
    case "releases":
      vis = tagsArt(ctx.stats);
      break;
    case "streak":
      vis = calendarArt(ctx.stats, ink);
      break;
    case "weekday":
      vis = weekdayBars(ctx);
      break;
    case "week":
      deco = `<div class="deco"><canvas class="scene" data-scene="stars" data-seed="11"></canvas></div>`;
      vis = skylineArt(ctx.stats);
      break;
    case "languages":
      vis = cakeArt(ctx);
      break;
    case "hour":
      deco = `<div class="deco"><canvas class="scene" data-scene="stars" data-seed="5"></canvas></div>`;
      vis = clockArt(ctx.stats, ink);
      break;
    case "agents":
      vis = iconArrayArt(ctx.stats, ink);
      break;
    case "codebases":
      vis = orbitsArt(ctx);
      break;
    case "receipt":
      deco = `<div class="deco"><canvas class="scene" data-scene="confetti" data-seed="3"></canvas></div>`;
      vis = receiptVisual(ctx, ctx.name);
      cls = " fill";
      break;
    case "custom":
      if (slide.visual?.html)
        vis = `<div class="custom">${validateVisualHtml(slide.visual.html)}</div>`;
      break;
    default:
      break;
  }
  if (slide.visual?.html && kind !== "build" && kind !== "custom")
    vis = `<div class="custom">${validateVisualHtml(slide.visual.html)}</div>`;
  let body;
  if (kind === "opener") {
    const who = escapeHtml(ctx.name ? `${ctx.name}’s` : "Your");
    body = `<div class="tagwrap"><div class="gift-tag an swingin"><i class="hole"></i><div class="tg-name">${who}</div><div class="tg-year">${ctx.stats.year}</div><div class="tg-w">wrapped.</div></div></div>`;
  } else {
    const parts = [];
    if (lead)
      parts.push(`<p class="eb a" style="--d:1">${richText(ctx, lead)}</p>`);
    parts.push(numberHtml(ctx, number));
    if (sentence)
      parts.push(
        `<p class="eb a" style="--d:3">${richText(ctx, sentence)}</p>`,
      );
    const txt = `<div class="txt" style="color:${textInk}">${parts.join("")}</div>`;
    const visBlock = vis ? `<div class="vis a" style="--d:4">${vis}</div>` : "";
    body = `${txt}${visBlock}${after}`;
    if (!vis && !after) cls += " solo";
  }
  return `<section class="slide k-${kind}${cls}" data-kind="${kind}" data-dur="${dur}" style="--bg:${bg};--ink:${ink}" aria-roledescription="slide" aria-label="${i + 1} of ${total}">${deco}<div class="body">${body}</div></section>`;
}

// -------------------------------------------------------------------- render

/** A full default story for a deck-stats.json: every slide its data supports. */
export function defaultStories(stats) {
  const slides = [{ kind: "opener" }];
  if (stats.totals.shipped_builds > 0) slides.push({ kind: "shipped" });
  const builds = stats.builds.slice(0, 3);
  for (const b of builds) slides.push({ kind: "build", build: b.id });
  if (stats.totals.shipped_builds > builds.length) {
    slides.push({
      kind: "more",
      chips: stats.builds
        .slice(3, 8)
        .map((b) => b.label ?? b.track)
        .filter(Boolean),
    });
  }
  if (Object.keys(stats.ytd.by_year).length > 1) slides.push({ kind: "ytd" });
  if (stats.totals.releases > 0) slides.push({ kind: "releases" });
  if (stats.streak.days > 1) slides.push({ kind: "streak" });
  if (stats.shipping_unit === "prs") slides.push({ kind: "weekday" });
  if (stats.biggest_week.count > 1) slides.push({ kind: "week" });
  if (stats.languages.top_name) slides.push({ kind: "languages" });
  slides.push({ kind: "hour" });
  if (stats.agents.merged_prs_with_agent > 0) slides.push({ kind: "agents" });
  if (stats.tracks.length > 1) slides.push({ kind: "codebases" });
  slides.push({ kind: "receipt" });
  return { slides };
}

function loadMedia(mediaManifestPath) {
  const media = new Map();
  if (!mediaManifestPath || !fs.existsSync(mediaManifestPath))
    return { media, manifest: null };
  const manifest = readJson(mediaManifestPath);
  const dir = path.dirname(mediaManifestPath);
  for (const item of manifest.items ?? []) {
    const file = path.join(dir, item.file);
    if (!fs.existsSync(file)) continue;
    const bytes = fs.readFileSync(file);
    if (sha256(bytes) !== item.sha256)
      throw new WrappedError(
        `media ${item.id}: file does not match its manifest sha256`,
      );
    const mime =
      item.mime ?? (item.kind === "clip" ? "video/mp4" : "image/jpeg");
    media.set(item.id, {
      ...item,
      size: mediaSize(bytes),
      dataUri: `data:${mime};base64,${bytes.toString("base64")}`,
    });
  }
  return { media, manifest };
}

// ------------------------------------------------------------ deck music

const ENGINE_PATH = path.join(SKILL_DIR, "scripts", "music", "engine.mjs");
const MUSIC_BLOCK_RE = /\/\*MUSIC\*\/([\s\S]*?)\/\*END\*\//;
const SCORE_BLOCK_RE = /\/\*SCORE\*\/([\s\S]*?)\/\*ENDSCORE\*\//;
// Network APIs the deck must never reach for: it is one offline file.
const NETWORK_API_RES = [
  /\bfetch\s*\(/,
  /\bXMLHttpRequest\b/,
  /\bWebSocket\b/,
  /(?<![\w$.])import\s*\(/,
  /\bnew\s+Audio\s*\(/,
  /\bimportScripts\b/,
  /\bsendBeacon\b/,
];

/** The engine's own text, ready to sit inside the deck's script: `export ` stripped. */
function engineForDeck() {
  const text = fs
    .readFileSync(ENGINE_PATH, "utf8")
    .replace(/\r\n?/g, "\n")
    .replace(/^export /gm, "");
  if (/<\/script|<!--|\/\*END\*\/|\/\*ENDSCORE\*\//i.test(text))
    throw new WrappedError("the music engine cannot sit inside a script");
  return text;
}

/**
 * The music block: the engine text and the score as constants of the deck's one
 * script. `score` is a JSON string (or the marker "@score" when only the shape
 * matters).
 */
function musicBlock(scoreJson) {
  // The engine is built on the first tap, not when the page loads.
  return `(() => {\nconst load = () => {\n${engineForDeck()}\nreturn Object.freeze({ createSectionRenderer });\n};\nreturn Object.freeze({ load, score: /*SCORE*/${scoreJson}/*ENDSCORE*/ });\n})()`;
}

const deckScores = new Map();

/**
 * The calibrated score for a deck's slides (from readSlides), every slide held
 * for its own data-dur with nothing capped, or null when the slides cannot be
 * scored (too many, or too long in all). The same score the deck plays.
 */
export function deckMusicScore(slides) {
  const structure = structureFromSlides(slides);
  const key = JSON.stringify(structure);
  if (!deckScores.has(key)) {
    let score = null;
    try {
      score = musicForStructure(structure).score;
    } catch {
      score = null;
    }
    deckScores.set(key, score);
  }
  return deckScores.get(key);
}

const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="8" y="24" width="48" height="34" rx="5" fill="#ff5a36"/><rect x="4" y="16" width="56" height="12" rx="4" fill="#ff7a59"/><rect x="28" y="16" width="8" height="42" fill="#d4f53c"/><path d="M32 16c-6-10-16-10-14-3 1 3 8 3 14 3zm0 0c6-10 16-10 14-3-1 3-8 3-14 3z" fill="#d4f53c"/></svg>\n`;

/**
 * Renders <out>/index.html and favicon.svg from the template, stories and the
 * displayed aggregates of deck-stats.json. Media comes from the
 * media-manifest.json next to deck-stats.json (or --media-manifest).
 */
export function render(options = {}) {
  const statsPath = options.stats;
  if (!statsPath)
    throw new WrappedError("render needs --stats <deck-stats.json>");
  if (!options.out) throw new WrappedError("render needs --out <dist-dir>");
  const stats = typeof statsPath === "object" ? statsPath : readJson(statsPath);
  const stories =
    options.stories && typeof options.stories === "object"
      ? options.stories
      : options.stories
        ? readJson(options.stories)
        : defaultStories(stats);
  if (options.year && Number(options.year) !== stats.year) {
    throw new WrappedError(
      `--year ${options.year} does not match deck-stats.json year ${stats.year}`,
    );
  }
  const mediaPath =
    options["media-manifest"] ??
    (typeof statsPath === "string"
      ? path.join(path.dirname(statsPath), "media-manifest.json")
      : null);
  const { media } = loadMedia(mediaPath);
  const name = String(options.name ?? stories.name ?? "")
    .trim()
    .slice(0, 40);
  const ctx = {
    stats,
    used: new Set(["year"]),
    media,
    usedMedia: new Set(),
    warnings: [],
    buildCount: 0,
    name,
  };
  const slides = Array.isArray(stories.slides) ? stories.slides : [];
  if (!slides.length) throw new WrappedError("stories.json has no slides");
  if (slides.length > 20)
    throw new WrappedError(
      "stories.json has more than 20 slides; pick the strongest 10–16",
    );
  const sections = slides
    .map((s, i) => slideHtml(ctx, s, i, slides.length))
    .join("\n");
  const S = {};
  for (const p of [...ctx.used].sort()) projectStat(S, stats, p);
  const template = fs.readFileSync(options.template ?? TEMPLATE_PATH, "utf8");
  const title = name
    ? `${name}’s ${stats.year}, wrapped`
    : `${stats.year}, wrapped`;
  let html = template
    .replace("{{TITLE}}", () => escapeHtml(title))
    .replace("{{DESCRIPTION}}", () =>
      escapeHtml(`${title}: what got built and shipped this year.`),
    )
    .replace("<!--SLIDES-->", () => sections)
    .replace(
      /\/\*STATS\*\/[\s\S]*?\/\*END\*\//,
      // The statement ends after the marker, whatever a formatter did inside it.
      () => `/*STATS*/${jsonForScript(S)}/*END*/;`,
    );
  // The deck's own sound: the score its slides and holds compose, with the
  // engine that plays it, inside the same script. A deck whose slides cannot
  // be scored keeps no music block and no button.
  const score =
    options.sound === false || options["no-sound"]
      ? null
      : deckMusicScore(readSlides(html));
  if (score)
    html = html.replace(
      MUSIC_BLOCK_RE,
      // The statement ends after the marker, whatever a formatter did inside it.
      () => `/*MUSIC*/${musicBlock(jsonForScript(score))}/*END*/;`,
    );
  ensureDir(options.out);
  const htmlPath = path.join(options.out, "index.html");
  fs.writeFileSync(htmlPath, html);
  fs.writeFileSync(path.join(options.out, "favicon.svg"), FAVICON);
  return {
    html: htmlPath,
    slides: slides.length,
    warnings: ctx.warnings,
    media: [...ctx.usedMedia],
  };
}

// --------------------------------------------------------------------- audit

const TOKEN_RE =
  /<!--([\s\S]*?)-->|<(script|style)\b([^>]*)>([\s\S]*?)<\/\2\s*>|<(\/?)([a-zA-Z][\w:-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>|([^<]+)|</g;
const ATTR_RE =
  /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const GEOMETRY_ATTRS = new Set([
  "d",
  "points",
  "viewbox",
  "transform",
  "x",
  "y",
  "x1",
  "x2",
  "y1",
  "y2",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "width",
  "height",
  "offset",
  "stroke-dasharray",
  "pathlength",
]);
const COLOR_ATTRS = new Set([
  "style",
  "fill",
  "stroke",
  "stop-color",
  "color",
  "flood-color",
  "lighting-color",
  "bgcolor",
]);
const MEDIA_TAGS = new Set([
  "img",
  "video",
  "source",
  "image",
  "audio",
  "input",
]);
const URL_ATTRS = new Set([
  "src",
  "srcset",
  "href",
  "xlink:href",
  "poster",
  "action",
  "formaction",
  "data",
  "background",
]);
const DATA_URI_RE = /data:[a-z0-9.+/-]*(?:;[a-z0-9=.+-]+)*,[a-z0-9+/=%._~-]*/gi;

function parseAttrs(text) {
  const attrs = [];
  for (const a of String(text ?? "").matchAll(ATTR_RE)) {
    attrs.push({
      name: a[1].toLowerCase(),
      value: decodeEntities(a[2] ?? a[3] ?? a[4] ?? ""),
    });
  }
  return attrs;
}

/** Splits an HTML document into the surfaces the audit checks. */
export function parseHtmlSurfaces(html) {
  const out = {
    texts: [],
    comments: [],
    attrs: [],
    styles: [],
    scripts: [],
    elements: [],
  };
  for (const m of String(html).matchAll(TOKEN_RE)) {
    if (m[1] !== undefined) out.comments.push(m[1]);
    else if (m[2]) {
      const tag = m[2].toLowerCase();
      const attrs = parseAttrs(m[3]);
      out.elements.push({ tag, attrs });
      for (const a of attrs) out.attrs.push({ tag, ...a });
      (tag === "script" ? out.scripts : out.styles).push(m[4]);
    } else if (m[6]) {
      if (m[5]) continue;
      const tag = m[6].toLowerCase();
      const attrs = parseAttrs(m[7]);
      out.elements.push({ tag, attrs });
      for (const a of attrs) out.attrs.push({ tag, ...a });
    } else if (m[8] !== undefined) {
      const text = decodeEntities(m[8]);
      if (text.trim()) out.texts.push(text);
    }
  }
  return out;
}

function decodeDataUri(uri) {
  const m = /^data:([^,]*?),(.*)$/s.exec(uri);
  if (!m) return null;
  const isB64 = /;base64$/i.test(m[1]);
  try {
    return isB64
      ? Buffer.from(m[2], "base64")
      : Buffer.from(decodeURIComponent(m[2]), "utf8");
  } catch {
    return null;
  }
}

function walkParity(sNode, statsNode, where, findings) {
  if (sNode === null || sNode === undefined) return;
  if (typeof sNode !== "object") {
    if (sNode !== statsNode) {
      findings.push({
        check: "parity",
        rule: "embedded-value",
        where: `S.${where}`,
        match: String(sNode),
        detail: `deck-stats.json has ${JSON.stringify(statsNode)}`,
      });
    }
    return;
  }
  if (Array.isArray(sNode)) {
    sNode.forEach((v, i) => {
      const byId =
        v &&
        typeof v === "object" &&
        !Array.isArray(v) &&
        "id" in v &&
        Array.isArray(statsNode);
      const target = byId
        ? statsNode.find((x) => x?.id === v.id)
        : statsNode?.[i];
      walkParity(v, target, `${where}.${byId ? v.id : i}`, findings);
    });
    return;
  }
  for (const [k, v] of Object.entries(sNode))
    walkParity(v, statsNode?.[k], where ? `${where}.${k}` : k, findings);
}

/**
 * The deck gate, as a function: number parity, media gate and leak scan.
 * Returns { ok, findings[] }; each finding has check, rule, match, where, detail
 * and, for media, media_id.
 */
/**
 * The leak scan is only as good as its deny-list: refuse anything that is not
 * this edition's redaction_manifest.json rather than scanning with nothing.
 */
function checkRedactionManifest(manifest, stats) {
  if (manifest === null || manifest === undefined) return;
  const lists = ["terms", "emails", "sha_prefixes", "regexes"];
  if (
    typeof manifest !== "object" ||
    !lists.every((k) => Array.isArray(manifest[k])) ||
    !Array.isArray(manifest.paths?.absolute) ||
    !Array.isArray(manifest.paths?.files)
  )
    throw new WrappedError(
      "The manifest is not a redaction_manifest.json (it needs terms, emails, paths, sha_prefixes and regexes). Pass the one sanitize wrote next to deck-stats.json.",
    );
  const deckEdition = stats?.edition?.slug;
  if (deckEdition && manifest.edition && manifest.edition !== deckEdition)
    throw new WrappedError(
      `The manifest is for edition "${manifest.edition}" but the deck is edition "${deckEdition}". Pass the redaction_manifest.json from the same edition folder.`,
    );
}

/**
 * The sound's rules: no network API anywhere in the script, and, when the deck
 * carries music, a score that is exactly what its slides compose and the
 * skill's own engine. A deck with no music block is valid.
 */
function auditMusic(text, doc, findings) {
  for (const script of doc.scripts) {
    // The stats are data (a person's own build titles can say "fetch()" or
    // "WebSocket"), not code: only the code around them is checked.
    const code = script.replace(/\/\*STATS\*\/[\s\S]*?\/\*END\*\//, "");
    for (const re of NETWORK_API_RES) {
      const m = re.exec(code);
      if (m)
        findings.push({
          check: "offline",
          rule: "music-network",
          where: "script",
          match: m[0],
          detail:
            "the deck is one offline file; its script cannot reach the network",
        });
    }
  }
  const block = MUSIC_BLOCK_RE.exec(text);
  if (!block || /^null;?$/.test(block[1].trim())) return;
  const fail = (detail, match = "") =>
    findings.push({
      check: "parity",
      rule: "music-parity",
      where: "music",
      match,
      detail,
    });
  const scoreMatch = SCORE_BLOCK_RE.exec(block[1]);
  let embedded;
  try {
    embedded = JSON.parse(scoreMatch?.[1] ?? "");
  } catch {
    fail("the music block has no readable /*SCORE*/ JSON");
    return;
  }
  const expected = deckMusicScore(readSlides(text));
  if (!expected) {
    fail("the deck's slides cannot be scored, so it must carry no music");
    return;
  }
  const want = JSON.stringify(expected);
  if (JSON.stringify(embedded) !== want) {
    const where = [
      "seed",
      "mood",
      "key",
      "mode",
      "bpm",
      "motif",
      "master",
    ].find(
      (k) => JSON.stringify(embedded?.[k]) !== JSON.stringify(expected[k]),
    );
    fail(
      where
        ? `the embedded score differs from the one the slides compose (${where})`
        : "the embedded score differs from the one the slides compose (sections)",
      where ?? "sections",
    );
    return;
  }
  if (block[1] !== musicBlock(scoreMatch[1]))
    findings.push({
      check: "parity",
      rule: "music-engine",
      where: "music",
      match: "",
      detail:
        "the music block is not this skill's engine: render the deck again",
    });
}

export function auditDeck({
  html,
  stats,
  manifest = null,
  mediaManifest = null,
  sizeCapBytes = DEFAULT_SIZE_CAP_BYTES,
}) {
  checkRedactionManifest(manifest, stats);
  const findings = [];
  const text = String(html ?? "");
  const bytes = Buffer.byteLength(text);
  if (bytes > sizeCapBytes) {
    findings.push({
      check: "media",
      rule: "size-cap",
      where: "index.html",
      match: String(bytes),
      detail: `deck is ${bytes} bytes; the cap is ${sizeCapBytes}`,
    });
  }
  const doc = parseHtmlSurfaces(text);

  // Structure: one engine script, no handlers, nothing loaded from the network.
  const scripts = doc.elements.filter((e) => e.tag === "script");
  if (scripts.length !== 1)
    findings.push({
      check: "structure",
      rule: "script-count",
      where: "html",
      match: String(scripts.length),
      detail: "the deck must carry exactly one inline script",
    });
  for (const a of doc.attrs) {
    if (/^on/.test(a.name))
      findings.push({
        check: "structure",
        rule: "event-handler",
        where: `<${a.tag}>`,
        match: a.name,
        detail: "inline event handler",
      });
    if (
      URL_ATTRS.has(a.name) &&
      a.tag !== "a" &&
      /^\s*(?:https?:)?\/\//i.test(a.value)
    ) {
      findings.push({
        check: "offline",
        rule: "external-resource",
        where: `<${a.tag} ${a.name}>`,
        match: a.value.slice(0, 120),
        detail: "loads from the network",
      });
    }
    if (/javascript:/i.test(a.value))
      findings.push({
        check: "structure",
        rule: "javascript-url",
        where: `<${a.tag} ${a.name}>`,
        match: a.value.slice(0, 60),
        detail: "javascript: URL",
      });
  }
  const cssSources = [
    ...doc.styles,
    ...doc.attrs.filter((a) => a.name === "style").map((a) => a.value),
  ];
  for (const css of cssSources) {
    for (const m of css.matchAll(
      /@import|url\(\s*['"]?\s*((?:https?:)?\/\/[^'")\s]*)/gi,
    )) {
      findings.push({
        check: "offline",
        rule: "external-resource",
        where: "css",
        match: m[0].slice(0, 120),
        detail: "loads from the network",
      });
    }
  }

  // Number parity: data-count / data-stat elements and the embedded S.
  for (const el of doc.elements) {
    const get = (n) => el.attrs.find((a) => a.name === n)?.value;
    if (get("data-count") !== undefined && get("data-stat") === undefined) {
      findings.push({
        check: "parity",
        rule: "unbound-number",
        where: `<${el.tag}>`,
        match: get("data-count"),
        detail: "data-count without data-stat",
      });
    }
  }
  for (const m of text.matchAll(
    /<(span|tspan)\b([^>]*\bdata-stat=[^>]*)>([^<]*)<\/\1>/g,
  )) {
    const attrs = Object.fromEntries(
      parseAttrs(m[2]).map((a) => [a.name, a.value]),
    );
    const statPath = attrs["data-stat"];
    const format = attrs["data-format"] ?? "int";
    const base = resolveStat(stats, statPath);
    if (base === undefined || base === null) {
      findings.push({
        check: "parity",
        rule: "unknown-stat",
        where: statPath,
        match: decodeEntities(m[3]),
        detail: "not in deck-stats.json",
      });
      continue;
    }
    const offset = Number(attrs["data-offset"] ?? 0);
    const expected = offset ? Number(base) + offset : base;
    if (
      attrs["data-count"] !== undefined &&
      Number(attrs["data-count"]) !== Number(expected)
    ) {
      findings.push({
        check: "parity",
        rule: "data-count",
        where: statPath,
        match: attrs["data-count"],
        detail: `deck-stats.json gives ${expected}`,
      });
    }
    const shown = decodeEntities(m[3]);
    if (shown !== formatStat(expected, format)) {
      findings.push({
        check: "parity",
        rule: "shown-value",
        where: statPath,
        match: shown,
        detail: `deck-stats.json gives ${formatStat(expected, format)}`,
      });
    }
  }
  auditMusic(text, doc, findings);
  const sMatch = /\/\*STATS\*\/([\s\S]*?)\/\*END\*\//.exec(text);
  let S = null;
  if (!sMatch)
    findings.push({
      check: "parity",
      rule: "missing-S",
      where: "script",
      match: "",
      detail: "no embedded /*STATS*/ block",
    });
  else {
    try {
      S = JSON.parse(sMatch[1]);
      walkParity(S, stats, "", findings);
    } catch (error) {
      findings.push({
        check: "parity",
        rule: "bad-S",
        where: "script",
        match: "",
        detail: error.message,
      });
    }
  }

  // Media gate.
  const items = mediaManifest?.items ?? [];
  const checkMedia = (uri, where, mediaId) => {
    const buf = decodeDataUri(uri);
    if (!buf) {
      findings.push({
        check: "media",
        rule: "bad-data-uri",
        where,
        media_id: mediaId ?? null,
        match: uri.slice(0, 40),
        detail: "cannot decode",
      });
      return;
    }
    const hash = sha256(buf);
    const item = items.find((x) => x.sha256 === hash);
    if (!item) {
      const original = items.find((x) => x.original_sha256 === hash);
      if (original) {
        findings.push({
          check: "media",
          rule: "unfrosted",
          where,
          media_id: original.id,
          match: original.id,
          detail: `crisp original of ${original.treatment} media ${original.id}`,
        });
      } else {
        findings.push({
          check: "media",
          rule: "unknown-media",
          where,
          media_id: mediaId ?? hash.slice(0, 12),
          match: mediaId ?? hash.slice(0, 12),
          detail: "not in this edition's media-manifest.json",
        });
      }
      return;
    }
    const privacy =
      item.privacy ??
      (item.repo_visibility === "public" ? "full" : "generalized");
    if (stats?.edition?.public_only && item.repo_visibility !== "public") {
      findings.push({
        check: "media",
        rule: "non-public-media",
        where,
        media_id: item.id,
        match: item.id,
        detail: `${item.repo_visibility} repo media in a public edition`,
      });
    }
    if (privacy === "metrics-only") {
      findings.push({
        check: "media",
        rule: "metrics-only-media",
        where,
        media_id: item.id,
        match: item.id,
        detail: "media from a metrics-only repo",
      });
    }
    if (
      privacy === "generalized" &&
      item.treatment !== "frosted" &&
      !item.approved
    ) {
      findings.push({
        check: "media",
        rule: "crisp-private",
        where,
        media_id: item.id,
        match: item.id,
        detail: "private media shown crisp without approval",
      });
    }
  };
  for (const el of doc.elements) {
    if (!MEDIA_TAGS.has(el.tag)) continue;
    const mediaId = el.attrs.find((a) => a.name === "data-media-id")?.value;
    for (const a of el.attrs) {
      if (!["src", "poster", "href", "xlink:href", "srcset"].includes(a.name))
        continue;
      if (/^\s*data:/i.test(a.value))
        checkMedia(a.value.trim(), `<${el.tag} ${a.name}>`, mediaId);
      else if (a.value.trim() && !/^\s*(?:https?:)?\/\//i.test(a.value)) {
        findings.push({
          check: "media",
          rule: "not-embedded",
          where: `<${el.tag} ${a.name}>`,
          media_id: mediaId ?? null,
          match: a.value.slice(0, 80),
          detail: "media must be embedded from media-manifest.json",
        });
      }
    }
  }
  for (const css of cssSources) {
    for (const m of css.matchAll(/url\(\s*['"]?(data:[^'")]+)/gi))
      checkMedia(m[1], "css url()", null);
  }

  // Confidentiality leak scan over every surface.
  if (manifest) {
    const scan = createLeakScanner(manifest);
    const strip = (s) => s.replace(DATA_URI_RE, "data:");
    for (const t of doc.texts) findings.push(...scan(t, { where: "text" }));
    for (const c of doc.comments)
      findings.push(...scan(c, { where: "comment" }));
    for (const a of doc.attrs) {
      findings.push(
        ...scan(strip(a.value), {
          where: `<${a.tag} ${a.name}>`,
          colorSafe: COLOR_ATTRS.has(a.name),
          geometry: GEOMETRY_ATTRS.has(a.name),
        }),
      );
    }
    for (const s of doc.styles)
      findings.push(...scan(strip(s), { where: "style", colorSafe: true }));
    if (S)
      for (const s of collectStrings(S))
        findings.push(...scan(s, { where: "S" }));
    for (const s of doc.scripts) {
      findings.push(
        ...scan(
          strip(
            s
              .replace(/\/\*STATS\*\/[\s\S]*?\/\*END\*\//, "")
              .replace(MUSIC_BLOCK_RE, ""),
          ),
          { where: "script", colorSafe: true },
        ),
      );
    }
    // The words as they are drawn: inline tags (b, span, a, tspan…) join with
    // nothing between them, so "North<b>wind</b>" is read as Northwind.
    const seen = new Set(
      findings.map((f) => `${f.rule}:${String(f.match).toLowerCase()}`),
    );
    for (const line of drawnTextLines(html)) {
      for (const f of scan(line, { where: "drawn text" })) {
        const key = `${f.rule}:${String(f.match).toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        findings.push(f);
      }
    }
  }
  return { ok: findings.length === 0, findings };
}

// Tags that start a new line on the page. Every other tag (b, span, u, abbr,
// font, a, tspan…) is drawn inline, so the words on either side join.
const BLOCK_TAGS = new Set(
  "address article aside blockquote body br caption dd details dialog div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 head header hr html li main nav ol option p pre section summary table tbody td textarea tfoot th thead title tr ul svg text foreignobject".split(
    " ",
  ),
);
// Characters a browser draws as nothing: soft hyphens, zero-width and
// direction marks, joiners, variation selectors, fillers and the like.
const INVISIBLE_RE = /\p{Default_Ignorable_Code_Point}/gu;

/**
 * The page's words as they are drawn, one line per block. It walks the same
 * tokens as the per-node scan, in source order, so a comment or a script
 * body is told apart the way the browser does. Only block tags break a line;
 * any other tag, a comment, an invisible character or a line break in the
 * source between two halves of a name leaves them joined as they are drawn.
 */
function drawnTextLines(html) {
  const lines = [];
  let line = "";
  const breakLine = () => {
    lines.push(line);
    line = "";
  };
  for (const m of String(html).matchAll(new RegExp(TOKEN_RE.source, "g"))) {
    if (m[1] !== undefined) continue; // a comment draws nothing
    if (m[2] !== undefined) breakLine(); // script or style: not drawn
    else if (m[6] !== undefined) {
      if (BLOCK_TAGS.has(m[6].toLowerCase())) breakLine();
    } else line += m[8] ?? m[0]; // text, or a lone "<"
  }
  breakLine();
  return lines
    .map((text) =>
      decodeEntities(text)
        // A named entity this decoder does not know (&lrm;, &ensp;…) may
        // draw as nothing, so it joins its neighbours too.
        .replace(/&[a-z][a-z0-9]*;/gi, "")
        .replace(INVISIBLE_RE, "")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter(Boolean);
}

/** Reads the stats, redaction manifest and media manifest an audit of `options.stats` needs. */
function loadAuditInputs(options) {
  const stats = readJson(options.stats);
  const manifestPath =
    options.manifest ??
    path.join(path.dirname(options.stats), "redaction_manifest.json");
  if (options.manifest && !fs.existsSync(manifestPath))
    throw new WrappedError(`--manifest ${manifestPath} does not exist`);
  const manifest = fs.existsSync(manifestPath) ? readJson(manifestPath) : null;
  if (!manifest && stats.edition?.privacy_modes?.some((m) => m !== "full")) {
    throw new WrappedError(
      "This edition has generalized or metrics-only repos: pass --manifest <redaction_manifest.json>",
    );
  }
  const mediaPath =
    options["media-manifest"] ??
    path.join(path.dirname(options.stats), "media-manifest.json");
  if (options["media-manifest"] && !fs.existsSync(mediaPath))
    throw new WrappedError(`--media-manifest ${mediaPath} does not exist`);
  const mediaManifest = fs.existsSync(mediaPath) ? readJson(mediaPath) : null;
  const sizeCapBytes = options["size-cap"]
    ? Number(options["size-cap"])
    : DEFAULT_SIZE_CAP_BYTES;
  return { stats, manifest, mediaManifest, sizeCapBytes };
}

/** File-based audit for the CLI. */
export function audit(options = {}) {
  if (!options.html || !options.stats)
    throw new WrappedError(
      "audit needs --html <index.html> and --stats <deck-stats.json>",
    );
  return auditDeck({
    html: fs.readFileSync(options.html, "utf8"),
    ...loadAuditInputs(options),
  });
}

// --------------------------------------------------------------------- media

/** Image and clip URLs in PR or release body_html, the Demo section first. */
export function extractMediaUrls(bodyHtml) {
  const html = String(bodyHtml ?? "");
  const demo = /<h[1-4][^>]*>(?:\s|<[^>]+>)*demo\b/i.exec(html);
  const demoStart = demo ? demo.index : -1;
  const nextHead =
    demoStart >= 0 ? html.slice(demoStart + 4).search(/<h[1-2][^>]*>/i) : -1;
  const demoEnd =
    demoStart >= 0 && nextHead >= 0 ? demoStart + 4 + nextHead : html.length;
  const found = [];
  const re =
    /<(img|video|source)\b([^>]*)>|<a\b([^>]*href="([^"]+\.(?:mp4|mov|webm)(?:\?[^"]*)?)")[^>]*>/gi;
  for (const m of html.matchAll(re)) {
    let url;
    let kind;
    if (m[1]) {
      const attrs = Object.fromEntries(
        parseAttrs(m[2]).map((a) => [a.name, a.value]),
      );
      url = attrs.src ?? attrs["data-canonical-src"];
      kind = m[1].toLowerCase() === "img" ? "image" : "clip";
    } else {
      url = decodeEntities(m[4]);
      kind = "clip";
    }
    if (
      !url ||
      /^data:/i.test(url) ||
      /\.svg(\?|$)|shields\.io|badge/i.test(url)
    )
      continue;
    found.push({
      url,
      kind,
      demo: m.index >= demoStart && m.index < demoEnd && demoStart >= 0,
      at: m.index,
    });
  }
  const seen = new Set();
  return found
    .sort((a, b) => Number(b.demo) - Number(a.demo) || a.at - b.at)
    .filter((f) => (seen.has(f.url) ? false : (seen.add(f.url), true)))
    .map(({ url, kind, demo: d }) => ({ url, kind, demo: d }));
}

export function sniffMedia(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf.toString("latin1", 1, 4) === "PNG")
    return { kind: "image", ext: "png" };
  if (buf[0] === 0xff && buf[1] === 0xd8) return { kind: "image", ext: "jpg" };
  if (buf.toString("latin1", 0, 3) === "GIF")
    return { kind: "image", ext: "gif" };
  if (
    buf.toString("latin1", 0, 4) === "RIFF" &&
    buf.toString("latin1", 8, 12) === "WEBP"
  )
    return { kind: "image", ext: "webp" };
  if (buf.toString("latin1", 4, 8) === "ftyp")
    return {
      kind: "clip",
      ext: buf.toString("latin1", 8, 10) === "qt" ? "mov" : "mp4",
    };
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3)
    return { kind: "clip", ext: "webm" };
  return null;
}

const CLIP_CAP_BYTES = 1.5 * 1024 * 1024;

function ffmpegArgs(input, output, { kind, frosted, crf = 30, width = 720 }) {
  const blur = frosted
    ? ",boxblur=luma_radius='min(6,min(w,h)/2-1)':luma_power=2:chroma_radius='min(6,min(cw,ch)/2-1)':chroma_power=2"
    : "";
  if (kind === "image") {
    const w = frosted ? 480 : 900;
    return [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      input,
      "-vf",
      `scale=w='min(${w},iw)':h=-2${blur}`,
      "-map_metadata",
      "-1",
      "-frames:v",
      "1",
      "-q:v",
      "4",
      output,
    ];
  }
  return [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    input,
    "-t",
    "6",
    "-an",
    "-vf",
    `scale=w='trunc(min(${width},iw)/2)*2':h=-2${blur}`,
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-preset",
    "veryfast",
    "-crf",
    String(crf),
    "-movflags",
    "+faststart",
    "-map_metadata",
    "-1",
    output,
  ];
}

function contactSheet(candidates) {
  const cards = candidates
    .map((c) => {
      const src = `raw/${escapeHtml(path.basename(c.raw_file))}`;
      const el =
        c.kind === "clip"
          ? `<video src="${src}" muted loop autoplay playsinline></video>`
          : `<img src="${src}" alt="">`;
      return `<figure>${el}<figcaption><b>${escapeHtml(c.id)}</b> · build ${escapeHtml(c.build)} · ${escapeHtml(c.repo_visibility)} · ${escapeHtml(c.build_title)}</figcaption></figure>`;
    })
    .join("\n");
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Code Wrapped media (local only)</title><style>body{font:14px system-ui,sans-serif;background:#111;color:#eee;margin:24px}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:16px}figure{margin:0;background:#1c1c1c;border-radius:10px;overflow:hidden}img,video{width:100%;display:block;background:#000}figcaption{padding:8px 10px}</style></head><body><h1>Media candidates</h1><p>Local only. Private images are frosted in generalized decks unless you approve their ids with <code>media --approve</code>.</p><main>${cards}</main></body></html>\n`;
}

/**
 * Pulls screenshots and clips from merged PR and release descriptions,
 * writes media/raw/, media/contact-sheet.html and, per edition,
 * media-manifest.json with crisp or frosted copies. Without ffmpeg it
 * reports the skip and writes empty manifests, so decks use drawn visuals.
 */
export async function media(options = {}, deps = {}) {
  const runDir = options["run-dir"] ?? options.runDir;
  if (!runDir) throw new WrappedError("media needs --run-dir <dir>");
  const log = deps.log ?? ((line) => process.stderr.write(`${line}\n`));
  const raw = readJson(path.join(runDir, "raw_context.json"));
  const maxPerBuild = Math.max(1, Number(options["max-per-build"] ?? 3));
  const approve = new Set(parseCsv(options.approve));
  const editionsDir = path.join(runDir, "editions");
  const editionSlugs = fs.existsSync(editionsDir)
    ? fs
        .readdirSync(editionsDir)
        .filter((d) =>
          fs.existsSync(path.join(editionsDir, d, "edition_plan.json")),
        )
    : [];
  if (!editionSlugs.length)
    throw new WrappedError("Run sanitize before media: no editions found");
  const ffmpeg =
    deps.ffmpegPath !== undefined ? deps.ffmpegPath : findOnPath("ffmpeg");
  const runFfmpeg = deps.runFfmpeg ?? ((args) => runBinary(ffmpeg, args));
  const writeManifest = (slug, items, extra = {}) =>
    writeJson(path.join(editionsDir, slug, "media-manifest.json"), {
      schema_version: SCHEMA_VERSION,
      edition: slug,
      ...extra,
      items,
    });
  if (!ffmpeg) {
    log(
      "media skipped: ffmpeg was not found on PATH, so screenshots cannot be resized or frosted. Decks will use drawn visuals. Install ffmpeg and rerun media to embed them.",
    );
    for (const slug of editionSlugs)
      writeManifest(slug, [], { skipped: "ffmpeg-not-found" });
    return {
      skipped: "ffmpeg-not-found",
      candidates: [],
      editions: editionSlugs,
    };
  }
  const source =
    sourceFromOptions(options, deps) ??
    createGhCliSource(deps.runGh, { log: deps.log, ...deps.ghRetry });
  const rawDir = ensureDir(path.join(runDir, "media", "raw"));
  const repoById = new Map(raw.repos.map((r) => [r.id, r]));
  const candidates = [];
  for (const build of raw.builds.slice(0, 16)) {
    const repo = repoById.get(build.repo);
    if (!repo || repo.slug.startsWith("local/")) continue;
    const urls = [];
    const numbers = [...build.pr_numbers].reverse().slice(0, 6);
    for (const n of numbers) {
      try {
        urls.push(
          ...extractMediaUrls(source.pullHtml(repo.slug, n)?.body_html),
        );
      } catch (error) {
        log(`media: cannot read ${repo.slug} pull ${n}: ${error.message}`);
      }
    }
    for (const tag of build.releases.slice(0, 2)) {
      try {
        urls.push(
          ...extractMediaUrls(source.releaseHtml(repo.slug, tag)?.body_html),
        );
      } catch {
        // release notes are optional
      }
    }
    let k = 0;
    const seen = new Set();
    for (const u of urls) {
      if (k >= maxPerBuild || seen.has(u.url)) continue;
      seen.add(u.url);
      let buf;
      try {
        buf = await source.download(u.url);
      } catch (error) {
        const privateHint =
          repo.visibility === "private" &&
          /HTTP (?:401|403|404)|redirected off GitHub/.test(error.message)
            ? " Private attachments need a signed-in GitHub session, which this download does not have, so this slide gets a drawn visual instead."
            : "";
        log(
          `media: download failed for a ${repo.visibility} ${u.kind} in build ${build.id}: ${error.message}.${privateHint}`,
        );
        continue;
      }
      const sniff = sniffMedia(buf);
      if (!sniff) {
        // GitHub answers a signed-out request for a private attachment with a page, not the file.
        if (repo.visibility === "private")
          log(
            `media: a private ${u.kind} in build ${build.id} came back as a web page, not the file. Private attachments need a signed-in GitHub session, which this download does not have, so this slide gets a drawn visual instead.`,
          );
        continue;
      }
      k += 1;
      const id = `${build.id}-${k}`;
      const rawFile = path.join(rawDir, `${id}.${sniff.ext}`);
      fs.writeFileSync(rawFile, buf);
      candidates.push({
        id,
        build: build.id,
        build_title: build.title,
        repo: repo.id,
        repo_visibility: repo.visibility,
        kind: sniff.kind,
        raw_file: rawFile,
        original_sha256: sha256(buf),
        demo: u.demo,
      });
    }
  }
  fs.writeFileSync(
    path.join(runDir, "media", "contact-sheet.html"),
    contactSheet(candidates),
  );
  writeJson(
    path.join(runDir, "media", "candidates.json"),
    candidates.map(({ raw_file: f, ...c }) => ({
      ...c,
      file: path.relative(path.join(runDir, "media"), f),
    })),
  );

  const processedDir = ensureDir(path.join(runDir, "media", "processed"));
  const cache = new Map();
  const process1 = (c, frosted) => {
    const key = `${c.id}:${frosted}`;
    if (cache.has(key)) return cache.get(key);
    let result = null;
    const ext = c.kind === "image" ? "jpg" : "mp4";
    const out = path.join(
      processedDir,
      `${c.id}${frosted ? "-frost" : ""}.${ext}`,
    );
    const attempts =
      c.kind === "image"
        ? [{}]
        : [
            { crf: 30, width: 720 },
            { crf: 36, width: 540 },
            { crf: 40, width: 400 },
          ];
    for (const a of attempts) {
      try {
        runFfmpeg(ffmpegArgs(c.raw_file, out, { kind: c.kind, frosted, ...a }));
      } catch (error) {
        log(
          `media: ffmpeg could not process ${c.id}: ${String(error.message).split("\n")[0]}`,
        );
        break;
      }
      if (!fs.existsSync(out)) break;
      const size = fs.statSync(out).size;
      if (c.kind === "image" || size <= CLIP_CAP_BYTES) {
        result = {
          file: out,
          mime: c.kind === "image" ? "image/jpeg" : "video/mp4",
        };
        break;
      }
    }
    if (!result && c.kind === "clip")
      log(`media: ${c.id} stays over 1.5 MB after re-encoding; skipped`);
    cache.set(key, result);
    return result;
  };

  const editions = [];
  for (const slug of editionSlugs) {
    const plan = readJson(path.join(editionsDir, slug, "edition_plan.json"));
    const mediaDir = path.join(editionsDir, slug, "media");
    fs.rmSync(mediaDir, { recursive: true, force: true });
    ensureDir(mediaDir);
    const items = [];
    for (const c of candidates) {
      const repo = plan.repos[c.repo];
      if (!repo || repo.privacy === "metrics-only") continue;
      if (plan.public_only && c.repo_visibility !== "public") continue;
      const approved = approve.has(c.id);
      const frosted = repo.privacy === "generalized" && !approved;
      const done = process1(c, frosted);
      if (!done) continue;
      const file = `${c.id}${path.extname(done.file)}`;
      fs.copyFileSync(done.file, path.join(mediaDir, file));
      const bytes = fs.readFileSync(done.file);
      items.push({
        id: c.id,
        build: c.build,
        repo_visibility: c.repo_visibility,
        privacy: repo.privacy,
        kind: c.kind,
        treatment: frosted ? "frosted" : "crisp",
        approved,
        sha256: sha256(bytes),
        original_sha256: c.original_sha256,
        bytes: bytes.length,
        file: `media/${file}`,
        mime: done.mime,
      });
    }
    writeManifest(slug, items);
    editions.push({ slug, items: items.length });
  }
  return { skipped: null, candidates: candidates.map((c) => c.id), editions };
}

// --------------------------------------------------------------------- video

/** Fixed output names: never derived from a repo, edition or person. */
export const VIDEO_FILES = Object.freeze({
  full: "wrapped-9x16.mp4",
  short: "wrapped-9x16-short.mp4",
  feed: "wrapped-4x5.mp4",
  cover: "cover.png",
  caption: "caption.txt",
});
export const VIDEO_CUTS = ["full", "short", "feed"];
export const MISSING_TOOL_EXIT = 3;

/** Refuses before any work when a fixed output name in --out is taken by something other than a file. */
function checkOutputSlots(outDir, names) {
  for (const name of names) {
    let st;
    try {
      st = fs.lstatSync(path.join(outDir, name));
    } catch {
      continue;
    }
    if (!st.isFile())
      throw new WrappedError(
        `${path.join(outDir, name)} exists and is not a file; move it out of the way or pick another --out`,
      );
  }
}

/** The folders mkdirSync(dir, {recursive}) would create, deepest first. */
function missingDirs(dir) {
  const missing = [];
  for (let d = path.resolve(dir); !fs.existsSync(d); d = path.dirname(d)) {
    missing.push(d);
    if (path.dirname(d) === d) break;
  }
  return missing;
}

/**
 * Puts finished files into --out all at once or not at all. They are first
 * copied into a staging folder inside --out (same volume, so the final step
 * is a rename), then each existing file of the same name is set aside and
 * the new one renamed in. Any failure puts the old files back, removes the
 * new ones, the staging folder and any folder this run made (only while it
 * is still empty). If an old file cannot be put back, the staging folder is
 * kept and the error names it, so nothing of the person's is lost.
 */
export function publishOutputs(
  fromDir,
  names,
  outDir,
  { rename = fs.renameSync } = {},
) {
  checkOutputSlots(outDir, names);
  const created = missingDirs(outDir);
  let stage = null;
  const placed = [];
  const setAside = [];
  try {
    fs.mkdirSync(outDir, { recursive: true });
    stage = fs.mkdtempSync(path.join(outDir, ".code-wrapped-staging-"));
    for (const name of names)
      fs.copyFileSync(path.join(fromDir, name), path.join(stage, name));
    for (const name of names) {
      const target = path.join(outDir, name);
      if (fs.existsSync(target)) {
        rename(target, path.join(stage, `previous-${name}`));
        setAside.push(name);
      }
      rename(path.join(stage, name), target);
      placed.push(name);
    }
  } catch (error) {
    let restored = true;
    for (const name of placed) {
      try {
        fs.rmSync(path.join(outDir, name), { force: true });
      } catch {
        restored = false;
      }
    }
    for (const name of setAside) {
      try {
        rename(path.join(stage, `previous-${name}`), path.join(outDir, name));
      } catch {
        restored = false;
      }
    }
    if (!restored)
      throw new WrappedError(
        `${error.message}. Putting the earlier files in ${outDir} back also failed; they are kept in ${stage} as previous-<name>.`,
      );
    if (stage) fs.rmSync(stage, { recursive: true, force: true });
    for (const dir of created) {
      try {
        fs.rmdirSync(dir);
      } catch (cleanupError) {
        // A deeper folder a half-finished mkdir never made: keep going up.
        if (cleanupError.code === "ENOENT") continue;
        break; // not empty: someone else is using it
      }
    }
    throw error;
  }
  fs.rmSync(stage, { recursive: true, force: true });
}

/**
 * The `--mood`, `--seed` and `--score` options of `music` and `video`, checked:
 * { mood, seed, score }, each undefined when not given.
 */
function musicOptions(options) {
  if (options.mood !== undefined && !MOODS.includes(options.mood))
    throw new WrappedError(`--mood takes ${MOODS.join(", ")}`);
  let seed;
  if (options.seed !== undefined) {
    if (
      !/^\d{1,10}$/.test(String(options.seed)) ||
      Number(options.seed) > 4294967295
    )
      throw new WrappedError(
        "--seed takes a whole number from 0 to 4294967295",
      );
    seed = Number(options.seed);
  }
  let score;
  if (options.score !== undefined) {
    if (options.mood !== undefined || options.seed !== undefined)
      throw new WrappedError(
        "--score already holds the mood and seed; leave --mood and --seed out",
      );
    const file = String(options.score);
    if (!fs.existsSync(file))
      throw new WrappedError(`--score ${file} does not exist`);
    if (fs.statSync(file).size > MAX_SCORE_BYTES)
      throw new WrappedError(
        `--score ${file} is larger than 64 KB; a score holds numbers and short names only`,
      );
    try {
      score = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      throw new WrappedError(`--score ${file} is not valid JSON`);
    }
    const check = validateScore(score);
    if (!check.ok)
      throw new WrappedError(
        `--score ${file} is not a valid score:\n  ${check.errors.slice(0, 8).join("\n  ")}`,
      );
  }
  return { mood: options.mood, seed, score };
}

/**
 * Composes original music for a deck's cut and writes it as a 48 kHz stereo
 * WAV, with no ffmpeg. It reads the deck's slide structure only (each slide's
 * kind, hold time and whether it counts a number up), never its words, the
 * stats, a manifest or any media. `--print-score` resolves the score instead
 * (no WAV unless --out is also given) so it can be edited and passed back
 * with --score.
 */
export function music(options = {}) {
  if (!options.html || (!options.out && !options["print-score"]))
    throw new WrappedError(
      "music needs --html <index.html> and --out <file.wav> (or --print-score)",
    );
  const cut = String(options.cut ?? "full");
  if (cut !== "full" && cut !== "short" && cut !== "deck")
    throw new WrappedError("--cut takes full, short or deck");
  const { mood, seed, score } = musicOptions(options);
  if (!fs.existsSync(String(options.html)))
    throw new WrappedError(`--html ${options.html} does not exist`);
  const slides = readSlides(fs.readFileSync(options.html, "utf8"));
  if (!slides.length) throw new WrappedError("The deck has no slides");
  // `deck` is what the interactive deck plays: every slide held for its own
  // time, nothing scaled down to fit a video.
  const plan = cut === "deck" ? null : cutPlan(slides, cut);
  const structure = plan
    ? structureFromPlan(plan, slides)
    : structureFromSlides(slides);
  const cutMs = plan
    ? plan.durationMs
    : slides.reduce((sum, s) => sum + s.durationMs, 0);
  let result;
  try {
    result = musicForStructure(structure, {
      mood,
      seed,
      score,
    });
  } catch (error) {
    throw new WrappedError(`music failed: ${error.message}`);
  }
  if (score && Math.abs(result.durationMs - cutMs) > 100)
    result.warning = `the score lasts ${(result.durationMs / 1000).toFixed(1)} s but the ${cut} cut lasts ${(cutMs / 1000).toFixed(1)} s`;
  if (options.out) {
    let file = path.resolve(String(options.out));
    if (fs.existsSync(file) && fs.statSync(file).isDirectory())
      file = path.join(file, "wrapped-music.wav");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeWav(file, result.left, result.right, result.sampleRate);
    result.file = file;
  }
  return result;
}

/**
 * Turns an audited deck into files to post: a 9:16 MP4 of the whole deck,
 * a short 9:16 cut, a 4:5 feed MP4, a cover PNG and a caption.
 *
 * The exact index.html bytes are audited first (with the same stats and
 * manifests) and the caption is scanned with the same leak rules; on any
 * finding it resolves { ok: false, stage, findings } and writes nothing.
 * Without a browser or ffmpeg it throws exit 3 with install guidance.
 */
export async function video(options = {}, deps = {}) {
  if (!options.html || !options.stats || !options.out)
    throw new WrappedError(
      "video needs --html <index.html>, --stats <deck-stats.json> and --out <dir>",
    );
  const log = deps.log ?? ((line) => process.stderr.write(`${line}\n`));
  const cuts = parseCsv(options.cuts ?? VIDEO_CUTS.join(","));
  const unknown = cuts.filter((c) => !VIDEO_CUTS.includes(c));
  if (!cuts.length || unknown.length)
    throw new WrappedError(
      `--cuts takes ${VIDEO_CUTS.join(", ")}${unknown.length ? `; not ${unknown.join(", ")}` : ""}`,
    );
  const fps = Number(options.fps ?? DEFAULT_FPS);
  if (!Number.isInteger(fps) || fps < 24 || fps > 60)
    throw new WrappedError("--fps takes a whole number from 24 to 60");
  // Music: an original score by default, the person's own file with --audio,
  // or none with --no-music. Every conflict is refused before any work.
  const ownAudio = options.audio ? path.resolve(String(options.audio)) : null;
  const noMusic = options["no-music"] === true;
  if (ownAudio && noMusic)
    throw new WrappedError(
      "--audio and --no-music contradict each other: pass one, or neither for the original score",
    );
  const tuned = ["score", "mood", "seed"].filter(
    (k) => options[k] !== undefined,
  );
  if (tuned.length && (ownAudio || noMusic))
    throw new WrappedError(
      `--${tuned.join(", --")} shape the original score, which ${ownAudio ? "--audio replaces" : "--no-music leaves out"}; leave ${tuned.length > 1 ? "them" : "it"} out`,
    );
  if (ownAudio && !fs.existsSync(ownAudio))
    throw new WrappedError(
      `--audio ${options.audio} does not exist. Pass a music file you have the rights to, or leave --audio out for an original score (or pass --no-music for a silent track).`,
    );
  const generated = !ownAudio && !noMusic;
  const tune = generated ? musicOptions(options) : null;
  if (tune?.score && cuts.includes("short") && cuts.some((c) => c !== "short"))
    throw new WrappedError(
      "--score fits one cut's slides: record --cuts short and --cuts full,feed in two runs, each with its own score",
    );

  // 1. Audit the exact bytes that will be recorded.
  const htmlBytes = fs.readFileSync(options.html);
  const html = htmlBytes.toString("utf8");
  const inputs = loadAuditInputs(options);
  const deckAudit = auditDeck({ html, ...inputs });
  if (!deckAudit.ok)
    return { ok: false, stage: "deck", findings: deckAudit.findings };
  const slides = readSlides(html);
  if (!slides.length)
    throw new WrappedError("The deck has no slides to record");

  // 2. The caption, from the deck's own words, through the same leak rules.
  const caption = buildCaption(slides, { year: inputs.stats.year });
  const captionFindings = inputs.manifest
    ? createLeakScanner(inputs.manifest)(caption.scanText, {
        where: "caption.txt",
      })
    : [];
  if (captionFindings.length)
    return { ok: false, stage: "caption", findings: captionFindings };

  // 3. The tools, before anything is written.
  const chromePath =
    deps.chromePath !== undefined
      ? deps.chromePath
      : findChrome({ explicit: options.chrome ?? null, onPath: findOnPath });
  const ffmpegPath =
    deps.ffmpegPath !== undefined ? deps.ffmpegPath : findOnPath("ffmpeg");
  const missing = [!chromePath && "chrome", !ffmpegPath && "ffmpeg"].filter(
    Boolean,
  );
  if (missing.length) {
    const explicit =
      options.chrome && !chromePath
        ? `--chrome ${options.chrome} was not found.\n`
        : "";
    throw new WrappedError(
      explicit + toolGuidance(missing, deps.platform ?? process.platform),
      MISSING_TOOL_EXIT,
    );
  }

  checkOutputSlots(options.out, [
    ...cuts.map((c) => VIDEO_FILES[c]),
    VIDEO_FILES.cover,
    VIDEO_FILES.caption,
  ]);

  // 4. Record into a private temp folder; move into --out only once all is done.
  const plans = {};
  if (cuts.includes("full") || cuts.includes("feed"))
    plans.full = cutPlan(slides, "full", { fps });
  if (cuts.includes("short")) plans.short = cutPlan(slides, "short", { fps });
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "code-wrapped-video-"));
  const produced = [];
  const scores = {};
  // Ctrl-C or a kill mid-recording: stop the browser and ffmpeg, drop the
  // temp folder, then let the signal end the process as it would have.
  const live = new Set();
  const signals =
    process.platform === "win32"
      ? ["SIGINT", "SIGBREAK"]
      : ["SIGINT", "SIGTERM", "SIGHUP"];
  // A browser that is still shutting down can write into the folder while it
  // is removed, so removal retries and never throws: a leftover temp folder
  // is reported, not turned into a crash.
  const removeWork = () => {
    try {
      fs.rmSync(work, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 100,
      });
    } catch (error) {
      log(`video: could not remove the temp folder ${work}: ${error.message}`);
    }
  };
  let stopping = false;
  const onSignal = async (signal) => {
    const reraise = () => {
      for (const sig of signals) process.off(sig, onSignal);
      process.kill(process.pid, signal);
    };
    if (stopping) return reraise(); // a second Ctrl-C: stop waiting
    stopping = true;
    // Stop every child at once, then wait (at most 5 s) until each has exited.
    const exits = [...live].map((stop) => {
      try {
        return stop();
      } catch {
        return null; // already gone
      }
    });
    let timer;
    await Promise.race([
      Promise.allSettled(exits),
      new Promise((resolve) => {
        timer = setTimeout(resolve, 5000);
      }),
    ]);
    clearTimeout(timer);
    removeWork();
    reraise();
  };
  for (const sig of signals) process.on(sig, onSignal);
  try {
    const deckFile = path.join(
      ensureDir(path.join(work, "deck")),
      "index.html",
    );
    fs.writeFileSync(deckFile, htmlBytes);
    // The original score of each cut, composed from its frame plan alone
    // (never the stats or a manifest) and written into the temp folder, which
    // is removed with everything else. The full and 4:5 cuts share one track.
    const trackFor = (plan, cut) => {
      if (!generated) return ownAudio;
      let result;
      try {
        result = (deps.musicForStructure ?? musicForStructure)(
          structureFromPlan(plan, slides),
          tune,
        );
      } catch (error) {
        throw new WrappedError(`music failed: ${error.message}`);
      }
      if (tune.score && Math.abs(result.durationMs - plan.durationMs) > 100)
        throw new WrappedError(
          `--score lasts ${(result.durationMs / 1000).toFixed(1)} s but the ${cut} cut lasts ${(plan.durationMs / 1000).toFixed(1)} s; print a fresh score for this deck with the music command and edit that`,
        );
      const file = path.join(work, `music-${cut}.wav`);
      writeWav(file, result.left, result.right, result.sampleRate);
      scores[cut] = {
        mood: result.score.mood,
        key: result.score.key,
        mode: result.score.mode,
        seed: result.score.seed,
        lufs: result.lufs,
        peakDb: result.peakDb,
      };
      return file;
    };
    const tracks = {
      full: plans.full ? trackFor(plans.full, "full") : null,
      short: plans.short ? trackFor(plans.short, "short") : null,
    };
    let page;
    try {
      page = await (deps.openDeck ?? openDeck)({
        chromePath,
        htmlFile: deckFile,
        userDataDir: ensureDir(path.join(work, "browser")),
        viewport: VIDEO_SIZES["9x16"],
        onChild: (stop) => live.add(stop),
        tabs:
          deps.tabs ??
          Math.max(1, Math.min(4, Math.floor(os.availableParallelism() / 2))),
      });
    } catch (error) {
      // The browser would not start or answer: a plain message, not a stack.
      throw new WrappedError(error.message);
    }
    try {
      if (page.info.slideCount !== slides.length)
        throw new WrappedError(
          `The page has ${page.info.slideCount} slides but its markup has ${slides.length}`,
        );
      await page.setMode("video-safe");
      const startEncoder =
        deps.spawnEncoder ?? ((args) => spawnEncoder(ffmpegPath, args));
      const record = async (plan, outputs, label, audio) => {
        const args = encodeArgs({
          fps,
          durationMs: plan.durationMs,
          segments: plan.segments,
          outputs: outputs.map((o) => ({
            ...o,
            file: path.join(work, o.name),
          })),
          audio,
        });
        const secs = Math.round(plan.durationMs / 1000);
        log(`video: recording the ${label} (${secs} s, ${plan.frames} frames)`);
        const encoder = startEncoder(args);
        const stop = () => encoder.kill?.();
        // The stop resolves once ffmpeg has exited.
        live.add(stop);
        try {
          await recordCut({
            tabs: page.tabs,
            plan,
            encoder,
            onProgress: (done) => {
              if (done % (fps * 15) === 0)
                log(`video: ${label} ${Math.round(done / fps)} of ${secs} s`);
            },
          });
        } finally {
          live.delete(stop);
        }
        produced.push(...outputs.map((o) => o.name));
      };
      if (plans.full) {
        const outputs = [];
        if (cuts.includes("full"))
          outputs.push({ name: VIDEO_FILES.full, aspect: "9x16" });
        if (cuts.includes("feed"))
          outputs.push({ name: VIDEO_FILES.feed, aspect: "4x5" });
        await record(plans.full, outputs, "full cut", tracks.full);
      }
      // The short cut and the cover skip the 16 progress bars: they show a few slides.
      await page.hideProgress();
      if (plans.short)
        await record(
          plans.short,
          [{ name: VIDEO_FILES.short, aspect: "9x16" }],
          "short cut",
          tracks.short,
        );
      const opener = slides.find((s) => s.kind === "opener") ?? slides[0];
      const [tab] = page.tabs;
      await tab.seek(opener.index, Math.min(COVER_AT_MS, opener.durationMs));
      fs.writeFileSync(
        path.join(work, VIDEO_FILES.cover),
        stripPngMetadata(await tab.capture()),
      );
      produced.push(VIDEO_FILES.cover);
    } catch (error) {
      // A browser that crashed or was closed mid-recording is a plain error.
      if (error?.browserGone)
        throw new WrappedError(
          `the browser stopped while recording (${error.message}); nothing was written to ${options.out}`,
        );
      throw error;
    } finally {
      await page.close();
    }
    fs.writeFileSync(path.join(work, VIDEO_FILES.caption), caption.text);
    produced.push(VIDEO_FILES.caption);
    for (const name of produced)
      if (!fs.existsSync(path.join(work, name)))
        throw new WrappedError(`ffmpeg finished without writing ${name}`);
    publishOutputs(work, produced, options.out, { rename: deps.rename });
  } finally {
    if (!stopping) {
      for (const sig of signals) process.off(sig, onSignal);
      removeWork();
    }
  }
  return {
    ok: true,
    files: produced.map((name) => path.join(options.out, name)),
    cuts: Object.fromEntries(
      Object.entries(plans).map(([k, p]) => [
        k,
        { seconds: p.durationMs / 1000, slides: p.picks, frames: p.frames },
      ]),
    ),
    caption,
    music: generated ? scores : null,
  };
}

// ----------------------------------------------------------------------- CLI

const BOOLEAN_FLAGS = new Set([
  "gh",
  "json",
  "split-by-group",
  "fresh",
  "help",
  "print-score",
  "no-sound",
  "no-music",
]);
const REPEATABLE = new Set(["group"]);

export function parseArgs(argv) {
  const positional = [];
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }
    const eq = arg.indexOf("=");
    const key = eq > 0 ? arg.slice(2, eq) : arg.slice(2);
    let value;
    if (eq > 0) value = arg.slice(eq + 1);
    else if (BOOLEAN_FLAGS.has(key)) value = true;
    else {
      value = argv[i + 1];
      if (value === undefined || value.startsWith("--"))
        throw new WrappedError(`--${key} needs a value`);
      i += 1;
    }
    if (REPEATABLE.has(key)) (options[key] ??= []).push(value);
    else options[key] = value;
  }
  return { command: positional[0], positional: positional.slice(1), options };
}

export const USAGE = `code_wrapped.mjs <command> [options]

  discover  [--dirs a,b] [--gh | --stats-export f.json] [--orgs x,y] [--year YYYY] [--json] [--out <run-dir> [--fresh]]
  collect   --out <run-dir> [--year YYYY] [--cutoff MM-DD] [--dirs a,b] [--repos o/r,..]
            [--gh | --gh-fixture f.json | --stats-export f.json] [--fresh] [--author emails,handles] [--timezone tz]
            [--group name=selector[:full|generalized|metrics-only]]... [--default-privacy mode]
            [--redact-terms a,b]
  sanitize  --run-dir <dir> [--split-by-group]
  media     --run-dir <dir> [--max-per-build 3] [--approve id,id] [--gh-fixture f.json | --stats-export f.json]
  render    --stats <deck-stats.json> --out <dist> [--stories stories.json] [--name N] [--year YYYY] [--no-sound]
  audit     --html <index.html> --stats <deck-stats.json> [--manifest m.json] [--json]
  video     --html <index.html> --stats <deck-stats.json> --out <dir> [--manifest m.json]
            [--media-manifest m.json] [--cuts full,short,feed]
            [--audio <file> | --no-music | --mood m --seed n | --score score.json]
            [--chrome <path>] [--fps 30]
  music     --html <index.html> --out <file.wav> [--cut full|short|deck] [--mood bright|warm|night|punchy]
            [--seed n] [--score score.json] [--print-score]
`;

/** Runs one command. Resolves to the exit code: 0 ok, 1 error, 2 audit failure, 3 a tool is missing. */
export async function runCli(argv, io = {}, deps = {}) {
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;
  const say = (s) => stdout.write(`${s}\n`);
  let parsed;
  try {
    parsed = parseArgs(argv);
  } catch (error) {
    stderr.write(`${error.message}\n${USAGE}`);
    return 1;
  }
  const { command, options } = parsed;
  try {
    switch (command) {
      case "discover": {
        const result = discover(options, deps);
        if (options.json) say(JSON.stringify(result, null, 2));
        else {
          say(`Repos with activity in ${result.year}:`);
          for (const r of result.repos)
            say(
              `  ${r.slug.padEnd(40)} ${r.visibility.padEnd(8)} ${String(r.activity ?? "?").padStart(5)}  group: ${r.suggested_group}${r.path ? `  ${r.path}` : ""}`,
            );
          if (result.repos.some((r) => r.activity === null))
            say(
              "  ? = GitHub hides this private activity; these repos were pushed to this year and collect will count your part.",
            );
        }
        return 0;
      }
      case "collect": {
        const raw = collect(options, deps);
        say(
          `Wrote ${path.join(options.out, "raw_context.json")} (local only): ${raw.repos.length} repos, ${raw.prs.length} merged PRs, ${raw.commits.length} commits, ${raw.builds.length} candidate builds, cutoff ${raw.cutoff}.`,
        );
        return 0;
      }
      case "sanitize": {
        const result = sanitize(options);
        for (const e of result.editions)
          say(`edition ${e.slug}: ${e.scope_line} -> ${e.dir}`);
        return 0;
      }
      case "media": {
        const result = await media(options, {
          log: (l) => stderr.write(`${l}\n`),
          ...deps,
        });
        if (!result.skipped)
          say(
            `media: ${result.candidates.length} candidates; see ${path.join(options["run-dir"], "media", "contact-sheet.html")}`,
          );
        return 0;
      }
      case "render": {
        const result = render(options);
        for (const w of result.warnings) stderr.write(`warning: ${w}\n`);
        say(
          `Wrote ${result.html} (${result.slides} slides). Run audit before sharing it.`,
        );
        return 0;
      }
      case "audit": {
        const result = audit(options);
        if (options.json) say(JSON.stringify(result, null, 2));
        else if (result.ok)
          say("audit passed: numbers match, media cleared, no leaks found.");
        else {
          say(`audit FAILED with ${result.findings.length} finding(s):`);
          for (const f of result.findings)
            say(
              `  [${f.check}/${f.rule}] ${f.media_id ? `media ${f.media_id}: ` : ""}${f.match} at ${f.where} (${f.detail})`,
            );
        }
        return result.ok ? 0 : AUDIT_FAIL_EXIT;
      }
      case "video": {
        const result = await video(options, {
          log: (l) => stderr.write(`${l}\n`),
          ...deps,
        });
        if (!result.ok) {
          say(
            `video refused: ${result.stage === "caption" ? "the caption built from the deck" : "the deck"} failed the leak audit with ${result.findings.length} finding(s). No file was written.`,
          );
          for (const f of result.findings)
            say(
              `  [${f.check}/${f.rule}] ${f.media_id ? `media ${f.media_id}: ` : ""}${f.match} at ${f.where} (${f.detail})`,
            );
          return AUDIT_FAIL_EXIT;
        }
        say(`Wrote to ${options.out}:`);
        for (const f of result.files) say(`  ${path.basename(f)}`);
        for (const [cut, m] of Object.entries(result.music ?? {}))
          say(
            `Music, ${cut} cut: original score, ${m.mood}, ${m.key} ${m.mode}, seed ${m.seed}, ${m.lufs.toFixed(1)} LUFS before encoding. Another take: --seed <n> or --mood; none: --no-music.`,
          );
        say(
          "These files stay on this machine. Watch and listen to each one before posting it.",
        );
        return 0;
      }
      case "music": {
        const result = music(options);
        if (result.warning) stderr.write(`warning: ${result.warning}\n`);
        if (options["print-score"]) say(formatScore(result.score));
        if (result.file)
          (options["print-score"]
            ? stderr.write.bind(stderr)
            : (l) => say(l.trimEnd()))(
            `Wrote ${result.file}: ${(result.durationMs / 1000).toFixed(1)} s, ${result.sampleRate / 1000} kHz stereo, ${result.lufs.toFixed(1)} LUFS, peak ${result.peakDb.toFixed(1)} dBFS (mood ${result.score.mood}, ${result.score.key} ${result.score.mode}, seed ${result.score.seed}).\n`,
          );
        return 0;
      }
      case undefined:
      case "help":
        say(USAGE);
        return command ? 0 : 1;
      default:
        stderr.write(`Unknown command "${command}"\n${USAGE}`);
        return 1;
    }
  } catch (error) {
    stderr.write(
      `${error instanceof WrappedError ? error.message : error.stack}\n`,
    );
    return error.exitCode ?? 1;
  }
}

/**
 * Sets the exit code from `work`'s answer. If the process runs out of things
 * to wait on before `work` settles, a step never finished: that exits 1 with
 * an error, never 0 as a silent success.
 */
export function exitWhenSettled(work) {
  let settled = false;
  process.once("beforeExit", () => {
    if (settled) return;
    process.stderr.write(
      "code_wrapped: stopped before finishing (a step never completed)\n",
    );
    process.exitCode = 1;
  });
  return Promise.resolve(work).then((code) => {
    settled = true;
    process.exitCode = code;
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  exitWhenSettled(runCli(process.argv.slice(2)));
}
