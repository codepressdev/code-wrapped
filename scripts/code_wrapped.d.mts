export type Privacy = "full" | "generalized" | "metrics-only";
export type Visibility = "public" | "private" | "local";
export type StatFormat = "int" | "pct" | "x" | "hour" | "text";
export type WrappedMode = "interactive" | "video" | "video-safe";

export declare const SKILL_DIR: string;
export declare const TEMPLATE_PATH: string;
export declare const SCHEMA_VERSION: number;
export declare const PRIVACY_MODES: readonly Privacy[];
export declare const AUDIT_FAIL_EXIT: number;
export declare const DEFAULT_SIZE_CAP_BYTES: number;
export declare const WEEKDAY_NAMES: readonly string[];
export declare const MONTH_NAMES: readonly string[];
export declare const AGENT_IDENTITIES: ReadonlyArray<{
  name: string;
  match: RegExp;
}>;
export declare const STAT_FORMATS: readonly StatFormat[];
export declare const SLIDE_KINDS: readonly string[];
export declare const USAGE: string;

export declare class WrappedError extends Error {
  exitCode: number;
  constructor(message: string, exitCode?: number);
}

/** CLI-style options: `--key value` becomes `{ key: "value" }`. */
export type CliOptions = Record<
  string,
  // A repeatable flag that may stand alone (`--agent-history [file]`) holds true for each bare use.
  string | boolean | Array<string | true> | undefined
>;

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  /** 0 = Monday … 6 = Sunday */
  weekday: number;
  date: string;
  md: string;
}

export interface Identity {
  emails: string[];
  logins: string[];
  matchesEmail(email: string): boolean;
  matchesLogin(login: string): boolean;
  matchesCommit(commit: {
    author_email?: string;
    author_logins?: string[];
    body?: string;
  }): "author" | "co-author" | null;
}

/** A merged pull request, in the shape `gh pr list --json` gives. */
export interface GhPull {
  number: number;
  title: string;
  body?: string;
  mergedAt: string;
  headRefName?: string;
  author: { login: string } | null;
  mergedBy?: { login: string } | null;
  labels?: Array<{ name: string }>;
  milestone?: { title: string } | null;
  files?: Array<{ path: string; additions: number; deletions: number }>;
  commits?: Array<{
    oid: string;
    messageHeadline: string;
    messageBody: string;
    authoredDate: string;
    authors: Array<{ email: string; name: string; login: string | null }>;
  }>;
}
export interface GhSource {
  kind: string;
  viewer(): { login: string | null } | null;
  contributions(year: number): Array<Record<string, unknown>>;
  repo(slug: string): Record<string, unknown> | null;
  pulls(
    slug: string,
    range: { since: string; until: string; authors: string[] },
  ): GhPull[];
  releases(slug: string): Array<Record<string, unknown>>;
  /**
   * Batched forms collect uses when a source offers them (the gh source):
   * keyed by lower-case slug. reposMany gives null for a repo that cannot
   * be read.
   */
  reposMany?(slugs: string[]): Map<string, Record<string, unknown> | null>;
  pullsMany?(
    slugs: string[],
    range: { since: string; until: string; authors: string[] },
  ): Map<string, GhPull[]>;
  releasesMany?(slugs: string[]): Map<string, Array<Record<string, unknown>>>;
  /**
   * The signed-in account's GitHub contribution calendar from `from` to `to`
   * (YYYY-MM-DD, one year at most), or null when GitHub gives none. The gh
   * source makes one request; a stats export asks gh (collect calls it only
   * with --contributions).
   */
  contributionCalendar?(
    from: string,
    to: string,
  ): (RawContributions & { login: string | null }) | null;
  pullHtml(slug: string, number: number): { body_html?: string } | null;
  releaseHtml(slug: string, tag: string): { body_html?: string } | null;
  download(url: string): Promise<Buffer>;
}

export interface Deps {
  now?: string | number | Date;
  runGit?: (args: string[]) => string;
  runGh?: (args: string[]) => string;
  ghSource?: GhSource;
  ffmpegPath?: string | null;
  runFfmpeg?: (args: string[]) => string;
  log?: (line: string) => void;
  /** Clock, sleep and jitter for the gh source's retries and pacing (tests). */
  ghRetry?: Pick<RetryOptions, "attempts" | "sleep" | "now" | "random">;
  /** Stands in for reading a brand file during collect's brand scan. */
  readBrandFile?: (file: string) => string;
  /** Stands in for node:crypto's randomInt (max exclusive) when a Wrapped draws its music's seed and mood. */
  randomInt?: (min: number, max: number) => number;
  /** --agent-history: the home whose .claude and .codex are read (tests). */
  home?: string;
  /** --agent-history: the Claude Code and Codex homes to read; null skips one. */
  agentHomes?: { claude: string | null; codex: string | null };
  env?: Record<string, string | undefined>;
}

/**
 * A Wrapped's music take: the seed, and the built-in mood or the person's own
 * style, its score is composed from.
 */
export type MusicTake =
  | { seed: number; mood: import("./music/engine.mjs").Mood; style?: never }
  | { seed: number; style: import("./music/engine.mjs").Style; mood?: never };

export interface GroupSpec {
  name: string;
  slug: string;
  selector: string;
  privacy: Privacy | null;
}

export interface RawRepo {
  id: string;
  slug: string;
  name: string;
  owner: string | null;
  path: string | null;
  visibility: Visibility;
  sources: string[];
  group: string | null;
  privacy: Privacy;
}

export interface RawCommit {
  repo: string;
  sha: string;
  date: string;
  author_email: string;
  subject: string;
  files: Array<[string, number, number]>;
  agents: string[];
  via: "author" | "co-author";
}

export interface RawPr {
  repo: string;
  number: number;
  title: string;
  merged_at: string;
  author: string;
  merged_by: string;
  head_ref: string;
  labels: string[];
  milestone: string | null;
  files: Array<[string, number, number]>;
  commit_shas: string[];
  agents: string[];
  source: "gh" | "git";
  /**
   * The stack layers its paths touched, each once ([] when every path is a
   * test, doc, lockfile or unknown), or null when it has no paths. Missing
   * in a raw_context.json from an older collect: sanitize reads `files`.
   */
  layers?: StackLayer[] | null;
}

export interface RawBuild {
  id: string;
  repo: string;
  key: string;
  key_label: string;
  title: string;
  pr_numbers: number[];
  pr_titles: string[];
  pr_count: number;
  first: string;
  last: string;
  releases: string[];
  agent_prs: number;
  score: number;
}

/** raw_context.json `contributions`: the GitHub contribution calendar. */
export interface RawContributions {
  total: number;
  /** Private contributions GitHub counts without naming (restrictedContributionsCount). */
  restricted: number;
  daily: Array<{ date: string; count: number }>;
}

/**
 * deck-stats.json `contributions`: the calendar as counts only, the same in
 * every privacy mode. daily and levels have one entry per day of the year,
 * aligned to calendar.daily; levels are GitHub's 0–4 shades.
 */
export interface DeckContributions {
  total: number;
  daily: number[];
  active_days: number;
  best_day: { count: number; label: string | null };
  levels: number[];
}
/** GitHub's 0–4 level per day: 0 empty, then the quartiles of the non-empty days. */
export declare function contributionLevels(daily: number[]): number[];
/** raw_context.json `contributions` from a contributionsCollection as GitHub answers it. */
export declare function calendarFromCollection(
  collection: unknown,
  from: string,
  to: string,
): RawContributions | null;

/** One message the person typed to an agent. */
export interface AgentMessage {
  at: string;
  session: string;
  source: string;
  text: string;
}
/** A message kept in agent_history.json, with its local date. */
export interface AgentHistoryMessage extends AgentMessage {
  date: string;
}
export type AgentSkipped = Record<string, number>;
export declare const AGENT_HISTORY_FILE: string;
export declare const BRIEF_MAX_CHARS: number;
export declare const PLATFORM_NOTICE_PREFIXES: readonly string[];
/** Leading characters, whitespace collapsed, that key a repeated template. */
export declare const TEMPLATE_PREFIX_CHARS: number;
/** A start that opens messages in this many sessions can be a template… */
export declare const TEMPLATE_MIN_SESSIONS: number;
/** …when those messages run this long at the median. */
export declare const TEMPLATE_MIN_MEDIAN_CHARS: number;
/** The reasons collect reports a dropped count for. */
export declare const DROP_REASONS: readonly [
  "notice",
  "brief",
  "template",
  "agent-session",
];
export declare const LOCAL_ONLY_FILES: readonly string[];
/** Why a message is not the person's own words ("brief", "notice", "empty"), or null. */
export declare function machineTextReason(
  text: string,
  options?: { ignore?: RegExp[] },
): string | null;
/** A --history-ignore file: its patterns, and the numbers of lines that do not compile. */
export declare function parseHistoryIgnore(text: string): {
  patterns: RegExp[];
  invalid: number[];
};
/** The model behind one local session: its first assistant turn's (Claude Code) or turn context's (Codex). */
export interface SessionModel {
  model: string;
  at: string;
  session: string;
  /** The folder the session ran in, or null; kept in memory only. */
  cwd: string | null;
}
export declare function parseClaudeCodeSession(
  text: string,
  options?: { session?: string | null },
): {
  messages: AgentMessage[];
  skipped: AgentSkipped;
  model: SessionModel | null;
  /** The transcript records that an agent or program drove it (a Claude Code sidechain or SDK run, a Codex exec run or sub-agent thread). */
  agent: boolean;
  /** The folder it ran in, or null: never leaves this machine's memory. */
  cwd: string | null;
};
export declare function parseCodexSession(
  text: string,
  options?: { session?: string | null },
): {
  messages: AgentMessage[];
  skipped: AgentSkipped;
  model: SessionModel | null;
  /** The transcript records that an agent or program drove it (a Claude Code sidechain or SDK run, a Codex exec run or sub-agent thread). */
  agent: boolean;
  /** The folder it ran in, or null: never leaves this machine's memory. */
  cwd: string | null;
};
/** Every v1 record of an export file, with its type (a missing one is "message"). */
export declare function exportRecords(text: string): {
  records: Array<Record<string, unknown> & { type: string }>;
  skipped: number;
};
export declare function parseAgentHistoryExport(
  text: string,
  options?: { source?: string },
): {
  messages: AgentMessage[];
  skipped: number;
  other: Record<string, number>;
  /** The lines of other types (session, usage), for their readers. */
  lines: Array<Record<string, unknown> & { type: string }>;
};
export declare function agentHomes(options?: {
  env?: Record<string, string | undefined>;
  home?: string;
}): { claude: string; codex: string };
export declare function claudeCodeFiles(
  claudeHome: string,
  options?: { notBefore?: number },
): string[];
export declare function codexFiles(
  codexHome: string,
  options?: { notBefore?: number },
): string[];
/** Monday-start week of `year` for a YYYY-MM-DD date; week 0 holds January 1. */
export declare function weekOfYear(year: number, date: string): number;
export interface AgentHistorySource {
  source: string;
  files: number;
  read: number;
  messages: number;
  outside_year: number;
  duplicates: number;
  skipped: AgentSkipped;
}
export interface AgentHistory {
  messages: AgentHistoryMessage[];
  sources: AgentHistorySource[];
  /** Each local transcript's model, unfiltered by year. */
  transcripts: Array<SessionModel & { source: string }>;
  /** Every export line of another type than message, unfiltered. */
  lines: Array<Record<string, unknown> & { type: string }>;
  /** Pairs of session ids from two sources that share a typed message. */
  links: Array<[string, string]>;
  /** Messages dropped over every source, per reason: counts only. */
  dropped: Record<(typeof DROP_REASONS)[number], number>;
}
export declare function readAgentHistory(options: {
  year: number;
  zone: (iso: string) => ZonedParts | null;
  claude?: string | null;
  codex?: string | null;
  files?: string[];
  /** The person's own notice patterns (parseHistoryIgnore). */
  ignore?: RegExp[];
  /** Folders or globs where the person's tools run agents (--agent-dirs). */
  agentDirs?: string[];
  home?: string;
  readFile?: (file: string) => string;
}): AgentHistory;
export interface AgentHistorySummary {
  messages: number;
  sessions: number;
  first: string | null;
  last: string | null;
  /** Messages per Monday-start week of the year, from week 0 to the last with data. */
  by_week: number[];
}
export declare function agentHistorySummary(
  history: AgentHistory,
  year: number,
): AgentHistorySummary;
export interface AgentHistoryDocument {
  schema_version: number;
  kind: "code-wrapped-agent-history";
  local_only: true;
  about: string;
  year: number;
  timezone: string;
  generated_at: string;
  sources: AgentHistorySource[];
  summary: AgentHistorySummary;
  messages: AgentHistoryMessage[];
  /** One row per agent session with its model id, and the usage lines. */
  models: { sessions: ModelSessionRow[]; usage: ModelUsageRow[] };
}
export declare function agentHistoryDocument(
  history: AgentHistory,
  options: {
    year: number;
    timezone: string;
    generatedAt: string;
    models?: ModelHistory | null;
  },
): AgentHistoryDocument;

/** The model mix (agent/models.mjs). */
export type ProviderId =
  | "claude"
  | "openai"
  | "gemini"
  | "kimi"
  | "muse"
  | "grok"
  | "open-weight"
  | "local"
  | "other";
export type ModelRole = "lead" | "worker" | "chat";
export declare const PROVIDER_IDS: readonly ProviderId[];
export declare const PROVIDER_LABELS: Readonly<Record<ProviderId, string>>;
export declare const MODEL_ROLES: readonly ModelRole[];
export declare const MODELS_FOLD_PCT: number;
export declare const MODELS_LEAD_MIN_MONTHS: number;
export declare const LOCAL_MODEL_SOURCES: readonly string[];
/** Whether a folder is one the CodePress App runs Orchestrator leads and workers in. */
export declare function inOrchestratorWorkspace(
  cwd: string | null | undefined,
): boolean;
/** The provider for a model id, in step with the CodePress App export's providerForModel. */
export declare function providerForModel(model: string): ProviderId;
/** One agent session, local only: it holds the model id. */
export interface ModelSessionRow {
  month: string;
  session: string;
  source: string;
  role: ModelRole;
  provider: ProviderId;
  model: string;
}
export interface ModelUsageRow {
  month: string;
  provider: ProviderId;
  tokens: number;
  events: number;
}
export interface ModelHistory {
  sessions: ModelSessionRow[];
  usage: ModelUsageRow[];
  report: {
    sessions: number;
    usage: number;
    from_export: number;
    from_transcripts: number;
    replaced_by_export: number;
    duplicates: number;
    outside_year: number;
    malformed: number;
  };
}
export declare function modelHistory(options: {
  transcripts?: Array<SessionModel & { source: string }>;
  lines?: Array<Record<string, unknown> & { type: string }>;
  links?: Array<[string, string]>;
  year: number;
  zone: (iso: string) => ZonedParts | null;
}): ModelHistory;
export type ModelCounted = "projects" | "workers" | "chats" | "local";
/** raw_context.json `models`: counts only. */
export interface RawModels {
  sessions_by_month_provider: Record<
    string,
    Partial<Record<ProviderId, number>>
  >;
  tokens_by_month_provider: Record<
    string,
    Partial<Record<ProviderId, number>>
  > | null;
  counted: ModelCounted[];
}
export declare function modelsSummary(models: ModelHistory): RawModels;
export interface DeckModelsLead {
  id: ProviderId;
  label: string;
  months: number;
  from_label: string;
  to_label: string;
  from_name: string;
  to_name: string;
}
/** deck-stats `models`: provider ids, labels and counts, never a model id. */
export interface DeckModels {
  measure: "sessions";
  sessions: number;
  counted: ModelCounted[];
  providers: Array<{
    id: ProviderId;
    label: string;
    sessions: number;
    pct: number;
  }>;
  top: { id: ProviderId; label: string; pct: number };
  by_month: Array<{
    month_label: string;
    total: number;
    shares: Partial<Record<ProviderId, number>>;
  }>;
  leads: DeckModelsLead[];
  tokens: {
    providers: Array<{ id: ProviderId; label: string; pct: number }>;
    first_label: string;
    last_label: string;
  } | null;
}
export declare function computeModels(
  summary: RawModels | null | undefined,
  options?: { named?: string[] },
): DeckModels | null;
/** The season a run of months spans whole ("summer", "spring", "autumn"), or null. */
export declare function leadSeason(lead: DeckModelsLead): string | null;

/** focus.json, written by the agent from agent_history.json. */
export interface FocusEntrySpec {
  id: string;
  label: string;
  match: string[];
}
export interface FocusSpec {
  themes: FocusEntrySpec[];
  deep?: string | null;
  cares?: FocusEntrySpec[];
}
export declare const FOCUS_FILE: string;
export declare const FOCUS_LABEL_MAX: number;
export declare const FOCUS_MIN_SESSIONS: number;
export declare function parseFocusSpec(
  spec: unknown,
  options?: { Err?: new (message: string) => Error },
): {
  themes: Array<{ id: string; label: string; res: RegExp[] }>;
  deep: string | null;
  cares: Array<{ id: string; label: string; res: RegExp[] }>;
};
export declare function checkFocusLabel(
  label: string,
  where: string,
  options?: {
    scan?:
      | ((text: string, options?: { where?: string }) => AuditFinding[])
      | null;
    Err?: new (message: string) => Error;
    /** Where the label came from (default focus.json) and what to run again. */
    file?: string;
    step?: string;
  },
): void;
export interface DeckFocusTheme {
  id: string;
  label: string;
  sessions: number;
  messages: number;
  share_pct: number;
  first_label: string;
  last_label: string;
}
export interface DeckFocusDeep {
  id: string;
  label: string;
  sessions: number;
  messages: number;
  weeks_active: number;
  /** Consecutive active weeks ending at the latest week with any history. */
  streak_weeks: number;
  /** The streak runs to within a week of collection (or of December 31). */
  streak_current: boolean;
  longest_session_messages: number;
  longest_session_days: number;
  /** Messages per Monday-start week, from the week of January 1 to the latest week with any history. */
  weekly: number[];
}
export interface DeckFocus {
  sessions: number;
  messages: number;
  /** For docs and the agent, never default copy. */
  coverage: {
    first_label: string | null;
    last_label: string | null;
    months_active: number;
  };
  themes: DeckFocusTheme[];
  deep: DeckFocusDeep | null;
  cares: Array<{ id: string; label: string; messages: number }>;
}
export declare function computeFocus(options: {
  messages: Array<{ date: string; session: string; text: string }>;
  spec: unknown;
  year: number;
  /** When the history was collected; decides `deep.streak_current`. */
  asOf?: string | null;
  scan?:
    | ((text: string, options?: { where?: string }) => AuditFinding[])
    | null;
  warn?: (line: string) => void;
  Err?: new (message: string) => Error;
}): DeckFocus;

export interface RawContext {
  schema_version: number;
  kind: "code-wrapped-raw-context";
  local_only: true;
  year: number;
  first_year: number;
  /** Earlier years the source holds nothing for (a stats export that starts later). */
  years_not_collected: number[];
  cutoff: string;
  timezone: string;
  generated_at: string;
  identity: { emails: string[]; logins: string[] };
  groups: GroupSpec[];
  default_privacy: Privacy | null;
  redact_terms: string[];
  /** collect --layer overrides of the stack split's rules. Never in deck-stats. */
  layer_rules?: LayerRule[];
  repos: RawRepo[];
  commits: RawCommit[];
  prs: RawPr[];
  releases: Array<{
    repo: string;
    tag: string;
    date: string;
    name?: string;
    source: string;
  }>;
  emails_seen: string[];
  /** The GitHub contribution calendar, or null when collect read none. */
  contributions: RawContributions | null;
  /** Counts only, when collect ran with --agent-history; the words stay in agent_history.json. */
  agent_history?: AgentHistorySummary;
  /** Counts only, when collect ran with --agent-history; model ids stay in agent_history.json. */
  models?: RawModels;
  builds: RawBuild[];
}

export interface DeckTrack {
  id: string;
  label: string | null;
  kind: "named" | "alias" | "belt";
  count: number;
  share_pct: number;
}

export interface DeckBuild {
  id: string;
  title: string | null;
  label: string | null;
  track: string | null;
  privacy: Privacy;
  pr_count: number;
  agent_prs: number;
  release_count: number;
  releases: string[];
  first: string;
  last: string;
  span_label: string;
}

export interface DeckStats {
  schema_version: number;
  kind: "code-wrapped-deck-stats";
  year: number;
  cutoff: string;
  timezone: string;
  edition: {
    slug: string;
    name: string;
    scope_line: string;
    public_only: boolean;
    privacy_modes: Privacy[];
  };
  shipping_unit: "prs" | "commits";
  unit_label: string;
  totals: {
    merged_prs: number;
    commits: number;
    shipped_builds: number;
    releases: number;
    codebases: number;
    active_days: number;
  };
  ytd: {
    cutoff: string;
    by_year: Record<string, number>;
    /** Years never collected: left out of the chart, never compared against or read as zero. */
    not_collected: number[];
    current: number;
    /** null when last year was not collected. */
    previous: number | null;
    pace: number | null;
    days_to_go: number;
  };
  releases: {
    total: number;
    by_month: number[];
    labels: Array<{ tag: string; month: number }>;
    every_n_days: number | null;
  };
  streak: {
    days: number;
    start: string | null;
    end: string | null;
    start_label: string | null;
    end_label: string | null;
  };
  /** daily: one count per day of the year; quarters: the same summed per quarter. */
  calendar: { daily: number[]; quarters: number[] };
  weekday: {
    counts: number[];
    shares_pct: number[];
    top_index: number;
    top_name: string;
    top_share_pct: number;
  };
  biggest_week: {
    count: number;
    start: string | null;
    start_label: string | null;
    by_day: number[];
  };
  hours: {
    counts: number[];
    peak_hour: number;
    peak_label: string;
    peak_share_pct: number;
    after_9pm_pct: number;
  };
  languages: {
    list: Array<{ name: string; lines: number; share_pct: number }>;
    top_name: string | null;
    top_share_pct: number;
    second_name: string | null;
    second_share_pct: number;
  };
  agents: {
    merged_prs_with_agent: number;
    share_pct: number;
    commits_with_agent: number;
    commit_share_pct: number;
    names: string[];
  };
  tracks: DeckTrack[];
  where: { top_label: string | null; top_share_pct: number };
  builds: DeckBuild[];
  /** How the person ships, from aggregates only; the same in every privacy mode. */
  cadence: DeckCadence;
  /** Behavioural and craft facts, from aggregates only; the same in every privacy mode. */
  patterns: DeckPatterns;
  /** An offline upper bound on the person's standing among every GitHub account. */
  benchmark: DeckBenchmark;
  /**
   * The GitHub contribution calendar, or null: none was collected, or a
   * public-only edition whose calendar counts private work.
   */
  contributions: DeckContributions | null;
  /** From agent_history.json and focus.json; null without them and in a public-only edition. */
  focus: DeckFocus | null;
  /**
   * The model mix, or null: without --agent-history, with no session that
   * named a model, or in a public-only edition.
   */
  models: DeckModels | null;
  /**
   * The stack split, or null: fewer than STACK_MIN_PRS merged pull requests,
   * or fewer than STACK_MIN_COVERAGE_PCT% of them, had file paths.
   */
  stack: DeckStack | null;
}

export type StackLayer =
  | "frontend"
  | "backend"
  | "infra"
  | "mobile"
  | "agents"
  | "data";
export type StackKind = StackLayer | "full-stack";
/** One `collect --layer '<glob>=<layer>'` rule. */
export interface LayerRule {
  glob: string;
  layer: StackLayer;
}
/**
 * deck-stats.json `stack`: counts only, the same in every privacy mode. Each
 * pull request counts once in each layer it touched; shares are of the pull
 * requests with paths, so they can sum past 100.
 */
export interface DeckStack {
  layers: Record<StackLayer, { prs: number; share_pct: number }>;
  top: { id: StackLayer; share_pct: number } | null;
  second: { id: StackLayer; share_pct: number } | null;
  /** A suggestion the agent may override: "full-stack", else the top layer. */
  kind: StackKind | null;
  coverage: { prs_with_paths: number; prs: number };
}
export declare const STACK_LAYERS: readonly StackLayer[];
export declare const STACK_MIN_PRS: number;
export declare const STACK_MIN_COVERAGE_PCT: number;
export declare const STACK_FULL_MIN_PCT: number;
/** The default sentence names the second layer only at this share or more. */
export declare const STACK_SECOND_MIN_PCT: number;
export declare const STACK_RULES: ReadonlyArray<{
  layer: StackLayer;
  files: readonly string[];
  dirs: readonly string[];
  exts: readonly string[];
}>;
/** A --layer glob as a RegExp over a repo-relative path. */
export declare function layerGlob(glob: string): RegExp;
/** `--layer '<glob>=<layer>'` as a rule, or null when it is not one. */
export declare function parseLayerSpec(spec: string): LayerRule | null;
/** The layer one repo-relative path belongs to, or null. */
export declare function layerOf(
  filePath: string,
  overrides?: Array<{ layer: StackLayer; re: RegExp }>,
): StackLayer | null;
/** The layers a pull request's files touched, or null with no paths. */
export declare function prLayers(
  files: Array<[string, number, number] | string> | null | undefined,
  compiled?: Array<{ layer: StackLayer; re: RegExp }>,
): StackLayer[] | null;
export declare function stackOf(
  prs: Array<Pick<RawPr, "files" | "layers">>,
  rules?: LayerRule[],
): { stack: DeckStack | null; warning: string | null };

/**
 * deck-stats.json `patterns`: facts for the agent to read, never a verdict.
 * Ratios, the night run and the eras' pace are null in a year of fewer than
 * CADENCE_MIN_UNITS units; counts stay.
 */
export interface DeckPatterns {
  /** The year's busiest day, or null for an empty year. */
  biggest_day: { count: number; date: string; label: string } | null;
  /** Days with something landed 9 pm to 4 am (counted to the evening). */
  night_days: number;
  /** Days with daytime work (9 am to 6 pm) and late-night work. */
  dual_shift_days: number;
  /** dual_shift_days as a share of active days. */
  dual_shift_pct: number | null;
  /** The longest run of late nights with at most 2 quiet nights inside, 7 days or more. */
  night_run: {
    days: number;
    nights: number;
    quiet_nights: number;
    /** One entry per day of the run, in order: 1 for a late night, 0 for a quiet one. */
    map: Array<0 | 1>;
    start_label: string;
    end_label: string;
    /** The first quiet night, when a run of 21 days or more has 1–2 of them. */
    quiet_label: string | null;
  } | null;
  focus: {
    /** The 3 biggest builds' share of the year's merged pull requests. */
    top_builds_share_pct: number | null;
    top_build_share_pct: number | null;
    avg_units_per_build: number | null;
    /** The median lines added plus deleted in one unit. */
    median_lines_changed: number | null;
  };
  eras: {
    /** Q1–Q4 counts, as calendar.quarters. */
    counts: number[];
    shares_pct: number[];
    peak_index: number;
    peak_label: string;
    peak_count: number;
    peak_share_pct: number;
    /** The first and last quarters with a month or more begun. */
    first_label: string | null;
    last_label: string | null;
    /** The last begun quarter's rate per day over the first's. */
    first_to_last_pace: number | null;
  };
}

/**
 * deck-stats.json `benchmark`: Markov's bound over GitHub Octoverse totals,
 * offline. At most top_pct_bound percent of accounts could land `count` in
 * the window; null below CADENCE_MIN_UNITS or above the last tier.
 */
export interface DeckBenchmark {
  source: string;
  unit: "prs" | "commits";
  window_from: string;
  window_to: string;
  window_label: string;
  developers: number;
  developers_label: string;
  global_total: number;
  global_label: string;
  mean_per_developer: number;
  count: number;
  multiple_of_mean: number | null;
  top_pct_bound: number | null;
}

export interface OctoverseReport {
  year: number;
  developers: number;
  developers_label: string;
  prs: number;
  prs_label: string;
  commits: number;
  commits_label: string;
  from: string;
  to: string;
}
export const OCTOVERSE: readonly OctoverseReport[];
export const BENCHMARK_TIERS: readonly number[];
export const BENCHMARK_DEFAULT_MAX_PCT: number;
export const NIGHT_RUN_MIN_DAYS: number;
export const NIGHT_RUN_QUIET_MIN_DAYS: number;
export const RECEIPT_PERSONA_ROWS: number;
/** The ids a receipt's `rows` may name. */
export const RECEIPT_ROW_IDS: readonly string[];

export type QuarterTrend = "rising" | "falling" | "steady" | "spiky";
export type ReleaseRhythm = "none" | "occasional" | "regular" | "frequent";
export type CadenceSignal =
  | "night-owl"
  | "early-bird"
  | "weekend-builder"
  | "steady"
  | "sprinter"
  | "launcher"
  | "release-machine"
  | "agent-paired"
  | "polyglot"
  | "deep-focus"
  | "many-projects"
  | "second-shift"
  | "accelerating"
  | "marathoner";

/** deck-stats.json `cadence`. Ratios are null in a year of fewer than CADENCE_MIN_UNITS units. */
export interface DeckCadence {
  weekend_pct: number | null;
  late_night_pct: number | null;
  early_pct: number | null;
  active_weeks_pct: number | null;
  top_weeks_share_pct: number | null;
  longest_gap_days: number | null;
  /** null also when fewer than two quarters have a month begun. */
  quarter_trend: QuarterTrend | null;
  builds_per_month: number | null;
  release_rhythm: ReleaseRhythm;
  /** Up to 4, strongest first; empty for a tiny year. Hints, never shown as they are. */
  signals: CadenceSignal[];
}

export const CADENCE_MIN_UNITS: number;
export const QUARTER_TRENDS: readonly QuarterTrend[];
export const RELEASE_RHYTHMS: readonly ReleaseRhythm[];
export const CADENCE_SIGNALS: Readonly<
  Record<
    CadenceSignal,
    (cadence: DeckCadence, extra: Record<string, number | null>) => number
  >
>;

export interface RedactionManifest {
  schema_version: number;
  edition: string;
  terms: Array<{ term: string; reason: string }>;
  emails: string[];
  paths: { absolute: string[]; files: string[] };
  sha_prefixes: string[];
  regexes: Array<{ name: string; pattern: string; flags: string }>;
  skipped_generic_names: string[];
  dropped_overlapping_terms: string[];
}

export interface MediaItem {
  id: string;
  build: string;
  repo_visibility: Visibility;
  privacy: Privacy;
  kind: "image" | "clip";
  treatment: "crisp" | "frosted";
  approved: boolean;
  sha256: string;
  original_sha256: string;
  bytes: number;
  file: string;
  mime: string;
  /** "local": the person's own file from `media --add`; absent for GitHub media. */
  source?: "local";
}

export interface MediaManifest {
  schema_version: number;
  edition: string;
  skipped?: string;
  items: MediaItem[];
}

export interface StoryNumber {
  stat: string;
  format?: StatFormat;
  offset?: number;
  prefix?: string;
  suffix?: string;
}

export interface StoryVisual {
  type?: "frame" | "scan" | "clip" | "replay" | "html" | "drawing";
  media?: string;
  device?: "browser" | "phone";
  html?: string;
  /**
   * replay: the window's title. A build slide's frame: its own title (at
   * most 48 characters, leak-checked) in place of the build's name.
   */
  title?: string;
  lines?: string[];
  style?: "terminal" | "checks";
}

export interface StorySlide {
  kind: string;
  build?: string;
  lead?: string;
  number?: StoryNumber | string | null;
  sentence?: string;
  visual?: StoryVisual;
  media?: string[];
  captions?: string[];
  chips?: string[];
  bg?: string;
  ink?: string;
  text_ink?: string;
  duration_ms?: number;
  /** The one-line monospace caption above the slide; null hides it. */
  caption?: string | null;
  /** opener only: where the deck draws the name and year over the art. */
  title?: OpenerTitleSpot;
  /** persona only: up to 3 short proof chips, numbers bound as {{path|format}}. */
  pills?: string[];
  /** models only: a provider's label on this slide, e.g. { "openai": "GPT" }; leak-checked. */
  labels?: Partial<Record<ProviderId, string>>;
  /** receipt only: the rows it shows, in order, by id (RECEIPT_ROW_IDS), at most RECEIPT_PERSONA_ROWS. */
  rows?: string[];
  /** true puts the slide in the 30 s trailer (SHORT_CAP_MS), with the opener, the persona and the receipt. */
  trailer?: boolean;
}

export type TypeStyle = "sans" | "serif" | "mono" | "rounded";
export type CornerStyle = "round" | "soft" | "square";

/** One theme: colours as 3- or 6-digit hex, 2–3 accents. */
export interface ThemeSpec {
  surface?: string;
  paper?: string;
  accents?: string[];
  type?: TypeStyle;
  corners?: CornerStyle;
}

/** stories.json `theme`: the deck's default and optional per-track themes, by deck-stats track id. */
export interface StoriesTheme {
  default?: ThemeSpec;
  tracks?: Record<string, ThemeSpec>;
}

/** stories.json `persona`: the kind of builder the agent read the person as. Copy, audited like any slide. */
export interface StoriesPersona {
  /** Two to four words, e.g. "the night-owl launcher". */
  label: string;
  /** One sentence; numbers bound as {{path|format}}. */
  line: string;
  /** The receipt banner's pill, at most 28 characters as drawn; numbers bound. */
  badge?: string;
}

export interface Stories {
  name?: string;
  theme?: StoriesTheme;
  persona?: StoriesPersona;
  slides: StorySlide[];
}

/** A complete theme: a dark surface, a light paper, three accents. */
export interface ResolvedTheme {
  surface: string;
  paper: string;
  accents: string[];
  type: TypeStyle;
  corners: CornerStyle;
  font: string;
  numberWeight: number;
  radius: number;
}

export interface SlidePalette {
  mode: "dark" | "light";
  bg: string;
  text: string;
  muted: string;
  caption: string;
  accents: string[];
  onAccent: string;
  /** A solid accent (pill, badge) that carries onAccent text at 4.5:1 or better. */
  fill: string;
  panel: string;
  line: string;
  glow: string[];
  glowAlpha: number;
  rawAccents: string[];
}

export interface BrandColor {
  hex: string;
  source: "tailwind" | "css" | "manifest" | "meta" | "logo";
  sources?: string[];
  score?: number;
  file?: string;
  name?: string | null;
}

/** One clone's brand scan (local only: it names files and may hold a logo). */
export interface BrandScan {
  root: string | null;
  colors: BrandColor[];
  type: TypeStyle | null;
  logo: { file: string; svg: string } | null;
}

/** An edition's brand-candidates.json, keyed by deck-stats track id. */
export interface BrandCandidates {
  schema_version?: number;
  kind?: string;
  main: string | null;
  tracks: Record<
    string,
    {
      privacy?: Privacy;
      colors: Array<{ hex: string; source?: string; name?: string }>;
      type: TypeStyle | null;
      logo?: string;
    }
  >;
}

export declare const FALLBACK_THEME: Readonly<Required<ThemeSpec>>;
export declare const FONT_STACKS: Record<TypeStyle, string>;
export declare function normalizeHex(value: unknown): string | null;
export declare function contrastRatio(a: string, b: string): number;
export declare function typeStyleOf(fontFamily: string): TypeStyle | null;
export declare function validateTheme(
  input: unknown,
  where?: string,
  warn?: (message: string) => void,
): ThemeSpec;
export declare function themeFromCandidates(
  candidates: {
    colors?: Array<{ hex: string }>;
    type?: TypeStyle | null;
  } | null,
): ThemeSpec | null;
export declare function completeTheme(
  partial: ThemeSpec,
  base?: Required<ThemeSpec>,
): ResolvedTheme;
export declare function resolveTheme(input: {
  storiesTheme?: unknown;
  candidates?: BrandCandidates | null;
  trackIds?: string[];
  warn?: (message: string) => void;
}): {
  source: "stories" | "scan" | "fallback";
  default: ResolvedTheme;
  tracks: Record<string, ResolvedTheme>;
};
/** A solid accent behind text: white or near-black text and a fill nudged to 4.5:1. */
/** Where a gradient from the first accent ends: the second, unless the blend would pass through green. */
export declare function gradientEnd(accents: readonly string[]): string;
export declare function accentFill(accent: string): {
  fill: string;
  on: string;
};
export declare function slidePalette(
  theme: ResolvedTheme,
  mode?: "dark" | "light",
): SlidePalette;
export declare function scanBrand(
  dir: string,
  deps?: { readFile?: (file: string) => string },
): BrandScan;
export declare function collectBrandCandidates(
  repos: Array<{ id: string; path?: string | null; privacy?: Privacy | null }>,
  deps?: { readFile?: (file: string) => string },
): Record<string, BrandScan>;
export declare function cleanLogo(svg: string): string | null;

export interface AuditFinding {
  check: "leak" | "parity" | "media" | "structure" | "offline";
  rule: string;
  match: string;
  where: string;
  detail: string;
  media_id?: string | null;
}

export interface AuditResult {
  ok: boolean;
  findings: AuditFinding[];
}

export interface EditionPlan {
  slug: string;
  name: string;
  repos: Record<
    string,
    {
      privacy: Privacy;
      label: string | null;
      visibility: Visibility;
      group: string | null;
    }
  >;
  public_only: boolean;
  privacy_modes: Privacy[];
  scope_line: string;
}

export interface HtmlSurfaces {
  texts: string[];
  comments: string[];
  attrs: Array<{ tag: string; name: string; value: string }>;
  styles: string[];
  scripts: string[];
  elements: Array<{
    tag: string;
    attrs: Array<{ name: string; value: string }>;
  }>;
}

export declare function parseCsv(value: unknown): string[];
export declare function slugify(value: string): string;
export declare function sha256(buffer: Buffer | string): string;
export declare function readJson<T = unknown>(file: string): T;
export declare function writeJson(file: string, value: unknown): string;
export declare function escapeHtml(value: unknown): string;
export declare function jsonForScript(value: unknown): string;
export declare function decodeEntities(value: string): string;
export declare function makeZoner(
  timezone?: string,
): (iso: string) => ZonedParts | null;
export declare function hourLabel(hour: number): string;
export declare function runBinary(
  bin: string,
  args: string[],
  options?: {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    encoding?: BufferEncoding;
  },
): string;
export declare function findOnPath(
  name: string,
  env?: NodeJS.ProcessEnv,
): string | null;
export declare function findLocalRepos(dirs: string[]): string[];
export declare function parseRemoteSlug(url: string): string | null;
export declare function readLocalRepo(
  dir: string,
  window: { since: string; until: string; authors?: string[] },
  runGit?: (args: string[]) => string,
): {
  commits: Array<Record<string, unknown>>;
  tags: Array<{ tag: string; date: string }>;
  defaultEmail: string;
};
export declare function parseCoAuthors(
  message: string,
): Array<{ name: string; email: string }>;
export declare function agentsIn(
  coAuthors: Array<{ name: string; email: string }>,
): string[];
export declare function buildIdentity(input?: {
  authors?: string[];
  viewerLogin?: string | null;
  defaultEmails?: string[];
}): Identity;
export interface RetryOptions {
  /** Tries per call, the first included. Default 6. */
  attempts?: number;
  sleep?: (ms: number) => void;
  /** Milliseconds since the epoch. */
  now?: () => number;
  /** In [0, 1), for jitter. */
  random?: () => number;
  /** Progress lines; stderr by default. */
  log?: (line: string) => void;
}
export interface GhSourceOptions extends RetryOptions {
  /** Folder where answers are saved and read back before any request. */
  cacheDir?: string | null;
}
export type GhFailure =
  | { kind: "transient"; reason: string }
  | { kind: "secondary"; reason: string; retryAfterMs: number | null }
  | { kind: "primary"; reason: string };
/** Sorts a failed gh call, or null when retrying will not fix it. */
export declare function classifyGhFailure(error: unknown): GhFailure | null;
export declare const GH_LIMIT_WAIT_CAP_MS: number;
export declare const GH_CACHE_DIR: string;
/** Repos (or release pages) asked for in one aliased GraphQL request. */
export declare const GH_REPO_BATCH: number;
/** GitHub's longest search query, in characters. */
export declare const GH_SEARCH_QUERY_MAX: number;
/** Saved answers older than this (by file mtime) are fetched again. */
export declare const GH_CACHE_MAX_AGE_MS: number;
export interface GhCall {
  (args: string[], options?: { parse?: false; before?: () => void }): string;
  (
    args: string[],
    options: { parse: true; before?: () => void; partial?: boolean },
  ): unknown;
}
/**
 * Wraps a gh runner so blips, cut-off answers and rate limits are retried:
 * transient ones with backoff, limits after GitHub says they lift.
 */
export declare function retryingGh(
  runGh: (args: string[]) => string,
  options?: RetryOptions,
): GhCall;
/** Holds calls to `limit` in any rolling `windowMs` (default 20 a minute). */
export declare function searchPacer(options?: {
  limit?: number;
  windowMs?: number;
  sleep?: (ms: number) => void;
  now?: () => number;
}): () => void;
export declare function createGhCliSource(
  runGh?: (args: string[]) => string,
  retry?: GhSourceOptions,
): GhSource;
export declare function createFixtureSource(
  fixture: Record<string, unknown>,
  baseDir?: string,
): GhSource;
export declare const STATS_EXPORT_KIND: "code-wrapped-stats-export";
export declare const STATS_EXPORT_VERSION: 1;
export declare const STATS_EXPORT_STALE_MS: number;
export interface StatsExportSource extends GhSource {
  kind: "stats-export";
  coverage: {
    from: string;
    through: string;
    prs: number;
    prs_with_detail: number;
  };
}
/**
 * A source answered from a Code Wrapped stats export v1 file (or its parsed
 * object). Only pullHtml, releaseHtml and download reach GitHub, through
 * `ghSource()` built on first use.
 */
export declare function createStatsExportSource(
  file: string | Record<string, unknown>,
  options?: { ghSource?: (() => GhSource) | null },
): StatsExportSource;
export declare function discover(
  options?: CliOptions,
  deps?: Deps,
): {
  year: number;
  viewer: string | null;
  repos: Array<{
    slug: string;
    name: string;
    owner: string | null;
    path: string | null;
    visibility: Visibility;
    /** Contributions this year; null when GitHub hides the private activity. */
    activity: number | null;
    suggested_group: string;
  }>;
};
export declare function parseGroupSpec(spec: string): GroupSpec;
export declare function matchSelector(
  selector: string,
  repo: {
    slug: string;
    owner?: string | null;
    visibility: string;
    path?: string | null;
  },
): boolean;
export declare function collect(options: CliOptions, deps?: Deps): RawContext;
export declare function clusterBuilds(
  raw: Omit<RawContext, "builds">,
  zone?: (iso: string) => ZonedParts | null,
): RawBuild[];
export declare function languageOf(filePath: string): string | null;
export declare function computeEditionStats(
  raw: RawContext,
  edition: EditionPlan,
  /** Collects notes for the person, such as why `stack` is null. */
  warnings?: string[],
): Omit<
  DeckStats,
  "schema_version" | "kind" | "year" | "cutoff" | "timezone" | "edition"
>;
export declare function termVariants(term: string): string[];
export declare function planEditions(
  raw: RawContext,
  options?: { splitByGroup?: boolean },
): EditionPlan[];
export declare function buildRedactionManifest(
  raw: RawContext,
  edition: EditionPlan,
): RedactionManifest;
export declare function createLeakScanner(
  manifest: RedactionManifest | null,
): (
  text: string,
  options?: { where?: string; colorSafe?: boolean },
) => AuditFinding[];
export declare function sanitize(options: CliOptions): {
  editions: Array<{
    slug: string;
    dir: string;
    scope_line: string;
    privacy_modes: Privacy[];
    /** Notes for the person, such as why `stack` is null. */
    warnings: string[];
  }>;
  /** One line per theme or care left out, or a focus.json that was not used. */
  warnings: string[];
};
export declare function resolveStat(stats: unknown, statPath: string): unknown;
export declare function formatStat(value: unknown, format?: StatFormat): string;
/** Where the deck draws the opener's name, year and "code wrapped." over its art. */
export type OpenerTitleSpot = "top" | "center" | "bottom";
export declare const OPENER_TITLE_SPOTS: readonly OpenerTitleSpot[];
/** The classes the opener kit styles; opener art may use these and its own x-… names. */
export declare const OPENER_KIT_CLASSES: readonly string[];
/** The opener art's size cap, in bytes of markup. */
export declare const OPENER_ART_CAP_BYTES: number;
/**
 * Validates a slide's visual markup. With `opener: true` it applies the
 * opener kit's rules and binds {{path|format}} through `bind`.
 */
export declare function validateVisualHtml(
  html: string,
  options?: {
    opener?: boolean;
    bind?: (statPath: string, format: string, tag: "span" | "tspan") => string;
  },
): string;
export declare function defaultStories(stats: DeckStats): Stories;
/** The address the deck's credit line and caption point viewers to. */
export declare const CREDIT_ADDRESS: string;
/** caption.txt's line for a deck that carries the credit. */
export declare const CREDIT_LINE: string;
/** The slide that carries the credit: the last receipt, or the last slide. */
export declare function creditSlideIndex(
  slides: ReadonlyArray<{ kind?: string }>,
): number;
export declare function render(
  options: {
    stats: string | DeckStats;
    out: string;
    stories?: string | Stories;
    name?: string;
    year?: string | number;
    template?: string;
    "media-manifest"?: string;
    /** brand-candidates.json (default: next to the stats file), or the object itself as `brand`. */
    "brand-candidates"?: string;
    brand?: BrandCandidates;
    /** false (or "no-sound") leaves the deck without its sound button and score. */
    sound?: boolean;
    "no-sound"?: boolean;
    /** false (or "no-credit") leaves out the "Make yours" line on the last slide. */
    credit?: boolean;
    "no-credit"?: boolean;
    /** The music's mood; a first render draws one at random. */
    mood?: string;
    /** A style file of the person's own (not with mood); the deck records it. */
    style?: string;
    /** The music's seed; a first render draws one at random, a re-render keeps the deck's. */
    seed?: string | number;
    /** Draw a fresh seed (and a built-in mood, unless --mood or --style) instead of keeping the deck's. */
    "new-music"?: boolean;
  },
  deps?: Pick<Deps, "randomInt">,
): {
  html: string;
  slides: number;
  warnings: string[];
  media: string[];
  /** Where the deck's theme came from. */
  theme: "stories" | "scan" | "fallback";
  /** The deck's music take and what it composed; null without sound. */
  music: {
    seed: number;
    /** The built-in mood, or null when the deck plays its own style. */
    mood: import("./music/engine.mjs").Mood | null;
    /** Whether the deck plays a style of the person's own. */
    style: boolean;
    key: string;
    mode: string;
    bpm: number;
  } | null;
};
export declare function parseHtmlSurfaces(html: string): HtmlSurfaces;
/** The deck gate: number parity, media gate and leak scan. Reused by the video export. */
export declare function auditDeck(input: {
  html: string;
  stats: DeckStats | Record<string, unknown>;
  manifest?: RedactionManifest | null;
  mediaManifest?: MediaManifest | null;
  sizeCapBytes?: number;
  /** The hosted copy's origin: `<meta property="og:image">` may name `<origin>/cover.png`. */
  publishOrigin?: string | null;
}): AuditResult;
export declare function audit(options: CliOptions): AuditResult;
/** One finding per local-only file (agent_history.json, focus.json) in any of `dirs`. */
export declare function localOnlyFindings(
  ...dirs: Array<string | null | undefined>
): AuditFinding[];
/** Pixel size of an image (PNG, JPEG, GIF, WebP) or MP4 clip from its header; null when unknown. */
export declare function mediaSize(
  bytes: Uint8Array,
): { width: number; height: number } | null;
export declare function extractMediaUrls(
  bodyHtml: string | undefined | null,
): Array<{ url: string; kind: "image" | "clip"; demo: boolean }>;
export declare function sniffMedia(
  buf: Buffer,
): { kind: "image" | "clip"; ext: string } | null;
/** File types `media --add` takes, by extension: "image" or "clip". */
export declare const LOCAL_MEDIA_TYPES: Readonly<
  Record<string, "image" | "clip">
>;
/** The most characters a build slide's own frame title may draw. */
export declare const FRAME_TITLE_MAX: number;
export declare function media(
  options: CliOptions,
  deps?: Deps,
): Promise<{
  skipped: string | null;
  candidates: string[];
  editions: Array<{ slug: string; items: number }> | string[];
}>;
export declare function parseArgs(argv: string[]): {
  command: string | undefined;
  positional: string[];
  options: CliOptions;
};
/** Whether `argv1` (process.argv[1]) is this script, compared through real paths so a symlinked folder still runs it. */
export declare function isEntryScript(
  argv1: string | undefined,
  file?: string,
): boolean;
export declare function runCli(
  argv: string[],
  io?: {
    stdout?: { write(chunk: string): unknown };
    stderr?: { write(chunk: string): unknown };
  },
  deps?: Deps & VideoDeps & PublishDeps,
): Promise<number>;

// ------------------------------------------------------------ media download

export declare const MEDIA_MAX_BYTES: number;
export declare const MEDIA_MAX_REDIRECTS: number;
/** True for https URLs on github.com or *.githubusercontent.com only. */
export declare function isGithubMediaUrl(url: string): boolean;
export declare function downloadMedia(
  url: string,
  options?: {
    fetchImpl?: (url: string, init: RequestInit) => Promise<Response>;
    maxBytes?: number;
    maxRedirects?: number;
    timeoutMs?: number;
  },
): Promise<Buffer>;

// --------------------------------------------------------------------- video

export type VideoCut = "full" | "short" | "feed";
export declare const VIDEO_FILES: Readonly<{
  full: "wrapped-9x16.mp4";
  short: "wrapped-9x16-short.mp4";
  feed: "wrapped-4x5.mp4";
  cover: "cover.png";
  caption: "caption.txt";
}>;
export declare const VIDEO_CUTS: readonly VideoCut[];
export declare const MISSING_TOOL_EXIT: number;

/** One slide of a rendered deck, as the recorder reads it. */
export interface DeckSlide {
  index: number;
  kind: string;
  durationMs: number;
  bg: string;
  number: number | null;
  /** The slide carries `"trailer": true` (data-trailer). */
  trailer?: boolean;
  html: string;
}
export interface FrameSegment {
  slide: number;
  kind: string;
  bg: string;
  firstFrame: number;
  frames: number;
  /** The slide time, in ms, of each frame. */
  times: number[];
}
export interface FramePlan {
  fps: number;
  frames: number;
  durationMs: number;
  segments: FrameSegment[];
}
export interface CutPlan extends FramePlan {
  cut: string;
  picks: number[];
}

/** One browser tab showing the deck. */
export interface DeckTab {
  seek(slideIndex: number, ms: number): Promise<unknown>;
  capture(): Promise<Buffer>;
}
export interface DeckDriver {
  info: { slideCount: number; durations: number[] };
  tabs: DeckTab[];
  setMode(mode: WrappedMode): Promise<unknown>;
  hideProgress(): Promise<unknown>;
  kill?(): void | Promise<unknown>;
  close(): Promise<void>;
}
export interface FrameEncoder {
  write(frame: Buffer): Promise<void>;
  end(): Promise<void>;
  /** Stops the encoder and resolves once it has exited. */
  abort?(): void | Promise<void>;
  /** Immediate stop, used when the process itself is interrupted; resolves on exit. */
  kill?(): void | Promise<unknown>;
}
export interface VideoDeps {
  log?: (line: string) => void;
  /** Stands in for node:crypto's randomInt when a deck without a recorded take draws one. */
  randomInt?: (min: number, max: number) => number;
  /** null means "not found"; leave out to search this machine. */
  chromePath?: string | null;
  ffmpegPath?: string | null;
  platform?: NodeJS.Platform;
  tabs?: number;
  openDeck?: (options: {
    chromePath: string;
    htmlFile: string;
    userDataDir: string;
    viewport: { width: number; height: number };
    tabs: number;
    /** Receives an immediate stop for the browser, which resolves once it has exited. */
    onChild?: (stop: () => unknown) => void;
  }) => Promise<DeckDriver>;
  spawnEncoder?: (args: string[]) => FrameEncoder;
  /** Stands in for fs.renameSync when files are put into --out. */
  rename?: (from: string, to: string) => void;
  /** Stands in for the music engine's `musicForStructure`, to compose each cut's score. */
  musicForStructure?: typeof import("./music/index.mjs").musicForStructure;
}

/** The original score of one cut, as composed for its video. */
export interface VideoMusic {
  /** The built-in mood, or null with a style of the person's own. */
  mood: string | null;
  style: boolean;
  key: string;
  mode: string;
  seed: number;
  /** Loudness and peak of the WAV, before the video encode. */
  lufs: number;
  peakDb: number;
}
export declare function publishOutputs(
  fromDir: string,
  names: string[],
  outDir: string,
  options?: { rename?: (from: string, to: string) => void },
): void;
/** Sets the exit code from `work`; exits 1 if the process drains first. */
export declare function exitWhenSettled(work: Promise<number>): Promise<void>;
/** A DevTools client over a WebSocket-like object. */
export interface CdpClient {
  send(method: string, params?: object, sessionId?: string): Promise<unknown>;
  once(method: string, sessionId?: string): Promise<unknown>;
  /** Fails every waiting and later call (the browser exited). */
  abort(why: string): void;
  close(): void;
}
export declare function cdpClient(
  socket: Pick<WebSocket, "send" | "close" | "addEventListener">,
  options?: { timeoutMs?: number },
): CdpClient;
export declare function spawnEncoder(
  ffmpegPath: string,
  args: string[],
  options?: { forceAfterMs?: number },
): Required<FrameEncoder> & { pid: number | undefined };
export interface Caption {
  text: string;
  caption: string;
  altText: string;
  hashtags: string[];
  scanText: string;
}
export type VideoResult =
  | {
      ok: true;
      files: string[];
      cuts: Record<
        string,
        { seconds: number; slides: number[]; frames: number }
      >;
      caption: Caption;
      /** The score of each recorded cut ("full" also feeds "feed"); null with --audio or --no-music. */
      music: Partial<Record<"full" | "short", VideoMusic>> | null;
    }
  | { ok: false; stage: "deck" | "caption"; findings: AuditFinding[] };

export declare function video(
  options: CliOptions,
  deps?: VideoDeps,
): Promise<VideoResult>;
export declare function readSlides(html: string): DeckSlide[];

// --------------------------------------------------------------------- music

/** What `music` returns: the leveled score and its samples; `file` when it wrote a WAV. */
export interface MusicCommandResult {
  score: import("./music/engine.mjs").Score;
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
  lufs: number;
  peakDb: number;
  durationMs: number;
  file?: string;
  warning?: string;
}
/** Composes original music from the deck's slide structure only and writes a WAV. */
export declare function music(
  options: CliOptions,
  deps?: Pick<Deps, "randomInt">,
): MusicCommandResult;
/** A built-in mood as a style, every field written out (`music --print-style`). */
export declare function printStyle(
  mood: string,
): import("./music/engine.mjs").Style;
/** A fresh random take; `randomInt` defaults to node:crypto's. */
export declare function drawTake(options?: {
  mood?: import("./music/engine.mjs").Mood;
  randomInt?: (min: number, max: number) => number;
}): MusicTake;
/** The take recorded in a rendered deck's music block, or null. */
export declare function deckTake(html: string): MusicTake | null;
/**
 * The score a deck plays: composed from its slides, each held for its own
 * data-dur snapped to whole bars, and leveled. Null when the slides cannot be scored.
 */
export declare function deckMusicScore(
  slides: DeckSlide[],
  take: MusicTake,
): import("./music/engine.mjs").Score | null;
/** Each slide's hold snapped to whole bars of the deck score's tempo, in ms; null when it cannot be scored. */
export declare function deckBarHolds(
  slides: DeckSlide[],
  take: MusicTake,
): number[] | null;
export declare function scaleDurations(
  durations: number[],
  options?: { capMs?: number; floorMs?: number },
): number[];
/** The short cut (up to SHORT_CAP_MS, 30 s): the slides marked trailer, else a five-act trailer in deck order: opener, hook, top build, a behavioural clue, the persona and the receipt (at most six). */
export declare function shortCutSlides(slides: DeckSlide[]): number[];
/** The marked trailer's slide indexes, or null when no slide is marked; throws past six. */
export declare function markedTrailerSlides(
  slides: DeckSlide[],
): number[] | null;
export declare function slideTimeAt(
  showMs: number,
  holdMs: number,
  pageMs: number,
): number;
export declare function framesFor(holds: number[], fps?: number): number[];
export declare function framesOnGrid(holds: number[], fps?: number): number[];
export declare function cutCapMs(cut: string): number;
/** The longest the full cut may run, in ms: 140 s (2 min 20 s, X's limit for a standard account). */
export declare const FULL_CAP_MS: number;
/** The longest the short cut (the trailer) may run, in ms: 30 s, the music engine's TRAILER_MAX_MS. */
export declare const SHORT_CAP_MS: number;
/** The least a slide is on screen in a video cut, in ms. */
export declare const MIN_SLIDE_MS: number;
/** The most slides the short cut holds. */
export declare const SHORT_CUT_SLIDES: number;
/** The hold of a slide without a readable data-dur, in ms: an ordinary slide's default. */
export declare const FALLBACK_HOLD_MS: number;
/** A length in ms as people read it: "30 s", "2 min 20 s". */
export declare function formatCap(ms: number): string;
/** The shortest and longest a slide may hold, in ms, its duration_ms included. */
export declare const MIN_HOLD_MS: number;
export declare const MAX_HOLD_MS: number;
/** Default holds in ms: the opener, a build, receipt, more or persona slide, and every other kind. */
export declare const DEFAULT_HOLDS: Readonly<{
  opener: number;
  big: number;
  ordinary: number;
}>;
/** A slide's hold when its story gives no duration_ms, in ms. */
export declare function defaultHoldMs(kind: string): number;
export declare function cutPlan(
  slides: DeckSlide[],
  cut: "full" | "short",
  options?: { fps?: number; holds?: number[] },
): CutPlan;
export declare function frameList(
  plan: FramePlan,
): Array<{ slide: number; t: number }>;
export declare function recordCut(options: {
  tabs: DeckTab[];
  plan: FramePlan;
  encoder: FrameEncoder;
  onProgress?: (done: number, total: number) => void;
  ahead?: number;
}): Promise<number>;
export declare function stripPngMetadata(png: Buffer): Buffer;
export declare function encodeArgs(options: {
  fps: number;
  durationMs: number;
  segments: Array<Pick<FrameSegment, "bg" | "firstFrame" | "frames">>;
  outputs: Array<{ file: string; aspect: "9x16" | "4x5" }>;
  audio?: string | null;
}): string[];
export declare function audioLengthMs(
  durationMs: number,
  sampleRate?: number,
): number;
/** caption.txt from the slides' own words: the opener, the Builder Archetype reveal and the Act I hook lead. */
/** "An" before a count spoken with a vowel sound (8, 11, 18, 80–89…), else "A". */
export declare function countArticle(n: number): "A" | "An";
export declare function buildCaption(
  slides: DeckSlide[],
  options?: { year?: number | string | null },
): Caption;
export declare function slideText(slideHtml: string): string[];
export declare function findChrome(options?: {
  explicit?: string | null;
  env?: Record<string, string | undefined>;
  platform?: NodeJS.Platform;
  exists?: (p: string) => boolean;
  onPath?: (name: string) => string | null;
}): string | null;
export declare function chromeArgs(
  userDataDir: string,
  options?: { platform?: NodeJS.Platform; isRoot?: boolean },
): string[];
export declare function toolGuidance(
  missing: Array<"chrome" | "ffmpeg">,
  platform?: NodeJS.Platform,
): string;

/** The deterministic playback hook assets/template.html exposes as window.__wrapped. */
export interface WrappedHook {
  readonly slideCount: number;
  readonly durations: readonly number[];
  readonly index: number;
  readonly mode: WrappedMode;
  seek(slideIndex: number, ms: number): Promise<void>;
  setMode(mode: WrappedMode): void;
  play(): void;
  pause(): void;
  next(): void;
  prev(): void;
}

// ------------------------------------------------------------------- publish

export declare const PUBLISH_API: string;
export declare const PUBLISH_STATE_FILE: string;
export declare const PUBLISH_COPIES_DIR: string;
export declare const PUBLISH_MAX_BYTES: number;
export declare const DEFAULT_VIDEOS_DIR: string;
export declare const SIZE_REFUSAL_CODES: readonly string[];
export declare const HOSTED_VIDEO_FILES: readonly string[];
export declare const HOSTED_COVER_FILE: string;
export declare const HOSTED_FILE_MAX_BYTES: number;
export declare const WEB_COPY_TARGET_BYTES: number;
export declare const PART_BYTES: number;
export declare const MAX_PARTS: number;

export interface PublishDeps {
  log?: (line: string) => void;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  env?: Record<string, string | undefined>;
  /** null: as if ffmpeg were missing. */
  ffmpegPath?: string | null;
  /** Runs ffmpeg; returns its stderr text, throws on a non-zero exit. */
  runFfmpeg?: (bin: string, args: string[]) => string;
  platform?: NodeJS.Platform;
  partBytes?: number;
  hostedFileMaxBytes?: number;
  webCopyTargetBytes?: number;
  publishMaxBytes?: number;
}

export interface PublishWebCopy {
  file: string;
  bytes: number;
  original_bytes: number;
}

export type PublishResult =
  | {
      ok: true;
      live_url: string;
      /** Holds the private manage capability: never post it. */
      manage_url: string;
      expires_at: string;
      link_changed: boolean;
      previous_url: string | null;
      files: string[];
      videos: string[];
      videos_stayed_local: boolean;
      web_copies: PublishWebCopy[];
      notices: string[];
      state_file: string;
    }
  | {
      ok: false;
      stage: "deck" | "caption" | "hosted";
      findings: AuditFinding[];
    };

export declare function publish(
  options: CliOptions,
  deps?: PublishDeps,
): Promise<PublishResult>;
export declare function readPublishState(
  file: string,
): Record<string, unknown> | null;
export declare function writePublishState(file: string, state: unknown): void;

/** The hosted copy of a deck: link-preview tags and the cuts it offers. */
export declare function hostedDeckHtml(
  html: string,
  options: { origin: string; videos?: string[]; cover?: boolean },
): string;
export declare function siteArchives(options: {
  origin: string;
  files: Record<string, Buffer>;
}): {
  source: Buffer;
  output: Buffer;
  sourceBytes: number;
  outputBytes: number;
  sourceSha256: string;
  outputSha256: string;
  sourceNames: string[];
  outputNames: string[];
};
export declare function storedZip(
  entries: Array<{ name: string; data: Buffer }>,
): Buffer;
export declare function readStoredZip(zip: Buffer): Record<string, Buffer>;

export declare class GuestApiError extends Error {
  status: number;
  code: string;
  detail: unknown;
  retryAfterS: number | null;
}
export declare function guestSitesClient(options: {
  api: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
  partBytes?: number;
}): Record<string, (...args: never[]) => Promise<unknown>>;

export declare function parseDuration(text: string): number | null;
export declare function webCopyVideoKbps(
  seconds: number,
  targetBytes?: number,
): number;
export declare function webCopyArgs(options: {
  input: string;
  output: string;
  videoKbps: number;
}): string[];
export declare function makeWebCopy(options: {
  input: string;
  output: string;
  ffmpeg: string;
  run: (bin: string, args: string[]) => string;
  maxBytes?: number;
  targetBytes?: number;
}):
  | { ok: true; bytes: number; videoKbps: number }
  | { ok: false; reason: string };
