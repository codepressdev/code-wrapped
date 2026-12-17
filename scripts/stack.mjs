/**
 * The stack split: which layers of a product each merged pull request
 * touched (frontend, backend, infra, mobile, agents, data), from the paths of
 * its files. collect reads each pull request's paths into a list of layers in
 * raw_context.json; sanitize counts them into deck-stats.json `stack`, counts
 * only, so no path ever reaches a deck. The rules are generic extensions and
 * folder names (the table in references/story-catalog.md); `collect --layer
 * '<glob>=<layer>'` overrides them for an unusual layout.
 */

/** The layers, in the order deck-stats.json lists them. */
export const STACK_LAYERS = Object.freeze([
  "frontend",
  "backend",
  "infra",
  "mobile",
  "agents",
  "data",
]);
/** `stack` is null below this many merged pull requests with paths… */
export const STACK_MIN_PRS = 50;
/** …or when fewer than this share of the year's pull requests have paths. */
export const STACK_MIN_COVERAGE_PCT = 20;
/** `kind` is "full-stack" when frontend and backend each reach this share. */
export const STACK_FULL_MIN_PCT = 25;
/**
 * The stack slide's default sentence names the second layer only at this
 * share or more: a smaller one would undercut the top layer's reveal.
 */
export const STACK_SECOND_MIN_PCT = 10;

/** What the bars call each layer. */
export const STACK_LABELS = Object.freeze({
  frontend: "frontend",
  backend: "backend",
  infra: "infra & CI",
  mobile: "mobile",
  agents: "agents",
  data: "data",
});

// A path never counts when it is built or vendored code, a lockfile, a test
// or (unless it instructs an agent) a doc.
const GENERATED =
  /(^|\/)(node_modules|vendor|third_party|dist|build|out|\.next|\.nuxt|coverage|Pods)\//i;
const LOCKFILE =
  /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|Cargo\.lock|poetry\.lock|uv\.lock|Pipfile\.lock|Gemfile\.lock|composer\.lock|Podfile\.lock|Package\.resolved|go\.sum|flake\.lock|mix\.lock|pubspec\.lock)$|\.lock$/i;
const TEST =
  /(^|\/)(tests?|__tests__|__mocks__|__snapshots__|specs?|e2e|testdata|test-fixtures)\/|(^|\/)[^/]+[._-](test|spec)s?\.[^/]+$|(^|\/)test_[^/]+\.py$|(^|\/)conftest\.py$|\.snap$/i;
const DOC =
  /(^|\/)(docs?|documentation)\/|\.(md|mdx|markdown|rst|adoc|txt)$|(^|\/)(README|CHANGELOG|CHANGES|LICENSE|NOTICE|CONTRIBUTING|AUTHORS)([._-][^/]*)?$/i;

/**
 * The default rules, tried in this order: the first layer whose file name,
 * folder (any folder on the path) or extension matches wins. Frontend and
 * backend folders are weighed together, the innermost one first (web/api/ is
 * backend), and their extensions only after every folder.
 */
export const STACK_RULES = Object.freeze([
  {
    layer: "agents",
    files: [
      "AGENTS.md",
      "CLAUDE.md",
      "GEMINI.md",
      "SKILL.md",
      ".cursorrules",
      ".windsurfrules",
      "copilot-instructions.md",
      ".mcp.json",
      "mcp.json",
    ],
    dirs: [
      ".claude",
      ".cursor",
      ".codex",
      ".agents",
      "agents",
      "prompts",
      "skills",
    ],
    exts: ["prompt"],
  },
  {
    layer: "infra",
    files: [
      "Dockerfile",
      "Containerfile",
      "Jenkinsfile",
      "Procfile",
      ".gitlab-ci.yml",
      "docker-compose.yml",
      "docker-compose.yaml",
      "compose.yml",
      "compose.yaml",
      "fly.toml",
      "vercel.json",
      "netlify.toml",
      "render.yaml",
      "serverless.yml",
    ],
    dirs: [
      ".github",
      ".circleci",
      ".buildkite",
      ".gitlab",
      ".devcontainer",
      "infra",
      "infrastructure",
      "terraform",
      "deploy",
      "deployment",
      "deployments",
      "k8s",
      "kubernetes",
      "helm",
      "ansible",
      "ops",
      "docker",
    ],
    exts: ["tf", "tfvars", "hcl"],
  },
  {
    layer: "data",
    files: [],
    dirs: [
      "migrations",
      "alembic",
      "dbt",
      "etl",
      "notebooks",
      "warehouse",
      "sql",
      "seeds",
    ],
    exts: ["sql", "ipynb", "prisma", "dbml"],
  },
  {
    layer: "mobile",
    files: [],
    dirs: ["ios", "android", "mobile"],
    exts: ["swift", "m", "mm", "dart", "storyboard", "xib", "pbxproj"],
  },
  {
    layer: "frontend",
    files: [],
    dirs: [
      "web",
      "webapp",
      "www",
      "frontend",
      "client",
      "ui",
      "components",
      "pages",
      "styles",
      "public",
    ],
    exts: [
      "tsx",
      "jsx",
      "vue",
      "svelte",
      "astro",
      "css",
      "scss",
      "sass",
      "less",
      "html",
      "htm",
    ],
  },
  {
    layer: "backend",
    files: [],
    dirs: [
      "api",
      "apis",
      "server",
      "backend",
      "lambda",
      "lambdas",
      "functions",
      "worker",
      "workers",
    ],
    exts: [
      "py",
      "go",
      "rb",
      "rs",
      "java",
      "kt",
      "php",
      "cs",
      "ex",
      "exs",
      "erl",
      "scala",
      "clj",
    ],
  },
]);

const RULE = Object.fromEntries(
  STACK_RULES.map((r) => [
    r.layer,
    {
      files: new Set(r.files.map((f) => f.toLowerCase())),
      dirs: new Set(r.dirs.map((d) => d.toLowerCase())),
      exts: new Set(r.exts),
    },
  ]),
);
const FIRST = ["agents", "infra", "data", "mobile"];
const SIDES = ["frontend", "backend"];

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * A --layer glob as a RegExp over a whole repo-relative path: `*` stays in
 * one folder, `**` crosses folders, `?` is one character. A glob with no `/`
 * matches a file name in any folder; one ending in `/` matches everything in
 * that folder.
 */
export function layerGlob(glob) {
  let g = String(glob).trim().replace(/\\/g, "/").replace(/^\.\//, "");
  if (g.endsWith("/")) g += "**";
  const anywhere = !g.includes("/");
  let re = "";
  for (let i = 0; i < g.length; i += 1) {
    const c = g[i];
    if (c === "*" && g[i + 1] === "*") {
      if (g[i + 2] === "/") {
        re += "(?:.*/)?";
        i += 2;
      } else {
        re += ".*";
        i += 1;
      }
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += escapeRegExp(c);
  }
  return new RegExp(`^${anywhere ? "(?:.*/)?" : ""}${re}$`);
}

/**
 * `--layer '<glob>=<layer>'` as { glob, layer }, or null when it is not one
 * (no `=`, an empty glob, or a layer not in STACK_LAYERS).
 */
export function parseLayerSpec(spec) {
  const text = String(spec ?? "");
  const eq = text.lastIndexOf("=");
  if (eq <= 0) return null;
  const glob = text.slice(0, eq).trim();
  const layer = text
    .slice(eq + 1)
    .trim()
    .toLowerCase();
  if (!glob || !STACK_LAYERS.includes(layer)) return null;
  return { glob, layer };
}

/** Whether a path never counts, whatever --layer says: built or vendored code, a lockfile, a test. */
function ignored(p) {
  return GENERATED.test(p) || LOCKFILE.test(p) || TEST.test(p);
}

function matches(rule, base, dirs, ext) {
  return (
    rule.files.has(base) ||
    (base.startsWith("dockerfile") && rule.files.has("dockerfile")) ||
    (base.startsWith("docker-compose") &&
      rule.files.has("docker-compose.yml")) ||
    dirs.some((d) => rule.dirs.has(d)) ||
    (ext !== "" && rule.exts.has(ext))
  );
}

/**
 * The layer one repo-relative path belongs to, or null (a test, a doc, a
 * lockfile, built code, or a file no rule knows). `overrides` are compiled
 * --layer rules, tried after the never-count paths and before the defaults.
 */
export function layerOf(filePath, overrides = []) {
  const p = String(filePath ?? "")
    .replace(/\\/g, "/")
    .replace(/^\.?\//, "");
  if (!p || ignored(p)) return null;
  const parts = p.toLowerCase().split("/");
  const base = parts.pop() ?? "";
  const dirs = parts;
  const ext = base.includes(".") ? base.slice(base.lastIndexOf(".") + 1) : "";
  // An agent's instructions are Markdown, but never a doc; no --layer makes
  // a doc count.
  const agents = matches(RULE.agents, base, dirs, ext);
  if (!agents && DOC.test(p)) return null;
  for (const o of overrides) if (o.re.test(p)) return o.layer;
  if (agents) return "agents";
  for (const layer of FIRST.slice(1))
    if (matches(RULE[layer], base, dirs, ext)) return layer;
  for (let i = dirs.length - 1; i >= 0; i -= 1)
    for (const layer of SIDES) if (RULE[layer].dirs.has(dirs[i])) return layer;
  for (const layer of SIDES) if (RULE[layer].exts.has(ext)) return layer;
  return null;
}

/** --layer rules ({ glob, layer }) compiled for layerOf. */
export function compileLayerRules(rules = []) {
  return (rules ?? []).map((r) => ({ layer: r.layer, re: layerGlob(r.glob) }));
}

/**
 * The layers one pull request touched, each once, in STACK_LAYERS order; []
 * when its paths are all tests, docs, lockfiles or unknown; null when it has
 * no paths at all. `files` is a list of [path, additions, deletions] or of
 * paths.
 */
export function prLayers(files, compiled = []) {
  const paths = (files ?? [])
    .map((f) => (Array.isArray(f) ? f[0] : f))
    .filter((p) => typeof p === "string" && p);
  if (!paths.length) return null;
  const hit = new Set(paths.map((p) => layerOf(p, compiled)));
  return STACK_LAYERS.filter((l) => hit.has(l));
}

const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/**
 * deck-stats.json `stack` from the year's merged pull requests, and a warning
 * when it is null. Each pull request counts once in each layer it touched;
 * shares are of the pull requests with paths. `prs` carry `layers` (from
 * collect) or, from an older raw_context.json, `files` read with `rules`.
 */
export function stackOf(prs, rules = []) {
  const compiled = compileLayerRules(rules);
  const counts = Object.fromEntries(STACK_LAYERS.map((l) => [l, 0]));
  let withPaths = 0;
  for (const pr of prs) {
    const layers =
      pr.layers === undefined ? prLayers(pr.files, compiled) : pr.layers;
    if (!Array.isArray(layers)) continue;
    withPaths += 1;
    for (const l of new Set(layers)) if (l in counts) counts[l] += 1;
  }
  const total = prs.length;
  if (
    withPaths < STACK_MIN_PRS ||
    withPaths * 100 < STACK_MIN_COVERAGE_PCT * total
  )
    return {
      stack: null,
      warning: `no stack split: ${withPaths} of ${total} merged pull ${total === 1 ? "request" : "requests"} had file paths (${pct(withPaths, total)}%); it needs ${STACK_MIN_PRS} or more, and at least ${STACK_MIN_COVERAGE_PCT}% of them, so render refuses the stack slide.`,
    };
  const layers = Object.fromEntries(
    STACK_LAYERS.map((l) => [
      l,
      { prs: counts[l], share_pct: pct(counts[l], withPaths) },
    ]),
  );
  const ranked = STACK_LAYERS.filter((l) => counts[l] > 0).sort(
    (a, b) =>
      counts[b] - counts[a] ||
      STACK_LAYERS.indexOf(a) - STACK_LAYERS.indexOf(b),
  );
  const pick = (id) => (id ? { id, share_pct: layers[id].share_pct } : null);
  const top = pick(ranked[0]);
  const kind =
    layers.frontend.share_pct >= STACK_FULL_MIN_PCT &&
    layers.backend.share_pct >= STACK_FULL_MIN_PCT
      ? "full-stack"
      : (top?.id ?? null);
  return {
    stack: {
      layers,
      top,
      second: pick(ranked[1]),
      kind,
      coverage: { prs_with_paths: withPaths, prs: total },
    },
    warning: top
      ? null
      : `the stack split has no layer: none of the ${withPaths} merged pull requests with paths touched a file the layer rules know, so render refuses the stack slide. Collect again with --layer '<glob>=<layer>' for this layout.`,
  };
}

/** The default lead's answer for each `stack.kind`. */
export const STACK_KIND_LEADS = Object.freeze({
  "full-stack": "Full stack.",
  frontend: "Frontend at heart.",
  backend: "Backend at heart.",
  infra: "Infra and CI at heart.",
  mobile: "Mobile at heart.",
  agents: "An agent builder at heart.",
  data: "Data at heart.",
});

/** How the default sentence names each layer. */
export const STACK_NOUNS = Object.freeze({
  frontend: "the frontend",
  backend: "the backend",
  infra: "infra and CI",
  mobile: "mobile",
  agents: "agent tooling",
  data: "data",
});
