/**
 * `collect --agent-history`: the person's own typed messages to their coding
 * agents for one year, merged from every source into agent_history.json.
 *
 * Sources:
 *   - Claude Code: <claude home>/projects/<project>/<session>.jsonl
 *   - Codex: <codex home>/sessions/**\/*.jsonl
 *   - export files (`--agent-history <file.jsonl>`), one JSON object a line:
 *     {"v":1,"type":"message","at":"<ISO>","session":"<id>","source":"<s>","text":"…"}
 *     A line without `type` is a message; lines of other types (`session`,
 *     `usage`) are counted by type and left for the readers that use them.
 *
 * Only words the person typed are kept: tool results, meta and system
 * notices, command wrappers, resumed-session summaries and machine briefs
 * are dropped, as are every message of a session an agent or program drove
 * and any long start that many sessions share (a template an automation or
 * a platform wrote). agent_history.json is LOCAL ONLY: it holds the person's own
 * words, so it never goes into a deck, a publish or a commit.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { inAgentWorkspace } from "./models.mjs";

export const AGENT_HISTORY_FILE = "agent_history.json";
export const AGENT_HISTORY_KIND = "code-wrapped-agent-history";
export const AGENT_HISTORY_VERSION = 1;
/** A message longer than this is a pasted brief or log, not something typed. */
export const BRIEF_MAX_CHARS = 4000;

/**
 * Starts of text that a tool, a harness or a platform wrote into the
 * person's turn. Compared case-sensitively after leading space is trimmed.
 */
export const PLATFORM_NOTICE_PREFIXES = Object.freeze([
  "You are ",
  "<system-reminder>",
  "<command-name>",
  "<command-message>",
  "<command-args>",
  "<local-command-stdout>",
  "<local-command-stderr>",
  "<local-command-caveat>",
  "<bash-input>",
  "<bash-stdout>",
  "<bash-stderr>",
  "<task-notification>",
  "<user-prompt-submit-hook>",
  "<environment_context>",
  "<user_instructions>",
  "<user_shell_command>",
  "<turn_aborted>",
  "# AGENTS.md instructions",
  "Caveat: The messages below were generated",
  "This session is being continued",
  "[Request interrupted",
  "Base directory for this skill:",
  "[AGENT QUESTION]",
  "[AGENT DONE]",
  "Stop hook feedback:",
  "[Image:",
  "[Usage limit reached",
  "Your claude.ai usage limit",
]);

const REMINDER_RE = /<system-reminder>[\s\S]*?<\/system-reminder>/g;

/** An opening lowercase tag, `<word_or-word` then `>` or a space: a harness's wrapper. */
const TAG_LED_RE = /^<[a-z][a-z0-9_-]*[\s>]/;
/** An opening bracketed header, `[` then 2 to 40 characters then `]`. */
const BRACKET_LED_RE = /^\[[^\]\n]{2,40}\]/;
/** A bracket-led message longer than this is a notice; a shorter one ("[wip] fix it") is typed. */
export const BRACKET_NOTICE_MIN_CHARS = 120;

function isJsonObject(t) {
  if (!t.startsWith("{") || !t.endsWith("}")) return false;
  try {
    const v = JSON.parse(t);
    return Boolean(v) && typeof v === "object" && !Array.isArray(v);
  } catch {
    return false;
  }
}

/**
 * Why a typed-looking message is not the person's own words, or null. Only
 * generic shapes live here: the agents' own notices, a tag-led message, a
 * long bracket-led one and a bare JSON object. One tool's notice wording is
 * the person's to add, with `ignore` (a `--history-ignore` file's patterns).
 */
export function machineTextReason(text, { ignore = [] } = {}) {
  const t = String(text ?? "").trim();
  if (!t) return "empty";
  if (t.length > BRIEF_MAX_CHARS) return "brief";
  for (const prefix of PLATFORM_NOTICE_PREFIXES)
    if (t.startsWith(prefix)) return prefix === "You are " ? "brief" : "notice";
  if (t === "Tool loaded.") return "notice";
  if (TAG_LED_RE.test(t)) return "notice";
  if (BRACKET_LED_RE.test(t) && t.length > BRACKET_NOTICE_MIN_CHARS)
    return "notice";
  if (isJsonObject(t)) return "notice";
  for (const pattern of ignore) if (pattern.test(t)) return "notice";
  return null;
}

/**
 * A `--history-ignore` file: one regular expression a line, matched against
 * the start of each message; blank lines and `#` comments are skipped.
 * Returns the patterns and the numbers of the lines that do not compile.
 */
export function parseHistoryIgnore(text) {
  const patterns = [];
  const invalid = [];
  String(text ?? "")
    .split(/\r?\n/)
    .forEach((raw, i) => {
      const line = raw.trim();
      if (!line || line.startsWith("#")) return;
      try {
        patterns.push(new RegExp(`^(?:${line})`));
      } catch {
        invalid.push(i + 1);
      }
    });
  return { patterns, invalid };
}

const toSlash = (p) => String(p).replace(/\\/g, "/").replace(/\/+$/, "");

/** A glob (`*`, `**`, `?`) as a regex over a whole slash path. */
function globRegex(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      re += ".*";
      i++;
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

/**
 * Whether `cwd` is under one of `dirs` (`--agent-dirs`: folders or globs,
 * `~` for the home folder): the folder itself or anything below it.
 */
export function underAgentDirs(cwd, dirs, { home = os.homedir() } = {}) {
  if (typeof cwd !== "string" || !cwd || !dirs?.length) return false;
  const target = toSlash(cwd);
  const ancestors = [];
  for (let p = target; p; p = p.slice(0, Math.max(0, p.lastIndexOf("/"))))
    ancestors.push(p);
  return dirs.some((dir) => {
    const d = toSlash(String(dir).replace(/^~(?=$|[\\/])/, () => home));
    if (!d) return false;
    const re = globRegex(d);
    return ancestors.some((a) => re.test(a));
  });
}

/** How many leading characters, whitespace collapsed, make a template's key. */
export const TEMPLATE_PREFIX_CHARS = 30;
/** A start is a template once it opens messages in this many sessions… */
export const TEMPLATE_MIN_SESSIONS = 20;
/** …and those messages run this long at the median: a short reply stays. */
export const TEMPLATE_MIN_MEDIAN_CHARS = 120;

/**
 * A message's template key: its first TEMPLATE_PREFIX_CHARS, whitespace
 * collapsed and every run of digits read as `#`, so "has 3 unread" and
 * "has 12 unread" share one.
 */
export function templateKey(text) {
  return String(text ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\d+/g, "#")
    .slice(0, TEMPLATE_PREFIX_CHARS);
}

/**
 * The template keys among `messages`: starts that open messages in at least
 * TEMPLATE_MIN_SESSIONS sessions whose median length is at least
 * TEMPLATE_MIN_MEDIAN_CHARS. An automation's fixed prompt, or a notice no
 * rule names, repeats so; a short reply the person repeats does not.
 */
export function templateKeys(messages) {
  const groups = new Map();
  for (const m of messages) {
    const key = templateKey(m.text);
    const g = groups.get(key) ?? { sessions: new Set(), lengths: [] };
    g.sessions.add(m.session);
    g.lengths.push(m.text.length);
    groups.set(key, g);
  }
  const keys = new Set();
  for (const [key, g] of groups) {
    if (g.sessions.size < TEMPLATE_MIN_SESSIONS) continue;
    const sorted = g.lengths.sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    const median =
      sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    if (median >= TEMPLATE_MIN_MEDIAN_CHARS) keys.add(key);
  }
  return keys;
}

const isIso = (at) =>
  typeof at === "string" && !Number.isNaN(new Date(at).getTime());

function jsonLines(text) {
  const out = [];
  for (const line of String(text ?? "").split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      out.push(undefined);
    }
  }
  return out;
}

function tally(skipped, reason, n = 1) {
  skipped[reason] = (skipped[reason] ?? 0) + n;
}

/**
 * One Claude Code session file. Keeps user turns of plain text: no tool
 * results, no `isMeta`, no sidechain (a subagent's prompt), no compact
 * summary, no system reminder or command wrapper. `model` is the model of
 * the session's first assistant turn ({ model, at, session, cwd }), or null;
 * `cwd` (the folder it ran in, or null) never leaves this machine's memory.
 * A transcript an agent or program drove keeps no messages (`agent-session`)
 * and its model as before: a sub-agent's (sidechain) transcript, or one whose
 * `entrypoint` starts with "sdk-" (`claude -p` and the SDKs; "cli" and any
 * other value stay). `agent` says so; `cwd` is the first folder a turn
 * names, for readAgentHistory's folder rules.
 */
export function parseClaudeCodeSession(text, { session = null } = {}) {
  const messages = [];
  const skipped = {};
  let model = null;
  let cwd = null;
  let sidechainFile = null;
  let sdk = false;
  let sidechainRows = 0;
  for (const line of String(text ?? "").split(/\r?\n/)) {
    // Cheap pre-filter: assistant turns and tool output dwarf the rest, so
    // only the first assistant turn is parsed, for its model.
    const wantModel = model === null && line.includes('"assistant"');
    if (!wantModel && !line.includes('"user"')) continue;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      tally(skipped, "malformed");
      continue;
    }
    if (row?.type === "assistant" || row?.type === "user") {
      if (cwd === null && typeof row.cwd === "string") cwd = row.cwd;
      if (sidechainFile === null) sidechainFile = row.isSidechain === true;
      if (
        typeof row.entrypoint === "string" &&
        row.entrypoint.startsWith("sdk-")
      )
        sdk = true;
    }
    if (row?.type === "assistant") {
      const id = row.message?.model;
      // "<synthetic>" marks a turn the harness wrote, not a model's.
      if (
        model === null &&
        !row.isSidechain &&
        typeof id === "string" &&
        id.trim() &&
        id !== "<synthetic>" &&
        isIso(row.timestamp) &&
        (row.sessionId ?? session)
      )
        model = {
          model: id.trim(),
          at: row.timestamp,
          session: String(row.sessionId ?? session),
          cwd: typeof row.cwd === "string" ? row.cwd : null,
        };
      continue;
    }
    if (row?.type !== "user" || row.message?.role !== "user") continue;
    if (row.isSidechain) {
      sidechainRows += 1;
      continue;
    }
    if (row.isMeta || row.isCompactSummary) {
      tally(skipped, "meta");
      continue;
    }
    if (row.toolUseResult !== undefined) {
      tally(skipped, "tool");
      continue;
    }
    // Newer files say who wrote the turn; anything but a person is harness
    // text (task notifications, hook feedback). Older files carry no origin
    // and fall back to the notice prefixes.
    if (row.origin && row.origin.kind !== "human") {
      tally(skipped, "harness");
      continue;
    }
    const content = row.message.content;
    let words;
    if (typeof content === "string") words = content;
    else if (Array.isArray(content)) {
      if (content.some((b) => b?.type === "tool_result")) {
        tally(skipped, "tool");
        continue;
      }
      words = content
        .filter((b) => b?.type === "text" && typeof b.text === "string")
        .map((b) => b.text)
        .filter((t) => !machineTextReason(t.replace(REMINDER_RE, "")))
        .join("\n");
    } else continue;
    words = String(words).replace(REMINDER_RE, "").trim();
    const reason = machineTextReason(words);
    if (reason) {
      tally(skipped, reason);
      continue;
    }
    const at = row.timestamp;
    const id = row.sessionId ?? session;
    if (!isIso(at) || !id) {
      tally(skipped, "malformed");
      continue;
    }
    messages.push({
      at,
      session: String(id),
      source: "claude-code",
      text: words,
    });
  }
  const agent = sidechainFile === true || sdk;
  if (sidechainRows)
    tally(skipped, agent ? "agent-session" : "meta", sidechainRows);
  if (agent && messages.length)
    tally(skipped, "agent-session", messages.length);
  return { messages: agent ? [] : messages, skipped, model, agent, cwd };
}

const CODEX_WRAPPERS = [
  "<environment_context>",
  "<user_instructions>",
  "# AGENTS.md instructions",
];

/**
 * One Codex session (rollout) file, in either the current shape
 * ({timestamp, type, payload}) or the early one (a header line, then bare
 * items). The person's words are the `user_message` events when the file
 * has them, else the user `message` items without the harness's wrappers.
 * `model` is the first turn context's model ({ model, at, session, cwd }), or
 * null. A session a program or agent drove keeps no messages
 * (`agent-session`) and its model: a non-interactive run (`source` "exec",
 * which `codex exec` and the SDK write, or an `originator` ending in exec)
 * and a sub-agent thread (`source` an object with a `subagent` key). A plain
 * `source` such as "cli" or "vscode" stays. `agent` says so, and `cwd` is the
 * session's folder.
 */
export function parseCodexSession(text, { session = null } = {}) {
  const rows = jsonLines(text);
  const skipped = {};
  let id = session;
  let started = null;
  let cwd = null;
  let exec = false;
  let turn = null;
  const events = [];
  const items = [];
  for (const row of rows) {
    if (row === undefined) {
      tally(skipped, "malformed");
      continue;
    }
    if (!row || typeof row !== "object") continue;
    const payload = row.payload ?? row;
    if (row.type === "session_meta") {
      id = payload.id ?? id;
      started = payload.timestamp ?? row.timestamp ?? started;
      if (typeof payload.cwd === "string") cwd = payload.cwd;
      const source = payload.source;
      if (
        /(?:^|_)exec$/i.test(String(payload.originator ?? "")) ||
        source === "exec" ||
        (source !== null &&
          typeof source === "object" &&
          !Array.isArray(source) &&
          Object.keys(source).some((k) => k.toLowerCase() === "subagent"))
      )
        exec = true;
      continue;
    }
    if (!row.type && row.id && row.timestamp && !row.role) {
      id = row.id ?? id;
      started = row.timestamp;
      continue;
    }
    const at = row.timestamp ?? null;
    if (
      row.type === "turn_context" &&
      turn === null &&
      typeof payload.model === "string" &&
      payload.model.trim()
    ) {
      turn = { model: payload.model.trim(), at };
      if (cwd === null && typeof payload.cwd === "string") cwd = payload.cwd;
      continue;
    }
    if (row.type === "event_msg" && payload.type === "user_message") {
      events.push({ at, text: String(payload.message ?? "") });
      continue;
    }
    if (payload.type === "message" && payload.role === "user") {
      const words = (Array.isArray(payload.content) ? payload.content : [])
        .filter((b) => b?.type === "input_text" && typeof b.text === "string")
        .map((b) => b.text)
        .filter((t) => !CODEX_WRAPPERS.some((w) => t.trim().startsWith(w)))
        .join("\n");
      items.push({ at, text: words });
    }
  }
  const messages = [];
  for (const m of events.length ? events : items) {
    const words = m.text.trim();
    const reason = machineTextReason(words);
    if (reason) {
      tally(skipped, reason);
      continue;
    }
    const at = m.at ?? started;
    if (!isIso(at) || !id) {
      tally(skipped, "malformed");
      continue;
    }
    messages.push({ at, session: String(id), source: "codex", text: words });
  }
  const turnAt = turn?.at ?? started;
  const model =
    turn && id && isIso(turnAt)
      ? { model: turn.model, at: turnAt, session: String(id), cwd }
      : null;
  if (exec && messages.length) tally(skipped, "agent-session", messages.length);
  return { messages: exec ? [] : messages, skipped, model, agent: exec, cwd };
}

/**
 * The records of an export file, each with its `type` (a missing one means
 * `message`). `skipped` counts lines that are not JSON objects of version 1.
 * Readers of other types (`session`, `usage`) start from here.
 */
export function exportRecords(text) {
  const records = [];
  let skipped = 0;
  for (const row of jsonLines(text)) {
    if (!row || typeof row !== "object" || Array.isArray(row) || row.v !== 1) {
      skipped += 1;
      continue;
    }
    records.push({ ...row, type: row.type ?? "message" });
  }
  return { records, skipped };
}

/**
 * An export file's messages: { messages, skipped, other, lines }. `skipped`
 * counts malformed lines only (not JSON, not v1, a message with no `at`,
 * `session` or `text`); `other` counts lines of other types by type, and
 * `lines` holds them for their readers (agent/models.mjs). `source` is the
 * line's own, else the option's.
 */
export function parseAgentHistoryExport(text, { source = "export" } = {}) {
  const { records, skipped: bad } = exportRecords(text);
  let skipped = bad;
  const other = {};
  const lines = [];
  const messages = [];
  for (const r of records) {
    if (r.type !== "message") {
      other[r.type] = (other[r.type] ?? 0) + 1;
      lines.push(r);
      continue;
    }
    if (
      !isIso(r.at) ||
      typeof r.session !== "string" ||
      !r.session ||
      typeof r.text !== "string" ||
      !r.text.trim()
    ) {
      skipped += 1;
      continue;
    }
    messages.push({
      at: r.at,
      session: r.session,
      source: typeof r.source === "string" && r.source ? r.source : source,
      text: r.text.trim(),
    });
  }
  return { messages, skipped, other, lines };
}

/** The default homes, honouring CLAUDE_CONFIG_DIR and CODEX_HOME. */
export function agentHomes({ env = process.env, home = os.homedir() } = {}) {
  return {
    claude: env.CLAUDE_CONFIG_DIR || path.join(home, ".claude"),
    codex: env.CODEX_HOME || path.join(home, ".codex"),
  };
}

function listJsonl(dir, { depth, notBefore }) {
  const out = [];
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (depth > 0)
        out.push(...listJsonl(full, { depth: depth - 1, notBefore }));
    } else if (e.isFile() && e.name.endsWith(".jsonl")) {
      // A file last written before the year began holds nothing from it.
      try {
        if (fs.statSync(full).mtimeMs >= notBefore) out.push(full);
      } catch {
        // vanished while listing
      }
    }
  }
  return out.sort();
}

/** Claude Code's session files: one folder per project, one file per session. */
export function claudeCodeFiles(claudeHome, { notBefore = 0 } = {}) {
  const root = path.join(claudeHome, "projects");
  const out = [];
  let projects = [];
  try {
    projects = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const p of projects)
    if (p.isDirectory())
      out.push(...listJsonl(path.join(root, p.name), { depth: 0, notBefore }));
  return out.sort();
}

/** Codex's session files, at any depth under sessions/ (YYYY/MM/DD today). */
export function codexFiles(codexHome, { notBefore = 0 } = {}) {
  return listJsonl(path.join(codexHome, "sessions"), { depth: 6, notBefore });
}

const normalize = (text) => text.replace(/\s+/g, " ").trim().toLowerCase();
/** Two copies of one message seen by two sources land this close together. */
const CROSS_SOURCE_MS = 2 * 60 * 1000;
/**
 * A message ties two sessions together (`links`) only when it has at least
 * this many words: "continue" or "commit and push" typed into two sessions
 * at once says nothing about them being one.
 */
export const LINK_MIN_WORDS = 5;

/** Monday-start week of the year; week 0 holds January 1. */
export function weekOfYear(year, date) {
  const [y, m, d] = date.split("-").map(Number);
  const doy = Math.round(
    (Date.UTC(y, m - 1, d) - Date.UTC(year, 0, 1)) / 864e5,
  );
  const offset = (new Date(Date.UTC(year, 0, 1)).getUTCDay() + 6) % 7;
  return Math.floor((doy + offset) / 7);
}

/** The reasons `collect` reports a count for, in its order. */
export const DROP_REASONS = Object.freeze([
  "notice",
  "brief",
  "template",
  "agent-session",
]);

/**
 * Reads every source and merges the year's messages into one history.
 * `zone` maps an ISO time to local parts ({year, date}). `claude` and `codex`
 * are the homes to read (null skips one), `files` the export files.
 * Alongside the messages it keeps, unfiltered, each transcript's model
 * ({ at, session, source, model, cwd }), each export's non-message lines,
 * and `links`: pairs of session ids from two sources that share a message
 * of LINK_MIN_WORDS or more words within two minutes, so one session seen
 * twice can count once. All of it is for agent/models.mjs, so no file is read twice.
 * `ignore` holds the person's own notice patterns (parseHistoryIgnore), and
 * `agentDirs` the folders (or globs) where their tools run agents: every
 * message of a transcript there is dropped as `agent-session`. After the
 * per-message rules and the dedupe, a message whose start is a template
 * (templateKeys) is dropped too. `dropped` totals, over every
 * source, the messages dropped for each of DROP_REASONS: counts only.
 */
export function readAgentHistory({
  year,
  zone,
  claude = null,
  codex = null,
  files = [],
  ignore = [],
  agentDirs = [],
  home = os.homedir(),
  readFile = (f) => fs.readFileSync(f, "utf8"),
}) {
  const notBefore = Date.UTC(year, 0, 1) - 864e5;
  const origins = [];
  if (claude)
    origins.push({
      source: "claude-code",
      files: claudeCodeFiles(claude, { notBefore }),
      parse: (text, file) =>
        parseClaudeCodeSession(text, {
          session: path.basename(file, ".jsonl"),
        }),
    });
  if (codex)
    origins.push({
      source: "codex",
      files: codexFiles(codex, { notBefore }),
      parse: (text, file) =>
        parseCodexSession(text, { session: path.basename(file, ".jsonl") }),
    });
  for (const file of files)
    origins.push({
      source: `export:${path.basename(file)}`,
      files: [file],
      required: true,
      parse: (text) => parseAgentHistoryExport(text),
    });

  const kept = [];
  const transcripts = [];
  const lines = [];
  const links = [];
  const seenInSession = new Set();
  const seenText = new Map();
  const sources = [];
  for (const [o, origin] of origins.entries()) {
    const report = {
      source: origin.source,
      files: origin.files.length,
      read: 0,
      messages: 0,
      outside_year: 0,
      duplicates: 0,
      skipped: {},
    };
    for (const file of origin.files) {
      let text;
      try {
        text = readFile(file);
      } catch (error) {
        if (origin.required)
          throw new Error(`--agent-history ${file}: ${error.message}`);
        continue;
      }
      report.read += 1;
      const parsed = origin.parse(text, file);
      if (parsed.model)
        transcripts.push({ ...parsed.model, source: origin.source });
      if (parsed.lines) lines.push(...parsed.lines);
      const skipped = parsed.skipped;
      if (typeof skipped === "number") {
        if (skipped)
          report.skipped.malformed = (report.skipped.malformed ?? 0) + skipped;
      } else
        for (const [k, v] of Object.entries(skipped))
          report.skipped[k] = (report.skipped[k] ?? 0) + v;
      // A transcript that ran in an agent tool's folder: the workspace
      // models.mjs knows, or one the person named with --agent-dirs.
      const agentCwd =
        !parsed.agent &&
        (inAgentWorkspace(parsed.cwd) ||
          underAgentDirs(parsed.cwd, agentDirs, { home }));
      if (agentCwd && parsed.messages.length)
        tally(report.skipped, "agent-session", parsed.messages.length);
      for (const parsedMessage of agentCwd ? [] : parsed.messages) {
        // Every source gets the same reminder strip and brief and notice
        // filter, exports included.
        const m = {
          ...parsedMessage,
          text: String(parsedMessage.text).replace(REMINDER_RE, "").trim(),
        };
        const reason = machineTextReason(m.text, { ignore });
        if (reason) {
          tally(report.skipped, reason);
          continue;
        }
        const local = zone(m.at);
        if (!local || local.year !== year) {
          report.outside_year += 1;
          continue;
        }
        const key = normalize(m.text);
        const inSession = `${m.session}\u0000${key}`;
        const t = new Date(m.at).getTime();
        const twins = seenText.get(key) ?? [];
        const twin = twins.find(
          (x) => x.o !== o && Math.abs(x.t - t) <= CROSS_SOURCE_MS,
        );
        if (
          twin &&
          twin.session !== m.session &&
          key.split(" ").length >= LINK_MIN_WORDS
        )
          links.push([twin.session, m.session]);
        if (seenInSession.has(inSession) || twin) {
          report.duplicates += 1;
          continue;
        }
        seenInSession.add(inSession);
        twins.push({ o, t, session: m.session });
        seenText.set(key, twins);
        kept.push({ message: { ...m, date: local.date }, report });
        report.messages += 1;
      }
    }
    sources.push(report);
  }
  // Last, across every source: a long start many sessions share is a
  // template (an automation's fixed prompt, a notice no prefix names).
  const templates = templateKeys(kept.map((k) => k.message));
  const messages = [];
  for (const { message, report } of kept) {
    if (templates.has(templateKey(message.text))) {
      report.messages -= 1;
      tally(report.skipped, "template");
      continue;
    }
    messages.push(message);
  }
  messages.sort(
    (a, b) => a.at.localeCompare(b.at) || a.session.localeCompare(b.session),
  );
  const dropped = Object.fromEntries(DROP_REASONS.map((r) => [r, 0]));
  for (const report of sources)
    for (const r of DROP_REASONS) dropped[r] += report.skipped[r] ?? 0;
  return { messages, sources, transcripts, lines, links, dropped };
}

/** Counts only, for raw_context.json: {messages, sessions, first, last, by_week}. */
export function agentHistorySummary(history, year) {
  const messages = history.messages;
  const byWeek = [];
  for (const m of messages) {
    const w = weekOfYear(year, m.date);
    while (byWeek.length <= w) byWeek.push(0);
    byWeek[w] += 1;
  }
  return {
    messages: messages.length,
    sessions: new Set(messages.map((m) => m.session)).size,
    first: messages[0]?.date ?? null,
    last: messages.at(-1)?.date ?? null,
    by_week: byWeek,
  };
}

/**
 * The agent_history.json document. `models` (from agent/models.mjs) holds
 * one row per agent session with its model id, and the usage lines.
 */
export function agentHistoryDocument(
  history,
  { year, timezone, generatedAt, models = null },
) {
  return {
    schema_version: AGENT_HISTORY_VERSION,
    kind: AGENT_HISTORY_KIND,
    local_only: true,
    about:
      "The person's own messages to their coding agents this year, and the model behind each agent session. Read it to write focus.json; never copy a message, name, model id or number from here into a deck, a commit or a chat.",
    year,
    timezone,
    generated_at: generatedAt,
    sources: history.sources,
    summary: agentHistorySummary(history, year),
    messages: history.messages,
    models: models
      ? { sessions: models.sessions, usage: models.usage }
      : { sessions: [], usage: [] },
  };
}
