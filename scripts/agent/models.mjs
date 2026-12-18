/**
 * The model mix: how the person's agent sessions split across model
 * providers, month by month, read with `collect --agent-history`.
 *
 * One row per agent session, from:
 *   - Claude Code: the model of the session's first assistant turn;
 *   - Codex: the turn context's model;
 *   - export files: `session` lines
 *     {"v":1,"type":"session","at","session","source","role","provider","model"},
 *     which win over a local transcript of the same session (see
 *     modelHistory);
 *   - and, optionally, a token mix from export `usage` lines
 *     {"v":1,"type":"usage","month":"YYYY-MM","provider","tokens","events"}.
 *
 * Model ids stay in the local-only agent_history.json. raw_context.json and
 * deck-stats.json get counts by provider only.
 */

export const PROVIDER_IDS = Object.freeze([
  "claude",
  "openai",
  "gemini",
  "kimi",
  "muse",
  "grok",
  "open-weight",
  "local",
  "other",
]);
/** What the deck calls each provider; stories.json may relabel one. */
export const PROVIDER_LABELS = Object.freeze({
  claude: "Claude",
  openai: "Codex",
  gemini: "Gemini",
  kimi: "Kimi",
  muse: "Muse",
  grok: "Grok",
  "open-weight": "Open-weight",
  local: "Local",
  other: "Other",
});
export const MODEL_ROLES = Object.freeze(["lead", "worker", "chat"]);
/** A provider under this share of sessions folds into `other` unless stories.json names it. */
export const MODELS_FOLD_PCT = 0.5;
/** A run of months another provider led is told in the default copy from this long. */
export const MODELS_LEAD_MIN_MONTHS = 3;
/** Sources that are transcripts on this machine, not export lines. */
export const LOCAL_MODEL_SOURCES = Object.freeze(["claude-code", "codex"]);
/** Export roles an Orchestrator writes for its leads and workers. */
const ORCHESTRATOR_ROLES = Object.freeze(["lead", "worker"]);
/**
 * An export source that names itself a cloud source ran its leads and
 * workers on no machine of the person's, so it leaves no local transcript.
 */
const CLOUD_SOURCE_RE = /(?:^|[^a-z])cloud(?:[^a-z]|$)/i;

/**
 * Whether an export session line can be a lead or worker this machine ran:
 * an Orchestrator role from a source that is not a cloud one.
 */
function localStart(line) {
  return (
    ORCHESTRATOR_ROLES.includes(line.role) &&
    !(typeof line.source === "string" && CLOUD_SOURCE_RE.test(line.source))
  );
}
/**
 * The folders the CodePress App runs Orchestrator leads and workers in: an
 * `orchestrator-checkouts` or `orchestrator-worktrees` folder, either
 * separator.
 */
const ORCHESTRATOR_WORKSPACE_RE =
  /(?:^|[\\/])(?:orchestrator-checkouts|orchestrator-worktrees)(?:[\\/]|$)/i;

/**
 * An Orchestrator lead or worker's CLI session starts this soon after the
 * App records it (its export `session` line's `at`); the skew allows for a
 * clock a little behind.
 */
export const ORCHESTRATOR_START_MS = 30 * 60 * 1000;
const ORCHESTRATOR_SKEW_MS = 2 * 60 * 1000;

/** Whether a transcript ran in a folder the CodePress App keeps for an Orchestrator. */
export function inOrchestratorWorkspace(cwd) {
  return typeof cwd === "string" && ORCHESTRATOR_WORKSPACE_RE.test(cwd);
}
/** The same test under a tool-neutral name, for agent/history.mjs. */
export const inAgentWorkspace = inOrchestratorWorkspace;

const NAMESPACES = {
  anthropic: "claude",
  claude: "claude",
  openai: "openai",
  codex: "openai",
  gemini: "gemini",
  google: "gemini",
  kimi: "kimi",
  moonshot: "kimi",
  moonshotai: "kimi",
  muse: "muse",
  grok: "grok",
  xai: "grok",
};

/**
 * The provider for a model id, in step with the CodePress App export's
 * providerForModel (apps/app/server/wrapped-agent-history/contract.ts).
 * Namespaced ids are read by their namespace first; bare ids by family.
 */
export function providerForModel(model) {
  const id = String(model ?? "")
    .trim()
    .toLowerCase();
  const [head, ...rest] = id.split("/");
  if (rest.length > 0) {
    if (head === "openrouter" || head === "together" || head === "groq")
      return "open-weight";
    if (
      head === "local" ||
      head === "ollama" ||
      head === "lmstudio" ||
      head === "llamacpp"
    )
      return "local";
    const named = NAMESPACES[head];
    if (named) return named;
    return providerForModel(rest.join("/"));
  }
  if (/^(claude|opus|sonnet|haiku|fable)\b/.test(id)) return "claude";
  if (/^(gpt|codex|chatgpt)\b/.test(id) || /^o\d/.test(id)) return "openai";
  if (/^gemini\b/.test(id)) return "gemini";
  if (/^(kimi|moonshot)\b/.test(id)) return "kimi";
  if (/^muse\b/.test(id)) return "muse";
  if (/^grok\b/.test(id)) return "grok";
  return "other";
}

const isIso = (at) =>
  typeof at === "string" && !Number.isNaN(new Date(at).getTime());
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const isCount = (n) => Number.isInteger(n) && n >= 0;

/**
 * The year's model rows: { sessions, usage, report }.
 * `transcripts` are { at, session, source, model, cwd } from local session
 * files; `lines` are export records of type `session` or `usage`; `links`
 * are pairs of session ids that share a typed message (from
 * readAgentHistory). An export counts a session once, so a local transcript
 * gives way to it when
 *   - its session id is one an export session line holds;
 *   - one of its typed messages is in such an export session (a link), and
 *     that session ran on the same provider; or
 *   - it ran in an Orchestrator workspace and started within
 *     ORCHESTRATOR_START_MS after an export lead or worker session line on
 *     the same provider from a source that is not a cloud one: it is that
 *     lead or worker, under the CLI's own id. A cloud source's leads and
 *     workers ran elsewhere, so they never cover a transcript here.
 * Anything else counts on its own. These are matches, not proof: a session
 * none of them catches counts twice, and a session of the person's own in an
 * Orchestrator folder that starts in a local lead or worker's window gives
 * way to it (SKILL.md says so).
 * Session lines dedupe on session + role + model, usage lines on month +
 * provider (first wins).
 */
export function modelHistory({
  transcripts = [],
  lines = [],
  links = [],
  year,
  zone,
}) {
  const report = {
    sessions: 0,
    usage: 0,
    from_export: 0,
    from_transcripts: 0,
    replaced_by_export: 0,
    duplicates: 0,
    outside_year: 0,
    malformed: 0,
  };
  const sessions = [];
  const seen = new Set();
  /** Export session id → the providers its lines name. */
  const exported = new Map();
  /** When each of this machine's Orchestrator leads and workers started. */
  const starts = [];
  const monthOf = (at) => {
    const local = zone(at);
    if (!local || local.year !== year) {
      report.outside_year += 1;
      return null;
    }
    return local.date.slice(0, 7);
  };
  const add = (row) => {
    const key = JSON.stringify([row.session, row.role, row.model]);
    if (seen.has(key)) {
      report.duplicates += 1;
      return false;
    }
    seen.add(key);
    sessions.push(row);
    return true;
  };

  for (const r of lines) {
    if (r.type !== "session") continue;
    const model = typeof r.model === "string" ? r.model.trim() : "";
    if (
      !isIso(r.at) ||
      typeof r.session !== "string" ||
      !r.session ||
      !MODEL_ROLES.includes(r.role) ||
      !model
    ) {
      report.malformed += 1;
      continue;
    }
    const provider = PROVIDER_IDS.includes(r.provider)
      ? r.provider
      : providerForModel(model);
    // Every id seen in an export, even last year's, is the export's to tell.
    if (!exported.has(r.session)) exported.set(r.session, new Set());
    exported.get(r.session).add(provider);
    if (localStart(r)) starts.push({ t: Date.parse(r.at), provider });
    const month = monthOf(r.at);
    if (!month) continue;
    if (
      add({
        month,
        session: r.session,
        source: typeof r.source === "string" && r.source ? r.source : "export",
        role: r.role,
        provider,
        model,
      })
    )
      report.from_export += 1;
  }
  /** Transcript session id → the providers of export sessions it shares a message with. */
  const linked = new Map();
  const link = (from, to) => {
    const providers = exported.get(to);
    if (!providers) return;
    if (!linked.has(from)) linked.set(from, new Set());
    for (const p of providers) linked.get(from).add(p);
  };
  for (const [a, b] of links) {
    link(a, b);
    link(b, a);
  }
  const startedBy = (t, provider) => {
    if (!inOrchestratorWorkspace(t.cwd)) return false;
    const at = Date.parse(t.at);
    return starts.some(
      (s) =>
        s.provider === provider &&
        at - s.t >= -ORCHESTRATOR_SKEW_MS &&
        at - s.t <= ORCHESTRATOR_START_MS,
    );
  };
  for (const t of transcripts) {
    const provider = providerForModel(t.model);
    if (
      exported.has(t.session) ||
      linked.get(t.session)?.has(provider) ||
      startedBy(t, provider)
    ) {
      report.replaced_by_export += 1;
      continue;
    }
    const month = monthOf(t.at);
    if (!month) continue;
    if (
      add({
        month,
        session: t.session,
        source: t.source,
        // The person started and steered a session on their own machine.
        role: "lead",
        provider,
        model: t.model,
      })
    )
      report.from_transcripts += 1;
  }
  sessions.sort(
    (a, b) =>
      a.month.localeCompare(b.month) ||
      a.session.localeCompare(b.session) ||
      a.role.localeCompare(b.role) ||
      a.model.localeCompare(b.model),
  );

  const usage = [];
  const usageSeen = new Set();
  for (const r of lines) {
    if (r.type !== "usage") continue;
    if (
      typeof r.month !== "string" ||
      !MONTH_RE.test(r.month) ||
      !isCount(r.tokens) ||
      !isCount(r.events)
    ) {
      report.malformed += 1;
      continue;
    }
    if (Number(r.month.slice(0, 4)) !== year) {
      report.outside_year += 1;
      continue;
    }
    const provider = PROVIDER_IDS.includes(r.provider) ? r.provider : "other";
    const key = JSON.stringify([r.month, provider]);
    if (usageSeen.has(key)) {
      report.duplicates += 1;
      continue;
    }
    usageSeen.add(key);
    usage.push({
      month: r.month,
      provider,
      tokens: r.tokens,
      events: r.events,
    });
  }
  usage.sort(
    (a, b) =>
      a.month.localeCompare(b.month) ||
      PROVIDER_IDS.indexOf(a.provider) - PROVIDER_IDS.indexOf(b.provider),
  );
  report.sessions = sessions.length;
  report.usage = usage.length;
  return { sessions, usage, report };
}

/** What the sessions counted are, in the order the footnote names them. */
const COUNTED = ["projects", "workers", "chats", "local"];
function countedKind(row) {
  if (LOCAL_MODEL_SOURCES.includes(row.source)) return "local";
  return row.role === "worker"
    ? "workers"
    : row.role === "chat"
      ? "chats"
      : "projects";
}

/**
 * Counts only, for raw_context.json `models`:
 * { sessions_by_month_provider, tokens_by_month_provider | null, counted }.
 */
export function modelsSummary(models) {
  const sessions = {};
  const kinds = new Set();
  for (const s of models.sessions) {
    const month = (sessions[s.month] ??= {});
    month[s.provider] = (month[s.provider] ?? 0) + 1;
    kinds.add(countedKind(s));
  }
  let tokens = null;
  for (const u of models.usage) {
    tokens ??= {};
    const month = (tokens[u.month] ??= {});
    month[u.provider] = (month[u.provider] ?? 0) + u.tokens;
  }
  return {
    sessions_by_month_provider: sessions,
    tokens_by_month_provider: tokens,
    counted: COUNTED.filter((k) => kinds.has(k)),
  };
}

const MONTHS = [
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
const monthIndex = (month) => Number(month.slice(5, 7)) - 1;
const shortLabel = (month) => MONTHS[monthIndex(month)].slice(0, 3);
const fullName = (month) => MONTHS[monthIndex(month)];
const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const order = (id) => PROVIDER_IDS.indexOf(id);

/** Provider totals, with each one under MODELS_FOLD_PCT folded into `other` unless kept. */
function folded(byMonth, keep) {
  const totals = {};
  for (const month of Object.values(byMonth))
    for (const [p, n] of Object.entries(month))
      totals[p] = (totals[p] ?? 0) + n;
  const total = Object.values(totals).reduce((a, b) => a + b, 0);
  const idOf = (p) =>
    p !== "other" &&
    !keep.has(p) &&
    total > 0 &&
    (totals[p] / total) * 100 < MODELS_FOLD_PCT
      ? "other"
      : p;
  const sums = {};
  for (const [p, n] of Object.entries(totals))
    sums[idOf(p)] = (sums[idOf(p)] ?? 0) + n;
  // Other is the catch-all, so it goes last whatever its size.
  const rows = Object.entries(sums)
    .filter(([, n]) => n > 0)
    .map(([id, n]) => ({ id, n }))
    .sort(
      (a, b) =>
        (a.id === "other") - (b.id === "other") ||
        b.n - a.n ||
        order(a.id) - order(b.id),
    );
  return { rows, total, idOf };
}

/**
 * The deck-stats `models` block from raw_context.json `models`, or null when
 * no session was counted. `named` are provider ids stories.json relabels:
 * they are kept even under MODELS_FOLD_PCT.
 */
export function computeModels(summary, { named = [] } = {}) {
  if (!summary) return null;
  const keep = new Set(named);
  const byMonth = summary.sessions_by_month_provider ?? {};
  const { rows, total, idOf } = folded(byMonth, keep);
  if (!total) return null;
  const providers = rows.map(({ id, n }) => ({
    id,
    label: PROVIDER_LABELS[id] ?? PROVIDER_LABELS.other,
    sessions: n,
    pct: pct(n, total),
  }));
  const rank = new Map(providers.map((p, k) => [p.id, k]));

  const months = Object.keys(byMonth)
    .filter((m) => MONTH_RE.test(m))
    .sort();
  const byMonthRows = [];
  const leaders = [];
  for (const month of months) {
    const counts = {};
    for (const [p, n] of Object.entries(byMonth[month]))
      counts[idOf(p)] = (counts[idOf(p)] ?? 0) + n;
    const monthTotal = Object.values(counts).reduce((a, b) => a + b, 0);
    if (!monthTotal) continue;
    const ids = Object.keys(counts)
      .filter((id) => counts[id] > 0)
      .sort((a, b) => counts[b] - counts[a] || rank.get(a) - rank.get(b));
    const shares = {};
    for (const id of ids) shares[id] = pct(counts[id], monthTotal);
    byMonthRows.push({
      month_label: shortLabel(month),
      total: monthTotal,
      shares,
    });
    leaders.push({ month, id: ids[0] });
  }

  // Runs of calendar-adjacent months one provider led.
  const leads = [];
  for (const { month, id } of leaders) {
    const last = leads.at(-1);
    if (last && last.id === id && monthIndex(month) === last.to + 1) {
      last.to = monthIndex(month);
      last.to_month = month;
      last.months += 1;
    } else
      leads.push({
        id,
        from: monthIndex(month),
        to: monthIndex(month),
        from_month: month,
        to_month: month,
        months: 1,
      });
  }

  let tokens = null;
  const byMonthTokens = summary.tokens_by_month_provider;
  if (byMonthTokens) {
    const t = folded(byMonthTokens, keep);
    const active = Object.keys(byMonthTokens)
      .filter(
        (m) =>
          MONTH_RE.test(m) &&
          Object.values(byMonthTokens[m]).some((n) => n > 0),
      )
      .sort();
    if (t.total > 0 && active.length)
      tokens = {
        providers: t.rows.map(({ id, n }) => ({
          id,
          label: PROVIDER_LABELS[id] ?? PROVIDER_LABELS.other,
          pct: pct(n, t.total),
        })),
        first_label: shortLabel(active[0]),
        last_label: shortLabel(active.at(-1)),
      };
  }

  const top = providers[0];
  return {
    measure: "sessions",
    sessions: total,
    counted: (summary.counted ?? []).filter((k) => COUNTED.includes(k)),
    providers,
    top: { id: top.id, label: top.label, pct: top.pct },
    by_month: byMonthRows,
    leads: leads.map((l) => ({
      id: l.id,
      label: PROVIDER_LABELS[l.id] ?? PROVIDER_LABELS.other,
      months: l.months,
      from_label: shortLabel(l.from_month),
      to_label: shortLabel(l.to_month),
      from_name: fullName(l.from_month),
      to_name: fullName(l.to_month),
    })),
    tokens,
  };
}

/** The season a run of months spans whole, for the default copy, or null. */
export function leadSeason(lead) {
  const from = MONTHS.findIndex((m) => m === lead.from_name);
  const to = MONTHS.findIndex((m) => m === lead.to_name);
  const spans = (a, b) => from <= a && to >= b;
  if (spans(5, 7)) return "summer";
  if (spans(2, 4)) return "spring";
  if (spans(8, 10)) return "autumn";
  return null;
}
