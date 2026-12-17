/**
 * deck-stats `focus`: what the person chose to work on with their agents,
 * where they went deep and what they kept asking, counted from
 * agent_history.json with the themes the agent wrote in focus.json.
 *
 * focus.json (agent-written):
 *   { "themes": [{ "id", "label", "match": ["regex", …] }, …],   // up to 8
 *     "deep": "<theme id>",
 *     "cares":  [{ "id", "label", "match": ["regex", …] }, …] }   // up to 5
 *
 * A theme or care counts the sessions where any message matches any of its
 * case-insensitive regexes. Only counts and the agent's own labels reach
 * deck-stats; every label goes through the edition's leak scan first.
 */
import { weekOfYear } from "./history.mjs";

export const FOCUS_FILE = "focus.json";
export const FOCUS_MAX_THEMES = 8;
export const FOCUS_MAX_CARES = 5;
export const FOCUS_LABEL_MAX = 28;
/** A theme or care seen in fewer sessions than this is a one-off, not a focus. */
export const FOCUS_MIN_SESSIONS = 3;
const MAX_PATTERNS = 24;
const MAX_PATTERN_CHARS = 200;
const ID_RE = /^[a-z][a-z0-9_-]{0,31}$/;
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const dayLabel = (date) =>
  `${MONTHS[Number(date.slice(5, 7)) - 1]} ${Number(date.slice(8, 10))}`;
const days = (a, b) =>
  Math.round(
    (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5,
  ) + 1;
const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/** Generic leaks a label can carry whatever the manifest holds. */
const LABEL_LEAKS = [
  [/[^\s@]+@[^\s@]+\.[a-z]{2,}/i, "an email address"],
  [
    /(?:^|\s)(?:~|\.{1,2})?\/[\w.-]|[a-z]:\\|[\w.-]+\/[\w.-]+\/[\w.-]+/i,
    "a file path",
  ],
  [/#\d/, "a pull request or issue number"],
  [/https?:|www\./i, "a web address"],
];

function fail(Err, message) {
  throw new Err(`focus.json: ${message}`);
}

function checkEntries(list, what, max, Err) {
  if (list === undefined) return [];
  if (!Array.isArray(list))
    fail(Err, `"${what}" is a list of { "id", "label", "match": [regex, …] }`);
  if (list.length > max)
    fail(Err, `at most ${max} ${what}, got ${list.length}`);
  const ids = new Set();
  return list.map((entry, k) => {
    const where = `${what}[${k}]`;
    if (!entry || typeof entry !== "object")
      fail(Err, `${where} is { "id", "label", "match": [regex, …] }`);
    const { id, label, match } = entry;
    if (typeof id !== "string" || !ID_RE.test(id))
      fail(
        Err,
        `${where}.id must be lowercase letters, digits, - or _, starting with a letter (got ${JSON.stringify(id)})`,
      );
    if (ids.has(id)) fail(Err, `two ${what} share the id "${id}"`);
    ids.add(id);
    const text = typeof label === "string" ? label.trim() : "";
    if (!text) fail(Err, `${what} "${id}" needs a label`);
    if (text.length > FOCUS_LABEL_MAX)
      fail(
        Err,
        `${what} "${id}" label "${text}" is ${text.length} characters; keep it to ${FOCUS_LABEL_MAX}`,
      );
    if (!Array.isArray(match) || !match.length || match.length > MAX_PATTERNS)
      fail(Err, `${what} "${id}" needs "match": 1 to ${MAX_PATTERNS} regexes`);
    const res = match.map((p) => {
      if (typeof p !== "string" || !p || p.length > MAX_PATTERN_CHARS)
        fail(
          Err,
          `${what} "${id}": each match is a regex string of at most ${MAX_PATTERN_CHARS} characters`,
        );
      try {
        return new RegExp(p, "i");
      } catch (error) {
        return fail(
          Err,
          `${what} "${id}": bad regex ${JSON.stringify(p)} (${error.message})`,
        );
      }
    });
    return { id, label: text, res };
  });
}

/** Validates focus.json and compiles its regexes. Throws Err naming the problem. */
export function parseFocusSpec(spec, { Err = Error } = {}) {
  if (!spec || typeof spec !== "object" || Array.isArray(spec))
    fail(
      Err,
      `write an object: { "themes": [...], "deep": "<theme id>", "cares": [...] }`,
    );
  const themes = checkEntries(spec.themes, "themes", FOCUS_MAX_THEMES, Err);
  if (!themes.length) fail(Err, `"themes" needs at least one theme`);
  const cares = checkEntries(spec.cares, "cares", FOCUS_MAX_CARES, Err);
  const deep = spec.deep ?? null;
  if (deep !== null && !themes.some((t) => t.id === deep))
    fail(Err, `"deep" is "${deep}", which is not one of the themes' ids`);
  return { themes, deep, cares };
}

/**
 * Throws when a label would leak: a hit from the edition's scanner (redact
 * terms, hidden repo and org names, emails, paths, PR numbers) or a generic
 * email, path, address or #number. `file` and `step` name where the label
 * came from and what to run again (a stories.json relabel goes to render).
 */
export function checkFocusLabel(
  label,
  where,
  { scan = null, Err = Error, file = FOCUS_FILE, step = "sanitize" } = {},
) {
  const stop = (message) => {
    throw new Err(`${file}: ${message}`);
  };
  const hits = scan ? scan(label, { where: file }) : [];
  if (hits.length)
    stop(
      `the ${where} label "${label}" names something this edition hides (${hits[0].detail}: "${hits[0].match}"). Write a generic label, then ${step} again`,
    );
  for (const [re, what] of LABEL_LEAKS)
    if (re.test(label))
      stop(
        `the ${where} label "${label}" holds ${what}. Write a generic label, then ${step} again`,
      );
}

/**
 * The deck-stats `focus` block. `messages` come from agent_history.json
 * ({date, session, text}). `warn` gets one line per theme or care dropped.
 * `asOf` is when the history was collected (YYYY-MM-DD or ISO); a streak is
 * current only when it runs to within a week of then (or of December 31).
 */
export function computeFocus({
  messages,
  spec,
  year,
  asOf = null,
  scan = null,
  warn = () => {},
  Err = Error,
}) {
  const parsed = parseFocusSpec(spec, { Err });
  for (const t of parsed.themes)
    checkFocusLabel(t.label, `theme "${t.id}"`, { scan, Err });
  for (const c of parsed.cares)
    checkFocusLabel(c.label, `care "${c.id}"`, { scan, Err });

  const sessions = new Map();
  for (const m of messages) {
    let s = sessions.get(m.session);
    if (!s) sessions.set(m.session, (s = { id: m.session, messages: [] }));
    s.messages.push(m);
  }
  const all = [...sessions.values()];
  for (const s of all) {
    s.messages.sort((a, b) => a.date.localeCompare(b.date));
    s.first = s.messages[0].date;
    s.last = s.messages.at(-1).date;
  }
  const dates = messages.map((m) => m.date).sort();
  const lastWeek = dates.length ? weekOfYear(year, dates.at(-1)) : -1;
  const hits = (res, text) => res.some((re) => re.test(text));

  const themes = [];
  const themeSessions = new Map();
  for (const t of parsed.themes) {
    const matched = all.filter((s) =>
      s.messages.some((m) => hits(t.res, m.text)),
    );
    if (matched.length < FOCUS_MIN_SESSIONS) {
      warn(
        `focus.json theme "${t.id}" matches ${matched.length} session${matched.length === 1 ? "" : "s"} (fewer than ${FOCUS_MIN_SESSIONS}), so it is left out`,
      );
      continue;
    }
    themeSessions.set(t.id, matched);
    const first = matched.map((s) => s.first).sort()[0];
    const last = matched
      .map((s) => s.last)
      .sort()
      .at(-1);
    themes.push({
      id: t.id,
      label: t.label,
      sessions: matched.length,
      messages: matched.reduce((n, s) => n + s.messages.length, 0),
      share_pct: pct(matched.length, all.length),
      first_label: dayLabel(first),
      last_label: dayLabel(last),
    });
  }
  themes.sort(
    (a, b) =>
      b.sessions - a.sessions ||
      b.messages - a.messages ||
      a.id.localeCompare(b.id),
  );

  let deep = null;
  if (parsed.deep && !themeSessions.has(parsed.deep))
    warn(
      `focus.json "deep" names "${parsed.deep}", which was left out, so the deck has no deep block`,
    );
  else if (parsed.deep) {
    const theme = themes.find((t) => t.id === parsed.deep);
    const matched = themeSessions.get(parsed.deep);
    const weekly = new Array(lastWeek + 1).fill(0);
    for (const s of matched)
      for (const m of s.messages) weekly[weekOfYear(year, m.date)] += 1;
    let streak = 0;
    for (let w = lastWeek; w >= 0 && weekly[w] > 0; w -= 1) streak += 1;
    const asOfDay = typeof asOf === "string" ? asOf.slice(0, 10) : null;
    const endWeek =
      asOfDay && asOfDay < `${year}-12-31`
        ? weekOfYear(year, asOfDay)
        : weekOfYear(year, `${year}-12-31`);
    const longest = [...matched].sort(
      (a, b) =>
        b.messages.length - a.messages.length ||
        days(a.first, a.last) - days(b.first, b.last) ||
        a.first.localeCompare(b.first),
    )[0];
    deep = {
      id: theme.id,
      label: theme.label,
      sessions: theme.sessions,
      messages: theme.messages,
      weeks_active: weekly.filter((n) => n > 0).length,
      streak_weeks: streak,
      streak_current: streak > 0 && lastWeek >= endWeek - 1,
      longest_session_messages: longest.messages.length,
      longest_session_days: days(longest.first, longest.last),
      weekly,
    };
  }

  const cares = [];
  for (const c of parsed.cares) {
    let count = 0;
    let inSessions = 0;
    for (const s of all) {
      const n = s.messages.filter((m) => hits(c.res, m.text)).length;
      count += n;
      if (n) inSessions += 1;
    }
    if (inSessions < FOCUS_MIN_SESSIONS) {
      warn(
        `focus.json care "${c.id}" matches ${inSessions} session${inSessions === 1 ? "" : "s"} (fewer than ${FOCUS_MIN_SESSIONS}), so it is left out`,
      );
      continue;
    }
    cares.push({ id: c.id, label: c.label, messages: count });
  }

  return {
    sessions: all.length,
    messages: messages.length,
    coverage: {
      first_label: dates.length ? dayLabel(dates[0]) : null,
      last_label: dates.length ? dayLabel(dates.at(-1)) : null,
      months_active: new Set(dates.map((d) => d.slice(0, 7))).size,
    },
    themes,
    deep,
    cares,
  };
}
