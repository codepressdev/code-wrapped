#!/usr/bin/env node
/**
 * Code Wrapped: a year of what you built and shipped, told as a 9:16 story.
 *
 * Node 24 ESM, zero dependencies, macOS / Linux / Windows. Every subcommand
 * is also an exported function, so the steps compose and test directly.
 *
 *   discover  find local git repos and GitHub repos you worked in this year
 *   collect   gather commits, merged PRs, releases and candidate builds into
 *             <run>/raw_context.json (local only, never embedded in a deck);
 *             with --agent-history, the person's own messages to their agents
 *             and the model behind each agent session into
 *             <run>/agent_history.json (local only; helpers in scripts/agent/)
 *   sanitize  split into editions and apply each repo's privacy mode:
 *             deck-stats.json + redaction_manifest.json per edition
 *   media     pull screenshots and clips from merged PR descriptions,
 *             frost private ones, write media-manifest.json per edition
 *   render    template + stories.json + deck-stats.json -> dist/index.html
 *   audit     number parity, media gate and confidentiality leak scan
 *   video     re-audit a deck and record it as MP4s, a cover and a caption
 *             to post (helpers in scripts/video/)
 *   publish   re-audit a deck and put it, with its cuts and cover, online at
 *             one guest link (helpers in scripts/publish/)
 *
 * git, gh, ffmpeg and the browser always run with argument arrays, never a shell.
 */

import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { buildCaption, CREDIT_ADDRESS } from "./video/caption.mjs";
import { findChrome, openDeck, toolGuidance } from "./video/chrome.mjs";
import { encodeArgs, SIZES as VIDEO_SIZES } from "./video/ffmpeg.mjs";
import {
  builtinStyle,
  composeScore,
  CUT_LIMITS,
  formatScore,
  formatStyle,
  MAX_SCORE_BYTES,
  MOODS,
  musicForStructure,
  normalizeStyle,
  scoreHolds,
  structureFromPlan,
  structureFromSlides,
  validateScore,
  validateStyle,
  writeWav,
} from "./music/index.mjs";
import { recordCut, spawnEncoder, stripPngMetadata } from "./video/record.mjs";
import { GuestApiError, guestSitesClient } from "./publish/guest-sites.mjs";
import {
  checkOrigin,
  HOSTED_COVER_FILE,
  HOSTED_VIDEO_FILES,
  hostedDeckHtml,
  siteArchives,
} from "./publish/site.mjs";
import { HOSTED_FILE_MAX_BYTES, makeWebCopy } from "./publish/web-copy.mjs";
import {
  AGENT_HISTORY_FILE,
  agentHistoryDocument,
  agentHistorySummary,
  agentHomes,
  parseHistoryIgnore,
  readAgentHistory,
} from "./agent/history.mjs";
import {
  checkFocusLabel,
  computeFocus,
  FOCUS_FILE,
  FOCUS_LABEL_MAX,
  FOCUS_MIN_SESSIONS,
} from "./agent/focus.mjs";
import {
  computeModels,
  leadSeason,
  MODELS_LEAD_MIN_MONTHS,
  modelHistory,
  modelsSummary,
  PROVIDER_IDS,
} from "./agent/models.mjs";
import {
  COVER_AT_MS,
  cutCapMs,
  cutPlan,
  DEFAULT_FPS,
  FALLBACK_HOLD_MS,
  formatCap,
  markedTrailerSlides,
  readSlides,
  SHORT_CAP_MS,
} from "./video/schedule.mjs";
import {
  parseLayerSpec,
  prLayers,
  compileLayerRules,
  STACK_KIND_LEADS,
  STACK_LABELS,
  STACK_LAYERS,
  STACK_MIN_COVERAGE_PCT,
  STACK_MIN_PRS,
  STACK_NOUNS,
  STACK_SECOND_MIN_PCT,
  stackOf,
} from "./stack.mjs";
import {
  accentFill,
  collectBrandCandidates,
  contrastRatio,
  FONT_STACKS,
  gradientEnd,
  LOGO_CAP,
  luminance,
  normalizeHex,
  resolveTheme,
  slidePalette,
} from "./theme.mjs";

export {
  buildCaption,
  countArticle,
  CREDIT_ADDRESS,
  CREDIT_LINE,
  slideText,
} from "./video/caption.mjs";
export {
  cdpClient,
  chromeArgs,
  findChrome,
  toolGuidance,
} from "./video/chrome.mjs";
export { audioLengthMs, encodeArgs } from "./video/ffmpeg.mjs";
export {
  GuestApiError,
  guestSitesClient,
  MAX_PARTS,
  PART_BYTES,
} from "./publish/guest-sites.mjs";
export {
  HOSTED_COVER_FILE,
  HOSTED_VIDEO_FILES,
  hostedDeckHtml,
  siteArchives,
} from "./publish/site.mjs";
export {
  HOSTED_FILE_MAX_BYTES,
  makeWebCopy,
  parseDuration,
  WEB_COPY_TARGET_BYTES,
  webCopyArgs,
  webCopyVideoKbps,
} from "./publish/web-copy.mjs";
export { readStoredZip, storedZip } from "./publish/zip.mjs";
export {
  AGENT_HISTORY_FILE,
  agentHistoryDocument,
  agentHistorySummary,
  agentHomes,
  BRIEF_MAX_CHARS,
  claudeCodeFiles,
  codexFiles,
  DROP_REASONS,
  exportRecords,
  machineTextReason,
  parseAgentHistoryExport,
  parseClaudeCodeSession,
  parseCodexSession,
  parseHistoryIgnore,
  PLATFORM_NOTICE_PREFIXES,
  readAgentHistory,
  TEMPLATE_MIN_MEDIAN_CHARS,
  TEMPLATE_MIN_SESSIONS,
  TEMPLATE_PREFIX_CHARS,
  weekOfYear,
} from "./agent/history.mjs";
export {
  checkFocusLabel,
  computeFocus,
  FOCUS_FILE,
  FOCUS_LABEL_MAX,
  FOCUS_MIN_SESSIONS,
  parseFocusSpec,
} from "./agent/focus.mjs";
export {
  computeModels,
  leadSeason,
  inOrchestratorWorkspace,
  LOCAL_MODEL_SOURCES,
  MODEL_ROLES,
  MODELS_FOLD_PCT,
  MODELS_LEAD_MIN_MONTHS,
  modelHistory,
  modelsSummary,
  PROVIDER_IDS,
  PROVIDER_LABELS,
  providerForModel,
} from "./agent/models.mjs";
export {
  frameList,
  recordCut,
  spawnEncoder,
  stripPngMetadata,
} from "./video/record.mjs";
export {
  cutCapMs,
  cutPlan,
  FALLBACK_HOLD_MS,
  formatCap,
  FULL_CAP_MS,
  MIN_SLIDE_MS,
  SHORT_CAP_MS,
  SHORT_CUT_SLIDES,
  framesFor,
  framesOnGrid,
  markedTrailerSlides,
  readSlides,
  scaleDurations,
  shortCutSlides,
  slideTimeAt,
} from "./video/schedule.mjs";

export {
  layerGlob,
  layerOf,
  parseLayerSpec,
  prLayers,
  STACK_FULL_MIN_PCT,
  STACK_LAYERS,
  STACK_MIN_COVERAGE_PCT,
  STACK_MIN_PRS,
  STACK_RULES,
  STACK_SECOND_MIN_PCT,
  stackOf,
} from "./stack.mjs";
export {
  accentFill,
  collectBrandCandidates,
  completeTheme,
  contrastRatio,
  FALLBACK_THEME,
  FONT_STACKS,
  gradientEnd,
  normalizeHex,
  resolveTheme,
  scanBrand,
  slidePalette,
  themeFromCandidates,
  typeStyleOf,
  validateTheme,
} from "./theme.mjs";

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

/**
 * The signed-in account's contribution calendar (the graph on its GitHub
 * profile) for one range of at most a year: one request.
 */
const CALENDAR_QUERY = `query($from:DateTime!,$to:DateTime!){viewer{login contributionsCollection(from:$from,to:$to){restrictedContributionsCount contributionCalendar{totalContributions weeks{contributionDays{date contributionCount}}}}}}`;

/**
 * raw_context.json `contributions` from a contributionsCollection as GitHub
 * answers it: { total, restricted, daily: [{date, count}] } with the days
 * from `from` to `to` (YYYY-MM-DD) in date order, or null when it holds no
 * calendar.
 */
export function calendarFromCollection(coll, from, to) {
  const cal = coll?.contributionCalendar;
  if (!cal || typeof cal.totalContributions !== "number") return null;
  const daily = (cal.weeks ?? [])
    .flatMap((w) => w?.contributionDays ?? [])
    .filter(
      (d) =>
        typeof d?.date === "string" &&
        d.date.slice(0, 10) >= from &&
        d.date.slice(0, 10) <= to,
    )
    .map((d) => ({
      date: d.date.slice(0, 10),
      count: Math.max(0, Number(d.contributionCount) || 0),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
  return {
    total: cal.totalContributions,
    restricted: Number(coll.restrictedContributionsCount ?? 0),
    daily,
  };
}

const PR_SEARCH_QUERY = `query($q:String!,$after:String,$first:Int!){search(type:ISSUE,query:$q,first:$first,after:$after){issueCount pageInfo{hasNextPage endCursor} nodes{... on PullRequest{repository{nameWithOwner isPrivate owner{login} primaryLanguage{name}}}}}}`;

// Merged pull requests with what collect needs, 25 at a time. Lists are
// capped so a page stays cheap in GitHub's GraphQL points (about 12 a page):
// `gh pr list --json commits` asks for more nodes than it allows. Each commit
// carries only its author; co-authors come from Co-authored-by trailers in
// its message.
const PR_DETAIL_QUERY = `query($q:String!,$after:String){search(type:ISSUE,query:$q,first:25,after:$after){issueCount pageInfo{hasNextPage endCursor} nodes{... on PullRequest{number title body mergedAt headRefName author{login} mergedBy{login} labels(first:10){nodes{name}} milestone{title} files(first:40){nodes{path additions deletions}} commits(first:20){nodes{commit{oid messageHeadline messageBody authoredDate author{email name user{login}}}}}}}}}`;

// The detail query with each PR's repository, for searches across repos.
const PR_DETAIL_MANY_QUERY = PR_DETAIL_QUERY.replace(
  "... on PullRequest{",
  "... on PullRequest{repository{nameWithOwner} ",
);
/** Repos (or release pages) asked for in one aliased GraphQL request. */
export const GH_REPO_BATCH = 50;
const REPO_BATCH = GH_REPO_BATCH;
/** Aliased searches in one request; GitHub paces search per request. */
const SEARCH_BATCH = 30;
/** GitHub's longest search query. */
export const GH_SEARCH_QUERY_MAX = 256;
const SEARCH_QUERY_MAX = GH_SEARCH_QUERY_MAX;
/** Newest releases read per repo, as `gh release list --limit 200`. */
const RELEASE_LIMIT = 200;
/** GraphQL error types that mean a repo cannot be read: asking again will not help. */
const UNREADABLE_GH = new Set(["NOT_FOUND", "FORBIDDEN"]);
const SLUG_RE = /^[\w.-]+\/[\w.-]+$/;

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
 * The answer `gh api graphql` printed before exiting non-zero because it
 * holds errors: an aliased batch where one repo is gone still carries the
 * other repos' data. null when there is no data, or when an error is a rate
 * limit (retried like any limit).
 */
function partialAnswer(error) {
  const out = error?.stdout;
  if (typeof out !== "string" || !out.trim()) return null;
  try {
    const value = JSON.parse(out);
    if (!value?.data || !Array.isArray(value.errors) || !value.errors.length)
      return null;
    if (value.errors.some((e) => /^RATE_LIMIT(?:ED)?$/.test(e?.type)))
      return null;
    return value;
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
 * `before` runs ahead of every request (pacing). With `partial`, a GraphQL
 * answer that holds data for some fields and errors for others is returned
 * as it is (gh exits non-zero on it), for the caller to sort.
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
  return (args, { parse = false, before, partial = false } = {}) => {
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
        const answer = parse && partial ? partialAnswer(error) : null;
        if (answer) return answer;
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
  const json = (
    args,
    { search = false, fresh = false, partial = false, complete } = {},
  ) => {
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
    const value = gh(args, {
      parse: true,
      before: search ? pace : undefined,
      partial,
    });
    // Only complete answers: a batch with a failed alias is asked again.
    if (keep && value !== null && !value?.errors && (complete?.(value) ?? true))
      cache.set(args, value);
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
  // ---- Batched requests: many repos or searches in one GraphQL request.
  //
  // One request holds up to REPO_BATCH aliased repository fields
  // (`a0: repository(…)`, `a1: …`) or SEARCH_BATCH aliased search fields.
  // GitHub limits search per request, not per alias:
  // 300 aliased searches in 6 requests within 22 s met no secondary limit
  // and left the REST search budget untouched, so an aliased request is
  // paced as one search.
  const aliased = (fields, { search = false } = {}) => {
    const query = `query{${fields.map(([alias, sel]) => `${alias}:${sel}`).join(" ")}}`;
    const value = json(["api", "graphql", "-f", `query=${query}`], {
      search,
      partial: true,
      // An alias left null without an error is not an answer either.
      complete: (v) =>
        fields.every(
          ([a]) => v?.data?.[a] !== null && v?.data?.[a] !== undefined,
        ),
    });
    const data = value?.data ?? {};
    const failed = new Map();
    for (const e of value?.errors ?? []) {
      const alias = e?.path?.[0];
      if (typeof alias === "string" && !failed.has(alias)) failed.set(alias, e);
    }
    for (const [alias] of fields)
      if (
        !failed.has(alias) &&
        (data[alias] === null || data[alias] === undefined)
      )
        failed.set(alias, { message: "no answer" });
    return { data, failed };
  };
  // Runs `items` through aliased requests of `size`, calling
  // `answer(item, value)` for each alias GitHub answered. An alias GitHub
  // says cannot be read (NOT_FOUND, FORBIDDEN: deleted, renamed away, no
  // access) goes to `missing(item, error)` at once. Any other failed alias
  // (GitHub timed out on that one field) is asked again in a request of the
  // failed ones alone, backing off like retryingGh (2 to 30 s, doubling), up
  // to `attempts` tries in all; then the run stops, as a per-repo request
  // would, rather than drop the repo. One bad alias never sends the rest of
  // its batch again.
  const attempts = retry.attempts ?? 6;
  const pause = retry.sleep ?? sleepSync;
  const jitter = retry.random ?? Math.random;
  const batched = (
    items,
    select,
    { size, search = false, answer, missing },
  ) => {
    let todo = items;
    let lastError = null;
    for (let round = 0; todo.length; round += 1) {
      if (round >= attempts)
        throw new WrappedError(
          `GitHub did not answer ${todo.length} part(s) of a batched request after ${attempts} tries (${lastError?.message ?? "no answer"}). Try again in a minute: with the same --out it reuses what was already fetched. Or narrow the run with --repos.`,
        );
      if (round > 0) {
        const step = Math.min(30000, 2000 * 2 ** (round - 1));
        pause(Math.max(2000, Math.round(step * (0.75 + jitter() * 0.25))));
      }
      const again = [];
      for (let i = 0; i < todo.length; i += size) {
        const chunk = todo.slice(i, i + size);
        const { data, failed } = aliased(
          chunk.map((item, j) => [`a${j}`, select(item)]),
          { search },
        );
        chunk.forEach((item, j) => {
          const error = failed.get(`a${j}`);
          if (!error) answer(item, data[`a${j}`]);
          else if (UNREADABLE_GH.has(error.type)) missing(item, error);
          else {
            again.push(item);
            lastError = error;
          }
        });
      }
      todo = again;
    }
  };
  const gqlString = (text) => JSON.stringify(String(text));
  const repoRef = (slug) => {
    const [owner, name] = slug.split("/");
    return `repository(owner:${gqlString(owner)},name:${gqlString(name)})`;
  };
  const releasePage = (after) =>
    `releases(first:100,orderBy:{field:CREATED_AT,direction:DESC}${after ? `,after:${gqlString(after)}` : ""}){pageInfo{hasNextPage endCursor} nodes{tagName publishedAt name}}`;
  const cannotRead = (slug, error) =>
    log(
      `${slug}: GitHub cannot show this repo to this login (${error?.type ?? error?.message ?? "no answer"}: renamed, deleted or no access); skipped.`,
    );

  // Repo metadata and releases, REPO_BATCH repos a request, remembered for
  // the run: lower-case slug (as asked and as GitHub names it now) to
  // { repo, releases }, or null for a repo that cannot be read.
  const facts = new Map();
  const loadFacts = (slugs) => {
    const todo = [];
    for (const slug of slugs) {
      const key = String(slug).toLowerCase();
      if (facts.has(key) || todo.some((s) => s.toLowerCase() === key)) continue;
      if (!SLUG_RE.test(slug)) {
        facts.set(key, null);
        cannotRead(slug, { message: "not an owner/name" });
      } else todo.push(slug);
    }
    const more = [];
    batched(
      todo,
      (slug) =>
        `${repoRef(slug)}{nameWithOwner isPrivate owner{login} primaryLanguage{name} ${releasePage(null)}}`,
      {
        size: REPO_BATCH,
        answer: (slug, r) => {
          const entry = {
            repo: {
              nameWithOwner: r.nameWithOwner,
              isPrivate: Boolean(r.isPrivate),
              owner: { login: r.owner?.login },
              primaryLanguage: r.primaryLanguage ?? null,
            },
            releases: [...(r.releases?.nodes ?? [])],
          };
          facts.set(slug.toLowerCase(), entry);
          facts.set(String(r.nameWithOwner).toLowerCase(), entry);
          if (r.releases?.pageInfo?.hasNextPage)
            more.push({ slug, entry, after: r.releases.pageInfo.endCursor });
        },
        missing: (slug, error) => {
          facts.set(slug.toLowerCase(), null);
          cannotRead(slug, error);
        },
      },
    );
    // Only repos with more than 100 releases page on, up to the
    // RELEASE_LIMIT newest that `gh release list --limit 200` reads.
    for (let pages = more; pages.length;) {
      const next = [];
      batched(pages, (p) => `${repoRef(p.slug)}{${releasePage(p.after)}}`, {
        size: REPO_BATCH,
        answer: (p, r) => {
          p.entry.releases.push(...(r.releases?.nodes ?? []));
          const info = r.releases?.pageInfo;
          if (info?.hasNextPage && p.entry.releases.length < RELEASE_LIMIT)
            next.push({ ...p, after: info.endCursor });
        },
        missing: (p, error) =>
          log(
            `${p.slug}: could not read its releases past the newest ${p.entry.releases.length} (${error?.type ?? error?.message}).`,
          ),
      });
      pages = next;
    }
    for (const entry of facts.values())
      if (entry && entry.releases.length > RELEASE_LIMIT)
        entry.releases.length = RELEASE_LIMIT;
  };

  // Merged pull requests per repo in a year, for the repos contribution
  // counts hide: aliased issueCount searches, SEARCH_BATCH a request. A
  // repo whose count fails stays null (counted as unknown, as discover shows).
  const mergedCounts = (login, slugs, year) => {
    const counts = new Map();
    batched(
      slugs,
      (slug) =>
        `search(type:ISSUE,first:0,query:${gqlString(`author:${login} is:pr is:merged merged:${year}-01-01..${year}-12-31 repo:${slug}`)}){issueCount}`,
      {
        size: SEARCH_BATCH,
        search: true,
        answer: (slug, s) => counts.set(slug, s.issueCount ?? 0),
        missing: (slug) => counts.set(slug, null),
      },
    );
    return counts;
  };

  const prManyPage = (q, after) =>
    json(
      [
        "api",
        "graphql",
        "-f",
        `query=${PR_DETAIL_MANY_QUERY}`,
        "-f",
        `q=${q}`,
        "-F",
        `after=${after ?? "null"}`,
      ],
      { search: true },
    )?.data?.search ?? { issueCount: 0, nodes: [], pageInfo: {} };

  /**
   * Every merged pull request by `authors` (default @me) in `slugs` merged
   * from `since` to `until`, as a Map of lower-case slug to pulls in the
   * shape pulls() gives. The whole window is one search range, split only
   * where it holds more than 1,000 results.
   *
   * How it searches, per handle:
   * 1. One aliased count request (paced as one search) asks how many PRs
   *    the handle merged anywhere in the window ("author-wide") and how many
   *    in each chunk of the chosen repos. A chunk is as many `repo:`
   *    qualifiers (ORed by search) as keep the query under GitHub's 256
   *    characters.
   * 2. It reads author-wide, keeping only the chosen repos' PRs, when that
   *    takes no more pages (25 PRs each) than reading the chunks that hold
   *    any PR: that is when the chosen repos hold most of the handle's PRs.
   *    Otherwise it reads those chunks. A handle with no PR costs only the
   *    count request.
   * 3. A range over 1,000 results is halved by date until it fits; a single
   *    day still over 1,000 cuts out its busiest repo and reads it alone (as
   *    searchRepos does), so no window is undercounted.
   */
  const pullsMany = (slugs, { since, until, authors }) => {
    const handles = authors.length ? authors : ["@me"];
    const chosen = new Map(slugs.map((s) => [s.toLowerCase(), s]));
    const out = new Map([...chosen.keys()].map((k) => [k, new Map()]));
    const scopeQuery = (handle, scope, from, to) => {
      const base = `author:${handle} is:pr is:merged merged:${from}..${to} sort:created-asc`;
      return scope.repos
        ? `${scope.repos.map((r) => `repo:${r}`).join(" ")} ${base}`
        : `${base}${scope.excluded.map((r) => ` -repo:${r}`).join("")}`;
    };
    // Chunks of repo: qualifiers. Every window's dates are the same length,
    // so a chunk that fits for the whole range fits for any part of it.
    const chunksFor = (handle, slugList = [...chosen.values()]) => {
      const chunks = [];
      let chunk = [];
      for (const slug of slugList) {
        const tried = [...chunk, slug];
        if (
          chunk.length &&
          scopeQuery(handle, { repos: tried }, since, until).length >
            SEARCH_QUERY_MAX
        ) {
          chunks.push(chunk);
          chunk = [slug];
        } else chunk = tried;
      }
      if (chunk.length) chunks.push(chunk);
      return chunks;
    };
    const readRange = (handle, scope, from, to, depth = 0) => {
      const q = scopeQuery(handle, scope, from, to);
      let page = prManyPage(q, null);
      if (!page.issueCount) return;
      const what = scope.repos?.length === 1 ? scope.repos[0] : handle;
      if (page.issueCount > 1000) {
        if (from < to && depth < 16) {
          const days = (Date.parse(to) - Date.parse(from)) / 86400000;
          const mid = isoDay(
            Date.parse(from) + Math.floor(days / 2) * 86400000,
          );
          readRange(handle, scope, from, mid, depth + 1);
          readRange(
            handle,
            scope,
            isoDay(Date.parse(mid) + 86400000),
            to,
            depth + 1,
          );
          return;
        }
        // One day over 1,000: cut out its busiest repo and read it alone.
        const seen = new Map();
        for (const n of page.nodes ?? []) {
          const slug = n?.repository?.nameWithOwner;
          if (slug) seen.set(slug, (seen.get(slug) ?? 0) + 1);
        }
        const busiest = [...seen.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
        if (scope.repos && scope.repos.length > 1) {
          const cut = scope.repos.find(
            (r) => r.toLowerCase() === busiest?.toLowerCase(),
          );
          const [one, rest] = cut
            ? [[cut], scope.repos.filter((r) => r !== cut)]
            : [
                scope.repos.slice(0, scope.repos.length >> 1),
                scope.repos.slice(scope.repos.length >> 1),
              ];
          readRange(handle, { repos: rest }, from, to, depth + 1);
          readRange(handle, { repos: one }, from, to, depth + 1);
          return;
        }
        if (!scope.repos) {
          const rest = busiest && { excluded: [...scope.excluded, busiest] };
          if (
            rest &&
            scopeQuery(handle, rest, from, to).length <= SEARCH_QUERY_MAX
          ) {
            readRange(handle, rest, from, to, depth + 1);
            if (chosen.has(busiest.toLowerCase()))
              readRange(handle, { repos: [busiest] }, from, to, depth + 1);
            return;
          }
          // No room to cut out another repo (many small ones that day):
          // read the chosen repos not cut out yet in repo: chunks instead.
          const cut = new Set(scope.excluded.map((r) => r.toLowerCase()));
          for (const repos of chunksFor(
            handle,
            [...chosen.values()].filter((r) => !cut.has(r.toLowerCase())),
          ))
            readRange(handle, { repos }, from, to, depth + 1);
          return;
        }
        log(
          `${what}: more than 1,000 pull requests merged on ${from}; counting the first 1,000.`,
        );
      } else if (page.issueCount > 300)
        log(
          `${what}: reading ${page.issueCount} pull requests merged ${from} to ${to}`,
        );
      const take = (nodes) => {
        for (const n of nodes ?? []) {
          const prs = out.get(
            String(n?.repository?.nameWithOwner ?? "").toLowerCase(),
          );
          if (prs && n?.number) prs.set(n.number, prFromSearch(n));
        }
      };
      take(page.nodes);
      while (page.pageInfo?.hasNextPage) {
        page = prManyPage(q, page.pageInfo.endCursor);
        take(page.nodes);
      }
    };
    if (chosen.size) {
      const plans = handles.map((handle) => ({
        handle,
        chunks: chunksFor(handle),
        wide: null,
        counts: [],
      }));
      const probes = plans.flatMap((plan) => [
        { plan, scope: { excluded: [] } },
        ...plan.chunks.map((repos, i) => ({ plan, scope: { repos }, i })),
      ]);
      batched(
        probes,
        (p) =>
          `search(type:ISSUE,first:0,query:${gqlString(scopeQuery(p.plan.handle, p.scope, since, until))}){issueCount}`,
        {
          size: SEARCH_BATCH,
          search: true,
          answer: (p, s) => {
            if (p.scope.repos) p.plan.counts[p.i] = s.issueCount ?? 0;
            else p.plan.wide = s.issueCount ?? 0;
          },
          // Unknown: read as if it held something.
          missing: () => {},
        },
      );
      // Pages to read n results: 25 a page, plus a first page per split.
      const pages = (n) =>
        n === undefined || n === null
          ? 1
          : Math.ceil(n / 25) + (n > 1000 ? Math.ceil(n / 1000) : 0);
      for (const plan of plans) {
        if (plan.wide === 0) continue;
        const busy = plan.chunks
          .map((repos, i) => ({ repos, n: plan.counts[i] }))
          .filter((c) => c.n !== 0);
        const chunkPages = busy.reduce((sum, c) => sum + pages(c.n), 0);
        if (plan.wide !== null && pages(plan.wide) <= chunkPages)
          readRange(plan.handle, { excluded: [] }, since, until);
        else
          for (const { repos } of busy)
            readRange(plan.handle, { repos }, since, until);
      }
    }
    return new Map([...out].map(([k, prs]) => [k, [...prs.values()]]));
  };
  return {
    kind: "gh",
    viewer() {
      return json(["api", "user"]);
    },
    // The viewer's contribution calendar from `from` to `to` (YYYY-MM-DD,
    // one year at most): one request, retried and saved like any answer.
    contributionCalendar(from, to) {
      const data = json([
        "api",
        "graphql",
        "-f",
        `query=${CALENDAR_QUERY}`,
        "-f",
        `from=${from}T00:00:00Z`,
        "-f",
        `to=${to}T23:59:59Z`,
      ]);
      const calendar = calendarFromCollection(
        data?.data?.viewer?.contributionsCollection,
        from,
        to,
      );
      return calendar && { login: data.data.viewer.login ?? null, ...calendar };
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
        const added = [...acc.found.values()].filter(
          (r) => !repos.has(r.nameWithOwner),
        );
        const counted = mergedCounts(
          login,
          added
            .map((r) => r.nameWithOwner)
            .filter((slug) => acc.partial.has(slug) || !acc.full.has(slug)),
          year,
        );
        for (const r of added) {
          const slug = r.nameWithOwner;
          r.contributions = counted.has(slug)
            ? counted.get(slug)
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
    // Batched versions of repo, pulls and releases that collect uses when a
    // source offers them; the fixture and stats-export sources do not.
    reposMany(slugs) {
      loadFacts(slugs);
      return new Map(
        slugs.map((slug) => [
          slug.toLowerCase(),
          facts.get(slug.toLowerCase())?.repo ?? null,
        ]),
      );
    },
    pullsMany,
    releasesMany(slugs) {
      loadFacts(slugs);
      return new Map(
        slugs.map((slug) => [
          slug.toLowerCase(),
          facts.get(slug.toLowerCase())?.releases ?? [],
        ]),
      );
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
    // `contributionsCollection`: the object GitHub answers the calendar
    // with. A fixture without one has no calendar to read.
    ...(fixture.contributionsCollection === undefined
      ? {}
      : {
          contributionCalendar(from, to) {
            const calendar = calendarFromCollection(
              fixture.contributionsCollection,
              from,
              to,
            );
            return (
              calendar && { login: fixture.viewer?.login ?? null, ...calendar }
            );
          },
        }),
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
    // The export holds no calendar: collect asks GitHub for it only with
    // --contributions.
    contributionCalendar: (from, to) =>
      github().contributionCalendar?.(from, to) ?? null,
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
  const cacheDir = runDir ? path.join(String(runDir), GH_CACHE_DIR) : null;
  if (options["stats-export"]) {
    if (options.gh || options["gh-fixture"])
      throw new WrappedError(
        "--stats-export reads GitHub data from the export file: use it without --gh or --gh-fixture.",
      );
    const file = path.resolve(String(options["stats-export"]));
    const source = createStatsExportSource(file, {
      // Media (never cached: signed media links expire) and, with
      // --contributions, the contribution calendar (saved like --gh answers).
      ghSource: () => {
        if (cacheDir && options.fresh)
          fs.rmSync(cacheDir, { recursive: true, force: true });
        return createGhCliSource(deps.runGh, {
          log: deps.log,
          ...deps.ghRetry,
          cacheDir,
        });
      },
    });
    checkExportAuthors(parseCsv(options.author), source.viewer().login);
    return source;
  }
  if (options["gh-fixture"]) {
    const file = path.resolve(String(options["gh-fixture"]));
    return createFixtureSource(readJson(file), path.dirname(file));
  }
  if (!options.gh) return null;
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
 * The signed-in account's GitHub contribution calendar for January 1 of
 * `year` through the cutoff, for raw_context.json `contributions`. --gh and
 * --gh-fixture read it by default; --stats-export only with --contributions,
 * so an export run makes no GitHub call unless asked. A calendar GitHub will
 * not give (a failed request, a token that cannot read it, another account
 * than the export's) is one log line and null: the run carries on.
 */
function collectContributions(
  source,
  options,
  { year, cutoff, viewerLogin, log },
) {
  if (options.contributions && !source)
    throw new WrappedError(
      "--contributions reads the GitHub contribution calendar: use it with --gh or --stats-export.",
    );
  if (!source?.contributionCalendar) return null;
  if (source.kind === "stats-export" && !options.contributions) return null;
  const skip = (why) => {
    log(
      `GitHub contribution calendar: ${why}; deck-stats.json gets no contributions, so the deck has no contributions slide.`,
    );
    return null;
  };
  let calendar;
  try {
    calendar = source.contributionCalendar(
      `${year}-01-01`,
      `${year}-${cutoff}`,
    );
  } catch (error) {
    const reason = String(error?.stderr || error?.message || error)
      .split("\n")
      .find((line) => line.trim());
    return skip(
      `could not read it (${reason?.trim().slice(0, 200) ?? "no answer"})`,
    );
  }
  if (!calendar) return skip("GitHub gave no calendar for this login");
  if (
    viewerLogin &&
    calendar.login &&
    calendar.login.toLowerCase() !== viewerLogin.toLowerCase()
  )
    return skip(
      `gh is signed in as ${calendar.login}, not ${viewerLogin}, so its calendar is another account's`,
    );
  return {
    total: calendar.total,
    restricted: calendar.restricted,
    daily: calendar.daily,
  };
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
  // --agent-history (bare, or with export files, repeatable): checked before
  // any fetch so a mistyped file stops the run at once.
  const historyFlags = [options["agent-history"]]
    .flat()
    .filter((v) => v !== undefined && v !== null && v !== false);
  const historyFiles = historyFlags
    .filter((v) => typeof v === "string")
    .map((f) => path.resolve(f));
  for (const f of historyFiles)
    if (!fs.existsSync(f))
      throw new WrappedError(`--agent-history ${f} does not exist`);
  // --history-ignore <file> (repeatable): the person's own notice patterns,
  // one regular expression a line; --agent-dirs (repeatable): folders or
  // globs where their tools run agents.
  const flagList = (name) =>
    [options[name]].flat().filter((v) => typeof v === "string" && v);
  const ignoreFiles = flagList("history-ignore").map((f) => path.resolve(f));
  for (const f of ignoreFiles)
    if (!fs.existsSync(f))
      throw new WrappedError(`--history-ignore ${f} does not exist`);
  const agentDirs = flagList("agent-dirs");
  const yearsNotCollected = [];
  for (let y = year - 3; y < firstYear; y += 1) yearsNotCollected.push(y);
  const groups = (
    Array.isArray(options.group)
      ? options.group
      : options.group
        ? [options.group]
        : []
  ).map(parseGroupSpec);
  const layerRules = (
    Array.isArray(options.layer)
      ? options.layer
      : options.layer
        ? [options.layer]
        : []
  ).map((spec) => {
    const rule = parseLayerSpec(spec);
    if (!rule)
      throw new WrappedError(
        `--layer must look like '<glob>=<layer>' with a layer of ${STACK_LAYERS.join(", ")}, got "${spec}"`,
      );
    return rule;
  });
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
    // A source with reposMany reads every repo in a few requests; a repo it
    // cannot read (null) was logged there and is skipped.
    const many = wanted.length && source.reposMany?.(wanted);
    const ghRepos = !wanted.length
      ? source.contributions(year)
      : many
        ? wanted.map((slug) => many.get(slug.toLowerCase())).filter(Boolean)
        : wanted.map(
            (slug) =>
              source.repo(slug) ?? { nameWithOwner: slug, isPrivate: true },
          );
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
    const ghList = [...repos.values()].filter((r) => r.sources.includes("gh"));
    const range = {
      since: `${firstYear}-01-01`,
      until: `${year}-12-31`,
      authors: authors.filter((a) => !a.includes("@")),
    };
    // Sources with pullsMany and releasesMany (gh) read every repo at once,
    // in a few batched requests; the others answer one repo at a time.
    const slugs = ghList.map((r) => r.slug);
    const pullsBy = source.pullsMany?.(slugs, range) ?? null;
    const releasesBy = source.releasesMany?.(slugs) ?? null;
    for (const repo of ghList) {
      const raw = pullsBy
        ? (pullsBy.get(repo.id) ?? [])
        : source.pulls(repo.slug, range);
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
      const repoReleases = releasesBy
        ? (releasesBy.get(repo.id) ?? [])
        : (source.releases(repo.slug) ?? []);
      for (const r of repoReleases) {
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

  const contributions = collectContributions(source, options, {
    year,
    cutoff,
    viewerLogin,
    log,
  });

  const repoList = [...repos.values()].sort((a, b) => a.id.localeCompare(b.id));
  for (const repo of repoList) {
    const group = groups.find((g) => matchSelector(g.selector, repo));
    repo.group = group?.slug ?? null;
    repo.privacy =
      group?.privacy ??
      defaultPrivacy ??
      (repo.visibility === "public" ? "full" : "generalized");
  }

  const compiledLayers = compileLayerRules(layerRules);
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
    // collect --layer overrides of the stack split's rules. Local only.
    layer_rules: layerRules,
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
      // The stack layers its paths touched (gh files, or a local squash
      // commit's), or null when it has none.
      layers: prLayers(p.files, compiledLayers),
    })),
    releases: [...releases.values()].sort((a, b) =>
      a.date.localeCompare(b.date),
    ),
    emails_seen: [...emailsSeen].sort(),
    // The account's GitHub contribution calendar, January 1 to the cutoff,
    // or null when it was not read.
    contributions,
  };
  raw.builds = clusterBuilds(raw, zone);
  ensureDir(options.out);
  if (historyFlags.length) {
    const homes =
      deps.agentHomes ??
      agentHomes({
        env: deps.env ?? process.env,
        home: deps.home ?? os.homedir(),
      });
    const ignore = [];
    for (const f of ignoreFiles) {
      const parsed = parseHistoryIgnore(fs.readFileSync(f, "utf8"));
      ignore.push(...parsed.patterns);
      for (const line of parsed.invalid)
        log(
          `warning: --history-ignore ${f}: line ${line} is not a valid regular expression; skipped`,
        );
    }
    let history;
    try {
      history = readAgentHistory({
        year,
        zone,
        claude: homes.claude,
        codex: homes.codex,
        files: historyFiles,
        ignore,
        agentDirs,
        home: deps.home ?? os.homedir(),
      });
    } catch (error) {
      throw new WrappedError(error.message);
    }
    for (const src of history.sources)
      log(
        `agent history: ${src.source}: ${src.messages} message${src.messages === 1 ? "" : "s"} from ${src.read} file${src.read === 1 ? "" : "s"}${src.duplicates ? `, ${src.duplicates} already counted` : ""}`,
      );
    // Counts only: never a word of what was dropped.
    log(
      `agent history: dropped ${Object.entries(history.dropped)
        .map(([reason, n]) => `${reason} ${n}`)
        .join(", ")}`,
    );
    const models = modelHistory({
      transcripts: history.transcripts,
      lines: history.lines,
      links: history.links,
      year,
      zone,
    });
    const mr = models.report;
    log(
      `agent models: ${mr.sessions} agent session${mr.sessions === 1 ? "" : "s"} with a model (${mr.from_transcripts} from Claude Code and Codex, ${mr.from_export} from export files)${mr.replaced_by_export ? `, ${mr.replaced_by_export} transcript${mr.replaced_by_export === 1 ? "" : "s"} already counted by an export` : ""}${mr.usage ? `, ${mr.usage} usage line${mr.usage === 1 ? "" : "s"}` : ""}`,
    );
    writeJson(
      path.join(options.out, AGENT_HISTORY_FILE),
      agentHistoryDocument(history, {
        year,
        timezone,
        generatedAt: now.toISOString(),
        models,
      }),
    );
    // Counts only: the words and model ids stay in agent_history.json.
    raw.agent_history = agentHistorySummary(history, year);
    raw.models = modelsSummary(models);
  }
  writeJson(path.join(options.out, "raw_context.json"), raw);
  // Brand tokens of each local clone the deck may describe; metrics-only
  // repos are never opened. Local only: it names files and holds logos.
  writeJson(path.join(options.out, "brand-candidates.json"), {
    local_only: true,
    repos: collectBrandCandidates(repoList, { readFile: deps.readBrandFile }),
  });
  return raw;
}

/**
 * The edition's view of the brand scan, keyed by deck-stats track id: colours
 * and a type style for full and generalized tracks (a colour names nothing),
 * token names and a logo only for full ones, nothing for metrics-only work.
 */
export function editionBrandCandidates(brand, edition, stats, scan) {
  const tracks = {};
  for (const t of stats.tracks) {
    if (t.kind === "belt") continue;
    const repoId = Object.keys(edition.repos).find(
      (id) => edition.repos[id].label === t.label,
    );
    const info = repoId ? edition.repos[repoId] : null;
    const found = repoId ? brand?.repos?.[repoId] : null;
    if (!info || !found || info.privacy === "metrics-only") continue;
    const full = info.privacy === "full";
    let logo = null;
    if (full && found.logo?.svg) {
      const svg = cleanLogo(found.logo.svg);
      if (
        svg &&
        !(scan && scan(svg, { where: "logo", colorSafe: true }).length)
      )
        logo = svg;
    }
    tracks[t.id] = {
      privacy: info.privacy,
      colors: found.colors.map((c) => ({
        hex: c.hex,
        source: c.source,
        ...(full && c.name ? { name: c.name } : {}),
      })),
      type: found.type ?? null,
      ...(logo ? { logo } : {}),
    };
  }
  const main = stats.tracks.find((t) => t.kind !== "belt" && tracks[t.id]);
  return {
    schema_version: SCHEMA_VERSION,
    kind: "code-wrapped-brand-candidates",
    about:
      "Brand colours and a type style found in each track's own code. Pick a theme in the spirit of their product and write it to stories.json as theme.",
    main: main?.id ?? null,
    tracks,
  };
}

/** A logo SVG as the deck may inline it, or null: one <svg>, allow-listed tags, no prolog. */
export function cleanLogo(svg) {
  const text = String(svg ?? "")
    .replace(/<\?xml[\s\S]*?\?>/g, "")
    .replace(/<!DOCTYPE[^>]*>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim();
  if (
    !/^<svg\b[\s\S]*<\/svg>$/i.test(text) ||
    Buffer.byteLength(text) > LOGO_CAP
  )
    return null;
  if (/<image\b|<foreignobject\b|<a\b|<style\b|<script\b/i.test(text))
    return null;
  try {
    validateVisualHtml(text);
  } catch {
    return null;
  }
  if (!/\bviewBox\s*=/i.test(text)) return null;
  return text;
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
export function computeEditionStats(raw, edition, warnings = []) {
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

  // The stack split: counts only, the same in every privacy mode.
  const { stack, warning: stackWarning } = stackOf(
    prsY.map((e) => e.item),
    raw.layer_rules ?? [],
  );
  if (stackWarning) warnings.push(stackWarning);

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
  const patterns = patternsOf({
    year: Y,
    daily,
    cutoffDoy,
    eventsY,
    quarters: quarterCounts(Y, daily),
    buildPrCounts: buildsY.map((b) => b.pr_count),
    mergedPrs: prsY.length,
  });
  const benchmark = benchmarkOf({
    year: Y,
    cutoff: raw.cutoff,
    unit,
    events,
    yearUnits: total,
  });
  const cadence = cadenceOf({
    year: Y,
    daily,
    hours,
    weekday,
    cutoffDoy,
    releaseCount: relY.length,
    shippedBuilds: buildsY.length,
    buildPrCounts: buildsY.map((b) => b.pr_count),
    mergedPrs: prsY.length,
    languages: topLangs,
    agentSharePct:
      unit === "prs"
        ? pct(agentPrs.length, prsY.length)
        : pct(agentCommits.length, commitsY.length),
    unitsByCodebase: [...unitByRepo.values()],
    streakDays: best.days,
    dualShiftPct: patterns.dual_shift_pct,
    firstToLastPace: patterns.eras.first_to_last_pace,
  });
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
    calendar: {
      daily,
      // What landed in each quarter (Jan–Mar, Apr–Jun, Jul–Sep, Oct–Dec).
      quarters: quarterCounts(Y, daily),
    },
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
    cadence,
    patterns,
    benchmark,
    contributions: contributionsOf(raw, edition),
    stack,
  };
}

/**
 * GitHub's five levels for a contribution graph: 0 for an empty day, then 1
 * to 4 by the quartiles of the year's non-empty days, as the profile graph
 * shades them.
 */
export function contributionLevels(daily) {
  const lit = daily.filter((n) => n > 0).sort((a, b) => a - b);
  if (!lit.length) return daily.map(() => 0);
  const at = (q) => lit[Math.min(lit.length - 1, Math.floor(q * lit.length))];
  const cuts = [at(0.25), at(0.5), at(0.75)];
  return daily.map((n) =>
    n > 0 ? 1 + cuts.filter((cut) => n > cut).length : 0,
  );
}

/**
 * deck-stats.json `contributions`: the GitHub contribution calendar as
 * counts only (no repo, no name), the same in every privacy mode, or null
 * when collect read none. A public-only edition gets null unless the
 * calendar counts no private work (restricted 0): its total would hold it.
 */
function contributionsOf(raw, edition) {
  const c = raw.contributions;
  if (!c || typeof c.total !== "number" || !Array.isArray(c.daily)) return null;
  if (edition.public_only && c.restricted !== 0) return null;
  const Y = raw.year;
  const daily = Array.from({ length: daysInYear(Y) }, () => 0);
  for (const d of c.daily) {
    if (typeof d?.date !== "string" || !d.date.startsWith(`${Y}-`)) continue;
    const [, m, day] = d.date.split("-").map(Number);
    daily[dayOfYear(Y, m, day)] = Math.max(0, Number(d.count) || 0);
  }
  const top = Math.max(...daily);
  const topDoy = daily.indexOf(top);
  return {
    total: c.total,
    daily,
    active_days: daily.filter((n) => n > 0).length,
    best_day: {
      count: top,
      label: top > 0 ? shortDate(dateFromDoy(Y, topDoy)) : null,
    },
    levels: contributionLevels(daily),
  };
}

/** What landed in each quarter of the year's daily counts. */
function quarterCounts(year, daily) {
  return [0, 1, 2, 3].map((q) =>
    daily
      .slice(
        dayOfYear(year, q * 3 + 1, 1),
        q === 3 ? daily.length : dayOfYear(year, q * 3 + 4, 1),
      )
      .reduce((a, b) => a + b, 0),
  );
}

/** The last day the year's cadence reads: the cutoff, or its last active day if later. */
function cadenceEnd(daily, cutoffDoy) {
  let lastActive = 0;
  daily.forEach((n, d) => {
    if (n > 0) lastActive = d;
  });
  return Math.min(daily.length - 1, Math.max(cutoffDoy, lastActive));
}

/** Each quarter with a month or more begun by `end`: its index and rate per day. */
function quarterRates(year, daily, end) {
  const rates = [];
  for (let q = 0; q < 4; q += 1) {
    const from = dayOfYear(year, q * 3 + 1, 1);
    const to = q === 3 ? daily.length - 1 : dayOfYear(year, q * 3 + 4, 1) - 1;
    const days = Math.min(to, end) - from + 1;
    if (days < 30) continue;
    const n = daily.slice(from, from + days).reduce((a, b) => a + b, 0);
    rates.push({ q, rate: n / days });
  }
  return rates;
}

// --------------------------------------------------------------- patterns

/** Daytime is 9 am to 6 pm; late night is 9 pm to 4 am, counted to the evening it began. */
const DAY_HOURS = [9, 18];
/** A run of late nights this long or longer, with no more than 2 quiet nights inside. */
export const NIGHT_RUN_MIN_DAYS = 7;
/** A run this long whose 1–2 quiet nights stand out as the exception. */
export const NIGHT_RUN_QUIET_MIN_DAYS = 21;
const NIGHT_RUN_MAX_QUIET = 2;
const QUARTER_LABELS = ["Q1", "Q2", "Q3", "Q4"];

/**
 * Behavioural and craft patterns from aggregates only (zoned times, counts
 * and line totals): no titles, names, paths or numbers of pull requests, so
 * it is the same in every privacy mode. Facts, never a verdict: the agent
 * reads them and picks the story. Ratios, the night run and the eras' pace
 * are null in a year of fewer than CADENCE_MIN_UNITS units; counts stay.
 */
function patternsOf({
  year,
  daily,
  cutoffDoy,
  eventsY,
  quarters,
  buildPrCounts,
  mergedPrs,
}) {
  const total = eventsY.length;
  const enough = total >= CADENCE_MIN_UNITS;
  const activeDays = daily.filter((n) => n > 0).length;
  const sum = (list) => list.reduce((a, b) => a + b, 0);

  // The biggest single day.
  let bigDay = null;
  daily.forEach((n, d) => {
    if (n > 0 && (!bigDay || n > bigDay.count)) bigDay = { count: n, doy: d };
  });

  // Dual-shift days: daytime work, then back late the same evening.
  const dayShift = new Set();
  const nightShift = new Set();
  for (const e of eventsY) {
    const doy = dayOfYear(year, e.z.month, e.z.day);
    const h = e.z.hour;
    if (h >= DAY_HOURS[0] && h < DAY_HOURS[1]) dayShift.add(doy);
    if (h >= 21) nightShift.add(doy);
    else if (h < 4 && doy > 0) nightShift.add(doy - 1);
  }
  const dualDays = [...dayShift].filter((d) => nightShift.has(d)).length;

  // The longest run of late nights, allowing up to 2 quiet nights inside.
  const nights = [...nightShift].sort((a, b) => a - b);
  let run = null;
  for (let b = 0, a = 0; b < nights.length; b += 1) {
    const quiet = () => nights[b] - nights[a] + 1 - (b - a + 1);
    while (quiet() > NIGHT_RUN_MAX_QUIET) a += 1;
    const days = nights[b] - nights[a] + 1;
    if (!run || days > run.days)
      run = { days, from: nights[a], to: nights[b], lit: b - a + 1 };
  }
  let nightRun = null;
  if (enough && run && run.days >= NIGHT_RUN_MIN_DAYS) {
    const quietDays = [];
    for (let d = run.from; d <= run.to; d += 1)
      if (!nightShift.has(d)) quietDays.push(d);
    const standout =
      run.days >= NIGHT_RUN_QUIET_MIN_DAYS && quietDays.length > 0;
    // One 0/1 per day of the run: a count, the same in every privacy mode.
    const map = [];
    for (let d = run.from; d <= run.to; d += 1)
      map.push(nightShift.has(d) ? 1 : 0);
    nightRun = {
      days: run.days,
      nights: run.lit,
      quiet_nights: quietDays.length,
      map,
      start_label: shortDate(dateFromDoy(year, run.from)),
      end_label: shortDate(dateFromDoy(year, run.to)),
      quiet_label: standout ? shortDate(dateFromDoy(year, quietDays[0])) : null,
    };
  }

  // Focus: how concentrated the builds are, and how big a typical change is.
  const sorted = [...buildPrCounts].sort((a, b) => b - a);
  const changeLines = eventsY
    .map((e) => (e.item.files ?? []).reduce((n, [, a, d]) => n + a + d, 0))
    .filter((n) => n > 0)
    .sort((a, b) => a - b);
  const median = changeLines.length
    ? changeLines.length % 2
      ? changeLines[(changeLines.length - 1) / 2]
      : Math.round(
          (changeLines[changeLines.length / 2 - 1] +
            changeLines[changeLines.length / 2]) /
            2,
        )
    : null;
  const withBuilds = enough && mergedPrs > 0 && sorted.length > 0;
  const focus = {
    top_builds_share_pct: withBuilds
      ? pct(sum(sorted.slice(0, 3)), mergedPrs)
      : null,
    top_build_share_pct: withBuilds ? pct(sorted[0], mergedPrs) : null,
    avg_units_per_build:
      enough && sorted.length ? round1(sum(sorted) / sorted.length) : null,
    median_lines_changed: enough ? median : null,
  };

  // Eras: the four quarters, and the last begun quarter's pace against the first's.
  const rates = quarterRates(year, daily, cadenceEnd(daily, cutoffDoy));
  const first = rates[0];
  const last = rates[rates.length - 1];
  const peak = quarters.indexOf(Math.max(...quarters));
  const eras = {
    counts: quarters,
    shares_pct: quarters.map((n) => pct(n, total)),
    peak_index: peak,
    peak_label: QUARTER_LABELS[peak],
    peak_count: quarters[peak],
    peak_share_pct: pct(quarters[peak], total),
    first_label: first ? QUARTER_LABELS[first.q] : null,
    last_label: last ? QUARTER_LABELS[last.q] : null,
    first_to_last_pace:
      enough && rates.length >= 2 && first.rate > 0
        ? round1(last.rate / first.rate)
        : null,
  };

  return {
    biggest_day: bigDay
      ? {
          count: bigDay.count,
          date: dateFromDoy(year, bigDay.doy),
          label: shortDate(dateFromDoy(year, bigDay.doy)),
        }
      : null,
    night_days: nightShift.size,
    dual_shift_days: dualDays,
    dual_shift_pct: enough ? pct(dualDays, activeDays) : null,
    night_run: nightRun,
    focus,
    eras,
  };
}

// -------------------------------------------------------------- benchmark

/**
 * GitHub Octoverse totals, offline: each report's developer count and the
 * merged pull requests and commits in its 12-month window. The bound reads
 * them as they are published; it never calls the network.
 */
export const OCTOVERSE = Object.freeze([
  Object.freeze({
    year: 2025,
    developers: 180_000_000,
    developers_label: "180M+",
    prs: 518_700_000,
    prs_label: "518.7M",
    commits: 986_000_000,
    commits_label: "986M",
    from: "2024-09-01",
    to: "2025-08-31",
  }),
  Object.freeze({
    year: 2026,
    developers: 225_000_000,
    developers_label: "225M+",
    prs: 1_300_000_000,
    prs_label: "1.3B",
    commits: 34_300_000_000,
    commits_label: "34.3B",
    from: "2025-10-01",
    to: "2026-09-30",
  }),
]);
/** A default deck shows the benchmark only at or under this bound (a percent). */
export const BENCHMARK_DEFAULT_MAX_PCT = 5;
/** The bound shown rounds up to one of these; above the last there is no bound. */
export const BENCHMARK_TIERS = Object.freeze([
  0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50,
]);

function windowLabel(from, to) {
  const part = (d) =>
    `${MONTH_NAMES[Number(d.slice(5, 7)) - 1].slice(0, 3)} ${d.slice(0, 4)}`;
  return `${part(from)}–${part(to)}`;
}

/**
 * Where the person's count stands against every GitHub account, as an upper
 * bound: if the average account lands `mean` units a year, no more than
 * mean / count of accounts can land `count` or more (Markov's inequality).
 * That needs no distribution GitHub does not publish, and it only errs high:
 * a count from a window the source covers only in part is lower than the
 * real one, which raises the bound. The count is the person's units in the
 * report's own window for the report's year, else in the 12 months to the
 * cutoff, compared with the latest report not after the year.
 */
function benchmarkOf({ year, cutoff, unit, events, yearUnits }) {
  const ref =
    [...OCTOVERSE].reverse().find((o) => o.year <= year) ?? OCTOVERSE[0];
  let from = ref.from;
  let to = ref.to;
  if (ref.year !== year) {
    to = `${year}-${cutoff}`;
    const back = new Date(`${to}T00:00:00Z`);
    back.setUTCFullYear(back.getUTCFullYear() - 1);
    back.setUTCDate(back.getUTCDate() + 1);
    from = back.toISOString().slice(0, 10);
  }
  const dateOf = (z) => `${z.year}-${pad2(z.month)}-${pad2(z.day)}`;
  const count = events.filter((e) => {
    const d = dateOf(e.z);
    return d >= from && d <= to;
  }).length;
  const global = unit === "prs" ? ref.prs : ref.commits;
  const mean = global / ref.developers;
  const raw = count > 0 ? (100 * mean) / count : null;
  const enough = yearUnits >= CADENCE_MIN_UNITS && raw !== null;
  return {
    source: `GitHub Octoverse ${ref.year}`,
    unit,
    window_from: from,
    window_to: to,
    window_label: windowLabel(from, to),
    developers: ref.developers,
    developers_label: ref.developers_label,
    global_total: global,
    global_label: unit === "prs" ? ref.prs_label : ref.commits_label,
    mean_per_developer: round1(mean),
    count,
    multiple_of_mean: enough ? round1(count / mean) : null,
    top_pct_bound: enough
      ? (BENCHMARK_TIERS.find((t) => t >= raw - 1e-9) ?? null)
      : null,
  };
}

// ---------------------------------------------------------------- cadence

/** Fewer units than this in the year and the cadence has no ratios and no signals. */
export const CADENCE_MIN_UNITS = 10;
export const QUARTER_TRENDS = ["rising", "falling", "steady", "spiky"];
export const RELEASE_RHYTHMS = ["none", "occasional", "regular", "frequent"];
/**
 * The tags `cadence.signals` may hold, each with the threshold that sets it.
 * `strength` is how far past its threshold a year is (1 = just there); the
 * strongest four are kept. Hints for the agent, never shown as they are.
 */
export const CADENCE_SIGNALS = {
  // 30% or more of the year landed 9 pm to 4 am.
  "night-owl": (c) => c.late_night_pct / 30,
  // 20% or more landed 5 to 9 am.
  "early-bird": (c) => c.early_pct / 20,
  // 35% or more landed on Saturday or Sunday.
  "weekend-builder": (c) => c.weekend_pct / 35,
  // Something merged in 75% or more of the weeks so far.
  steady: (c) => c.active_weeks_pct / 75,
  // The busiest 4 weeks hold 40% or more of the year.
  sprinter: (c) => c.top_weeks_share_pct / 40,
  // The 3 biggest builds hold half or more of the year's pull requests.
  launcher: (c, x) => x.topBuildsSharePct / 50,
  // A release every 7 days or more often.
  "release-machine": (c, x) => (x.everyNDays ? 7 / x.everyNDays : 0),
  // 40% or more co-written with an AI agent.
  "agent-paired": (c, x) => x.agentSharePct / 40,
  // 4 or more languages with at least 10% of the lines each.
  polyglot: (c, x) => x.languagesOver10 / 4,
  // One codebase holds 80% or more of the year.
  "deep-focus": (c, x) => x.topCodebasePct / 80,
  // 6 or more codebases, and none holds half the year.
  "many-projects": (c, x) => (x.topCodebasePct < 50 ? x.codebases / 6 : 0),
  // Daytime work, then back after 9 pm, on 25% or more of the active days.
  "second-shift": (c, x) => (x.dualShiftPct ?? 0) / 25,
  // The last begun quarter ran at twice the first's pace or more.
  accelerating: (c, x) => (x.firstToLastPace ?? 0) / 2,
  // A streak of 30 days or more with something landed every day.
  marathoner: (c, x) => x.streakDays / 30,
};
const MAX_SIGNALS = 4;

/** rising, falling, steady or spiky, from each begun quarter's rate per day. */
function quarterTrend(rates) {
  if (rates.length < 2) return null;
  const first = rates[0];
  const last = rates[rates.length - 1];
  const steps = rates.slice(1).map((r, i) => [rates[i], r]);
  if (last >= 1.5 * first && steps.every(([a, b]) => b >= 0.8 * a))
    return "rising";
  if (first >= 1.5 * last && steps.every(([a, b]) => b <= 1.25 * a))
    return "falling";
  if (Math.max(...rates) <= 1.6 * Math.min(...rates)) return "steady";
  return "spiky";
}

function releaseRhythm(count, everyNDays) {
  if (!count || !everyNDays) return "none";
  if (everyNDays <= 7) return "frequent";
  if (everyNDays <= 31) return "regular";
  return "occasional";
}

/**
 * How the person ships, from aggregates only (days, hours, weekdays,
 * releases, build sizes, language shares, codebase sizes): no names, titles
 * or labels, so it is the same in every privacy mode. The year runs from
 * 1 January to the cutoff (or its last active day, if later); earlier years
 * are never read. A year of fewer than CADENCE_MIN_UNITS units gives null
 * ratios and no signals rather than tags from noise.
 */
function cadenceOf({
  year,
  daily,
  hours,
  weekday,
  cutoffDoy,
  releaseCount,
  shippedBuilds,
  buildPrCounts,
  mergedPrs,
  languages,
  agentSharePct,
  unitsByCodebase,
  streakDays = 0,
  dualShiftPct = null,
  firstToLastPace = null,
}) {
  const total = daily.reduce((a, b) => a + b, 0);
  const everyNDays = releaseCount
    ? Math.max(1, Math.round((cutoffDoy + 1) / releaseCount))
    : null;
  const release_rhythm = releaseRhythm(releaseCount, everyNDays);
  if (total < CADENCE_MIN_UNITS) {
    return {
      weekend_pct: null,
      late_night_pct: null,
      early_pct: null,
      active_weeks_pct: null,
      top_weeks_share_pct: null,
      longest_gap_days: null,
      quarter_trend: null,
      builds_per_month: null,
      release_rhythm,
      signals: [],
    };
  }
  const end = cadenceEnd(daily, cutoffDoy);
  // Weeks run Monday to Sunday, as the deck's weekday chart does.
  const jan1 = (new Date(Date.UTC(year, 0, 1)).getUTCDay() + 6) % 7;
  const weekOf = (d) => Math.floor((d + jan1) / 7);
  const perWeek = Array.from({ length: weekOf(end) + 1 }, () => 0);
  for (let d = 0; d <= end; d += 1) perWeek[weekOf(d)] += daily[d];
  const busiest = [...perWeek].sort((a, b) => b - a).slice(0, 4);
  let gap = 0;
  let run = 0;
  let seen = false;
  for (let d = 0; d <= end; d += 1) {
    if (daily[d] > 0) {
      if (seen) gap = Math.max(gap, run);
      seen = true;
      run = 0;
    } else run += 1;
  }
  // Each quarter's rate per day, for the quarters with a month or more begun.
  const rates = quarterRates(year, daily, end).map((r) => r.rate);
  const sum = (list) => list.reduce((a, b) => a + b, 0);
  const cadence = {
    weekend_pct: pct(weekday[5] + weekday[6], total),
    late_night_pct: pct(sum(hours.slice(21)) + sum(hours.slice(0, 4)), total),
    early_pct: pct(sum(hours.slice(5, 9)), total),
    active_weeks_pct: pct(perWeek.filter((n) => n > 0).length, perWeek.length),
    top_weeks_share_pct: pct(sum(busiest), total),
    longest_gap_days: gap,
    quarter_trend: quarterTrend(rates),
    builds_per_month: round1(shippedBuilds / ((end + 1) / (daily.length / 12))),
    release_rhythm,
    signals: [],
  };
  const topCodebase = Math.max(0, ...unitsByCodebase);
  const extra = {
    everyNDays,
    agentSharePct,
    topBuildsSharePct: pct(
      sum([...buildPrCounts].sort((a, b) => b - a).slice(0, 3)),
      mergedPrs,
    ),
    languagesOver10: languages.filter(
      (l) => l.name !== "Other" && l.share_pct >= 10,
    ).length,
    topCodebasePct: pct(topCodebase, sum(unitsByCodebase)),
    codebases: unitsByCodebase.length,
    streakDays,
    dualShiftPct,
    firstToLastPace,
  };
  cadence.signals = Object.entries(CADENCE_SIGNALS)
    .map(([tag, strength], order) => ({
      tag,
      order,
      strength: strength(cadence, extra),
    }))
    .filter((s) => s.strength >= 1)
    .sort((a, b) => b.strength - a.strength || a.order - b.order)
    .slice(0, MAX_SIGNALS)
    .map((s) => s.tag);
  return cadence;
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
  // A hidden repo's release tags (v2.4.0-rc1) are numbered on its slides, so
  // a tag written into a deck is a leak; a tag this edition shows is allowed.
  const hiddenRepoIds = new Set(hidden.map((r) => r.id));
  const shownTags = new Set(
    raw.releases
      .filter((x) => !hiddenRepoIds.has(x.repo))
      .map((x) => String(x.tag).toLowerCase()),
  );
  for (const rel of raw.releases ?? []) {
    const tag = String(rel.tag ?? "").toLowerCase();
    if (
      hiddenRepoIds.has(rel.repo) &&
      tag.length >= 5 &&
      /\d/.test(tag) &&
      (/[a-z]/.test(tag) || /\..*\./.test(tag)) &&
      !/^\d{4}-\d{2}-\d{2}$/.test(tag) &&
      !shownTags.has(tag) &&
      !terms.has(tag)
    )
      terms.set(tag, "release tag of a hidden repo");
  }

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
  const warnings = [];
  const warn = (line) => {
    if (!warnings.includes(line)) warnings.push(line);
  };
  for (const edition of editions) {
    const dir = path.join(runDir, "editions", edition.slug);
    ensureDir(dir);
    const manifest = buildRedactionManifest(raw, edition);
    const scan = createLeakScanner(manifest);
    const editionWarnings = [];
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
      ...computeEditionStats(raw, edition, editionWarnings),
      focus: editionFocus(runDir, dir, raw, edition, { scan, warn }),
      models: editionModels(dir, raw, edition, { warn }),
    };
    // Self-check: a leak in deck-stats.json is a bug in this script, not in the deck.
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
    const brandPath = path.join(runDir, "brand-candidates.json");
    const brand = fs.existsSync(brandPath) ? readJson(brandPath) : null;
    writeJson(
      path.join(dir, "brand-candidates.json"),
      editionBrandCandidates(brand, edition, stats, scan),
    );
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
      warnings: editionWarnings,
    });
  }
  return { editions: results, warnings };
}

/**
 * deck-stats `focus` for one edition, from agent_history.json and the
 * agent's focus.json (the edition's own, else the run's), or null: without
 * --agent-history, without focus.json, or in a public-only edition (agent
 * history reflects private work too).
 */
function editionFocus(runDir, dir, raw, edition, { scan, warn }) {
  const specPath = [
    path.join(dir, FOCUS_FILE),
    path.join(runDir, FOCUS_FILE),
  ].find((f) => fs.existsSync(f));
  if (!raw.agent_history) {
    if (specPath)
      warn(
        `${specPath} is left unused: collect ran without --agent-history, so there is no agent history to count`,
      );
    return null;
  }
  if (edition.public_only) return null;
  if (!specPath) {
    warn(
      `collect read your agent history, but there is no ${FOCUS_FILE}: read ${AGENT_HISTORY_FILE}, write ${path.join(runDir, FOCUS_FILE)} (references/story-catalog.md, "Focus, deep and cares") and sanitize again for the focus, deep and cares slides`,
    );
    return null;
  }
  const historyPath = path.join(runDir, AGENT_HISTORY_FILE);
  if (!fs.existsSync(historyPath))
    throw new WrappedError(
      `${historyPath} is missing: run collect again with --agent-history`,
    );
  let spec;
  try {
    spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
  } catch (error) {
    throw new WrappedError(`${specPath} is not valid JSON: ${error.message}`);
  }
  return computeFocus({
    messages: readJson(historyPath).messages ?? [],
    spec,
    year: raw.year,
    asOf: raw.generated_at ?? null,
    scan,
    warn,
    Err: WrappedError,
  });
}

/**
 * deck-stats `models` for one edition, from raw_context.json's counts, or
 * null: without --agent-history, with no agent session that named a model,
 * or in a public-only edition (agent history reflects private work too).
 * Providers that the edition's stories.json relabels on a models slide stay
 * even when small.
 */
function editionModels(dir, raw, edition, { warn }) {
  if (!raw.models || edition.public_only) return null;
  let named = [];
  const storiesPath = path.join(dir, "stories.json");
  if (fs.existsSync(storiesPath)) {
    try {
      const stories = JSON.parse(fs.readFileSync(storiesPath, "utf8"));
      named = (Array.isArray(stories?.slides) ? stories.slides : [])
        .filter((s) => s?.kind === "models" && s.labels)
        .flatMap((s) => Object.keys(s.labels))
        .filter((id) => PROVIDER_IDS.includes(id));
    } catch {
      // render reports a broken stories.json; sanitize only reads relabels.
    }
  }
  const models = computeModels(raw.models, { named });
  if (!models)
    warn(
      "collect read your agent history, but no agent session in it named a model, so the deck has no model mix",
    );
  return models;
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
  { offset = 0, cls = "", count: countUp = true, tag = "span" } = {},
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
    countUp && COUNTABLE.has(format) && typeof base === "number"
      ? ` data-count="${Number(value)}"`
      : "";
  const off = offset ? ` data-offset="${offset}"` : "";
  const c = cls ? ` class="${cls}"` : "";
  return `<${tag}${c} data-stat="${escapeHtml(statPath)}" data-format="${format}"${off}${count}>${escapeHtml(text)}</${tag}>`;
}

/**
 * A custom slide's visual with {{path|format}} in its text bound like copy
 * (a persona slide's chips). A binding inside a tag is refused: it cannot be
 * audited there.
 */
function bindVisualText(ctx, html, slideIndex) {
  return html
    .split(/(<[^>]*>)/)
    .map((piece, k) => {
      if (k % 2 === 1) {
        if (piece.includes("{{"))
          throw new WrappedError(
            `Slide ${slideIndex + 1}: bind numbers in the visual's text, not inside a tag`,
          );
        return piece;
      }
      let out = "";
      let last = 0;
      for (const m of piece.matchAll(
        /\{\{\s*([\w.-]+)\s*(?:\|\s*(\w+)\s*)?\}\}/g,
      )) {
        out += piece.slice(last, m.index);
        out += bindSpan(ctx, m[1], m[2] ?? "int", { count: false });
        last = m.index + m[0].length;
      }
      return out + piece.slice(last);
    })
    .join("");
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
 * balanced tags so it cannot break the slide's structure. With
 * `{ opener: true, bind }` it checks opener art by the kit's stricter rules
 * (see validateOpenerArt) and returns it with its numbers bound.
 */
export function validateVisualHtml(html, options = {}) {
  if (options.opener)
    return validateOpenerArt(
      html,
      options.bind ??
        (() => {
          throw openerError("binds numbers only when the deck renders it");
        }),
    );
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

// ------------------------------------------------------------ the opener kit
//
// The agent draws each person's opener as SVG or HTML that uses the kit in
// template.html: motion classes (k-mesh, k-glow, k-type, k-draw, k-lit,
// k-drift, k-pulse, k-blink), a few layout and window helpers, and colour
// variables (--k-a1…) bound to the deck's theme. The art may not bring colours
// of its own, styles, scripts or links: the deck draws the title over it.

/** The opener art's size cap, in bytes of markup. */
export const OPENER_ART_CAP_BYTES = 40 * 1024;

/** Every class the kit styles. Opener art may use these and its own x-… names. */
export const OPENER_KIT_CLASSES = Object.freeze(
  (
    "k-mesh k-glow k-type k-draw k-lit k-grow k-drift k-pulse k-blink " +
    "k-full k-upper k-lower k-middle k-stack k-row " +
    "k-window k-bar k-code k-line k-gutter k-caret k-pill " +
    "k-c1 k-c2 k-c3 k-ink k-mut k-grad k-big k-small"
  ).split(" "),
);
const KIT_CLASS_SET = new Set(OPENER_KIT_CLASSES);

const OPENER_TAGS = new Set(
  (
    "svg g path rect circle ellipse line polyline polygon text tspan defs " +
    "lineargradient radialgradient stop pattern clippath div span"
  ).split(" "),
);
const SMIL_TAGS = new Set([
  "animate",
  "animatemotion",
  "animatetransform",
  "animatecolor",
  "set",
  "mpath",
]);
/** Attributes whose value is a colour: a kit variable, a #x-… paint server or a keyword. */
const OPENER_PAINT_ATTRS = new Set(["fill", "stroke", "stop-color"]);
const OPENER_ATTRS = new Set(
  (
    "class style id viewbox preserveaspectratio xmlns d x y x1 x2 y1 y2 cx cy r rx ry fx fy " +
    "width height points transform offset pathlength gradientunits gradienttransform " +
    "patternunits patterncontentunits patterntransform spreadmethod clippathunits clip-path " +
    "fill stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray stroke-miterlimit " +
    "opacity fill-opacity stroke-opacity stop-color stop-opacity fill-rule clip-rule " +
    "text-anchor dominant-baseline font-size font-weight letter-spacing dx dy aria-hidden href xlink:href"
  ).split(" "),
);
/** CSS properties opener art may set in `style`, besides custom properties. */
const OPENER_STYLE_PROPS = new Set(
  (
    "fill stroke stop-color stop-opacity color background opacity fill-opacity stroke-opacity " +
    "stroke-width transform transform-origin width height left top right bottom position " +
    "font-size font-weight letter-spacing line-height text-align border-radius " +
    "grid-row grid-column gap flex"
  ).split(" "),
);
const CSS_FUNCTIONS = new Set(
  (
    "var calc min max clamp color-mix linear-gradient radial-gradient conic-gradient " +
    "repeating-linear-gradient rotate translate translatex translatey scale matrix skewx skewy"
  ).split(" "),
);
/** Words a value may use. No colour names: colours come from the kit's variables. */
const CSS_WORDS = new Set(
  (
    "none transparent currentcolor to top bottom left right center at circle ellipse in srgb " +
    "oklch oklab hsl shorter longer hue closest-side farthest-side closest-corner " +
    "farthest-corner auto normal bold span start end middle absolute relative " +
    "xmidymid xminymin xmaxymax xmidymin xmidymax meet slice round butt square miter bevel " +
    "userspaceonuse objectboundingbox pad reflect repeat evenodd nonzero central hanging " +
    "alphabetic true false"
  ).split(" "),
);
/** A number standing on its own (not part of a word such as Q1 or v2). */
const LOOSE_NUMBER_RE = /(?<![\p{L}_])\d[\d,.]*/gu;

function openerError(what) {
  return new WrappedError(`Opener art ${what}`);
}

/**
 * Checks one CSS value: numbers, kit variables, a few functions and layout
 * words. A colour written out (#hex, rgb(), a colour name), a quote, an
 * escape or a url() to anything but a #x-… element in the art is refused.
 */
function checkOpenerValue(value, where) {
  const v = String(value).trim();
  const rest = v.replace(/url\(\s*#x-[\w-]+\s*\)/gi, " ");
  if (/url\s*\(/i.test(rest))
    throw openerError(
      `may not use url() outside the deck, got ${where}="${clip(v, 60)}"`,
    );
  for (const m of rest.matchAll(
    /(--[\w-]+)|([a-z_][\w-]*)\s*(\()?|(-?\d*\.?\d+(?:e-?\d+)?[a-z%]*)|([\s,()/*+-]+)|(.)/gi,
  )) {
    const [, custom, word, call, , , other] = m;
    if (custom) continue;
    if (word) {
      const w = word.toLowerCase();
      if (call ? CSS_FUNCTIONS.has(w) : CSS_WORDS.has(w)) continue;
      throw openerError(
        call
          ? `may not use ${w}() in ${where}`
          : /fill|stroke|color|background|--/.test(where)
            ? `may not use "${word}" in ${where}: colours come from the kit's variables, such as var(--k-a1)`
            : `may not use "${word}" in ${where}`,
      );
    }
    if (other !== undefined)
      throw openerError(
        other === "#"
          ? `may not write a colour by hand in ${where} ("${clip(v, 40)}"): use the kit's variables, such as var(--k-a1)`
          : `may not use "${other}" in ${where}`,
      );
  }
}

function checkOpenerStyle(style) {
  for (const decl of String(style).split(";")) {
    if (!decl.trim()) continue;
    const at = decl.indexOf(":");
    if (at < 0) throw openerError(`has a style it cannot read: "${decl}"`);
    const prop = decl.slice(0, at).trim().toLowerCase();
    if (!/^--[\w-]+$/.test(prop) && !OPENER_STYLE_PROPS.has(prop))
      throw openerError(`may not set ${prop} in style`);
    checkOpenerValue(decl.slice(at + 1), `style ${prop}`);
  }
}

function checkOpenerAttr(tag, name, value) {
  if (name.startsWith("on"))
    throw openerError(`may not use event handler ${name}`);
  if (/^(?:href|xlink:href|src)$/.test(name) && !value.trim().startsWith("#"))
    throw openerError(
      `may not link outside the deck: ${name}="${clip(value, 60)}"`,
    );
  if (/javascript:|expression\s*\(|@import/i.test(value))
    throw openerError(`attribute ${name} has a disallowed value`);
  if (!OPENER_ATTRS.has(name))
    throw openerError(`may not use the ${name} attribute on <${tag}>`);
  if (name === "href") return;
  if (name === "xmlns") {
    if (value !== "http://www.w3.org/2000/svg")
      throw openerError(
        `may only use the SVG namespace, got xmlns="${clip(value, 60)}"`,
      );
    return;
  }
  if (name === "class") {
    for (const c of value.split(/\s+/).filter(Boolean))
      if (!KIT_CLASS_SET.has(c) && !/^x-[\w-]+$/.test(c))
        throw openerError(
          `uses class "${c}", which is neither a kit class nor its own x-… name`,
        );
    return;
  }
  if (name === "id") {
    if (!/^x-[\w-]+$/.test(value))
      throw openerError(`ids start with x-, got id="${clip(value, 40)}"`);
    return;
  }
  if (name === "style") return checkOpenerStyle(value);
  if (
    OPENER_PAINT_ATTRS.has(name) ||
    /[a-z(]/i.test(value) ||
    value.includes("#")
  ) {
    if (name === "d" && /^[\s\d.,eE+\-MmLlHhVvCcSsQqTtAaZz]*$/.test(value))
      return;
    checkOpenerValue(value, name);
  }
}

/**
 * Validates and binds the agent's opener art. Returns the markup with every
 * {{path|format}} bound like any slide copy, comments dropped. Refuses, with
 * a message naming what it refused: tags outside the kit's list (script,
 * style, foreignObject, SMIL animation, images, links), event handlers,
 * links and url() outside the deck, colours written by hand, classes and ids
 * that are not the kit's or x-…, a number typed by hand, and art over the cap.
 */
function validateOpenerArt(html, bind) {
  const src = String(html ?? "");
  const bytes = Buffer.byteLength(src);
  if (bytes > OPENER_ART_CAP_BYTES)
    throw openerError(
      `is ${Math.ceil(bytes / 1024)} KB; the cap is ${OPENER_ART_CAP_BYTES / 1024} KB`,
    );
  const stack = [];
  let out = "";
  let last = 0;
  const text = (segment) => {
    if (!segment) return;
    const inSvg = stack.includes("svg");
    let s = "";
    let from = 0;
    for (const m of segment.matchAll(
      /\{\{\s*([\w.-]+)\s*(?:\|\s*(\w+)\s*)?\}\}/g,
    )) {
      s += looseText(segment.slice(from, m.index));
      s += bind(m[1], m[2] ?? "int", inSvg ? "tspan" : "span");
      from = m.index + m[0].length;
    }
    out += s + looseText(segment.slice(from));
  };
  const looseText = (t) => {
    if (/\{\{|\}\}/.test(t))
      throw openerError(
        `has a binding it cannot read: "${clip(t.trim(), 40)}"`,
      );
    const n = decodeEntities(t).match(LOOSE_NUMBER_RE);
    if (n)
      throw openerError(
        `shows the number "${n[0]}" typed by hand: bind it, e.g. {{year|text}} or {{totals.merged_prs}}`,
      );
    return t.replace(/>/g, "&gt;");
  };
  const re =
    /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>|<|>/g;
  let m;
  while ((m = re.exec(src))) {
    if (m[0] === ">") continue;
    text(src.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[0] === "<") throw openerError("has a stray '<': escape it as &lt;");
    if (m[0].startsWith("<!--")) continue;
    const [, closing, rawTag, attrs, selfClose] = m;
    const tag = rawTag.toLowerCase();
    if (!OPENER_TAGS.has(tag))
      throw openerError(
        SMIL_TAGS.has(tag)
          ? `may not use <${rawTag}>: SMIL animation cannot be seeked for the video; use a kit class such as k-draw or k-lit`
          : `may not use <${rawTag}>`,
      );
    if (closing) {
      if (stack.pop() !== tag)
        throw openerError(`closes </${rawTag}> out of order`);
      out += m[0];
      continue;
    }
    for (const a of attrs.matchAll(
      /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g,
    ))
      checkOpenerAttr(
        tag,
        a[1].toLowerCase(),
        decodeEntities(a[2] ?? a[3] ?? a[4] ?? ""),
      );
    if (
      /\bk-draw\b/.test(attrs) &&
      !/\bpathlength\s*=\s*["']?1["'\s/>]/i.test(m[0])
    )
      throw openerError(`<${rawTag} class="k-draw"> needs pathLength="1"`);
    out += m[0];
    if (!selfClose) stack.push(tag);
  }
  text(src.slice(last));
  if (stack.length) throw openerError(`leaves <${stack.pop()}> open`);
  return out;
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

// ----------------------------------------------------------- slide visuals
//
// Every visual is a developer artifact drawn in the slide's theme: colours
// come from CSS custom properties (--a1…--a3, --pnl, --line, --ink, --mut),
// so a track's own theme restyles them without new markup.

const svgArt = (viewBox, inner, cls = "") =>
  `<svg class="art ${cls}" viewBox="${viewBox}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">${inner}</svg>`;

/** "PR"/"PRs" or "commit"/"commits" for a count, by the deck's shipping unit. */
function unitShort(stats, n) {
  return stats.shipping_unit === "prs"
    ? countNoun(n, "PR", "PRs")
    : countNoun(n, "commit", "commits");
}

/** A build's name as this edition may show it: its title, or its track's alias. */
function buildName(b) {
  return b.title || b.label || `Something new in ${b.track}`;
}

/** shipped: a stack of merged-PR cards dropping in, then "+N more". */
function shippedVisual(ctx) {
  const s = ctx.stats;
  const shown = s.builds.slice(0, 3);
  const pill = s.shipping_unit === "prs" ? "Merged" : "Committed";
  const cards = shown.map(
    (b, i) =>
      `<div class="pr an drop" style="--i:${i}"><b class="pill">${pill}</b><span class="pt">${escapeHtml(buildName(b))}</span><span class="pn">${bindSpan(ctx, `builds.${b.id}.pr_count`, "int")} ${unitShort(s, b.pr_count)}</span></div>`,
  );
  const rest = s.totals.shipped_builds - shown.length;
  if (rest > 0)
    cards.push(
      `<div class="pr more an drop" style="--i:${shown.length}"><b class="pill">${pill}</b><span class="pt">+${bindSpan(ctx, "totals.shipped_builds", "int", { offset: -shown.length })} more</span></div>`,
    );
  return cards.length ? `<div class="prs">${cards.join("")}</div>` : "";
}

/** A dark browser window: traffic lights, an optional title, then its view. */
function browserFrame(inner, extra = "", title = "") {
  const t = title ? `<span class="url">${escapeHtml(title)}</span>` : "";
  return `<div class="frame browser an rise"><div class="fbar"><i></i><i></i><i></i>${t}</div><div class="fview">${inner}${extra}</div></div>`;
}

const DEPLOYED = `<div class="toast an pop" style="--i:14">▲ Deployed</div>`;

/** A build without showable media: a product mock in the slide's accents. Three moods, by index. */
function buildDrawing(index) {
  const v = index % 3;
  if (v === 0) {
    const bars = [38, 52, 44, 70, 58, 86, 74]
      .map((h, i) => `<b class="an grow" style="--i:${i};--h:${h}%"></b>`)
      .join("");
    return `<div class="mock m0"><div class="side"><i></i><i></i><i></i><i></i></div><div class="chart">${bars}</div></div>`;
  }
  if (v === 1) {
    const lines = [62, 44, 78, 36, 70, 52, 30]
      .map(
        (w, i) =>
          `<i class="an rise" style="--i:${i};--w:${w}%;--c:var(--a${(i % 3) + 1})"></i>`,
      )
      .join("");
    return `<div class="mock m1"><div class="code">${lines}</div><div class="prev"><i></i><i></i><b class="an pop" style="--i:8"></b></div></div>`;
  }
  const rows = [70, 54, 82, 46, 64]
    .map(
      (w, i) =>
        `<div class="row"><b class="an pop" style="--i:${i * 2}">✓</b><i style="--w:${w}%"></i></div>`,
    )
    .join("");
  return `<div class="mock m2">${rows}</div>`;
}

function replayVisual(ctx, v, extra = "") {
  const lines = (v.lines ?? []).slice(0, 8).map((l) => String(l).slice(0, 46));
  if (v.style === "checks") {
    return `<div class="frame checks an rise"><div class="ttl">${escapeHtml(String(v.title ?? "").slice(0, 60))}</div>${lines
      .map(
        (l, i) =>
          `<div class="ck" style="--i:${i}"><b class="dot"></b><span>${escapeHtml(l)}</span></div>`,
      )
      .join("")}${extra}</div>`;
  }
  return `<div class="frame term an rise"><div class="ttl"><b></b>${escapeHtml(String(v.title ?? "").slice(0, 60))}</div><div class="tbody">${lines
    .map(
      (l, i) =>
        `<div class="ln" style="--n:${Math.max(1, [...l].length)};--i:${i}">${escapeHtml(l)}</div>`,
    )
    .join(
      "",
    )}<div class="caret" style="--i:${lines.length}"></div></div>${extra}</div>`;
}

/** The most characters a build slide's own frame title may draw. */
export const FRAME_TITLE_MAX = 48;

/**
 * A build slide's `visual.title`, as the browser frame draws it in place of
 * the build's name; null when the slide sets none. Refuses copy that is
 * empty, too long to draw or that names something this edition hides.
 */
function frameTitle(ctx, v, slideNo) {
  if (v.title === undefined || v.type === "replay") return null;
  const where = `Slide ${slideNo + 1}: visual.title`;
  const shown =
    typeof v.title === "string" ? v.title.replace(/\s+/g, " ").trim() : "";
  if (!shown) throw new WrappedError(`${where} must be a short line of text`);
  const length = [...shown].length;
  if (length > FRAME_TITLE_MAX)
    throw new WrappedError(
      `${where} is ${length} characters; the frame draws at most ${FRAME_TITLE_MAX}`,
    );
  const leak = ctx.scan?.(shown, { where: "visual.title" })[0];
  if (leak)
    throw new WrappedError(
      `${where} shows "${leak.match}", which this edition hides`,
    );
  return shown;
}

/** build: the real screenshot, clip or replay in dark browser chrome, with a deploy toast. */
function buildVisual(ctx, slide, index, build, slideNo = index) {
  const v = slide.visual ?? {};
  const type = v.type ?? (v.html ? "html" : "drawing");
  const title = frameTitle(ctx, v, slideNo) ?? (build ? buildName(build) : "");
  if (type === "html")
    return `<div class="custom">${validateVisualHtml(v.html)}</div>`;
  if (type === "replay") return replayVisual(ctx, v, DEPLOYED);
  if (type === "frame" || type === "scan" || type === "clip") {
    const tag = mediaTag(ctx, v.media, type === "scan" ? "" : "pan");
    if (!tag) {
      ctx.warnings.push(
        `media "${v.media}" is not in media-manifest.json; drew a fallback for slide ${index + 1}`,
      );
      return browserFrame(buildDrawing(index), DEPLOYED, title);
    }
    const size = ctx.media.get(v.media)?.size;
    if (v.device === "phone" && size && size.width > size.height) {
      ctx.warnings.push(
        `media "${v.media}" is landscape (${size.width}×${size.height}); slide ${index + 1} shows it in a browser frame, not a phone`,
      );
    } else if (v.device === "phone")
      return `<div class="frame handset an rise"><div class="fview">${tag}${DEPLOYED}</div></div>`;
    if (type === "scan")
      return browserFrame(
        tag,
        `<div class="scanline an"></div><div class="stamp an">PASS</div>`,
        title,
      );
    return browserFrame(tag, DEPLOYED, title);
  }
  return browserFrame(buildDrawing(index), DEPLOYED, title);
}

const COMMIT_TYPE_RE =
  /^(feat|fix|perf|docs|chore|refactor|test|style|build|ci)(?:\([^)]*\))?!?:?\s+/i;

/** One line of a commit-style log: a conventional type, then the words. */
function logLine({ text, count }, i) {
  const s = String(text);
  const m = COMMIT_TYPE_RE.exec(s);
  const type = m ? m[1].toLowerCase() : "feat";
  const rest = m ? s.slice(m[0].length) : s;
  const times = count > 1 ? ` <i class="dim">×${count}</i>` : "";
  return `<div class="chip an rise" style="--i:${i}"><b>${type}</b> <span>${escapeHtml(clip(rest, 40))}</span>${times}</div>`;
}

/** One log line per distinct entry, in first-seen order; repeats become "×N" rather than a log that looks stuck. */
function distinctLines(entries) {
  const seen = new Map();
  for (const e of entries) {
    const text = String(e).trim();
    if (!text) continue;
    const key = text.toLowerCase();
    const hit = seen.get(key);
    if (hit) hit.count += 1;
    else seen.set(key, { text, count: 1 });
  }
  return [...seen.values()];
}

/** more: a commit-style log of the remaining builds (or the chips written for them), after any media. */
function moreVisual(ctx, slide) {
  const ids = (slide.media ?? []).filter((id) => ctx.media.has(id)).slice(0, 4);
  const missing = (slide.media ?? []).filter((id) => !ctx.media.has(id));
  if (missing.length)
    ctx.warnings.push(
      `wall media not in media-manifest.json: ${missing.join(", ")}`,
    );
  const captions = slide.captions ?? [];
  const lines = distinctLines(
    slide.chips?.length
      ? slide.chips
      : ctx.stats.builds
          .slice(ctx.buildCount, ctx.buildCount + 5)
          .map(buildName),
  ).slice(0, 6);
  const log = `<div class="pnl log chips">${lines.map(logLine).join("")}<div class="chip dim">…and the small stuff</div></div>`;
  if (!ids.length) return { vis: log, after: "" };
  const cards = ids
    .map(
      (id, i) =>
        `<figure class="card" style="--k:${i}"><div class="fbar"><i></i><i></i><i></i></div>${mediaTag(ctx, id)}${captions[i] ? `<figcaption>${escapeHtml(String(captions[i]).slice(0, 28))}</figcaption>` : ""}</figure>`,
    )
    .join("");
  return {
    vis: `<div class="wall n${ids.length}">${cards}</div>`,
    after: lines.length ? log : "",
  };
}

function beforeAfterVisual(ctx, slide) {
  const [a, b] = slide.media ?? [];
  const before = mediaTag(ctx, a);
  const after = mediaTag(ctx, b, "after");
  if (!before || !after) {
    ctx.warnings.push(
      "before-after needs two media ids from media-manifest.json; drew a fallback",
    );
    return browserFrame(buildDrawing(1));
  }
  return browserFrame(
    `${before}${after}<div class="wipe an"></div><span class="tagl">before</span><span class="tagr">after</span>`,
  );
}

/**
 * ytd: one bar per collected year through the same date, this year lit. A
 * year the source never collected has no bar at all: it is not a zero.
 */
function ytdVisual(ctx) {
  const byYear = ctx.stats.ytd.by_year;
  const years = Object.keys(byYear).sort();
  const max = Math.max(1, ...years.map((y) => byYear[y]));
  const cols = years
    .map((y, i) => {
      const cur = Number(y) === ctx.stats.year;
      const h = Math.max(4, Math.round((byYear[y] / max) * 100));
      return `<div class="yc${cur ? " cur" : ""}"><span class="yv">${bindSpan(ctx, `ytd.by_year.${y}`, "int")}</span><b class="an grow" style="--i:${i};--h:${h}%"></b><span class="yl">’${y.slice(2)}</span></div>`;
    })
    .join("");
  return `<div class="pnl yrs">${cols}</div>`;
}

/**
 * releases: tags on a gradient branch, the latest lit. Tags are named only
 * when every repo in the edition is full and every release has its label;
 * otherwise they are numbered.
 */
function releasesVisual(ctx) {
  const s = ctx.stats;
  const r = s.releases;
  const total = s.totals.releases;
  const named =
    (s.edition?.privacy_modes ?? []).every((m) => m === "full") &&
    (r.labels ?? []).length === total;
  const list = [];
  if (named)
    for (const l of r.labels) list.push({ name: l.tag, month: l.month });
  else
    r.by_month.forEach((count, month) => {
      for (let k = 0; k < count; k += 1)
        list.push({ name: `release ${list.length + 1}`, month });
    });
  const shown = list.slice(-5);
  const rows = shown.map((t, k) => {
    const last = k === shown.length - 1;
    return `<div class="tg an rise${last ? " on" : ""}" style="--i:${k + 1}"><i></i><b>${escapeHtml(clip(String(t.name), 18))}</b><span>${MONTH_NAMES[t.month]?.slice(0, 3) ?? ""}${last ? " · latest" : ""}</span></div>`;
  });
  if (list.length > shown.length)
    rows.unshift(
      `<div class="tg dim"><i></i><span>⋮ earlier tags</span></div>`,
    );
  if (!rows.length)
    rows.push(`<div class="tg dim"><i></i><span>no tags yet</span></div>`);
  return `<div class="pnl rel">${rows.join("")}</div>`;
}

/**
 * streak: a contribution graph (Monday rows) of the half year around the
 * longest run, which glows; the whole year when it is short.
 */
function streakVisual(ctx) {
  const s = ctx.stats;
  const daily = s.calendar.daily;
  const Y = s.year;
  const offset = (new Date(Date.UTC(Y, 0, 1)).getUTCDay() + 6) % 7;
  const doyOf = (d) =>
    d ? dayOfYear(Y, Number(d.slice(5, 7)), Number(d.slice(8, 10))) : -1;
  const lit = s.streak.days > 1;
  const from = lit ? doyOf(s.streak.start) : -1;
  const to = lit ? doyOf(s.streak.end) : -2;
  const max = Math.max(1, ...daily);
  const step = 13;
  const colOf = (doy) => Math.floor((doy + offset) / 7);
  const cols = colOf(daily.length - 1) + 1;
  const span = Math.min(cols, 26);
  let lastActive = daily.length - 1;
  while (lastActive > 0 && !daily[lastActive]) lastActive -= 1;
  const anchor = lit ? colOf(to) + 3 : colOf(lastActive) + 1;
  const first = Math.max(0, Math.min(cols - span, anchor - span + 1));
  let cells = "";
  let run = "";
  let firstDoy = null;
  let lastDoy = 0;
  daily.forEach((v, doy) => {
    const col = colOf(doy) - first;
    if (col < 0 || col >= span) return;
    if (firstDoy === null) firstDoy = doy;
    lastDoy = doy;
    const x = col * step;
    const y = ((doy + offset) % 7) * step;
    const rect = `<rect x="${x}" y="${y}" width="10" height="10" rx="2"`;
    if (doy >= from && doy <= to) run += `${rect}/>`;
    else {
      const level = v ? 1 + Math.min(3, Math.floor((v / max) * 3.999)) : 0;
      cells += `${rect} class="c${level}"/>`;
    }
  });
  const month = (doy) =>
    MONTH_NAMES[Number(dateFromDoy(Y, doy).slice(5, 7)) - 1].slice(0, 3);
  const graph = svgArt(
    `0 0 ${span * step - 3} ${7 * step - 3}`,
    `${cells}<g class="run">${run}</g>`,
  );
  return `<div class="pnl graph an rise">${graph}<div class="gl"><span>${month(firstDoy ?? 0)}</span>${lit ? "<span><i></i>streak</span>" : ""}<span>${month(lastDoy)}</span></div></div>`;
}

/**
 * contributions: the GitHub contribution graph for the year, one column of
 * seven days per week, drawn like the opener's year in pixels: two
 * half-years of HALF_WEEKS weeks, one above the other, so a day stays big
 * enough to read on a phone. Each half has its own month labels, then a
 * Less/More key in the same cells. Each day is at its GitHub level (0 to 4,
 * drawn as a class, never as a number). Every day is drawn empty from the
 * start; the days with contributions light up over them week by week (kit
 * `k-lit` with `--i`, the week's number), so seek() can park the graph
 * anywhere and reduced motion shows it lit.
 */
const HALF_WEEKS = 27;
function contributionsVisual(ctx) {
  const c = ctx.stats.contributions;
  const Y = ctx.stats.year;
  const levels = c.levels;
  const PITCH = 10;
  const SIZE = 8;
  const cols = yearGrid(Y, levels.length, { wrap: HALF_WEEKS, pitch: PITCH });
  const width = HALF_WEEKS * PITCH - (PITCH - SIZE);
  const height = 7 * PITCH - (PITCH - SIZE);
  const halves = [
    { base: "", lit: "", months: [] },
    { base: "", lit: "", months: [] },
  ];
  cols.forEach((col, w) => {
    const half = halves[Math.floor(w / HALF_WEEKS)];
    let cells = "";
    for (const { doy, x, y } of col) {
      const level = Math.max(0, Math.min(4, Number(levels[doy]) || 0));
      const at = `x="${x}" y="${y % (7 * PITCH)}"`;
      half.base += `<rect ${at} class="l0"/>`;
      if (level) cells += `<rect ${at} class="l${level}"/>`;
    }
    if (cells) half.lit += `<g class="k-lit" style="--i:${w}">${cells}</g>`;
  });
  // Each month's label over the week its first day falls in; one that starts
  // in a half's last two weeks has no room there and opens the next half.
  const offset = (new Date(Date.UTC(Y, 0, 1)).getUTCDay() + 6) % 7;
  MONTH_NAMES.forEach((name, m) => {
    let w = Math.floor((dayOfYear(Y, m + 1, 1) + offset) / 7);
    if (w % HALF_WEEKS > HALF_WEEKS - 3 && w < HALF_WEEKS) w = HALF_WEEKS;
    const left = round1((((w % HALF_WEEKS) * PITCH) / width) * 100);
    halves[Math.floor(w / HALF_WEEKS)]?.months.push(
      `<span style="--x:${left}%">${name.slice(0, 3)}</span>`,
    );
  });
  const rows = halves
    .map(
      (h) =>
        `<div class="cgh"><div class="cgm" aria-hidden="true">${h.months.join("")}</div>${svgArt(`0 0 ${width} ${height}`, `<g class="cg0">${h.base}</g>${h.lit}`)}</div>`,
    )
    .join("");
  const key = [0, 1, 2, 3, 4].map((l) => `<i class="l${l}"></i>`).join("");
  return `<div class="pnl cgraph an rise"><div class="cgi">${rows}<div class="cgk"><span>Less</span>${key}<span>More</span></div></div></div>`;
}

/**
 * deck-stats `focus`, refusing a focus, deep or cares slide without it (or
 * without the part `has` checks) and saying why.
 */
function needFocus(stats, kind, has) {
  const f = stats.focus;
  if (!f)
    throw new WrappedError(
      `stories.json asks for a ${kind} slide, but deck-stats.json has no focus for this edition: ${
        stats.edition?.public_only
          ? "a public-only edition leaves agent history out, because it reflects private work too"
          : "collect with --agent-history, write focus.json from agent_history.json, then sanitize again"
      }; or leave the slide out`,
    );
  if (!has(f))
    throw new WrappedError(
      `stories.json asks for a ${kind} slide, but deck-stats.json focus has ${
        kind === "focus"
          ? "no theme"
          : kind === "deep"
            ? "no deep theme"
            : "no care"
      } that matched ${FOCUS_MIN_SESSIONS} or more sessions: fix focus.json and sanitize again, or leave the slide out`,
    );
  return f;
}

/** focus: the top five themes as bars, each with its label and session count. */
function focusVisual(ctx) {
  const themes = ctx.stats.focus.themes.slice(0, 5);
  const max = Math.max(1, ...themes.map((t) => t.sessions));
  const rows = themes.map((t, k) => {
    const w = Math.max(4, Math.round((t.sessions / max) * 100));
    return `<div class="fr fr${k} an rise" style="--i:${k + 1}">${bindSpan(ctx, `focus.themes.${t.id}.label`, "text", { cls: "nm" })}<span class="mt"><i class="growx" style="--w:${w}%"></i></span>${bindSpan(ctx, `focus.themes.${t.id}.sessions`)}</div>`;
  });
  return `<div class="pnl fbars">${rows.join("")}</div>`;
}

/**
 * deep: one bar per week of the year up to the latest week with any agent
 * history, the current streak lit and earlier weeks muted, with month ticks
 * under them. Heights are drawn, never written as numbers.
 */
function deepVisual(ctx) {
  const d = ctx.stats.focus.deep;
  const Y = ctx.stats.year;
  const weekly = d.weekly;
  const n = Math.max(1, weekly.length);
  const max = Math.max(1, ...weekly);
  const litFrom = n - d.streak_weeks;
  const bars = weekly
    .map((v, w) => {
      // A square-root scale keeps one huge week from flattening the rest.
      const h = v ? Math.max(6, Math.round(Math.sqrt(v / max) * 100)) : 2;
      const cls = !v ? "z" : w >= litFrom ? "on" : "";
      return `<i${cls ? ` class="${cls}"` : ""} style="--h:${h}%;--i:${w}"></i>`;
    })
    .join("");
  // Month ticks at the week each month starts in; every other month when
  // the bars run past half a year, so the labels never touch.
  const offset = (new Date(Date.UTC(Y, 0, 1)).getUTCDay() + 6) % 7;
  const step = n > 26 ? 2 : 1;
  const ticks = [];
  for (let m = 0; m < 12; m += step) {
    const w = Math.floor((dayOfYear(Y, m + 1, 1) + offset) / 7);
    if (w >= n) break;
    // A tick starts at its week; one too near the right edge ends there.
    const x = round1((w / n) * 100);
    ticks.push(
      x > 86
        ? `<span class="r" style="--x:${round1(((w + 1) / n) * 100)}%">${MONTH_NAMES[m].slice(0, 3)}</span>`
        : `<span style="--x:${x}%">${MONTH_NAMES[m].slice(0, 3)}</span>`,
    );
  }
  return `<div class="pnl dweeks an rise"><div class="dwb" aria-hidden="true">${bars}</div><div class="dwm" aria-hidden="true">${ticks.join("")}</div></div>`;
}

/**
 * cares: the person's own chat bubbles, one per care, each with how many
 * times it came up.
 */
function caresVisual(ctx) {
  const bubbles = ctx.stats.focus.cares.map(
    (c, k) =>
      `<span class="bub an pop" style="--i:${k + 1}">${bindSpan(ctx, `focus.cares.${c.id}.label`, "text", { cls: "bl" })}<span class="bx">×${bindSpan(ctx, `focus.cares.${c.id}.messages`)}</span></span>`,
  );
  return `<div class="bubs">${bubbles.join("")}</div>`;
}

/** deck-stats `models`, refusing a models slide without it and saying why. */
function needModels(stats) {
  const m = stats.models;
  if (!m || !m.top)
    throw new WrappedError(
      `stories.json asks for a models slide, but deck-stats.json has no models for this edition: ${
        stats.edition?.public_only
          ? "a public-only edition leaves agent history out, because it reflects private work too"
          : "collect with --agent-history (Claude Code, Codex, or an export file with session lines), then sanitize again"
      }; or leave the slide out`,
    );
  return m;
}

/**
 * A models slide's `labels` ({ "<provider id>": "<label>" }), checked: a
 * provider deck-stats has, a short label with no digit or brace (every
 * number on the slide is bound), and nothing the edition hides.
 */
function modelRelabels(ctx, slide, i) {
  const m = needModels(ctx.stats);
  if (slide.labels === undefined) return {};
  const where = `Slide ${i + 1}: the models slide's labels`;
  if (
    !slide.labels ||
    typeof slide.labels !== "object" ||
    Array.isArray(slide.labels)
  )
    throw new WrappedError(
      `${where} are { "<provider id>": "<label>" }, e.g. { "openai": "GPT" }`,
    );
  const out = {};
  for (const [id, value] of Object.entries(slide.labels)) {
    if (!PROVIDER_IDS.includes(id))
      throw new WrappedError(
        `${where} name "${id}", which is not a provider (${PROVIDER_IDS.join(", ")})`,
      );
    if (
      !m.providers.some((p) => p.id === id) &&
      !(m.tokens?.providers ?? []).some((p) => p.id === id)
    )
      throw new WrappedError(
        `${where} name "${id}", which deck-stats.json models has no row for: none of its sessions were counted, or it was under 0.5% and folded into other. To keep it, put this stories.json in the edition folder and sanitize again`,
      );
    const label = typeof value === "string" ? value.trim() : "";
    if (!label) throw new WrappedError(`${where}: "${id}" needs a label`);
    if (label.length > FOCUS_LABEL_MAX)
      throw new WrappedError(
        `${where}: "${label}" is ${label.length} characters; keep it to ${FOCUS_LABEL_MAX}`,
      );
    if (/[\d{}<>]/.test(label))
      throw new WrappedError(
        `${where}: "${label}" holds a digit or a bracket; a label is a name, and every number on the slide is bound`,
      );
    checkFocusLabel(label, `models "${id}"`, {
      scan: ctx.scan,
      Err: WrappedError,
      file: "stories.json",
      step: "render",
    });
    out[id] = label;
  }
  return out;
}

/** What the footnote calls each kind of session counted. */
const MODEL_COUNTED_WORDS = {
  projects: "agent projects",
  workers: "worker agents",
  chats: "web chats",
  local: "agent sessions on your machines",
};
const andList = (items) =>
  items.length < 2
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

/**
 * models: one stacked column per month with data (the top provider, the
 * second, then everything else), month initials under them, a pill per
 * provider with its session count, and a footnote saying what was counted
 * (and the token split when export usage lines gave one). Heights are drawn,
 * never written as numbers.
 */
function modelsVisual(ctx, relabels) {
  const m = ctx.stats.models;
  const label = (id, statPath) =>
    relabels?.[id]
      ? `<span class="ml">${escapeHtml(relabels[id])}</span>`
      : bindSpan(ctx, statPath, "text", { cls: "ml" });
  const [first, maybeSecond] = m.providers;
  const second = maybeSecond && maybeSecond.id !== "other" ? maybeSecond : null;
  const cols = m.by_month
    .map((row, k) => {
      const s1 = Math.min(100, row.shares[first.id] ?? 0);
      const s2 = second ? Math.min(100 - s1, row.shares[second.id] ?? 0) : 0;
      const s3 = 100 - s1 - s2;
      return `<div class="mc"><b class="an grow" style="--i:${k}"><i class="m1" style="--h:${s1}%"></i><i class="m2" style="--h:${s2}%"></i><i class="m3" style="--h:${s3}%"></i></b><span>${escapeHtml(row.month_label.slice(0, 1))}</span></div>`;
    })
    .join("");
  const pills = m.providers
    .map((p, k) => {
      const tone = k === 0 ? "1" : p.id === second?.id ? "2" : "3";
      return `<span class="mp t${tone} an pop" style="--i:${k + 1}">${label(p.id, `models.providers.${p.id}.label`)}${bindSpan(ctx, `models.providers.${p.id}.sessions`, "int", { cls: "mn" })}</span>`;
    })
    .join("");
  const counted = m.counted.map((k) => MODEL_COUNTED_WORDS[k]).filter(Boolean);
  let note = counted.length
    ? `Sessions you started: ${escapeHtml(andList(counted))}.`
    : "Counted in agent sessions you started.";
  if (m.tokens?.providers?.length) {
    const months =
      m.tokens.first_label === m.tokens.last_label
        ? bindSpan(ctx, "models.tokens.first_label", "text")
        : `${bindSpan(ctx, "models.tokens.first_label", "text")}–${bindSpan(ctx, "models.tokens.last_label", "text")}`;
    const split = m.tokens.providers
      .slice(0, 3)
      .map(
        (p) =>
          `${label(p.id, `models.tokens.providers.${p.id}.label`)} ${bindSpan(ctx, `models.tokens.providers.${p.id}.pct`, "pct", { count: false })}`,
      )
      .join(", ");
    note += ` By tokens, ${months}: ${split}.`;
  }
  return `<div class="mmix"><div class="mcols" aria-hidden="true">${cols}</div><div class="mpills">${pills}</div><p class="mfn an rise" style="--i:${m.providers.length + 1}">${note}</p></div>`;
}

/**
 * stack: one bar per layer any pull request touched, the biggest first, each
 * growing in turn (kit stagger `--i`), its share bound. Widths are against
 * the top layer's, so the top bar fills the row.
 */
function stackVisual(ctx) {
  const { layers } = ctx.stats.stack;
  const rows = STACK_LAYERS.filter((id) => layers[id]?.prs > 0).sort(
    (a, b) =>
      layers[b].prs - layers[a].prs ||
      STACK_LAYERS.indexOf(a) - STACK_LAYERS.indexOf(b),
  );
  const max = Math.max(1, ...rows.map((id) => layers[id].share_pct));
  const colors = ["var(--a1)", "var(--a2)", "var(--a3)"];
  return `<div class="pnl stk">${rows
    .map(
      (id, k) =>
        `<div class="sr${k === 0 ? " top" : ""}"><span>${escapeHtml(STACK_LABELS[id])}</span><b><i class="an growx" style="--i:${k};--w:${Math.max(2, Math.round((layers[id].share_pct / max) * 100))}%;--c:${colors[k] ?? "var(--mut)"}"></i></b>${bindSpan(ctx, `stack.layers.${id}.share_pct`, "pct")}</div>`,
    )
    .join("")}</div>`;
}

/** weekday: a monospace histogram, one gradient bar per day. */
function weekdayVisual(ctx) {
  const w = ctx.stats.weekday;
  const max = Math.max(1, ...w.shares_pct);
  return `<div class="pnl hist">${WEEKDAY_NAMES.map((name, i) => {
    const top = i === w.top_index;
    return `<div class="hr an rise${top ? " top" : ""}" style="--i:${i};--w:${Math.max(3, Math.round((w.shares_pct[i] / max) * 100))}%"><span>${name.slice(0, 3)}</span><b><i></i></b>${bindSpan(ctx, `weekday.shares_pct.${i}`, "pct")}</div>`;
  }).join("")}</div>`;
}

/** week: the busiest week day by day, the top day glowing. */
function weekVisual(ctx) {
  const s = ctx.stats;
  const by = s.biggest_week.by_day;
  const max = Math.max(1, ...by);
  const top = by.indexOf(max);
  const cols = by
    .map(
      (n, d) =>
        `<div class="wc${d === top ? " hot" : ""}"><b class="an grow" style="--i:${d};--h:${Math.max(3, Math.round((n / max) * 100))}%"></b><span>${"MTWTFSS"[d]}</span></div>`,
    )
    .join("");
  return `<div class="pnl wkc"><div class="cols">${cols}</div><div class="ft">✓ ${bindSpan(ctx, "biggest_week.count", "int")} ${s.shipping_unit === "prs" ? "merged" : "committed"}</div></div>`;
}

/** Each language's own colour (GitHub's palette where it has one). */
const LANGUAGE_COLORS = {
  TypeScript: "#3178c6",
  JavaScript: "#f1e05a",
  Python: "#3572a5",
  Ruby: "#701516",
  Go: "#00add8",
  Rust: "#dea584",
  Java: "#b07219",
  Kotlin: "#a97bff",
  Swift: "#f05138",
  "Objective-C": "#438eff",
  C: "#555555",
  "C++": "#f34b7d",
  "C#": "#178600",
  "F#": "#b845fc",
  PHP: "#4f5d95",
  Scala: "#c22d40",
  Elixir: "#6e4a7e",
  Erlang: "#b83998",
  Clojure: "#db5855",
  Dart: "#00b4ab",
  Lua: "#000080",
  R: "#198ce7",
  Julia: "#a270ba",
  Haskell: "#5e5086",
  OCaml: "#ef7a08",
  Zig: "#ec915c",
  Nim: "#ffc200",
  Shell: "#4eaa25",
  PowerShell: "#012456",
  CSS: "#563d7c",
  HTML: "#e34c26",
  Vue: "#41b883",
  Svelte: "#ff3e00",
  SQL: "#e38c00",
  Markdown: "#083fa1",
  HCL: "#844fba",
  Solidity: "#aa6746",
  Dockerfile: "#384d54",
  Other: "#9aa0a6",
};

/** The file a language's editor tab shows. */
function tabFile(language) {
  if (language === "Dockerfile") return "Dockerfile";
  const ext = Object.keys(LANGUAGE_BY_EXT).find(
    (e) => LANGUAGE_BY_EXT[e] === language,
  );
  return ext ? `main.${ext}` : null;
}

/** languages: editor tabs file.<ext>, then a bar in each language's colour. */
function languagesVisual(ctx) {
  const list = ctx.stats.languages.list
    .map((l, i) => ({ ...l, i }))
    // A language that rounds to 0% would read as an error in the legend.
    .filter((l) => l.share_pct >= 0.5);
  const color = (l) =>
    LANGUAGE_COLORS[l.name] ?? ["var(--a1)", "var(--a2)", "var(--a3)"][l.i % 3];
  const tabs = list
    .map((l) => tabFile(l.name))
    .filter(Boolean)
    .slice(0, 3)
    .map(
      (f, k) =>
        `<span class="tab${k === 0 ? " on" : ""}">${escapeHtml(f)}</span>`,
    )
    .join("");
  const bar = list
    .map(
      (l, k) =>
        `<i class="an growx" style="--i:${k};--w:${l.share_pct};background:${color(l)}"></i>`,
    )
    .join("");
  const legend = list
    .slice(0, 10)
    .map(
      (l) =>
        `<span class="lg"><i style="background:${color(l)}"></i>${escapeHtml(l.name)} ${bindSpan(ctx, `languages.list.${l.i}.share_pct`, "pct")}</span>`,
    )
    .join("");
  return `<div class="pnl langs an rise"><div class="tabs">${tabs}</div><div class="lb">${bar}</div><div class="lgs">${legend}</div></div>`;
}

/** hour: a 24-hour histogram, and the person's cron line. */
function hourVisual(ctx) {
  const s = ctx.stats;
  const counts = s.hours.counts;
  const max = Math.max(1, ...counts);
  const peak = s.hours.peak_hour;
  const bars = counts
    .map(
      (n, h) =>
        `<b class="an grow${h === peak ? " pk" : ""}" style="--i:${h};--h:${Math.max(3, Math.round((n / max) * 100))}%"></b>`,
    )
    .join("");
  const day = String(s.weekday.top_name ?? "")
    .slice(0, 3)
    .toUpperCase();
  return `<div class="pnl hrs an rise"><div class="bars24">${bars}</div><div class="ax"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div><div class="cron">your cron: <b>0 ${bindSpan(ctx, "hours.peak_hour", "int", { count: false })} * * ${escapeHtml(day || "*")}</b></div></div>`;
}

/** A crescent moon in a 40×40 box, for the night shift. */
const MOON_PATH = "M26 5 A16 16 0 1 0 35 30 A13 13 0 0 1 26 5 Z";
/** Late night runs 9 pm to 4 am, counted to the evening it began (as patterns). */
const isNightHour = (h) => h >= 21 || h < 4;
const isDayHour = (h) => h >= DAY_HOURS[0] && h < DAY_HOURS[1];

/**
 * dual-shift: the hour histogram the `hour` slide draws, from the same
 * per-hour counts, with the day hours (9 am to 6 pm) in the first accent, the
 * late-night hours (9 pm to 4 am) in the second and the rest muted; a day and
 * a night marker under them. The bars grow in hour order with the kit's
 * stagger, so seek() parks them anywhere and reduced motion shows them grown.
 */
function dualShiftVisual(ctx) {
  const counts = ctx.stats.hours.counts;
  const max = Math.max(1, ...counts);
  const bars = counts
    .map((n, h) => {
      const shift = isDayHour(h)
        ? " ds-day"
        : isNightHour(h)
          ? " ds-night"
          : "";
      return `<b class="an grow${shift}" style="--i:${h};--h:${Math.max(3, Math.round((n / max) * 100))}%"></b>`;
    })
    .join("");
  // Each marker under the middle of its shift's evening hours.
  const at = (h) => round1(((h + 0.5) / 24) * 100);
  const mid = (DAY_HOURS[0] + DAY_HOURS[1] - 1) / 2;
  // A sun and a moon mark the shifts, so they read without telling the two
  // accents apart.
  const sun = `<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="8"/><path d="M20 3v6M20 31v6M3 20h6M31 20h6M8 8l4 4M28 28l4 4M8 32l4-4M28 12l4-4"/></svg>`;
  const moon = `<svg viewBox="0 0 40 40" aria-hidden="true"><path d="${MOON_PATH}"/></svg>`;
  return `<div class="pnl ds-pnl an rise"><div class="bars24 ds-bars">${bars}</div><div class="ax"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div><div class="ds-keys"><span class="ds-key ds-kday" style="--x:${at(mid)}%">${sun}day</span><span class="ds-key ds-knight" style="--x:${at(22)}%">${moon}night</span></div></div>`;
}

/**
 * night-run: a moon over one cell per day of the longest run of late nights,
 * in day order, from patterns.night_run.map. Every cell is drawn dim; the
 * nights with late work light over them in order, finishing by about 2 s of
 * slide time, so seek(k, 0) shows the run unlit and reduced motion lit.
 */
function nightRunVisual(ctx) {
  const map = ctx.stats.patterns.night_run.map;
  const days = map.length;
  const PITCH = 10;
  const SIZE = 8;
  // About two and a half times as wide as tall, never wider than the run.
  const cols = Math.min(days, Math.max(7, Math.ceil(Math.sqrt(days * 2.5))));
  const rows = Math.ceil(days / cols);
  let base = "";
  let lit = "";
  let k = 0;
  map.forEach((on, d) => {
    const at = `x="${(d % cols) * PITCH}" y="${Math.floor(d / cols) * PITCH}" width="${SIZE}" height="${SIZE}" rx="2"`;
    base += `<rect ${at}/>`;
    if (on) {
      lit += `<rect ${at} class="nr-on" style="--i:${k}"/>`;
      k += 1;
    }
  });
  // The lit nights share 1.4 s of stagger, so a long run ends by about 2 s.
  const step = (1.4 / Math.max(1, k)).toFixed(4);
  const grid = svgArt(
    `0 0 ${cols * PITCH - (PITCH - SIZE)} ${rows * PITCH - (PITCH - SIZE)}`,
    `<g class="nr-off">${base}</g><g style="--nr-step:${step}s">${lit}</g>`,
  );
  const moon = `<svg class="nr-moon" viewBox="0 0 40 40" aria-hidden="true"><path d="${MOON_PATH}"/></svg>`;
  return `<div class="pnl nr-pnl an rise">${moon}<div class="nr-grid">${grid}</div></div>`;
}

/** agents: Co-authored-by trailers for each agent, and the split. */
function agentsVisual(ctx) {
  const names = (ctx.stats.agents.names ?? []).slice(0, 3);
  const trailers = (names.length ? names : ["an agent"])
    .map(
      (n, k) =>
        `<div class="tl an rise" style="--i:${k + 1}"><span class="k">Co-authored-by:</span> ${escapeHtml(n)}</div>`,
    )
    .join("");
  return `<div class="pnl agents"><div class="tl dim">git log --format=%(trailers)</div>${trailers}<div class="split"><i class="an growx" style="--w:${Math.round(ctx.stats.agents.share_pct)}"></i></div><div class="sl"><span>with an agent ${bindSpan(ctx, "agents.share_pct", "pct")}</span><span>solo</span></div></div>`;
}

/** codebases: a `tree` listing with a share meter per codebase; metrics-only work is "unnamed". */
function codebasesVisual(ctx) {
  const tracks = ctx.stats.tracks;
  const belt = tracks.find((t) => t.kind === "belt");
  const named = tracks.filter((t) => t.kind !== "belt");
  const room = belt ? 4 : 5;
  const rows = named.slice(0, room);
  const more = named.length > room;
  // The tracks past the room fold into one row with their combined share.
  const rest = named.slice(room);
  const restShare = rest.reduce((sum, t) => sum + (t.share_pct ?? 0), 0);
  const list = [
    ...rows,
    ...(more ? [{ more: true }] : []),
    ...(belt ? [belt] : []),
  ];
  const lines = list.map((t, k) => {
    const branch = k === list.length - 1 ? "└──" : "├──";
    if (t.more)
      return `<div class="tr dim an rise" style="--i:${k + 1}"><span class="br">${branch}</span><span class="nm">…${rest.length} more</span><span class="mt"><i style="--w:${Math.round(restShare)}%"></i></span><span>${formatStat(restShare, "pct")}</span></div>`;
    const label = t.kind === "belt" ? "unnamed" : t.label;
    return `<div class="tr an rise" style="--i:${k + 1}"><span class="br">${branch}</span><span class="nm">${escapeHtml(label)}</span><span class="mt"><i style="--w:${Math.round(t.share_pct)}%"></i></span>${bindSpan(ctx, `tracks.${t.id}.share_pct`, "pct")}</div>`;
  });
  return `<div class="pnl tree"><div class="tr root">~/${bindSpan(ctx, "year", "text")}</div>${lines.join("")}</div>`;
}

/**
 * benchmark: the person's count against every GitHub account, as a track
 * from the average to them, three cards and the bound's source. Every number
 * is bound, the pool and totals included.
 */
function benchmarkVisual(ctx) {
  const s = ctx.stats;
  const unit = s.shipping_unit === "prs" ? "PRs" : "commits";
  const done = s.shipping_unit === "prs" ? "merged" : "committed";
  const b = (p, f = "text") =>
    bindSpan(ctx, `benchmark.${p}`, f, { count: false });
  const track = `<div class="bt"><span class="b0"><em>avg ${b("mean_per_developer")} ${unit}</em></span><span class="b1"><em>you ${b("count", "int")} ${unit}</em></span><span class="b2"><em>★ Top &lt;${b("top_pct_bound")}%</em></span></div>`;
  const cards = [
    ["Global pool", `${b("developers_label")} devs`, ""],
    ["Global total", `${b("global_label")} ${done}`, ""],
    ["Your pace", `${b("multiple_of_mean", "x")} avg`, " on"],
  ]
    .map(
      ([k, v, on], i) =>
        `<div class="bc an rise${on}" style="--i:${i + 2}"><small>${k}</small><b>${v}</b></div>`,
    )
    .join("");
  const note = `<p class="bn">${b("source")} averages ${b("mean_per_developer")} ${unit} an account, so at most ${b("top_pct_bound")}% of accounts can reach ${b("count", "int")}.</p>`;
  return `<div class="pnl bench an rise">${track}<div class="bcs">${cards}</div>${note}</div>`;
}

const QUARTER_MONTHS = ["Jan–Mar", "Apr–Jun", "Jul–Sep", "Oct–Dec"];
/** An eras slide leads with the pace from this rise up; a flatter year leads with its peak quarter. */
const ERAS_RISING_PACE = 1.2;

/** eras: the year's four quarters in a 2×2 grid, each with its count and a bar, the peak lit. */
function erasVisual(ctx) {
  const counts = ctx.stats.calendar.quarters;
  const max = Math.max(1, ...counts);
  const peak = counts.indexOf(Math.max(...counts));
  const cells = counts
    .map((n, q) => {
      const pk = n > 0 && q === peak ? " pk" : "";
      return `<div class="er an rise${pk}" style="--i:${q + 1};--w:${Math.max(3, Math.round((n / max) * 100))}%"><span class="el">${QUARTER_LABELS[q]} <i>${QUARTER_MONTHS[q]}</i></span><b>${bindSpan(ctx, `calendar.quarters.${q}`, "int")}</b><span class="ebar"><i></i></span></div>`;
    })
    .join("");
  return `<div class="pnl eras">${cells}</div>`;
}

/** The persona slide's emblem when the agent draws none: a sun and a moon in the slide's accents. */
const PERSONA_EMBLEM = `<svg class="pe" viewBox="0 0 64 40" aria-hidden="true"><circle class="pe1" cx="24" cy="23" r="11"/><path class="pe2" d="M41 10a12 12 0 1 0 12 15a9 9 0 1 1 -12 -15z"/><circle class="pe3" cx="9" cy="8" r="2"/><circle class="pe4" cx="57" cy="9" r="2.4"/></svg>`;

/**
 * Proof pills when the persona slide names none: the strongest of the
 * person's non-null cadence and pattern numbers, bound, at most three.
 */
function autoPills(stats) {
  const v = (p) => resolveStat(stats, p);
  const num = (p) => (typeof v(p) === "number" ? v(p) : null);
  const list = [
    [
      num("patterns.dual_shift_days") >= 5,
      (num("patterns.dual_shift_pct") ?? 0) / 25,
      "dual-shift {{patterns.dual_shift_days}}d",
    ],
    [
      num("cadence.late_night_pct") >= 30,
      num("cadence.late_night_pct") / 30,
      "late nights {{cadence.late_night_pct|pct}}",
    ],
    [
      num("streak.days") >= 7,
      num("streak.days") / 30,
      "{{streak.days}}-day streak",
    ],
    [
      stats.shipping_unit === "prs" && num("agents.share_pct") >= 20,
      num("agents.share_pct") / 40,
      "with agents {{agents.share_pct|pct}}",
    ],
    [
      num("patterns.eras.first_to_last_pace") >= 1.5,
      num("patterns.eras.first_to_last_pace") / 2,
      "{{patterns.eras.first_to_last_pace|x}} pace",
    ],
    [num("ytd.pace") >= 1.5, num("ytd.pace") / 2, "{{ytd.pace|x}} YoY"],
    [
      num("cadence.weekend_pct") >= 35,
      num("cadence.weekend_pct") / 35,
      "weekends {{cadence.weekend_pct|pct}}",
    ],
    [
      num("benchmark.top_pct_bound") !== null &&
        num("benchmark.top_pct_bound") <= 5,
      5 / Math.max(0.01, num("benchmark.top_pct_bound") ?? 5),
      "Top <{{benchmark.top_pct_bound|text}}%",
    ],
    [
      num("totals.shipped_builds") > 0,
      0.5,
      "{{totals.shipped_builds}} shipped",
    ],
    [num("totals.active_days") > 0, 0.4, "{{totals.active_days}} active days"],
  ];
  return list
    .map(([ok, strength, text], order) => ({ ok, strength, text, order }))
    .filter((p) => p.ok)
    .sort((a, b) => b.strength - a.strength || a.order - b.order)
    .slice(0, 3)
    .map((p) => p.text);
}

/** persona: the emblem (drawn or the default) over 2–3 bound proof pills. */
function personaVisual(ctx, slide, i) {
  const emblem = slide.visual?.html
    ? validateVisualHtml(slide.visual.html)
    : PERSONA_EMBLEM;
  if (slide.pills !== undefined && !Array.isArray(slide.pills))
    throw new WrappedError(
      `Slide ${i + 1}: persona pills are a list of up to ${PERSONA_PILLS_MAX} short strings`,
    );
  if ((slide.pills ?? []).length > PERSONA_PILLS_MAX)
    throw new WrappedError(
      `Slide ${i + 1}: a persona slide shows at most ${PERSONA_PILLS_MAX} pills`,
    );
  const pills = (slide.pills ?? autoPills(ctx.stats))
    .map(
      (p, k) =>
        `<span class="persona-pill an pop" style="--i:${k + 3}" data-persona-field="pill">${personaCopy(ctx, p, "pill", { drawnMax: PERSONA_DRAWN_MAX })}</span>`,
    )
    .join("");
  return `<div class="persona-card an rise"><div class="persona-emblem an pop" style="--i:1">${emblem}</div>${pills ? `<div class="persona-pills">${pills}</div>` : ""}</div>`;
}

/**
 * The receipt's header pill: the badge the agent wrote, else a positive fact
 * that never ranks anyone down — a global bound only when it is a true
 * outlier (5% or under), else a strong pace, else what shipped.
 */
function personaBadge(ctx, persona) {
  if (persona.badge !== undefined)
    return personaCopy(ctx, persona.badge, "badge", {
      drawnMax: PERSONA_DRAWN_MAX,
    });
  const v = (p) => resolveStat(ctx.stats, p);
  const top = v("benchmark.top_pct_bound");
  const text =
    typeof top === "number" && top <= 5
      ? "Top <{{benchmark.top_pct_bound|text}}%"
      : v("ytd.pace") >= 1.5
        ? "{{ytd.pace|x}} YoY"
        : v("patterns.eras.first_to_last_pace") >= 1.8
          ? "{{patterns.eras.first_to_last_pace|x}} pace"
          : v("totals.shipped_builds") > 0
            ? "{{totals.shipped_builds}} shipped"
            : "{{year|text}}";
  return personaCopy(ctx, text, "badge");
}

/** With a persona banner the receipt keeps this many checks, so it fits a short screen. */
export const RECEIPT_PERSONA_ROWS = 6;

/**
 * The receipt's checks by id, each [label, stat, format, suffix, stat shown
 * before the value]: the rows its own choice draws from, and the ids a
 * receipt's `"rows": [...]` names in stories.json.
 */
function receiptRowCatalog(stats) {
  const n = (p) => resolveStat(stats, p);
  return {
    merged_prs: [
      countNoun(n("totals.merged_prs"), "merged PR", "merged PRs"),
      "totals.merged_prs",
      "int",
    ],
    commits: [
      countNoun(n("totals.commits"), "commit", "commits"),
      "totals.commits",
      "int",
    ],
    contributions: [
      countNoun(n("contributions.total"), "contribution", "contributions"),
      "contributions.total",
      "int",
    ],
    shipped: [
      countNoun(n("totals.shipped_builds"), "thing shipped", "things shipped"),
      "totals.shipped_builds",
      "int",
    ],
    releases: [
      countNoun(n("totals.releases"), "release", "releases"),
      "totals.releases",
      "int",
    ],
    streak: [
      "longest streak",
      "streak.days",
      "int",
      ` ${countNoun(n("streak.days"), "day", "days")}`,
    ],
    dual_shift: ["dual-shift days", "patterns.dual_shift_days", "int"],
    agents: ["with an agent", "agents.share_pct", "pct"],
    eras_pace: [
      "last vs first quarter",
      "patterns.eras.first_to_last_pace",
      "x",
    ],
    ytd_pace: ["vs last year", "ytd.pace", "x"],
    busiest_week: [
      "busiest week",
      "biggest_week.count",
      "int",
      ` ${unitShort(stats, n("biggest_week.count"))}`,
    ],
    peak_hour: ["peak hour", "hours.peak_hour", "hour"],
    shipping_day: ["shipping day", "weekday.top_name", "text"],
    languages: [
      "top language",
      "languages.top_share_pct",
      "pct",
      "",
      "languages.top_name",
    ],
    codebases: [
      countNoun(n("totals.codebases"), "codebase", "codebases"),
      "totals.codebases",
      "int",
    ],
  };
}

/** The ids a receipt's `"rows"` may name: receiptRowCatalog's keys, in its order. */
export const RECEIPT_ROW_IDS = [
  "merged_prs",
  "commits",
  "contributions",
  "shipped",
  "releases",
  "streak",
  "dual_shift",
  "agents",
  "eras_pace",
  "ytd_pace",
  "busiest_week",
  "peak_hour",
  "shipping_day",
  "languages",
  "codebases",
];

/** A row draws when its stat, and the stat shown before it, have a value. */
function rowHasValue(stats, row) {
  const has = (p) => {
    const v = resolveStat(stats, p);
    return v !== null && v !== undefined;
  };
  return has(row[1]) && (!row[4] || has(row[4]));
}

/**
 * The rows a receipt's `"rows": [...]` names, in its order, or null when it
 * names none. An unknown id, a repeat, a row whose stat this edition leaves
 * null, or more than RECEIPT_PERSONA_ROWS is refused with the ids that draw.
 */
function namedReceiptRows(ctx, rows, i) {
  if (rows === undefined) return null;
  const catalog = receiptRowCatalog(ctx.stats);
  const valid = RECEIPT_ROW_IDS.filter((id) =>
    rowHasValue(ctx.stats, catalog[id]),
  );
  const ids = `rows for this deck: ${valid.join(", ")}`;
  if (
    !Array.isArray(rows) ||
    !rows.length ||
    rows.length > RECEIPT_PERSONA_ROWS ||
    rows.some((id) => typeof id !== "string")
  )
    throw new WrappedError(
      `Slide ${i + 1}: the receipt's "rows" is a list of 1 to ${RECEIPT_PERSONA_ROWS} row ids; ${ids}`,
    );
  return rows.map((id, k) => {
    if (!Object.hasOwn(catalog, id))
      throw new WrappedError(
        `Slide ${i + 1}: "${id}" is not a receipt row; ${ids}`,
      );
    if (rows.indexOf(id) !== k)
      throw new WrappedError(
        `Slide ${i + 1}: the receipt row "${id}" is named twice; ${ids}`,
      );
    if (!rowHasValue(ctx.stats, catalog[id]))
      throw new WrappedError(
        `Slide ${i + 1}: the receipt row "${id}" has no value in this edition's deck-stats.json (${catalog[id][1]}); ${ids}`,
      );
    return catalog[id];
  });
}

/** The receipt's check rows, staggered from `--i` `first`. */
function receiptRowsHtml(ctx, rows, first) {
  return rows
    .map(([label, p, f, suffix = "", pre], k) => {
      const lead = pre ? `${bindSpan(ctx, pre, "text")} ` : "";
      return `<div class="cr an rise" style="--i:${k + first}"><span><b>✓</b> ${label}</span><span>${lead}${bindSpan(ctx, p, f)}${suffix}</span></div>`;
    })
    .join("");
}

/**
 * receipt: a CI run for the year, every stat a passing check, ending exit 0.
 * `rows` are the ids the slide names, else the receipt chooses its own.
 */
function ciVisual(ctx, name, rows = null) {
  const s = ctx.stats;
  const n = (p) => resolveStat(s, p);
  const prs = s.shipping_unit === "prs";
  const persona = ctx.persona;
  if (persona) return personaCiVisual(ctx, name, persona, rows);
  const catalog = receiptRowCatalog(s);
  const chosen =
    rows ??
    [
      prs ? "merged_prs" : "commits",
      "shipped",
      "releases",
      "streak",
      "busiest_week",
      "peak_hour",
      "shipping_day",
      "languages",
      "agents",
      "codebases",
    ]
      .map((id) => catalog[id])
      .filter(([, p, , , pre]) => {
        const v = n(p);
        if (pre && !n(pre)) return false;
        return (
          v !== null &&
          v !== undefined &&
          !(p === "totals.releases" && v === 0) &&
          !(p === "agents.share_pct" && v === 0)
        );
      });
  const body = receiptRowsHtml(ctx, chosen, 2);
  const who = escapeHtml(name ? `${name}’s` : "Your");
  const logo = ctx.logo
    ? `<div class="logo"><span class="lm">${ctx.logo.svg}</span><span>${escapeHtml(ctx.logo.label)}</span></div>`
    : "";
  return `<div class="cis"><div class="ci an rise"><div class="ci-h"><b class="ok">✓</b><span>${who} ${bindSpan(ctx, "year", "text")}: all checks passed</span></div>${body}<div class="ci-f">exit 0</div></div>${logo}</div>`;
}

/**
 * The receipt under a Builder Archetype banner: the persona's label and its
 * badge, then the rows the slide names, else the six strongest non-zero
 * checks, highest signal first.
 */
function personaCiVisual(ctx, name, persona, rows = null) {
  const s = ctx.stats;
  const n = (p) => resolveStat(s, p);
  const prs = s.shipping_unit === "prs";
  const has = (p, min = 1) => typeof n(p) === "number" && n(p) >= min;
  const catalog = receiptRowCatalog(s);
  const chosen =
    rows ??
    [
      [true, prs ? "merged_prs" : "commits"],
      [has("totals.shipped_builds"), "shipped"],
      [has("streak.days", 2), "streak"],
      [has("patterns.dual_shift_days", 2), "dual_shift"],
      [prs && has("agents.share_pct", 40), "agents"],
      [has("patterns.eras.first_to_last_pace", 1.2), "eras_pace"],
      [has("ytd.pace", 1.2), "ytd_pace"],
      [has("totals.releases"), "releases"],
      [has("biggest_week.count", 2), "busiest_week"],
      [Boolean(n("languages.top_name")), "languages"],
      [has("totals.codebases", 2), "codebases"],
      [true, "peak_hour"],
    ]
      .map(([ok, id]) => [ok, catalog[id]])
      .filter(([ok, [, p]]) => ok && n(p) !== null && n(p) !== undefined)
      .slice(0, RECEIPT_PERSONA_ROWS)
      .map(([, row]) => row);
  const body = receiptRowsHtml(ctx, chosen, 3);
  const who = escapeHtml(name ? `${name}’s` : "Your");
  const logo = ctx.logo
    ? `<div class="logo"><span class="lm">${ctx.logo.svg}</span><span>${escapeHtml(ctx.logo.label)}</span></div>`
    : "";
  const banner = `<div class="ci-persona"><div class="cp-t"><small>Builder Archetype</small><b data-persona-field="label">${personaCopy(ctx, persona.label, "label")}</b></div><span class="cp-b" data-persona-field="badge">${personaBadge(ctx, persona)}</span></div>`;
  return `<div class="cis"><div class="ci an rise">${banner}<div class="ci-h"><b class="ok">✓</b><span>${who} ${bindSpan(ctx, "year", "text")}: all checks passed</span></div>${body}<div class="ci-f">exit 0</div></div>${logo}</div>`;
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

// ---------------------------------------------------------------- slide kinds

/**
 * Each kind's surface: the theme's dark or light one, alternating through the
 * default deck. Colours, type and corners come from the resolved theme.
 */
const KIND_MODE = {
  opener: "dark",
  shipped: "light",
  build: "dark",
  more: "dark",
  "before-after": "light",
  ytd: "light",
  releases: "dark",
  streak: "dark",
  weekday: "light",
  week: "dark",
  languages: "light",
  hour: "dark",
  agents: "light",
  codebases: "dark",
  receipt: "light",
  benchmark: "dark",
  eras: "light",
  persona: "dark",
  contributions: "dark",
  focus: "light",
  deep: "dark",
  cares: "light",
  "dual-shift": "dark",
  "night-run": "dark",
  stack: "dark",
  models: "dark",
  custom: "dark",
};
/** Shortens text to at most `max` characters, at a word break, with an ellipsis. */
function clip(text, max) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export const SLIDE_KINDS = Object.keys(KIND_MODE);
/** Kinds whose lead and sentence may hold no typed number, only bindings. */
const BOUND_COPY_KINDS = new Set([
  "contributions",
  "dual-shift",
  "night-run",
  "stack",
  "focus",
  "deep",
  "cares",
  "models",
]);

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
    case "benchmark": {
      if (typeof stats.benchmark?.top_pct_bound !== "number")
        throw new WrappedError(
          `stories.json asks for a benchmark slide, but deck-stats.json has no benchmark.top_pct_bound for this edition (it needs ${CADENCE_MIN_UNITS} or more units in the year and a count the Octoverse average bounds); leave the slide out`,
        );
      const what = stats.shipping_unit === "prs" ? "merged PRs" : "commits";
      return {
        lead: "Of GitHub’s {{benchmark.developers_label|text}} developer accounts,",
        number: {
          stat: "benchmark.top_pct_bound",
          format: "text",
          prefix: "<",
          suffix: "%",
        },
        sentence: `could match your {{benchmark.count}} ${what} from {{benchmark.window_label|text}}.`,
      };
    }
    case "eras": {
      const pace = stats.patterns?.eras?.first_to_last_pace;
      if (typeof pace === "number" && pace >= ERAS_RISING_PACE)
        return {
          number: { stat: "patterns.eras.first_to_last_pace", format: "x" },
          sentence:
            "your pace per day by {{patterns.eras.last_label|text}}, against {{patterns.eras.first_label|text}}.",
        };
      return {
        number: { stat: "patterns.eras.peak_share_pct", format: "pct" },
        sentence: `of your year landed in {{patterns.eras.peak_label|text}}: {{patterns.eras.peak_count}} ${unitOf(count("patterns.eras.peak_count"))}.`,
      };
    }
    case "contributions": {
      if (!stats.contributions)
        throw new WrappedError(
          `stories.json asks for a contributions slide, but deck-stats.json has no contributions for this edition: ${
            stats.edition?.public_only
              ? "a public-only edition leaves the GitHub contribution total out while it counts private work"
              : "collect read no GitHub contribution calendar (collect with --gh, or with --stats-export and --contributions)"
          }; leave the slide out`,
        );
      const active = count("contributions.active_days");
      return {
        lead: "This year you made",
        number: { stat: "contributions.total" },
        sentence: `${countNoun(count("contributions.total"), "contribution", "contributions")} on GitHub, across {{contributions.active_days}} ${countNoun(active, "day", "days")}.${
          count("contributions.best_day.count") > 1
            ? " Your best day: {{contributions.best_day.count}} on {{contributions.best_day.label|text}}."
            : ""
        }`,
      };
    }
    case "focus": {
      const f = needFocus(stats, "focus", (x) => x.themes.length > 0);
      return {
        lead: "With agents writing the code, you chose the problems.",
        number: { stat: "focus.sessions" },
        sentence: `${countNoun(count("focus.sessions"), "session", "sessions")} you started with an agent this year. ${
          f.themes.length === 1
            ? "This one drew you in most."
            : "These drew you in most."
        }`,
      };
    }
    case "deep": {
      const d = needFocus(stats, "deep", (x) => Boolean(x.deep)).deep;
      const span =
        d.streak_current && d.streak_weeks >= 2
          ? ", in every one of the last {{focus.deep.streak_weeks}} weeks"
          : d.weeks_active >= 2
            ? ", across {{focus.deep.weeks_active}} weeks"
            : "";
      const thread =
        d.longest_session_messages >= 5
          ? d.longest_session_days > 1
            ? " Your longest thread ran {{focus.deep.longest_session_messages}} messages over {{focus.deep.longest_session_days}} days."
            : " Your longest thread ran {{focus.deep.longest_session_messages}} messages in a single day."
          : "";
      return {
        lead: "Where you went deepest: {{focus.deep.label|text}}.",
        number: { stat: "focus.deep.messages" },
        sentence: `${countNoun(d.messages, "message", "messages")} to your agents about it${span}.${thread}`,
      };
    }
    case "cares": {
      const c = needFocus(stats, "cares", (x) => x.cares.length > 0).cares;
      return {
        lead: "And what you cared about came out in what you asked.",
        number: { stat: `focus.cares.${c[0].id}.messages` },
        sentence: `${countNoun(c[0].messages, "time", "times")} “{{focus.cares.${c[0].id}.label|text}}” came up in what you asked.${
          c.length > 1 ? " And what else you kept asking:" : ""
        }`,
      };
    }
    case "models": {
      const m = needModels(stats);
      // A relabel (checked in slideHtml) is the provider's name as written.
      const relabel = slide.labels ?? {};
      const name = (id, statPath) =>
        typeof relabel[id] === "string"
          ? relabel[id].trim()
          : `{{${statPath}|text}}`;
      const families = m.providers.filter((p) => p.id !== "other").length;
      const run = m.leads
        .map((l, k) => ({ ...l, k }))
        .filter(
          (l) =>
            l.id !== m.top.id &&
            l.id !== "other" &&
            l.months >= MODELS_LEAD_MIN_MONTHS,
        )
        .sort((a, b) => b.months - a.months || a.k - b.k)[0];
      let carried = "";
      if (run) {
        const season = leadSeason(run);
        const span = `{{models.leads.${run.k}.from_name|text}} through {{models.leads.${run.k}.to_name|text}}`;
        carried = ` ${name(run.id, `models.providers.${run.id}.label`)} carried ${season ? `your ${season}, ${span}` : span}.`;
      }
      return {
        lead:
          families > 1
            ? "Your crew ran on more than one model."
            : "Your crew ran on one model family.",
        number: { stat: "models.top.pct", format: "pct" },
        sentence: `of the {{models.sessions}} agent ${countNoun(m.sessions, "session", "sessions")} you started ran on ${name(m.top.id, "models.top.label")}.${carried}`,
      };
    }
    case "dual-shift": {
      const n = stats.patterns?.dual_shift_days;
      if (!(typeof n === "number" && n > 0))
        throw new WrappedError(
          `stories.json asks for a dual-shift slide, but deck-stats.json has ${
            typeof n === "number"
              ? "no day with both daytime work and a return after 9 pm (patterns.dual_shift_days is 0)"
              : "no patterns.dual_shift_days (re-run sanitize to write it)"
          }; leave the slide out`,
        );
      return {
        lead: "Your team saw you by day. After dark, you came back.",
        number: { stat: "patterns.dual_shift_days" },
        sentence: `${countNoun(n, "day", "days")} with a day shift and a night shift.${
          typeof stats.patterns.dual_shift_pct === "number" &&
          stats.patterns.dual_shift_pct > 0
            ? " That’s {{patterns.dual_shift_pct|pct}} of the days you shipped."
            : ""
        }`,
      };
    }
    case "night-run": {
      const run = stats.patterns?.night_run;
      if (!run)
        throw new WrappedError(
          `stories.json asks for a night-run slide, but deck-stats.json has no patterns.night_run: ${
            stats.patterns
              ? `no run of ${NIGHT_RUN_MIN_DAYS} or more late nights (with up to ${NIGHT_RUN_MAX_QUIET} quiet ones inside) in a year of ${CADENCE_MIN_UNITS} or more units`
              : "this deck-stats.json has no patterns block (re-run sanitize)"
          }; leave the slide out`,
        );
      if (!Array.isArray(run.map) || run.map.length !== run.days)
        throw new WrappedError(
          "stories.json asks for a night-run slide, but deck-stats.json's patterns.night_run has no map of its nights (it was written before the map existed): re-run sanitize to write it",
        );
      return {
        lead: "From {{patterns.night_run.start_label|text}}, the night shift became a habit.",
        number: { stat: "patterns.night_run.nights" },
        sentence:
          "of {{patterns.night_run.days}} nights, through {{patterns.night_run.end_label|text}}.",
      };
    }
    case "stack": {
      const st = stats.stack;
      if (!st || !st.top)
        throw new WrappedError(
          `stories.json asks for a stack slide, but deck-stats.json ${
            st
              ? `has no layer in stack: none of the ${st.coverage.prs_with_paths} merged pull requests with paths touched a file the layer rules know (collect again with --layer '<glob>=<layer>')`
              : `has no stack for this edition: fewer than ${STACK_MIN_PRS} merged pull requests, or fewer than ${STACK_MIN_COVERAGE_PCT}% of them, had file paths (sanitize's warning says how many)`
          }; leave the slide out`,
        );
      return {
        lead: `So what kind of builder are you? ${STACK_KIND_LEADS[st.kind] ?? ""}`.trim(),
        number: { stat: "stack.top.share_pct", format: "pct" },
        sentence:
          st.second && st.second.share_pct >= STACK_SECOND_MIN_PCT
            ? `of your pull requests touched ${STACK_NOUNS[st.top.id]}, and {{stack.second.share_pct|pct}} ${STACK_NOUNS[st.second.id]}.`
            : `of your pull requests touched ${STACK_NOUNS[st.top.id]}.`,
      };
    }
    case "persona":
      return { lead: "Based on your shipping rhythm, you are" };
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

/**
 * The one-line monospace caption above a slide: a command or a code comment.
 * Copy in {{…}} is bound like any other slide text.
 */
function defaultCaption(kind, stats, build) {
  const prs = stats.shipping_unit === "prs";
  switch (kind) {
    case "opener":
      return "$ wrapped --year {{year|text}}";
    case "shipped":
      return prs ? "$ git log --merges --oneline" : "$ git log --oneline";
    case "build":
      return build
        ? `// shipped · {{builds.${build.id}.span_label|text}}`
        : "// shipped";
    case "more":
      return "// and also";
    case "before-after":
      return "$ git diff before after";
    case "ytd":
      return "// same date, every year";
    case "releases":
      return "$ git tag --list";
    case "streak":
      return "// longest streak";
    case "weekday":
      return "$ wrapped --by weekday";
    case "week":
      return stats.biggest_week.start_label
        ? "// busiest week · {{biggest_week.start_label|text}}"
        : "// busiest week";
    case "languages":
      return "// languages";
    case "hour":
      return "// peak hour";
    case "agents":
      return "// co-written";
    case "codebases":
      return "$ tree ~/{{year|text}} -L 1";
    case "receipt":
      return "$ wrapped build --year {{year|text}}";
    case "benchmark":
      return "$ wrapped --benchmark octoverse";
    case "eras":
      return "// four eras";
    case "persona":
      return "$ whoami --builder-type";
    case "contributions":
      return "// contributions in {{year|text}}";
    case "focus":
      return "// what you pointed your agents at";
    case "deep":
      return "// where you went deep";
    case "cares":
      return "// what you kept asking";
    case "dual-shift":
      return "// day + night shift";
    case "night-run":
      return "// the night shift";
    case "stack":
      return "// git diff --stat {{year|text}}";
    case "models":
      return "// model mix {{year|text}}";
    default:
      return "";
  }
}

/** A slide about one build wears its track's theme when stories.json gives one. */
function themeFor(ctx, build) {
  if (build) {
    const t = ctx.stats.tracks.find(
      (x) => x.kind !== "belt" && x.label === build.track,
    );
    if (t && ctx.themes.tracks[t.id]) return ctx.themes.tracks[t.id];
  }
  return ctx.themes.default;
}

function rgba(hex, alpha) {
  const h = normalizeHex(hex).slice(1);
  const [r, g, b] = [0, 2, 4].map((k) => parseInt(h.slice(k, k + 2), 16));
  return `rgba(${r},${g},${b},${alpha})`;
}

/** The slide's colours, type and corners as CSS custom properties. */
function slideStyle(ctx, slide, kind, build) {
  const theme = themeFor(ctx, build);
  let mode = KIND_MODE[kind];
  let t = theme;
  if (slide.bg) {
    mode = luminance(slide.bg) < 0.18 ? "dark" : "light";
    t = { ...theme, [mode === "dark" ? "surface" : "paper"]: slide.bg };
  }
  const p = slidePalette(t, mode);
  let accents = p.accents;
  let text = p.text;
  let caption = p.caption;
  if (slide.ink) {
    accents = [slide.ink, slide.ink, slide.ink];
    text = slide.ink;
    caption = slide.ink;
  }
  if (slide.text_ink) text = slide.text_ink;
  const [a1, a2, a3] = accents;
  const solid = accentFill(a1);
  return {
    mode,
    type: t.type,
    style: `--bg:${p.bg};--ink:${text};--mut:${p.muted};--cap:${caption};--a1:${a1};--a2:${a2};--a3:${a3};--a-to:${gradientEnd(accents)};--on-a:${solid.on};--fill:${solid.fill};--pnl:${p.panel};--line:${p.line};--g1:${rgba(p.rawAccents[0], p.glowAlpha)};--g2:${rgba(p.rawAccents[1], p.glowAlpha)};--nw:${t.numberWeight};--rad:${t.radius}`,
  };
}

/** Where the deck draws the opener's name, year and "code wrapped." over the art. */
export const OPENER_TITLE_SPOTS = Object.freeze(["top", "center", "bottom"]);

/** The colours of the person's top two languages, for art that means them. */
function languageVars(stats) {
  const color = (name) =>
    name ? (LANGUAGE_COLORS[name] ?? LANGUAGE_COLORS.Other) : null;
  const l1 = color(stats.languages?.top_name) ?? "var(--a1)";
  const l2 = color(stats.languages?.second_name) ?? l1;
  return `;--k-l1:${l1};--k-l2:${l2}`;
}

/**
 * The opener a deck gets when stories.json draws none: the year in pixels.
 * calendar.daily as a contribution graph, one row per week from January at
 * the top, lighting up week by week; the longest streak glows. Any year draws,
 * an empty one included.
 */
function pixelsArt(ctx, spot) {
  const s = ctx.stats;
  const daily = Array.isArray(s.calendar?.daily) ? s.calendar.daily : [];
  const Y = s.year;
  const days = daily.length || daysInYear(Y);
  const doyOf = (d) =>
    d ? dayOfYear(Y, Number(d.slice(5, 7)), Number(d.slice(8, 10))) : -1;
  const lit = (s.streak?.days ?? 0) > 1;
  const from = lit ? doyOf(s.streak.start) : -1;
  const to = lit ? doyOf(s.streak.end) : -2;
  const max = Math.max(1, ...daily.map((v) => Number(v) || 0));
  // The year is two half-years, one above the other, drawn beside the title
  // card, never under it.
  const HALF = HALF_WEEKS;
  const PITCH = 10;
  const GAP = 16;
  const cols = yearGrid(Y, days, { wrap: HALF, pitch: PITCH, gap: GAP }).map(
    (col) =>
      col.map(({ doy, x, y }) => {
        const v = Number(daily[doy]) || 0;
        const level =
          doy >= from && doy <= to
            ? "ps"
            : `p${v ? 1 + Math.min(2, Math.floor((v / max) * 2.999)) : 0}`;
        return `<rect x="${x}" y="${y}" class="${level}"/>`;
      }),
  );
  const groups = cols
    .map((r, w) => `<g class="k-lit" style="--i:${w}">${r.join("")}</g>`)
    .join("");
  const region = spot === "top" ? "k-lower" : "k-upper";
  const height = 2 * 7 * PITCH + GAP - (PITCH - 8.4);
  return `<div class="${region} o-pixels"><svg viewBox="0 0 ${HALF * PITCH - (PITCH - 8.4)} ${height}" preserveAspectRatio="xMidYMid meet">${groups}</svg></div>`;
}

/**
 * A year as a contribution graph's cells: one column of seven days (Monday
 * at the top) per week, in week order, each cell { doy, x, y } at `pitch`.
 * After `wrap` weeks the columns start again `gap` below, so the opener and
 * the contributions slide can draw the year as two half-years.
 */
function yearGrid(year, days, { wrap = Infinity, pitch = 10, gap = 0 } = {}) {
  const offset = (new Date(Date.UTC(year, 0, 1)).getUTCDay() + 6) % 7;
  const cols = [];
  for (let doy = 0; doy < days; doy += 1) {
    const w = Math.floor((doy + offset) / 7);
    const x = (w % wrap) * pitch;
    const y =
      Math.floor(w / wrap) * (7 * pitch + gap) + ((doy + offset) % 7) * pitch;
    (cols[w] ??= []).push({ doy, x, y });
  }
  return cols;
}

/** The shortest and longest a slide may hold, in ms, its duration_ms included. */
export const MIN_HOLD_MS = 2500;
export const MAX_HOLD_MS = 20000;
/** The slide kinds with the most to read: each holds DEFAULT_HOLDS.big. */
const BIG_HOLD_KINDS = new Set(["build", "receipt", "more", "persona"]);
/**
 * How long a slide of each kind holds by default, in ms: long enough to read
 * at any built-in tempo once the deck snaps it to whole bars (an ordinary
 * slide stays at 8 s or more, a big one at 10 s or more from 80 to 120 bpm).
 */
export const DEFAULT_HOLDS = Object.freeze({
  opener: 6000,
  big: 11500,
  ordinary: FALLBACK_HOLD_MS,
});

/**
 * A slide's hold when its story gives no duration_ms: the opener's, a
 * build, receipt, more or persona slide's, or every other kind's.
 */
export function defaultHoldMs(kind) {
  if (kind === "opener") return DEFAULT_HOLDS.opener;
  if (BIG_HOLD_KINDS.has(kind)) return DEFAULT_HOLDS.big;
  return DEFAULT_HOLDS.ordinary;
}

function slideHtml(ctx, slide, i, total) {
  const kind = slide.kind ?? "custom";
  if (!KIND_MODE[kind])
    throw new WrappedError(
      `Unknown slide kind "${kind}" (slide ${i + 1}); kinds: ${SLIDE_KINDS.join(", ")}`,
    );
  if (slide.title !== undefined) {
    if (kind !== "opener")
      throw new WrappedError(
        `Slide ${i + 1}: "title" places the opener's title; a ${kind} slide has none`,
      );
    if (!OPENER_TITLE_SPOTS.includes(slide.title))
      throw new WrappedError(
        `Slide ${i + 1}: the opener's title is ${OPENER_TITLE_SPOTS.map((t) => `"${t}"`).join(", ")}, got "${slide.title}"`,
      );
  }
  if (
    kind === "opener" &&
    slide.visual !== undefined &&
    (typeof slide.visual?.html !== "string" ||
      (slide.visual.type && slide.visual.type !== "html"))
  )
    throw new WrappedError(
      `Slide ${i + 1}: the opener's visual is { "html": "<svg …>…</svg>" }, drawn with the kit`,
    );
  for (const key of ["bg", "ink", "text_ink"])
    if (slide[key] !== undefined && !COLOR_RE.test(slide[key]))
      throw new WrappedError(
        `Slide ${i + 1}: colors must be 6-digit hex like #1a2b3c, got "${slide[key]}"`,
      );
  if (slide.pills !== undefined && kind !== "persona")
    throw new WrappedError(
      `Slide ${i + 1}: "pills" are the persona slide's; a ${kind} slide has none`,
    );
  if (slide.labels !== undefined && kind !== "models")
    throw new WrappedError(
      `Slide ${i + 1}: "labels" relabel the models slide's providers; a ${kind} slide has none`,
    );
  if (slide.rows !== undefined && kind !== "receipt")
    throw new WrappedError(
      `Slide ${i + 1}: "rows" are the receipt's; a ${kind} slide has none`,
    );
  if (slide.trailer !== undefined && typeof slide.trailer !== "boolean")
    throw new WrappedError(
      `Slide ${i + 1}: "trailer" is true (the ${formatCap(SHORT_CAP_MS)} cut shows this slide) or false`,
    );
  const relabels = kind === "models" ? modelRelabels(ctx, slide, i) : null;
  if (kind === "persona" && !ctx.persona)
    throw new WrappedError(
      `Slide ${i + 1}: a persona slide shows stories.json persona: add { "label": "...", "line": "..." }`,
    );
  const defaults = kindDefaults(kind, ctx.stats, slide, ctx.buildCount);
  const build =
    kind === "build" ? resolveStat(ctx.stats, `builds.${slide.build}`) : null;
  const look = slideStyle(ctx, slide, kind, build);
  const lead = slide.lead ?? defaults.lead;
  const sentence = slide.sentence ?? defaults.sentence;
  const number =
    slide.number === null ? null : (slide.number ?? defaults.number);
  // Every number on these slides is bound: a total someone typed could pass
  // for GitHub's, a share for the stack split's, a count of the person's
  // own messages, or of their nights.
  if (BOUND_COPY_KINDS.has(kind))
    for (const [field, text] of [
      ["lead", lead],
      ["sentence", sentence],
    ]) {
      const loose = String(text ?? "")
        .replace(BINDING_RE, " ")
        .match(LOOSE_NUMBER_RE);
      if (loose)
        throw new WrappedError(
          `Slide ${i + 1}: the ${kind} slide's ${field} has a number that is not bound to deck-stats.json: "${loose[0]}"; write it as {{path|format}}`,
        );
    }
  const dur = Math.max(
    MIN_HOLD_MS,
    Math.min(MAX_HOLD_MS, Number(slide.duration_ms ?? defaultHoldMs(kind))),
  );
  const capSource =
    slide.caption === null
      ? ""
      : slide.caption !== undefined
        ? String(slide.caption).slice(0, 80)
        : defaultCaption(kind, ctx.stats, build);
  const cap = capSource
    ? `<p class="cap a" style="--d:0">${richText(ctx, capSource)}</p>`
    : "";
  let vis = "";
  let after = "";
  let before = "";
  let cls = "";
  switch (kind) {
    case "shipped":
      vis = shippedVisual(ctx);
      break;
    case "build":
      vis = buildVisual(ctx, slide, ctx.buildCount, build, i);
      ctx.buildCount += 1;
      break;
    case "more":
      ({ vis, after } = moreVisual(ctx, slide));
      break;
    case "before-after":
      vis = beforeAfterVisual(ctx, slide);
      break;
    case "ytd":
      vis = ytdVisual(ctx);
      break;
    case "releases":
      vis = releasesVisual(ctx);
      break;
    case "streak":
      vis = streakVisual(ctx);
      break;
    case "weekday":
      vis = weekdayVisual(ctx);
      break;
    case "week":
      vis = weekVisual(ctx);
      break;
    case "languages":
      vis = languagesVisual(ctx);
      break;
    case "hour":
      vis = hourVisual(ctx);
      break;
    case "agents":
      vis = agentsVisual(ctx);
      break;
    case "codebases":
      vis = codebasesVisual(ctx);
      break;
    case "receipt":
      vis = ciVisual(ctx, ctx.name, namedReceiptRows(ctx, slide.rows, i));
      break;
    case "benchmark":
      vis = benchmarkVisual(ctx);
      break;
    case "eras":
      vis = erasVisual(ctx);
      break;
    case "contributions":
      vis = contributionsVisual(ctx);
      break;
    case "focus":
      vis = focusVisual(ctx);
      break;
    case "deep":
      vis = deepVisual(ctx);
      break;
    case "cares":
      vis = caresVisual(ctx);
      break;
    case "dual-shift":
      vis = dualShiftVisual(ctx);
      break;
    case "night-run":
      vis = nightRunVisual(ctx);
      break;
    case "stack":
      vis = stackVisual(ctx);
      break;
    case "models":
      vis = modelsVisual(ctx, relabels);
      break;
    case "persona":
      vis = personaVisual(ctx, slide, i);
      break;
    case "custom":
      if (slide.visual?.html)
        vis = `<div class="custom">${bindVisualText(ctx, validateVisualHtml(slide.visual.html), i)}</div>`;
      break;
    default:
      break;
  }
  if (
    slide.visual?.html &&
    kind !== "build" &&
    kind !== "custom" &&
    kind !== "opener" &&
    kind !== "persona"
  )
    vis = `<div class="custom">${validateVisualHtml(slide.visual.html)}</div>`;
  let body;
  if (kind === "opener") {
    const who = escapeHtml(ctx.name ? `${ctx.name}’s` : "Your");
    const art = slide.visual
      ? validateVisualHtml(slide.visual.html, {
          opener: true,
          bind: (statPath, format, tag) => {
            if (!STAT_FORMATS.includes(format))
              throw new WrappedError(
                `Opener art: unknown number format "${format}" for ${statPath}`,
              );
            return bindSpan(ctx, statPath, format, { tag });
          },
        })
      : null;
    const spot = slide.title ?? "bottom";
    const capLine = cap.replace(' class="cap a" style="--d:0"', ' class="cap"');
    before = `<div class="o-art" data-art="opener" aria-hidden="true">${art ?? pixelsArt(ctx, spot)}</div>`;
    cls += ` t-${spot}`;
    look.style += languageVars(ctx.stats);
    body = `<div class="o-card o-${spot} a" style="--d:1">${capLine}<div class="o-name">${who}</div><div class="o-year">${bindSpan(ctx, "year", "text")}</div><div class="o-w">code wrapped.</div></div>`;
  } else {
    const parts = [];
    if (lead)
      parts.push(`<p class="eb a" style="--d:1">${richText(ctx, lead)}</p>`);
    if (kind === "persona") {
      // The archetype wraps over lines, never clipped like a number.
      parts.push(
        `<p class="persona-title a" style="--d:2" data-persona-field="label">${personaCopy(ctx, ctx.persona.label, "label")}</p>`,
      );
      if (slide.sentence === undefined)
        parts.push(
          `<p class="eb a" style="--d:3" data-persona-field="line">${personaCopy(ctx, ctx.persona.line, "line")}</p>`,
        );
    } else parts.push(numberHtml(ctx, number));
    if (sentence)
      parts.push(
        `<p class="eb a" style="--d:3">${richText(ctx, sentence)}</p>`,
      );
    const txt = `<div class="txt">${parts.join("")}</div>`;
    const visBlock = vis ? `<div class="vis a" style="--d:4">${vis}</div>` : "";
    body = `${cap}${txt}${visBlock}${after}`;
    if (!vis && !after) cls += " solo";
  }
  if (i === ctx.creditAt) body += CREDIT_HTML;
  return `<section class="slide k-${kind} m-${look.mode} ty-${look.type}${cls}" data-kind="${kind}"${slide.trailer ? ' data-trailer="true"' : ""} data-dur="${dur}" style="${look.style}" aria-roledescription="slide" aria-label="${i + 1} of ${total}">${before}<div class="body">${body}</div></section>`;
}

// -------------------------------------------------------------------- render

/**
 * One static line in the slide's own colours, inside its body, so it sits
 * above the video's bottom band. Not a link: it holds no number, name or
 * request, and the audit scans it like every other word.
 */
const CREDIT_HTML = `<p class="credit a" style="--d:5"><b>Make yours</b> <span>${CREDIT_ADDRESS}</span></p>`;

/** The slide that carries the credit: the last receipt, or the last slide. */
export function creditSlideIndex(slides) {
  for (let i = slides.length - 1; i >= 0; i -= 1)
    if (slides[i]?.kind === "receipt") return i;
  return slides.length - 1;
}

/**
 * A full default story for a deck-stats.json: every slide its data supports,
 * in the five-act self-discovery order. Act I opens on scale (the opener, the
 * year against earlier ones, and a global standing only when it is a true
 * outlier); Act II is what shipped; Act III the behavioural mirror (the eras,
 * then the rhythms); Act V the receipt. Act IV, the persona, needs copy the
 * agent writes, so a default deck has none.
 */
export function defaultStories(stats) {
  // Act I: the hook.
  const slides = [{ kind: "opener" }];
  if (Object.keys(stats.ytd.by_year).length > 1) slides.push({ kind: "ytd" });
  // A global standing only when it is a true outlier: nobody gets a middling rank by default.
  const top = stats.benchmark?.top_pct_bound;
  if (typeof top === "number" && top <= BENCHMARK_DEFAULT_MAX_PCT)
    slides.push({ kind: "benchmark" });
  // Act II: what got built.
  if (stats.totals.shipped_builds > 0) slides.push({ kind: "shipped" });
  const builds = stats.builds.slice(0, 3);
  for (const b of builds) slides.push({ kind: "build", build: b.id });
  if (stats.totals.shipped_builds > builds.length) {
    slides.push({
      kind: "more",
      chips: stats.builds.slice(3, 8).map(buildName).filter(Boolean),
    });
  }
  if (stats.totals.releases > 0) slides.push({ kind: "releases" });
  // Act III: the behavioural mirror, the year's chapters first.
  const activeQuarters = (stats.calendar?.quarters ?? []).filter(
    (n) => n > 0,
  ).length;
  if (stats.patterns?.eras && activeQuarters >= 2)
    slides.push({ kind: "eras" });
  if (stats.streak.days > 1) slides.push({ kind: "streak" });
  if (stats.biggest_week.count > 1) slides.push({ kind: "week" });
  if (stats.shipping_unit === "prs") slides.push({ kind: "weekday" });
  slides.push({ kind: "hour" });
  if (stats.agents.merged_prs_with_agent > 0) slides.push({ kind: "agents" });
  if (stats.languages.top_name) slides.push({ kind: "languages" });
  if (stats.tracks.length > 1) slides.push({ kind: "codebases" });
  // Act V: the trophy.
  slides.push({ kind: "receipt" });
  return { slides };
}

// ---------------------------------------------------------------- persona

const PERSONA_FIELDS = ["label", "line", "badge"];
const PERSONA_REQUIRED = ["label", "line"];
const PERSONA_MAX = { label: 48, line: 200, badge: 120, pill: 120 };
/** A badge or pill as drawn (numbers filled in) fits in this many characters. */
const PERSONA_DRAWN_MAX = 28;
const PERSONA_PILLS_MAX = 3;
const BINDING_RE = /\{\{\s*([\w.-]+)\s*(?:\|\s*(\w+)\s*)?\}\}/g;

/** Checks stories.json `persona`'s shape, naming the field; null when there is none. */
function checkPersona(persona) {
  if (persona === undefined || persona === null) return null;
  if (typeof persona !== "object" || Array.isArray(persona))
    throw new WrappedError(
      'stories.json persona must be { "label": "...", "line": "..." }',
    );
  for (const key of Object.keys(persona))
    if (!PERSONA_FIELDS.includes(key))
      throw new WrappedError(
        `stories.json persona.${key} is not a persona field; use label, line and badge`,
      );
  for (const field of PERSONA_REQUIRED)
    if (typeof persona[field] !== "string" || !persona[field].trim())
      throw new WrappedError(
        `stories.json persona.${field} must be a sentence of copy`,
      );
  return persona;
}

/**
 * One piece of persona copy (label, line, badge or a pill) as markup: its
 * numbers bound like any copy. Refuses a typed number, a hidden term (when
 * the edition's redaction manifest is at hand) or copy too long to draw,
 * naming the field.
 */
function personaCopy(ctx, text, field, { drawnMax = null } = {}) {
  if (typeof text !== "string" || !text.trim())
    throw new WrappedError(
      `stories.json persona.${field} must be a sentence of copy`,
    );
  if (text.length > PERSONA_MAX[field])
    throw new WrappedError(
      `stories.json persona.${field} is longer than ${PERSONA_MAX[field]} characters`,
    );
  const loose = text.replace(BINDING_RE, " ").match(LOOSE_NUMBER_RE);
  if (loose)
    throw new WrappedError(
      `stories.json persona.${field} has a number that is not bound to deck-stats.json: "${loose[0]}"; write it as {{path|format}}`,
    );
  const html = text.replace(BINDING_RE, "\u0000$&\u0000");
  let out = "";
  for (const [i, piece] of html.split("\u0000").entries()) {
    if (i % 2 === 0) out += escapeHtml(piece);
    else {
      const [, statPath, format = "int"] =
        /\{\{\s*([\w.-]+)\s*(?:\|\s*(\w+)\s*)?\}\}/.exec(piece);
      out += bindSpan(ctx, statPath, format, { count: false });
    }
  }
  const shown = decodeEntities(out.replace(/<[^>]*>/g, ""));
  if (drawnMax !== null && [...shown].length > drawnMax)
    throw new WrappedError(
      `stories.json persona.${field} draws as "${shown}", longer than ${drawnMax} characters`,
    );
  if (ctx.scan) {
    const leak = ctx.scan(shown, { where: `persona.${field}` })[0];
    if (leak)
      throw new WrappedError(
        `stories.json persona.${field} shows "${leak.match}", which this edition hides`,
      );
  }
  return out;
}

/**
 * stories.json `persona` as deck markup: the label, the line and any badge
 * the agent wrote, in a hidden block the audit reads like every slide. No
 * persona, no block: older stories render as before.
 */
function personaHtml(ctx, persona) {
  if (!persona) return "";
  const parts = PERSONA_FIELDS.filter((f) => persona[f] !== undefined).map(
    (field) =>
      `<p data-persona-field="${field}">${personaCopy(
        ctx,
        persona[field],
        field,
        {
          drawnMax: field === "badge" ? PERSONA_DRAWN_MAX : null,
        },
      )}</p>`,
  );
  return `<div class="persona" data-persona hidden>${parts.join("")}</div>`;
}

/**
 * The persona block's fields as drawn: their text and any number in them
 * that is not inside a bound span.
 */
function personaFields(html) {
  const fields = [];
  let field = null;
  let depth = 0;
  let bound = 0;
  for (const m of String(html).matchAll(new RegExp(TOKEN_RE.source, "g"))) {
    if (m[6] !== undefined) {
      const tag = m[6].toLowerCase();
      const opens = !m[5] && !m[0].endsWith("/>") && !VOID_TAGS.has(tag);
      if (m[5]) {
        if (!field) continue;
        if (bound) bound -= 1;
        depth -= 1;
        if (depth === 0) field = null;
      } else if (field) {
        if (!opens) continue;
        depth += 1;
        if (bound) bound += 1;
        else if (/\sdata-stat\s*=/.test(m[7])) bound = 1;
      } else if (opens) {
        const name = /\sdata-persona-field\s*=\s*"([^"]*)"/.exec(m[7])?.[1];
        if (name !== undefined) {
          field = { name, text: "", loose: [] };
          fields.push(field);
          depth = 1;
        }
      }
    } else if (m[8] !== undefined && field) {
      const text = decodeEntities(m[8]);
      field.text += text;
      if (!bound) field.loose.push(...(text.match(LOOSE_NUMBER_RE) ?? []));
    }
  }
  return fields;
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
const STREAM_PATH = path.join(SKILL_DIR, "scripts", "music", "stream.mjs");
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

/**
 * The engine's own text and the deck's stream, ready to sit inside the deck's
 * script: `export ` stripped.
 */
function engineForDeck() {
  const text = [ENGINE_PATH, STREAM_PATH]
    .map((file) =>
      fs
        .readFileSync(file, "utf8")
        .replace(/\r\n?/g, "\n")
        .replace(/^export /gm, ""),
    )
    .join("\n");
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
  return `(() => {\nconst load = () => {\n${engineForDeck()}\nreturn Object.freeze({ createTrackRenderer, scoreTimeline, loopRegion, renderAccent, createStream, STREAM_DRIFT_S });\n};\nreturn Object.freeze({ load, score: /*SCORE*/${scoreJson}/*ENDSCORE*/ });\n})()`;
}

const deckScores = new Map();

/**
 * Whether `take` is a usable { seed, mood } or { seed, style }: a whole seed
 * in range, and a known mood or a valid style.
 */
function isTake(take) {
  return (
    take !== null &&
    typeof take === "object" &&
    Number.isInteger(take.seed) &&
    take.seed >= 0 &&
    take.seed <= 4294967295 &&
    (take.style !== undefined
      ? take.mood === undefined && validateStyle(take.style).ok
      : MOODS.includes(take.mood))
  );
}

/**
 * The take a score plays: { seed, mood } or { seed, style }. A score with both
 * keeps both, so isTake refuses it.
 */
function takeOf(score) {
  if (score?.style === undefined)
    return { seed: score?.seed, mood: score?.mood };
  const take = { seed: score.seed, style: score.style };
  if (score.mood !== undefined) take.mood = score.mood;
  return take;
}

/** The sound of a take, as composeScore takes it: { mood } or { style }. */
function soundOf(take) {
  return take.style !== undefined ? { style: take.style } : { mood: take.mood };
}

/** A take in a few words for a message: its mood, or "its own style". */
function soundName(score) {
  return score.style !== undefined ? "its own style" : `mood ${score.mood}`;
}

/**
 * A fresh take for a new Wrapped: a random seed and, unless one is given, a
 * random mood. It is drawn here, never from the deck's content, so two
 * Wrappeds with the same slides still get their own music; the engine itself
 * stays free of randomness. `randomInt(min, max)` (max exclusive) defaults to
 * node:crypto's.
 */
export function drawTake({ mood, randomInt = crypto.randomInt } = {}) {
  return {
    seed: randomInt(0, 4294967296),
    mood: mood ?? MOODS[randomInt(0, MOODS.length)],
  };
}

/**
 * The take recorded in a rendered deck's music block, { seed, mood } or
 * { seed, style } for a style of the person's own, or null when the deck has
 * no music or its score is unreadable.
 */
export function deckTake(html) {
  const block = MUSIC_BLOCK_RE.exec(String(html ?? ""));
  const json = block ? SCORE_BLOCK_RE.exec(block[1])?.[1] : null;
  if (!json) return null;
  try {
    const take = takeOf(JSON.parse(json));
    return isTake(take) ? take : null;
  } catch {
    return null;
  }
}

/**
 * The calibrated score for a deck's slides (from readSlides) in its take
 * ({ seed, mood } or { seed, style }), every slide held for its own data-dur snapped to whole
 * bars, or null when the slides cannot be scored (too many, or too long in
 * all). The same score the deck plays.
 */
export function deckMusicScore(slides, take) {
  if (!isTake(take)) return null;
  const structure = structureFromSlides(slides);
  const key = JSON.stringify([structure, take.seed, take.mood, take.style]);
  if (!deckScores.has(key)) {
    let score = null;
    try {
      score = musicForStructure(structure, {
        seed: take.seed,
        ...soundOf(take),
        ...CUT_LIMITS.deck,
      }).score;
    } catch {
      score = null;
    }
    deckScores.set(key, score);
  }
  return deckScores.get(key);
}

/**
 * Each slide's hold snapped to whole bars of the tempo its deck score plays
 * at in this take, in whole ms, or null when the slides cannot be scored.
 * Snapping again gives the same holds, so the audit composes the same score
 * from them.
 */
export function deckBarHolds(slides, take) {
  try {
    const score = composeScore(structureFromSlides(slides), {
      seed: take.seed,
      ...soundOf(take),
      ...CUT_LIMITS.deck,
    });
    return scoreHolds(score).map((ms) => Math.round(ms));
  } catch {
    return null;
  }
}

/**
 * The take `render` gives a Wrapped: --seed, and --mood or --style, when
 * given; with --new-music, a fresh draw (a fresh seed, and a built-in mood
 * unless --mood or --style says which); otherwise the take already recorded
 * in the index.html it replaces, its own style included, so re-rendering a
 * fixed caption keeps the music; and for a first render, a fresh draw.
 */
function renderTake(options, outHtml, deps) {
  const { mood, seed, style } = musicOptions({
    mood: options.mood,
    seed: options.seed,
    style: options.style,
  });
  const fresh = options["new-music"] === true;
  if (fresh && seed !== undefined)
    throw new WrappedError(
      "--new-music draws a fresh seed; leave --seed out, or pass --seed alone to pick a take",
    );
  const before =
    fresh || !fs.existsSync(outHtml)
      ? null
      : deckTake(fs.readFileSync(outHtml, "utf8"));
  return pickTake({ mood, seed, style }, before, deps);
}

/**
 * The take from what was asked ({ mood, seed, style }, each optional) over
 * the one recorded (or null): an asked mood or style replaces the recorded
 * sound and keeps its seed; with nothing recorded, a fresh draw fills in
 * what was not asked, among the built-in moods.
 */
function pickTake(asked, recorded, deps = {}) {
  const drawn =
    asked.seed === undefined && !recorded
      ? drawTake({ mood: asked.mood, randomInt: deps.randomInt })
      : null;
  const seed = asked.seed ?? recorded?.seed ?? drawn.seed;
  if (asked.style !== undefined) return { seed, style: asked.style };
  if (asked.mood !== undefined) return { seed, mood: asked.mood };
  if (recorded) return { ...soundOf(recorded), seed };
  return {
    seed,
    mood: drawn?.mood ?? drawTake({ randomInt: deps.randomInt }).mood,
  };
}

const SLIDE_TAG_RE = /<section\b[^>]*\bclass="slide\b[^"]*"[^>]*>/g;

/** The deck with each slide's data-dur set to `holds`, in slide order. */
function withHolds(html, holds) {
  let k = 0;
  return html.replace(SLIDE_TAG_RE, (tag) => {
    const ms = holds[k];
    k += 1;
    return ms === undefined
      ? tag
      : tag.replace(/\bdata-dur="[^"]*"/, `data-dur="${ms}"`);
  });
}

/** The deck's tab icon: a rounded code mark in the theme's main accent. */
function faviconSvg(theme) {
  const a1 = theme.accents[0];
  const on =
    contrastRatio(a1, "#ffffff") >= contrastRatio(a1, "#111111")
      ? "#ffffff"
      : "#111111";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="4" y="4" width="56" height="56" rx="${Math.round(16 * theme.radius)}" fill="${a1}"/><path d="M26 22 16 32l10 10M38 22l10 10-10 10" fill="none" stroke="${on}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg>\n`;
}

/**
 * The resolved default theme as custom properties on :root, for every slide
 * and for any kit that draws in the deck's look (an opener, say).
 */
function themeRootCss(theme) {
  const [a1, a2, a3] = theme.accents;
  const fonts = Object.entries(FONT_STACKS)
    .map(([k, v]) => `--font-${k}:${v};`)
    .join("");
  return `:root{--theme-surface:${theme.surface};--theme-paper:${theme.paper};--theme-accent-1:${a1};--theme-accent-2:${a2};--theme-accent-3:${a3};--theme-type:${theme.type};--theme-font:var(--font-${theme.type});--theme-radius:${theme.radius};${fonts}}`;
}

/**
 * Renders <out>/index.html and favicon.svg from the template, stories and the
 * displayed aggregates of deck-stats.json. Media comes from the
 * media-manifest.json next to deck-stats.json (or --media-manifest).
 */
export function render(options = {}, deps = {}) {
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
  const brandPath =
    options["brand-candidates"] ??
    (typeof statsPath === "string"
      ? path.join(path.dirname(statsPath), "brand-candidates.json")
      : null);
  const candidates =
    options.brand && typeof options.brand === "object"
      ? options.brand
      : brandPath && fs.existsSync(brandPath)
        ? readJson(brandPath)
        : null;
  const name = String(options.name ?? stories.name ?? "")
    .trim()
    .slice(0, 40);
  const manifestPath =
    options["redaction-manifest"] ??
    (typeof statsPath === "string"
      ? path.join(path.dirname(statsPath), "redaction_manifest.json")
      : null);
  const manifest =
    options.manifest && typeof options.manifest === "object"
      ? options.manifest
      : manifestPath && fs.existsSync(manifestPath)
        ? readJson(manifestPath)
        : null;
  const ctx = {
    stats,
    persona: checkPersona(stories.persona),
    scan: manifest ? createLeakScanner(manifest) : null,
    used: new Set(["year"]),
    media,
    usedMedia: new Set(),
    warnings: [],
    buildCount: 0,
    name,
    logo: null,
  };
  const namedTracks = (stats.tracks ?? []).filter((t) => t.kind !== "belt");
  ctx.themes = resolveTheme({
    storiesTheme: stories.theme,
    candidates,
    trackIds: namedTracks.map((t) => t.id),
    warn: (w) => ctx.warnings.push(w),
  });
  // A product logo only for a full (named) track, and only as a clean inline SVG.
  const mainTrack = namedTracks.find((t) => t.id === candidates?.main);
  const logoSvg = candidates?.tracks?.[candidates?.main]?.logo;
  if (mainTrack?.kind === "named" && logoSvg) {
    const svg = cleanLogo(logoSvg);
    if (svg) ctx.logo = { svg, label: mainTrack.label };
  }
  const slides = Array.isArray(stories.slides) ? stories.slides : [];
  if (!slides.length) throw new WrappedError("stories.json has no slides");
  if (slides.length > 20)
    throw new WrappedError(
      "stories.json has more than 20 slides; pick the strongest 8–12",
    );
  ctx.creditAt =
    options.credit === false || options["no-credit"]
      ? -1
      : creditSlideIndex(slides);
  const sections = slides
    .map((s, i) => slideHtml(ctx, s, i, slides.length))
    .join("\n");
  const personaBlock = personaHtml(ctx, ctx.persona);
  const S = {};
  for (const p of [...ctx.used].sort()) projectStat(S, stats, p);
  const template = fs.readFileSync(options.template ?? TEMPLATE_PATH, "utf8");
  const title = name
    ? `${name}’s ${stats.year} Code Wrapped`
    : `${stats.year} Code Wrapped`;
  let html = template
    .replace("{{TITLE}}", () => escapeHtml(title))
    .replace("{{DESCRIPTION}}", () =>
      escapeHtml(`${title}: what got built and shipped this year.`),
    )
    .replace("<!--SLIDES-->", () => sections)
    .replace("</main>", () => `${personaBlock}</main>`)
    .replace("/*THEME*/", () => themeRootCss(ctx.themes.default))
    .replace(
      /\/\*STATS\*\/[\s\S]*?\/\*END\*\//,
      // The statement ends after the marker, whatever a formatter did inside it.
      () => `/*STATS*/${jsonForScript(S)}/*END*/;`,
    );
  // The deck's own sound: the score its slides and holds compose, with the
  // engine that plays it, inside the same script. Each slide's hold is first
  // snapped to whole bars of the score's tempo, so auto-play changes slides
  // on bar lines. A deck whose slides cannot be scored keeps no music block,
  // no button and its own holds.
  // The take (seed and mood) is this Wrapped's own: drawn at random the first
  // time, then kept from the deck it replaces (see renderTake).
  let score = null;
  if (options.sound !== false && !options["no-sound"]) {
    const take = renderTake(
      options,
      path.join(options.out, "index.html"),
      deps,
    );
    const holds = deckBarHolds(readSlides(html), take);
    if (holds) {
      html = withHolds(html, holds);
      score = deckMusicScore(readSlides(html), take);
    }
  }
  if (score)
    html = html.replace(
      MUSIC_BLOCK_RE,
      // The statement ends after the marker, whatever a formatter did inside it.
      () => `/*MUSIC*/${musicBlock(jsonForScript(score))}/*END*/;`,
    );
  ensureDir(options.out);
  const htmlPath = path.join(options.out, "index.html");
  fs.writeFileSync(htmlPath, html);
  fs.writeFileSync(
    path.join(options.out, "favicon.svg"),
    faviconSvg(ctx.themes.default),
  );
  return {
    html: htmlPath,
    theme: ctx.themes.source,
    slides: slides.length,
    warnings: ctx.warnings,
    media: [...ctx.usedMedia],
    music: score
      ? {
          seed: score.seed,
          mood: score.mood ?? null,
          style: score.style !== undefined,
          key: score.key,
          mode: score.mode,
          bpm: score.bpm,
        }
      : null,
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
/** The <meta> keys that may name the hosted copy's cover image. */
const PREVIEW_IMAGE_KEYS = new Set(["og:image", "twitter:image"]);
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
    fail(
      "the music block has no readable /*SCORE*/ JSON: render the deck again",
    );
    return;
  }
  const take = takeOf(embedded);
  if (!isTake(take)) {
    const badSeed =
      !Number.isInteger(take.seed) || take.seed < 0 || take.seed > 4294967295;
    // An embedded style is checked before anything is composed from it.
    const styleErrors =
      take.style !== undefined ? validateStyle(take.style).errors : [];
    fail(
      badSeed || take.style === undefined
        ? "the embedded score's seed must be a whole number from 0 to 4294967295 and its mood one of " +
            `${MOODS.join(", ")}: render the deck again`
        : `the embedded score's style is not valid (${styleErrors.slice(0, 3).join("; ") || "it has a mood as well"}): render the deck again with a valid --style`,
      badSeed ? "seed" : take.style !== undefined ? "style" : "mood",
    );
    return;
  }
  const expected = deckMusicScore(readSlides(text), take);
  if (!expected) {
    fail("the deck's slides cannot be scored, so it must carry no music");
    return;
  }
  const want = JSON.stringify(expected);
  if (JSON.stringify(embedded) !== want) {
    const where = [
      "version",
      "seed",
      "mood",
      "style",
      "key",
      "mode",
      "bpm",
      "motif",
      "master",
    ].find(
      (k) => JSON.stringify(embedded?.[k]) !== JSON.stringify(expected[k]),
    );
    fail(
      `the embedded score differs from the one the slides compose (${where ?? "sections"}): render the deck again`,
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
  publishOrigin = null,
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
  // A <meta> that names an address: only the hosted copy's preview image,
  // and only at the address `publish` uploads its cover to.
  const allowedImage = publishOrigin
    ? `${publishOrigin}/${HOSTED_COVER_FILE}`
    : null;
  const isAllowedImage = (el) => {
    const get = (n) => el.attrs.find((a) => a.name === n)?.value;
    return (
      el.tag === "meta" &&
      allowedImage !== null &&
      PREVIEW_IMAGE_KEYS.has(get("property") ?? get("name") ?? "") &&
      get("content") === allowedImage
    );
  };
  for (const el of doc.elements) {
    if (el.tag !== "meta" || isAllowedImage(el)) continue;
    const content = el.attrs.find((a) => a.name === "content")?.value ?? "";
    if (/(?:^|[\s,;=])(?:https?:)?\/\/[a-z0-9-]+\.[a-z]/i.test(content))
      findings.push({
        check: "offline",
        rule: "external-resource",
        where: "<meta content>",
        match: content.slice(0, 120),
        detail: "names a web address",
      });
  }
  // data-videos: only the hosted cuts' fixed names, each once.
  for (const el of doc.elements) {
    const value = el.attrs.find((a) => a.name === "data-videos")?.value;
    if (value === undefined) continue;
    const names = value.trim().split(/\s+/).filter(Boolean);
    if (
      el.tag !== "html" ||
      !names.length ||
      new Set(names).size !== names.length ||
      names.some((n) => !HOSTED_VIDEO_FILES.includes(n))
    )
      findings.push({
        check: "structure",
        rule: "data-videos",
        where: `<${el.tag} data-videos>`,
        match: value.slice(0, 120),
        detail: `only <html data-videos> naming ${HOSTED_VIDEO_FILES.join(", ")}`,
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
  const persona = personaFields(text);
  for (const f of persona)
    for (const n of f.loose)
      findings.push({
        check: "parity",
        rule: "unbound-number",
        where: `persona.${f.name}`,
        match: n,
        detail: "a number in the persona that is not bound to deck-stats.json",
      });
  for (const n of artNumbers(text))
    findings.push({
      check: "parity",
      rule: "unbound-number",
      where: "opener art",
      match: n,
      detail: "a number in the opener art that is not bound to deck-stats.json",
    });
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
      // The allowed preview image's origin is the site's own address, a
      // random host name that can look like a commit SHA: scan its path.
      const value =
        a.tag === "meta" && a.name === "content" && a.value === allowedImage
          ? `/${HOSTED_COVER_FILE}`
          : a.value;
      findings.push(
        ...scan(strip(value), {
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
    // The persona, read as drawn, names its field.
    for (const f of persona)
      findings.push(...scan(f.text, { where: `persona.${f.name}` }));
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

/**
 * Numbers drawn in the opener art outside a bound span: each one is a number
 * the audit cannot check against deck-stats.json. Walks the same tokens as
 * the other scans, from the element marked data-art to its close.
 */
function artNumbers(html) {
  const found = [];
  let art = 0;
  let bound = 0;
  for (const m of String(html).matchAll(new RegExp(TOKEN_RE.source, "g"))) {
    if (m[6] !== undefined) {
      const tag = m[6].toLowerCase();
      const opens = !m[5] && !m[0].endsWith("/>") && !VOID_TAGS.has(tag);
      if (m[5]) {
        if (bound) bound -= 1;
        if (art) art -= 1;
      } else if (art) {
        if (!opens) continue;
        art += 1;
        if (bound) bound += 1;
        else if (/\sdata-stat\s*=/.test(m[7])) bound = 1;
      } else if (opens && /\sdata-art\s*=/.test(m[7])) art = 1;
    } else if (m[8] !== undefined && art && !bound) {
      found.push(...(decodeEntities(m[8]).match(LOOSE_NUMBER_RE) ?? []));
    }
  }
  return found;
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

/**
 * Run files that never leave this machine. A deck or video folder that
 * holds one is refused by audit, video and publish: it would travel with
 * the folder when the person shares or hosts it.
 */
export const LOCAL_ONLY_FILES = Object.freeze([AGENT_HISTORY_FILE, FOCUS_FILE]);
const LOCAL_ONLY_WHY = {
  [AGENT_HISTORY_FILE]: "holds your own messages to your agents",
  [FOCUS_FILE]: "holds the patterns your themes were matched with",
};

/** One finding per local-only file found in any of `dirs`. */
export function localOnlyFindings(...dirs) {
  const findings = [];
  for (const dir of uniq(dirs.filter(Boolean)))
    for (const name of LOCAL_ONLY_FILES)
      if (fs.existsSync(path.join(dir, name)))
        findings.push({
          check: "leak",
          rule: "local-only-file",
          where: path.basename(dir),
          match: name,
          detail: `${name} ${LOCAL_ONLY_WHY[name]} and stays on this machine: move it out of this folder (it belongs in the run folder)`,
        });
  return findings;
}

/** Adds the local-only findings for `dirs` to an audit result. */
function withLocalOnly(result, dirs) {
  const extra = localOnlyFindings(...dirs);
  return extra.length
    ? { ...result, ok: false, findings: [...result.findings, ...extra] }
    : result;
}

/** File-based audit for the CLI. */
export function audit(options = {}) {
  if (!options.html || !options.stats)
    throw new WrappedError(
      "audit needs --html <index.html> and --stats <deck-stats.json>",
    );
  return withLocalOnly(
    auditDeck({
      html: fs.readFileSync(options.html, "utf8"),
      ...loadAuditInputs(options),
    }),
    [path.dirname(path.resolve(options.html))],
  );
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
      const local = c.source === "local" ? " · added locally" : "";
      return `<figure>${el}<figcaption><b>${escapeHtml(c.id)}</b> · build ${escapeHtml(c.build)} · ${escapeHtml(c.repo_visibility)}${local} · ${escapeHtml(c.build_title)}</figcaption></figure>`;
    })
    .join("\n");
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Code Wrapped media (local only)</title><style>body{font:14px system-ui,sans-serif;background:#111;color:#eee;margin:24px}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:16px}figure{margin:0;background:#1c1c1c;border-radius:10px;overflow:hidden}img,video{width:100%;display:block;background:#000}figcaption{padding:8px 10px}</style></head><body><h1>Media candidates</h1><p>Local only. Private images are frosted in generalized decks unless you approve their ids with <code>media --approve</code>.</p><main>${cards}</main></body></html>\n`;
}

/** File types `media --add` takes, by extension, and what each must hold. */
export const LOCAL_MEDIA_TYPES = Object.freeze({
  png: "image",
  jpg: "image",
  jpeg: "image",
  webp: "image",
  gif: "image",
  mp4: "clip",
  webm: "clip",
  mov: "clip",
});

/** Where a run keeps what `media --add` brought in: ids, shas and approvals, never a path. */
const ADDED_MEDIA_FILE = "added.json";

/** `--add b2=./shot.png,b5=clip.mp4` (repeatable) as [{ build, file }]. */
function parseAddSpecs(value) {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  const specs = [];
  for (const entry of list)
    for (const part of String(entry).split(/,(?=\s*[\w.-]+\s*=)/)) {
      const text = part.trim();
      if (!text) continue;
      const eq = text.indexOf("=");
      const build = eq > 0 ? text.slice(0, eq).trim() : "";
      const file = eq > 0 ? text.slice(eq + 1).trim() : "";
      if (!build || !file)
        throw new WrappedError(
          `media --add must look like <build>=<file>, got "${text}"`,
        );
      specs.push({ build, file });
    }
  return specs;
}

/**
 * Checks every `--add` before anything is written: the build exists and can
 * show media, the file is there, is a supported image or clip, and is under
 * the per-file cap. Throws on the first problem, naming it.
 */
function checkAdds(specs, raw, repoById) {
  const types = Object.keys(LOCAL_MEDIA_TYPES).join(", ");
  return specs.map(({ build: id, file }) => {
    const where = `media --add ${id}=${file}`;
    const build = raw.builds.find((b) => b.id === id);
    if (!build) {
      const ids = raw.builds.map((b) => b.id);
      throw new WrappedError(
        `${where}: there is no build "${id}" in this run${ids.length ? `; builds are ${ids[0]} to ${ids[ids.length - 1]}` : ""}`,
      );
    }
    const repo = repoById.get(build.repo);
    if (repo?.privacy === "metrics-only")
      throw new WrappedError(
        `${where}: build ${id} is in a metrics-only group, so no deck shows media for it`,
      );
    const resolved = path.resolve(file);
    let stat;
    try {
      stat = fs.statSync(resolved);
    } catch {
      throw new WrappedError(`${where}: no such file`);
    }
    if (!stat.isFile()) throw new WrappedError(`${where}: not a file`);
    const ext = path.extname(resolved).slice(1).toLowerCase();
    const kind = LOCAL_MEDIA_TYPES[ext];
    if (!kind)
      throw new WrappedError(
        `${where}: ${ext ? `.${ext}` : "a file without an extension"} is not a supported type; add ${types}`,
      );
    if (stat.size > MEDIA_MAX_BYTES)
      throw new WrappedError(
        `${where}: the file is ${(stat.size / 1048576).toFixed(1)} MB, over the ${Math.round(MEDIA_MAX_BYTES / 1048576)} MB cap for one file`,
      );
    const buf = fs.readFileSync(resolved);
    const sniff = sniffMedia(buf);
    if (!sniff || sniff.kind !== kind)
      throw new WrappedError(
        `${where}: the file does not hold the ${kind} its .${ext} name says`,
      );
    return {
      build,
      repo,
      buf,
      sniff,
      sha: sha256(buf),
      real: fs.realpathSync(resolved),
    };
  });
}

function readAddedMedia(file) {
  if (!fs.existsSync(file)) return { salt: null, items: [] };
  const record = readJson(file);
  return {
    salt: typeof record.salt === "string" ? record.salt : null,
    items: Array.isArray(record.items) ? record.items : [],
  };
}

/**
 * Pulls screenshots and clips from merged PR and release descriptions,
 * writes media/raw/, media/contact-sheet.html and, per edition,
 * media-manifest.json with crisp or frosted copies. Without ffmpeg it
 * reports the skip and writes empty manifests, so decks use drawn visuals.
 *
 * `--add b2=./shot.png` brings in the person's own screenshot or clip as the
 * build's next id, through the same treatment as GitHub media. The run keeps
 * it (media/added.json and its copy in media/raw/) for later runs, with its
 * approval, while its bytes are unchanged; no manifest records its path.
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
  const repoById = new Map(raw.repos.map((r) => [r.id, r]));
  // Every --add is checked before anything is written.
  const adds = checkAdds(parseAddSpecs(options.add), raw, repoById);
  const ffmpeg =
    deps.ffmpegPath !== undefined ? deps.ffmpegPath : findOnPath("ffmpeg");
  if (adds.length && !ffmpeg)
    throw new WrappedError(
      "media --add needs ffmpeg to resize and frost the file, and it was not found on PATH. Install ffmpeg and rerun.",
    );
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
  const candidates = [];
  const addedPath = path.join(runDir, "media", ADDED_MEDIA_FILE);
  const added = readAddedMedia(addedPath);
  const salt = added.salt ?? crypto.randomBytes(16).toString("hex");
  // Which build an item was added to: a rerun of collect can renumber builds,
  // and an item must never move to another build (or another repo's rules).
  const buildKey = (build) =>
    sha256(`${salt}\0${build.repo}\0${build.title ?? ""}`);
  // Items added before: kept while their copy in media/raw/ is unchanged.
  const kept = [];
  for (const item of added.items) {
    const build = raw.builds.find((b) => b.id === item.build);
    if (!build || buildKey(build) !== item.build_key) {
      log(
        `media: build ${item.build} is not the build ${item.id} was added to (collect ran again), so it is dropped; add the file again`,
      );
      continue;
    }
    const file = path.join(rawDir, `${item.id}.${item.ext}`);
    const buf = fs.existsSync(file) ? fs.readFileSync(file) : null;
    if (!buf || sha256(buf) !== item.original_sha256) {
      log(
        `media: the added ${item.kind ?? "file"} ${item.id} is missing or changed in media/raw, so it is dropped; add the file again`,
      );
      continue;
    }
    kept.push({ ...item });
  }
  const taken = new Set(kept.map((item) => item.id));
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
      let n = k;
      while (taken.has(`${build.id}-${n}`)) n += 1;
      const id = `${build.id}-${n}`;
      taken.add(id);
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
  // This run's --add: the same file again for the same build is the same
  // item; new bytes replace its copy and drop its approval.
  for (const a of adds) {
    const key = sha256(`${salt}\0${a.build.id}\0${a.real}`);
    const same = kept.find(
      (item) =>
        item.key === key ||
        (item.build === a.build.id && item.original_sha256 === a.sha),
    );
    if (same?.original_sha256 === a.sha) {
      log(`media: that file is already ${same.id} on build ${a.build.id}`);
      continue;
    }
    let item = same;
    if (item) {
      fs.rmSync(path.join(rawDir, `${item.id}.${item.ext}`), { force: true });
      log(
        `media: ${item.id} has new bytes, so its approval is dropped until you approve it again`,
      );
    } else {
      let n = 1;
      const ids = [...taken].filter((id) => id.startsWith(`${a.build.id}-`));
      for (const id of ids)
        n = Math.max(n, Number(id.slice(a.build.id.length + 1)) + 1 || n);
      item = {
        id: `${a.build.id}-${n}`,
        build: a.build.id,
        build_key: buildKey(a.build),
        key,
      };
      taken.add(item.id);
      kept.push(item);
    }
    Object.assign(item, {
      kind: a.sniff.kind,
      ext: a.sniff.ext,
      original_sha256: a.sha,
      approved_sha256: null,
    });
    fs.writeFileSync(path.join(rawDir, `${item.id}.${item.ext}`), a.buf);
    log(
      `media: added ${item.id} to build ${a.build.id}${a.repo?.privacy === "generalized" ? `; generalized decks frost it until you rerun media with --approve ${item.id}` : ""}`,
    );
  }
  for (const item of kept) {
    if (approve.has(item.id)) item.approved_sha256 = item.original_sha256;
    const build = raw.builds.find((b) => b.id === item.build);
    const repo = repoById.get(build?.repo);
    if (!build || !repo) continue;
    candidates.push({
      id: item.id,
      build: item.build,
      build_title: build.title,
      repo: repo.id,
      repo_visibility: repo.visibility,
      kind: item.kind,
      raw_file: path.join(rawDir, `${item.id}.${item.ext}`),
      original_sha256: item.original_sha256,
      demo: false,
      source: "local",
      approved: item.approved_sha256 === item.original_sha256,
    });
  }
  if (adds.length || added.items.length)
    writeJson(addedPath, {
      schema_version: SCHEMA_VERSION,
      salt,
      items: kept.map(
        ({
          id,
          build,
          build_key,
          key,
          kind,
          ext,
          original_sha256,
          approved_sha256,
        }) => ({
          id,
          build,
          build_key,
          key,
          kind,
          ext,
          original_sha256,
          approved_sha256: approved_sha256 ?? null,
        }),
      ),
    });
  fs.writeFileSync(
    path.join(runDir, "media", "contact-sheet.html"),
    contactSheet(candidates),
  );
  writeJson(
    path.join(runDir, "media", "candidates.json"),
    candidates.map(({ raw_file: f, approved: _a, ...c }) => ({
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
      const approved = approve.has(c.id) || c.approved === true;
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
        ...(c.source ? { source: c.source } : {}),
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
 * Reads a small JSON file given to `flag`: a regular file of at most 64 KB,
 * read no further than that, so a pipe or a device cannot stall it.
 */
function readSmallJson(flag, file, holds) {
  if (!fs.existsSync(file))
    throw new WrappedError(`${flag} ${file} does not exist`);
  const notFile = () => new WrappedError(`${flag} ${file} is not a file`);
  const tooLarge = () =>
    new WrappedError(`${flag} ${file} is larger than 64 KB; ${holds}`);
  if (!fs.statSync(file).isFile()) throw notFile();
  const fd = fs.openSync(file, "r");
  let text;
  try {
    if (!fs.fstatSync(fd).isFile()) throw notFile();
    if (fs.fstatSync(fd).size > MAX_SCORE_BYTES) throw tooLarge();
    const buffer = Buffer.alloc(MAX_SCORE_BYTES + 1);
    let length = 0;
    for (;;) {
      const got = fs.readSync(fd, buffer, length, buffer.length - length, null);
      if (got === 0) break;
      length += got;
      if (length > MAX_SCORE_BYTES) throw tooLarge();
    }
    text = buffer.toString("utf8", 0, length);
  } finally {
    fs.closeSync(fd);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new WrappedError(`${flag} ${file} is not valid JSON`);
  }
}

/**
 * A style file for --style, read and checked: a style is numbers, true or
 * false and names from fixed lists only. Every problem is named, by field.
 */
function readStyle(file) {
  const style = readSmallJson(
    "--style",
    file,
    "a style holds numbers and names from fixed lists only",
  );
  const check = validateStyle(style);
  if (!check.ok)
    throw new WrappedError(
      `--style ${file} is not a valid style (start from \`music --print-style warm\`):\n  ${check.errors.join("\n  ")}`,
    );
  return normalizeStyle(style);
}

/**
 * The `--mood`, `--style`, `--seed` and `--score` options of `music`, `video`
 * and `render`, checked: { mood, style, seed, score }, each undefined when
 * not given.
 */
function musicOptions(options) {
  if (options.mood !== undefined && !MOODS.includes(options.mood))
    throw new WrappedError(`--mood takes ${MOODS.join(", ")}`);
  if (options.style !== undefined && options.mood !== undefined)
    throw new WrappedError(
      "--style and --mood both set the sound: pass one (a built-in mood, or your own style file)",
    );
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
    if (
      options.mood !== undefined ||
      options.seed !== undefined ||
      options.style !== undefined
    )
      throw new WrappedError(
        "--score already holds the sound and seed; leave --mood, --style and --seed out",
      );
    const file = String(options.score);
    score = readSmallJson(
      "--score",
      file,
      "a score holds numbers and short names only",
    );
    const check = validateScore(score);
    if (!check.ok)
      throw new WrappedError(
        `--score ${file} is not a valid score:\n  ${check.errors.slice(0, 8).join("\n  ")}`,
      );
  }
  const style =
    options.style !== undefined ? readStyle(String(options.style)) : undefined;
  return { mood: options.mood, style, seed, score };
}

/**
 * The take `music` and `video` compose in: --seed, and --mood or --style,
 * when given, else the one the deck recorded (its own style included), so the
 * deck and its videos share one track; a deck rendered without sound gets a
 * fresh draw.
 */
function takeFor(tune, html, deps = {}) {
  return pickTake(tune, deckTake(html), deps);
}

/**
 * Refuses a deck whose `"trailer": true` slides, with the opener and the
 * receipt, are more than the short cut holds, before anything is composed or
 * written.
 */
function checkMarkedTrailer(slides) {
  try {
    markedTrailerSlides(slides);
  } catch (error) {
    throw new WrappedError(error.message);
  }
}

/** An edited score fits a cut only with one section per slide of that cut. */
function checkScoreFits(score, slideCount, cut) {
  if (score.sections.length !== slideCount)
    throw new WrappedError(
      `--score has ${score.sections.length} sections but the ${cut} cut has ${slideCount} slides; print a fresh score for this deck and cut with the music command (--cut ${cut} --print-score) and edit that`,
    );
}

/**
 * A built-in mood as a style (`music --print-style <mood>`): every field
 * written out, for an agent to start a person's own style from.
 */
export function printStyle(mood) {
  if (!MOODS.includes(mood))
    throw new WrappedError(`--print-style takes ${MOODS.join(", ")}`);
  return builtinStyle(mood);
}

/**
 * Composes original music for a deck's cut and writes it as a 48 kHz stereo
 * WAV, with no ffmpeg. It reads the deck's slide structure only (each slide's
 * kind, hold time and whether it counts a number up), never its words, the
 * stats, a manifest or any media. `--print-score` resolves the score instead
 * (no WAV unless --out is also given) so it can be edited and passed back
 * with --score.
 */
export function music(options = {}, deps = {}) {
  if (!options.html || (!options.out && !options["print-score"]))
    throw new WrappedError(
      "music needs --html <index.html> and --out <file.wav> (or --print-score, or --print-style <mood>)",
    );
  const cut = String(options.cut ?? "full");
  if (cut !== "full" && cut !== "short" && cut !== "deck")
    throw new WrappedError("--cut takes full, short or deck");
  const tune = musicOptions(options);
  const { score } = tune;
  if (!fs.existsSync(String(options.html)))
    throw new WrappedError(`--html ${options.html} does not exist`);
  const deckHtml = fs.readFileSync(options.html, "utf8");
  const slides = readSlides(deckHtml);
  if (!slides.length) throw new WrappedError("The deck has no slides");
  if (cut === "short") checkMarkedTrailer(slides);
  const take = score ? {} : takeFor(tune, deckHtml, deps);
  // `deck` is what the interactive deck plays: every slide held for its own
  // time, nothing scaled down to fit a video.
  // The cut's holds (scaled to fit a video cut) are snapped to whole bars of
  // the score's tempo: the same track `video` records for that cut.
  const plan = cut === "deck" ? null : cutPlan(slides, cut);
  const structure = plan
    ? structureFromPlan(plan, slides)
    : structureFromSlides(slides);
  if (score) checkScoreFits(score, structure.length, cut);
  let result;
  try {
    result = musicForStructure(structure, {
      ...take,
      score,
      ...CUT_LIMITS[cut],
    });
  } catch (error) {
    throw new WrappedError(`music failed: ${error.message}`);
  }
  const deckMs = slides.reduce((sum, s) => sum + s.durationMs, 0);
  if (score && cut === "deck" && Math.abs(result.durationMs - deckMs) > 100)
    result.warning = `the score lasts ${(result.durationMs / 1000).toFixed(1)} s but the deck's slides last ${(deckMs / 1000).toFixed(1)} s`;
  else if (score && cut !== "deck" && result.durationMs > cutCapMs(cut) + 1)
    result.warning = `the score lasts ${(result.durationMs / 1000).toFixed(1)} s, longer than the ${cut} cut's ${cutCapMs(cut) / 1000} s: video refuses it`;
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
  const tuned = ["score", "mood", "style", "seed"].filter(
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
  const deckAudit = withLocalOnly(auditDeck({ html, ...inputs }), [
    path.dirname(path.resolve(options.html)),
  ]);
  if (!deckAudit.ok)
    return { ok: false, stage: "deck", findings: deckAudit.findings };
  const slides = readSlides(html);
  if (!slides.length)
    throw new WrappedError("The deck has no slides to record");
  if (cuts.includes("short")) checkMarkedTrailer(slides);
  // The deck's own take, unless --seed, --mood, --style or --score says otherwise.
  if (tune && !tune.score) {
    const take = takeFor(tune, html, deps);
    delete tune.mood;
    delete tune.style;
    Object.assign(tune, take);
  }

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

  // 4. Each cut's plan. With an original score, the music comes first: its
  // bar grid sets the holds, so every slide change lands on a bar line. It
  // is composed from the cut's slide structure alone (never the stats or a
  // manifest). The full and 4:5 cuts share one plan and one track.
  const plans = {};
  const composed = {};
  const wanted = [];
  if (cuts.includes("full") || cuts.includes("feed")) wanted.push("full");
  if (cuts.includes("short")) wanted.push("short");
  for (const cut of wanted) {
    let plan = cutPlan(slides, cut, { fps });
    if (generated) {
      const structure = structureFromPlan(plan, slides);
      if (tune.score) checkScoreFits(tune.score, structure.length, cut);
      let result;
      try {
        result = (deps.musicForStructure ?? musicForStructure)(structure, {
          ...tune,
          ...CUT_LIMITS[cut],
        });
      } catch (error) {
        throw new WrappedError(`music failed: ${error.message}`);
      }
      const holds = scoreHolds(result.score);
      const total = holds.reduce((a, b) => a + b, 0);
      if (total > cutCapMs(cut) + 1)
        throw new WrappedError(
          `--score lasts ${(total / 1000).toFixed(1)} s but the ${cut} cut may last at most ${cutCapMs(cut) / 1000} s; print a fresh score for this deck with the music command and edit that`,
        );
      plan = cutPlan(slides, cut, { fps, holds });
      composed[cut] = result;
    }
    plans[cut] = plan;
  }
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
    // Each cut's original score, written into the temp folder, which is
    // removed with everything else.
    const trackFor = (plan, cut) => {
      if (!generated) return ownAudio;
      const result = composed[cut];
      const file = path.join(work, `music-${cut}.wav`);
      writeWav(file, result.left, result.right, result.sampleRate);
      scores[cut] = {
        mood: result.score.mood ?? null,
        style: result.score.style !== undefined,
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

// ------------------------------------------------------------------- publish

/** The guest-sites API `publish` uploads to; CODE_WRAPPED_PUBLISH_API or --api override it. */
export const PUBLISH_API = "https://api.codepress.dev/v1/guest-sites";
/** Kept next to the deck: the site, its private keys and the last upload. */
export const PUBLISH_STATE_FILE = ".wrapped-publish.json";
/** The most one link holds. */
export const PUBLISH_MAX_BYTES = 150 * 1024 * 1024;
/** Where `video` writes in the documented layout, next to the deck's folder. */
export const DEFAULT_VIDEOS_DIR = "wrapped-social";
/** Server refusals that mean "too large": the deck goes up alone. */
export const SIZE_REFUSAL_CODES = Object.freeze([
  "guest_storage_limit",
  "guest_archive_limit",
  "guest_file_too_large",
]);
const DEAD_SITE_CODES = new Set([
  "guest_site_unavailable",
  "guest_capability_expired",
  "guest_capability_invalid",
]);
const CLAIMED_CODE = "guest_account_link_required";
// An upload an earlier run left behind, or one the site moved past: read the
// site again and start a fresh upload, once.
const STALE_UPLOAD_CODES = new Set([
  "guest_generation_conflict",
  "guest_upload_stale",
  "guest_upload_unavailable",
  "guest_operation_expired",
  "guest_operation_pending",
  "guest_release_unavailable",
  // An upload the server gave up on (a failed store, or past its hour) stays
  // not ready however often it is completed again.
  "guest_upload_not_ready",
]);
// The hosted copy is audited before the site exists, against an address of
// the same shape; the real one is audited again before anything is sent.
const PLACEHOLDER_ORIGIN =
  "https://guest-00000000000000000000000000000000.codepressapp.com";
// Web copies kept next to the deck so a rerun uploads the same bytes.
export const PUBLISH_COPIES_DIR = ".wrapped-publish-copies";
// Bumped when the web copy's ffmpeg settings change.
const WEB_COPY_VERSION = 1;
const LIVE_POLL_TRIES = 15;
const LIVE_POLL_MS = 2000;
// An upload the server is still storing answers not ready; one it gave up on
// answers the same. Ask again for about a minute before starting afresh.
const NOT_READY_TRIES = 6;
const NOT_READY_WAIT_MS = 10_000;
const STATE_VERSION = 1;

function megabytes(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function isDir(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

/** The saved publish state, or null when there is none this version reads. */
export function readPublishState(file) {
  try {
    const state = JSON.parse(fs.readFileSync(file, "utf8"));
    return state && state.version === STATE_VERSION ? state : null;
  } catch {
    return null;
  }
}

/** Writes the state readable by this user only (0600 where the OS has modes). */
export function writePublishState(file, state) {
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(state, null, 2)}\n`, {
    mode: 0o600,
  });
  fs.renameSync(temp, file);
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    // Windows keeps the folder's access rules.
  }
}

function checkPublishApi(raw) {
  let url;
  try {
    url = new URL(String(raw));
  } catch {
    throw new WrappedError(`--api ${raw} is not a web address`);
  }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback))
    throw new WrappedError(
      `--api ${raw} must be an https:// address (http:// only for this machine)`,
    );
  // A bare server address means its guest-sites routes.
  if (url.pathname === "/" && !url.search) url.pathname = "/v1/guest-sites";
  return url.href.replace(/\/+$/, "");
}

function apiFailure(error, what, { fresh = false } = {}) {
  if (!(error instanceof GuestApiError)) return error;
  const command = fresh
    ? "the publish command again without --new"
    : "the same publish command again";
  const again =
    error.status === 429
      ? `The server is busy: wait a few minutes, then run ${command}.`
      : `Run ${command}: it picks up where this one stopped and keeps the same link.`;
  return new WrappedError(
    `publish stopped while ${what}: ${error.message}. ${again}`,
  );
}

function claimedError() {
  return new WrappedError(
    "This deck now lives in CodePress: update it there from the Manage link, or run publish with --new for a fresh link.",
  );
}

/**
 * Puts an audited deck, and the cuts and cover `video` made, online at one
 * CodePress guest link anyone can open, with a private Manage link to keep
 * it. Re-running publishes a new release at the same link.
 *
 * Resolves to `{ok: false, stage, findings}` when an audit fails (nothing is
 * sent), or `{ok: true, live_url, manage_url, expires_at, ...}`.
 */
export async function publish(options = {}, deps = {}) {
  if (!options.html || !options.stats)
    throw new WrappedError(
      "publish needs --html <index.html> and --stats <deck-stats.json>",
    );
  const log = deps.log ?? ((line) => process.stderr.write(`${line}\n`));
  const sleep =
    deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const env = deps.env ?? process.env;
  const api = checkPublishApi(
    options.api ?? env.CODE_WRAPPED_PUBLISH_API ?? PUBLISH_API,
  );
  const email =
    options.email === undefined ? null : String(options.email).trim();
  if (
    email !== null &&
    (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
  )
    throw new WrappedError(`--email ${options.email} is not an email address`);
  const maxFileBytes = deps.hostedFileMaxBytes ?? HOSTED_FILE_MAX_BYTES;
  const htmlPath = path.resolve(String(options.html));
  const distDir = path.dirname(htmlPath);

  // 1. The same audit as `video`, and the caption's leak scan. Nothing is
  // sent on any finding.
  const html = fs.readFileSync(htmlPath, "utf8");
  const inputs = loadAuditInputs(options);
  const deckAudit = auditDeck({ html, ...inputs });
  if (!deckAudit.ok)
    return { ok: false, stage: "deck", findings: deckAudit.findings };
  const slides = readSlides(html);
  if (slides.length && inputs.manifest) {
    const caption = buildCaption(slides, { year: inputs.stats.year });
    const captionFindings = createLeakScanner(inputs.manifest)(
      caption.scanText,
      { where: "caption.txt" },
    );
    if (captionFindings.length)
      return { ok: false, stage: "caption", findings: captionFindings };
  }

  // 2. The files: the deck, its icon, and only the cuts and cover by their
  // fixed names. Never caption.txt or anything else in either folder.
  let videosDir = null;
  if (options.videos !== undefined) {
    videosDir = path.resolve(String(options.videos));
    if (!isDir(videosDir))
      throw new WrappedError(`--videos ${options.videos} is not a folder`);
  } else {
    const guess = path.join(path.dirname(distDir), DEFAULT_VIDEOS_DIR);
    if (isDir(guess)) videosDir = guess;
  }
  // Only fixed names are uploaded, but a folder holding a local-only file is
  // one the person may share by hand next: refuse it, sending nothing.
  const localOnly = localOnlyFindings(distDir, videosDir);
  if (localOnly.length)
    return { ok: false, stage: "deck", findings: localOnly };
  const notices = [];
  const media = {};
  const webCopies = [];
  const favicon = path.join(distDir, "favicon.svg");
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "code-wrapped-publish-"));
  try {
    if (videosDir) {
      let ffmpeg;
      for (const name of HOSTED_VIDEO_FILES) {
        const file = path.join(videosDir, name);
        if (!isFile(file)) continue;
        const size = fs.statSync(file).size;
        if (size <= maxFileBytes) {
          media[name] = fs.readFileSync(file);
          continue;
        }
        // 5b. Hosting serves files up to 20 MiB: upload a web copy.
        // ffmpeg does not make the same bytes twice, and a rerun can resume
        // an upload only with the same bytes: keep each copy, by its source.
        const key = crypto
          .createHash("sha256")
          .update(`${WEB_COPY_VERSION}:${deps.webCopyTargetBytes ?? ""}:`)
          .update(fs.readFileSync(file))
          .digest("hex")
          .slice(0, 16);
        const copiesDir = path.join(distDir, PUBLISH_COPIES_DIR);
        const kept = path.join(copiesDir, `${key}-${name}`);
        let made;
        const keptBytes = isFile(kept) ? fs.statSync(kept).size : 0;
        if (keptBytes > 0 && keptBytes <= maxFileBytes) {
          made = { ok: true, bytes: keptBytes };
        } else {
          if (ffmpeg === undefined)
            ffmpeg =
              deps.ffmpegPath !== undefined
                ? deps.ffmpegPath
                : findOnPath("ffmpeg");
          if (!ffmpeg) {
            notices.push(
              `${name} is ${megabytes(size)} and a link serves files up to ${megabytes(maxFileBytes)}. A smaller web copy needs ffmpeg, which this machine lacks, so this cut stays on this machine. ${toolGuidance(
                ["ffmpeg"],
                deps.platform ?? process.platform,
              )
                .replace(/\s*Nothing was written\..*$/s, "")
                .trim()} Then publish again to add it.`,
            );
            continue;
          }
          log(`publish: making a web copy of ${name} (${megabytes(size)})…`);
          const copy = path.join(work, name);
          made = makeWebCopy({
            input: file,
            output: copy,
            ffmpeg,
            run: deps.runFfmpeg ?? ((bin, args) => runBinary(bin, args)),
            maxBytes: maxFileBytes,
            targetBytes: deps.webCopyTargetBytes,
          });
          if (!made.ok) {
            notices.push(
              `${name}: no web copy under ${megabytes(maxFileBytes)} (${made.reason}), so this cut stays on this machine.`,
            );
            continue;
          }
          fs.mkdirSync(copiesDir, { recursive: true });
          // One copy per cut: an older one is of a cut since re-recorded.
          for (const old of fs.readdirSync(copiesDir))
            if (old.endsWith(`-${name}`))
              fs.rmSync(path.join(copiesDir, old), { force: true });
          // Renamed into place, so a copy cut short is never reused.
          const partial = `${kept}.${process.pid}.tmp`;
          fs.copyFileSync(copy, partial);
          fs.renameSync(partial, kept);
        }
        media[name] = fs.readFileSync(kept);
        webCopies.push({ file: name, bytes: made.bytes, original_bytes: size });
        notices.push(
          `${name} is ${megabytes(size)}, over the ${megabytes(maxFileBytes)} a link serves per file, so the link carries a web copy (${megabytes(made.bytes)}). Your own file is unchanged; post that one.`,
        );
      }
      const cover = path.join(videosDir, HOSTED_COVER_FILE);
      if (isFile(cover) && fs.statSync(cover).size <= maxFileBytes)
        media[HOSTED_COVER_FILE] = fs.readFileSync(cover);
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  const cuts = HOSTED_VIDEO_FILES.filter((name) => media[name]);
  const hasCover = Boolean(media[HOSTED_COVER_FILE]);
  const faviconBytes = isFile(favicon) ? fs.readFileSync(favicon) : null;

  const siteFiles = (origin, withVideos) => {
    const hosted = hostedDeckHtml(html, {
      origin,
      videos: withVideos ? cuts : [],
      cover: withVideos && hasCover,
    });
    const files = { "index.html": Buffer.from(hosted) };
    if (faviconBytes) files["favicon.svg"] = faviconBytes;
    if (withVideos)
      for (const name of [...cuts, HOSTED_COVER_FILE])
        if (media[name]) files[name] = media[name];
    return { hosted, files };
  };
  const auditHosted = (hosted, origin) =>
    auditDeck({ html: hosted, ...inputs, publishOrigin: origin });

  // 3. Before any request: the size and the hosted copy's own audit.
  const preview = siteFiles(PLACEHOLDER_ORIGIN, true);
  const totalBytes = Object.values(preview.files).reduce(
    (sum, b) => sum + b.length,
    0,
  );
  const maxTotalBytes = deps.publishMaxBytes ?? PUBLISH_MAX_BYTES;
  if (totalBytes > maxTotalBytes)
    throw new WrappedError(
      `The deck, cuts and cover come to ${megabytes(totalBytes)}; one link holds at most ${megabytes(maxTotalBytes)}. Pass --videos a folder holding fewer cuts (for example one recorded with \`video --cuts full\`), then publish again. Nothing was sent.`,
    );
  const previewAudit = auditHosted(preview.hosted, PLACEHOLDER_ORIGIN);
  if (!previewAudit.ok)
    return { ok: false, stage: "hosted", findings: previewAudit.findings };

  // 4. The site: the saved one (same link), or a new one.
  const statePath = path.join(distDir, PUBLISH_STATE_FILE);
  let state = readPublishState(statePath);
  // --new starts a fresh link, unless the last run was already making one and
  // stopped before the server answered: that run's link is the fresh one.
  if (
    options.new === true &&
    !(state?.creation && !state.site && state.api === api)
  )
    state = null;
  const save = () => writePublishState(statePath, state);
  const failure = (error, what) =>
    apiFailure(error, what, { fresh: options.new === true });
  const client = guestSitesClient({
    api,
    fetch: deps.fetch,
    sleep,
    log,
    partBytes: deps.partBytes,
  });
  let previousUrl = null;
  let current = null;
  if (state && state.api !== api) {
    notices.push(
      "The link saved next to this deck belongs to another server, so this publish makes a new link.",
    );
    state = null;
  }
  if (state?.site) {
    let dead = false;
    try {
      current = await client.status(state.site.id, state.site.edit_capability);
    } catch (error) {
      if (error instanceof GuestApiError && error.code === CLAIMED_CODE)
        throw claimedError();
      if (error instanceof GuestApiError && DEAD_SITE_CODES.has(error.code))
        dead = true;
      else throw failure(error, "reading the saved link");
    }
    if (current && ["claiming", "claimed"].includes(current.state))
      throw claimedError();
    if (current && current.state !== "active") dead = true;
    if (dead) {
      previousUrl = state.site.live_url;
      notices.push(
        `The earlier link (${previousUrl}) has expired or was deleted, so the deck goes to a new link. Share the new one.`,
      );
      state = null;
      current = null;
    }
  }
  state ??= { version: STATE_VERSION, api };
  if (!state.site) {
    // Saved before the request, so a drop after the server made the site
    // finds the same site on the next run.
    state.creation ??= {
      operation_id: `cw-create-${crypto.randomUUID()}`,
      retry_secret: crypto.randomUUID(),
    };
    save();
    log("publish: audit passed; making a link…");
    let created;
    try {
      created = await client.create({
        operationId: state.creation.operation_id,
        retrySecret:
          state.creation.retry_secret_accepted === false
            ? null
            : state.creation.retry_secret,
        ownerEmail: email,
      });
    } catch (error) {
      throw failure(error, "making the link");
    }
    const site = created.site;
    state.creation.retry_secret_accepted = created.retrySecretAccepted;
    let liveUrl;
    try {
      liveUrl = checkOrigin(site.public_url);
    } catch (error) {
      throw new WrappedError(`publish stopped: ${error.message}`);
    }
    state.site = {
      id: site.guest_id,
      hostname: site.hostname,
      live_url: liveUrl,
      manage_url: site.manage_url,
      edit_capability: site.edit_capability,
      manage_capability: site.manage_capability,
      expires_at: site.expires_at,
    };
    save();
    current = site;
  }
  const siteId = state.site.id;
  const capability = state.site.edit_capability;
  const origin = state.site.live_url;

  // 5. Upload, complete and publish one release; resume an earlier run's
  // upload when its archives are the same bytes.
  const release = async (withVideos) => {
    const { hosted, files } = siteFiles(origin, withVideos);
    const hostedAudit = auditHosted(hosted, origin);
    if (!hostedAudit.ok) return { audit: hostedAudit };
    const archives = siteArchives({ origin, files });
    // An earlier run had these videos refused and stopped while it put the
    // deck up alone: finish that instead of offering the videos again.
    if (
      withVideos &&
      state.videos_refused === archives.outputSha256 &&
      state.upload &&
      !state.upload.finished &&
      state.upload.with_videos === false
    )
      return { refused: true };
    const what = withVideos
      ? [
          "deck",
          cuts.length && `${cuts.length} video${cuts.length === 1 ? "" : "s"}`,
          hasCover && "cover",
        ]
          .filter(Boolean)
          .join(", ")
      : "deck";
    let fresh = false;
    for (;;) {
      const generation = current.generation;
      let up = state.upload;
      // A run that stopped after its release went live (the answer lost, or
      // the run cut off while it waited for the link) left nothing to do but
      // wait: the server already serves this release.
      if (
        up?.release_id &&
        !up.finished &&
        current.release_id === up.release_id &&
        up.source_sha256 === archives.sourceSha256 &&
        up.output_sha256 === archives.outputSha256
      ) {
        up.published = true;
        save();
        return { published: current, files };
      }
      // A release made but not yet published is publishable at the
      // generation it was made for: if an earlier run's publish went
      // through and only its answer was lost, the same operation answers
      // with that result, even though the generation has moved since.
      const madeRelease = Boolean(up?.release_id) && !up.published;
      if (
        !up ||
        up.published ||
        (!madeRelease && up.generation !== generation) ||
        up.source_sha256 !== archives.sourceSha256 ||
        up.output_sha256 !== archives.outputSha256
      ) {
        up = state.upload = {
          operation_id: `cw-${crypto.randomUUID()}`,
          generation,
          source_sha256: archives.sourceSha256,
          output_sha256: archives.outputSha256,
          with_videos: withVideos,
        };
        save();
      }
      try {
        if (!up.upload_id) {
          const begun = await client.beginUpload(siteId, capability, {
            operation_id: `${up.operation_id}-begin`,
            expected_generation: generation,
            source_adapter: "static_html_v1",
            source_archive_bytes: archives.source.length,
            output_archive_bytes: archives.output.length,
            source_bytes: archives.sourceBytes,
            output_bytes: archives.outputBytes,
            source_sha256: archives.sourceSha256,
            output_sha256: archives.outputSha256,
          });
          up.upload_id = begun.upload_id;
          save();
        }
        if (!up.release_id) {
          log(
            `publish: uploading ${what} (${megabytes(archives.output.length)})…`,
          );
          try {
            await client.sendArchive(
              siteId,
              capability,
              up.upload_id,
              "source",
              archives.source,
            );
            await client.sendArchive(
              siteId,
              capability,
              up.upload_id,
              "output",
              archives.output,
            );
          } catch (error) {
            // An earlier run may have completed this upload already; then
            // completing it again answers with that run's release.
            if (
              !(error instanceof GuestApiError) ||
              error.code !== "guest_upload_stale"
            )
              throw error;
          }
          let done;
          for (let tries = 1; ; tries += 1) {
            try {
              done = await client.complete(siteId, capability, up.upload_id, {
                operation_id: `${up.operation_id}-complete`,
                expected_generation: generation,
              });
              break;
            } catch (error) {
              if (
                !(error instanceof GuestApiError) ||
                error.code !== "guest_upload_not_ready" ||
                tries >= NOT_READY_TRIES
              )
                throw error;
              if (tries === 1)
                log(
                  "publish: the server is still storing the upload; asking again…",
                );
              await sleep(NOT_READY_WAIT_MS);
            }
          }
          up.release_id = done.release_id;
          up.artifact_sha = done.artifact_sha;
          save();
        }
        const published = await client.publish(siteId, capability, {
          operation_id: `${up.operation_id}-publish`,
          expected_generation: up.generation,
          release_id: up.release_id,
          artifact_sha: up.artifact_sha,
        });
        up.published = true;
        save();
        return { published, files };
      } catch (error) {
        if (
          !fresh &&
          error instanceof GuestApiError &&
          STALE_UPLOAD_CODES.has(error.code)
        ) {
          fresh = true;
          state.upload = null;
          save();
          current = await client.status(siteId, capability);
          continue;
        }
        if (error instanceof GuestApiError && error.code === CLAIMED_CODE)
          throw claimedError();
        if (
          withVideos &&
          error instanceof GuestApiError &&
          SIZE_REFUSAL_CODES.includes(error.code)
        ) {
          state.videos_refused = archives.outputSha256;
          state.upload = null;
          save();
          return { refused: true };
        }
        throw error;
      }
    }
  };

  const withVideos = cuts.length > 0 || hasCover;
  let done;
  let videosStayed = false;
  try {
    done = await release(withVideos);
    if (done.refused) {
      notices.push(
        "The server would not take the videos this time, so the link holds the deck alone. The videos stayed on this machine: post them from there.",
      );
      videosStayed = true;
      current = await client.status(siteId, capability);
      done = await release(false);
    }
  } catch (error) {
    if (error instanceof WrappedError) throw error;
    throw failure(error, "uploading");
  }
  if (done.audit)
    return { ok: false, stage: "hosted", findings: done.audit.findings };

  // 6. Wait until the server reports the release live.
  let live = null;
  for (let i = 0; i < LIVE_POLL_TRIES; i += 1) {
    let status;
    try {
      status = await client.status(siteId, capability);
    } catch (error) {
      throw failure(error, "checking the link");
    }
    if (
      status.state === "active" &&
      status.release_id === state.upload.release_id
    ) {
      live = status;
      break;
    }
    await sleep(LIVE_POLL_MS);
  }
  if (!live)
    notices.push(
      "The release is published, but the server has not reported it live yet: open the link in a minute.",
    );
  const uploaded = Object.keys(done.files).sort();
  state.site.expires_at =
    (live ?? done.published).expires_at ?? state.site.expires_at;
  state.published = {
    release_id: state.upload.release_id,
    files: uploaded,
  };
  state.upload.finished = true;
  save();
  return {
    ok: true,
    live_url: `${origin}/`,
    manage_url: state.site.manage_url,
    expires_at: state.site.expires_at,
    link_changed: previousUrl !== null,
    previous_url: previousUrl,
    files: uploaded,
    videos: videosStayed ? [] : cuts,
    videos_stayed_local: videosStayed,
    web_copies: videosStayed ? [] : webCopies,
    notices,
    state_file: statePath,
  };
}

/** "Dec 23, 2026" in this machine's time zone. */
function expiryDate(iso) {
  const at = new Date(iso);
  return Number.isNaN(at.getTime())
    ? String(iso)
    : at.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
}

// ----------------------------------------------------------------------- CLI

const BOOLEAN_FLAGS = new Set([
  "gh",
  "contributions",
  "json",
  "split-by-group",
  "fresh",
  "help",
  "print-score",
  "no-sound",
  "no-credit",
  "no-music",
  "new",
  "new-music",
]);
const REPEATABLE = new Set([
  "group",
  "layer",
  "add",
  "agent-history",
  "history-ignore",
  "agent-dirs",
]);
/** Flags that stand alone or take a value: `--agent-history [file.jsonl]`. */
const OPTIONAL_VALUE = new Set(["agent-history"]);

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
    else if (
      OPTIONAL_VALUE.has(key) &&
      (argv[i + 1] === undefined || argv[i + 1].startsWith("--"))
    )
      value = true;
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
            [--gh | --gh-fixture f.json | --stats-export f.json [--contributions]] [--fresh] [--author emails,handles] [--timezone tz]
            [--group name=selector[:full|generalized|metrics-only]]... [--default-privacy mode]
            [--redact-terms a,b] [--layer '<glob>=<layer>']... [--agent-history [export.jsonl]]...
            [--history-ignore patterns.txt]... [--agent-dirs <folder or glob>]...
  sanitize  --run-dir <dir> [--split-by-group]
  media     --run-dir <dir> [--max-per-build 3] [--approve id,id] [--gh-fixture f.json | --stats-export f.json]
            [--add build=file[,build=file]]...   (your own png, jpg, webp, gif, mp4, webm or mov)
  render    --stats <deck-stats.json> --out <dist> [--stories stories.json] [--name N] [--year YYYY] [--no-sound] [--no-credit]
            [--mood m | --style style.json] [--seed n | --new-music]
  audit     --html <index.html> --stats <deck-stats.json> [--manifest m.json] [--json]
  video     --html <index.html> --stats <deck-stats.json> --out <dir> [--manifest m.json]
            [--media-manifest m.json] [--cuts full,short,feed]
            [--audio <file> | --no-music | --mood m | --style style.json] [--seed n] [--score score.json]
            [--chrome <path>] [--fps 30]
  publish   --html <index.html> --stats <deck-stats.json> [--videos <dir>] [--email you@example.com]
            [--new] [--json] [--api <url>] [--manifest m.json] [--media-manifest m.json]
  music     --html <index.html> --out <file.wav> [--cut full|short|deck] [--mood bright|warm|night|punchy]
            [--style style.json] [--seed n] [--score score.json] [--print-score]
  music     --print-style bright|warm|night|punchy   (a built-in mood as a style file to start your own from)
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
        const raw = collect(options, {
          log: (l) => stderr.write(`${l}\n`),
          ...deps,
        });
        say(
          `Wrote ${path.join(options.out, "raw_context.json")} (local only): ${raw.repos.length} repos, ${raw.prs.length} merged PRs, ${raw.commits.length} commits, ${raw.builds.length} candidate builds, ${raw.contributions ? `${raw.contributions.total} GitHub contributions, ` : ""}cutoff ${raw.cutoff}.${raw.agent_history ? ` Wrote ${path.join(options.out, AGENT_HISTORY_FILE)} (local only): ${raw.agent_history.messages} of your messages to agents in ${raw.agent_history.sessions} sessions.` : ""}`,
        );
        return 0;
      }
      case "sanitize": {
        const result = sanitize(options);
        for (const w of result.warnings) stderr.write(`warning: ${w}\n`);
        for (const e of result.editions) {
          say(`edition ${e.slug}: ${e.scope_line} -> ${e.dir}`);
          for (const w of e.warnings ?? [])
            stderr.write(`warning: edition ${e.slug}: ${w}\n`);
        }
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
        const result = render(options, deps);
        for (const w of result.warnings) stderr.write(`warning: ${w}\n`);
        say(
          `Wrote ${result.html} (${result.slides} slides). Run audit before sharing it.`,
        );
        if (result.music)
          say(
            `Music: ${result.music.style ? "your own style" : `mood ${result.music.mood}`}, ${result.music.key} ${result.music.mode}, ${result.music.bpm} bpm, seed ${result.music.seed}. Re-rendering into the same --out keeps it; --new-music draws another.`,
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
            `Music, ${cut} cut: original score, ${m.style ? "your own style" : m.mood}, ${m.key} ${m.mode}, seed ${m.seed}, ${m.lufs.toFixed(1)} LUFS before encoding. Another take: --seed <n>, --mood or --style; none: --no-music.`,
          );
        say(
          "These files stay on this machine. Watch and listen to each one before posting it.",
        );
        return 0;
      }
      case "publish": {
        const result = await publish(options, {
          log: (l) => stderr.write(`${l}\n`),
          ...deps,
        });
        if (!result.ok) {
          const what =
            result.stage === "caption"
              ? "the caption built from the deck"
              : result.stage === "hosted"
                ? "the copy of the deck that would go online"
                : "the deck";
          if (options.json)
            say(
              JSON.stringify(
                { ok: false, stage: result.stage, findings: result.findings },
                null,
                2,
              ),
            );
          else {
            say(
              `publish refused: ${what} failed the leak audit with ${result.findings.length} finding(s). Nothing was sent.`,
            );
            for (const f of result.findings)
              say(
                `  [${f.check}/${f.rule}] ${f.media_id ? `media ${f.media_id}: ` : ""}${f.match} at ${f.where} (${f.detail})`,
              );
          }
          return AUDIT_FAIL_EXIT;
        }
        if (options.json) {
          say(
            JSON.stringify(
              {
                ok: true,
                live_url: result.live_url,
                manage_url: result.manage_url,
                manage_url_is_private: true,
                expires_at: result.expires_at,
                link_changed: result.link_changed,
                previous_url: result.previous_url,
                files: result.files,
                videos: result.videos,
                videos_stayed_local: result.videos_stayed_local,
                web_copies: result.web_copies,
                notices: result.notices,
                state_file: result.state_file,
              },
              null,
              2,
            ),
          );
          return 0;
        }
        for (const n of result.notices) say(n);
        say(`Live:    ${result.live_url}`);
        say(
          `Manage:  ${result.manage_url}  (private: it controls the link; keep it to yourself)`,
        );
        say(
          `Live until ${expiryDate(result.expires_at)}. Sign in from the Manage link to keep it for free.`,
        );
        if (result.link_changed)
          say("This is a new link: share it in place of the old one.");
        say(
          `Run publish again after a new render to update the same link. ${path.basename(result.state_file)} next to the deck holds its private keys: it stays on this machine.`,
        );
        return 0;
      }
      case "music": {
        if (options["print-style"] !== undefined) {
          say(formatStyle(printStyle(String(options["print-style"]))));
          return 0;
        }
        const result = music(options, deps);
        if (result.warning) stderr.write(`warning: ${result.warning}\n`);
        if (options["print-score"]) say(formatScore(result.score));
        if (result.file)
          (options["print-score"]
            ? stderr.write.bind(stderr)
            : (l) => say(l.trimEnd()))(
            `Wrote ${result.file}: ${(result.durationMs / 1000).toFixed(1)} s, ${result.sampleRate / 1000} kHz stereo, ${result.lufs.toFixed(1)} LUFS, peak ${result.peakDb.toFixed(1)} dBFS (${soundName(result.score)}, ${result.score.key} ${result.score.mode}, seed ${result.score.seed}).\n`,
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

/**
 * Whether Node was started on this file. Compared through real paths: on
 * macOS /tmp and the temp folder are symlinks, and a skill cloned there must
 * still run its command.
 */
export function isEntryScript(argv1, file = __filename) {
  if (!argv1) return false;
  try {
    return fs.realpathSync(argv1) === fs.realpathSync(file);
  } catch {
    return path.resolve(argv1) === file;
  }
}

if (isEntryScript(process.argv[1])) {
  exitWhenSettled(runCli(process.argv.slice(2)));
}
