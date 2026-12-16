#!/usr/bin/env node
// Code Wrapped's self-test: it needs only Node 24 and git, no install.
//
// It builds a deck from made-up data, as a person would, through the CLI:
//   collect over a scratch git repository (plus a recorded GitHub answer, so
//   nothing is fetched) -> sanitize -> render -> audit,
// then checks the privacy rules hold: private repo names never reach the
// deck's stats or HTML, and a deck with a planted leak (a hidden repo name, a
// code name, an email, a local path, a pull request number) fails the audit.
//
// It also renders an opener drawn the way an agent draws one (the kit's
// classes, the theme's colours, bound numbers) and checks it passes the audit.
//
// It also composes the deck's original music (the `music` command, which needs
// no ffmpeg) and checks the WAV it writes: header, length and peak.
//
//   node scripts/selftest.mjs               run the checks; exit 0 when all pass
//   node scripts/selftest.mjs --keep <dir>  also leave the run and deck in <dir>
//
// Every name, email and repository here is invented.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(HERE, "code_wrapped.mjs");
const YEAR = "2026";

const SAM = "sam@rivera.example";
const AUTHORS = `${SAM},samr`;
const CODE_NAME = "Project Falcon";
// Names the private groups hide: none may reach a deck.
const HIDDEN = ["northwind", "ledger", "diary", CODE_NAME];

const [major] = process.versions.node.split(".").map(Number);
if (major < 24) {
  console.error(
    `selftest: Node 24 or newer is needed (this is ${process.version}).`,
  );
  process.exit(1);
}

/** Runs the CLI and returns { status, stdout, stderr }. */
function cli(args) {
  const result = spawnSync(process.execPath, [CLI, ...args], {
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1" },
  });
  if (result.error) throw result.error;
  return result;
}

/** Runs the CLI and fails the test unless it exits 0. */
function ok(args) {
  const result = cli(args);
  assert.equal(
    result.status,
    0,
    `code_wrapped.mjs ${args[0]} exited ${result.status}\n${result.stdout}\n${result.stderr}`,
  );
  return result.stdout;
}

const COMMITS = [
  ["2025-11-05T10:00:00Z", "feat: first editor", "src/editor/core.js"],
  [
    "2026-01-12T15:00:00Z",
    "feat(editor): live preview pane (#12)",
    "src/editor/preview.js",
    "v1.0.0",
  ],
  [
    "2026-01-13T16:00:00Z",
    "feat(editor): split view (#14)",
    "src/editor/split.js",
  ],
  [
    "2026-02-03T22:00:00Z",
    "feat(sync): conflict resolver (#15)",
    "src/sync/merge.py",
  ],
  [
    "2026-03-10T21:30:00Z",
    "feat(sync): background sync (#16)",
    "src/sync/background.js",
    "v1.1.0",
  ],
  [
    "2026-03-11T09:10:00Z",
    "fix(sync): retry on wake",
    "src/sync/background.js",
  ],
  [
    "2026-04-02T14:00:00Z",
    "feat(share): public share links (#17)",
    "src/share/links.js",
  ],
  ["2026-04-03T08:30:00Z", "docs: share links", "README.md"],
];

/** A public repository with a year of commits, made with one fast-import. */
function makeRepo(dir) {
  execFileSync("git", ["init", "-q", "-b", "main", dir]);
  let stream = "";
  let mark = 1;
  let prev = 0;
  for (const [date, subject, file, tag] of COMMITS) {
    const content = `// ${subject}\n${"x\n".repeat(5)}`;
    const blob = mark++;
    const commit = mark++;
    stream += `blob\nmark :${blob}\ndata ${Buffer.byteLength(content)}\n${content}\n`;
    const who = `Sam Rivera <${SAM}> ${Math.floor(Date.parse(date) / 1000)} +0000`;
    const msg = `${subject}\n`;
    stream += `commit refs/heads/main\nmark :${commit}\nauthor ${who}\ncommitter ${who}\ndata ${Buffer.byteLength(msg)}\n${msg}`;
    if (prev) stream += `from :${prev}\n`;
    stream += `M 100644 :${blob} ${file}\n\n`;
    if (tag) stream += `reset refs/tags/${tag}\nfrom :${commit}\n\n`;
    prev = commit;
  }
  execFileSync("git", ["-C", dir, "fast-import", "--quiet"], { input: stream });
  execFileSync("git", [
    "-C",
    dir,
    "remote",
    "add",
    "origin",
    "git@github.com:samr/kite.git",
  ]);
}

function pr(number, title, mergedAt, file, extra = {}) {
  return {
    number,
    title,
    mergedAt,
    author: { login: "samr" },
    mergedBy: { login: "samr" },
    headRefName: title.replace(/\W+/g, "-").toLowerCase(),
    labels: [],
    milestone: null,
    body: "",
    files: [{ path: file, additions: 40, deletions: 4 }],
    commits: [],
    ...extra,
  };
}

/** What `gh` would answer for this person, recorded so nothing is fetched. */
function ghFixture() {
  return {
    viewer: { login: "samr" },
    repos: [
      {
        nameWithOwner: "samr/kite",
        isPrivate: false,
        owner: { login: "samr" },
        contributions: 8,
      },
      {
        nameWithOwner: "northwind/ledger",
        isPrivate: true,
        owner: { login: "northwind" },
        contributions: 7,
      },
      {
        nameWithOwner: "samr/diary",
        isPrivate: true,
        owner: { login: "samr" },
        contributions: 2,
      },
    ],
    pulls: {
      "samr/kite": [
        pr(
          12,
          "feat(editor): live preview pane",
          "2026-01-12T15:05:00Z",
          "src/editor/preview.js",
        ),
        pr(
          17,
          "feat(share): public share links",
          "2026-04-02T14:00:00Z",
          "src/share/links.js",
        ),
      ],
      "northwind/ledger": [
        pr(
          101,
          `feat(refunds): ${CODE_NAME} partial refunds`,
          "2026-02-02T10:00:00Z",
          "src/refunds/ledger.js",
        ),
        pr(
          102,
          "feat(refunds): refund webhooks",
          "2026-02-09T11:00:00Z",
          "src/refunds/hooks.js",
        ),
        pr(
          103,
          "fix(refunds): rounding on partial refunds",
          "2026-02-10T23:00:00Z",
          "src/refunds/ledger.js",
        ),
        pr(
          104,
          "feat(payouts): weekly payout batches",
          "2026-04-14T09:00:00Z",
          "src/payouts/batch.js",
        ),
        pr(
          105,
          "feat(payouts): payout export",
          "2026-04-15T09:30:00Z",
          "src/payouts/export.js",
        ),
        pr(
          106,
          "feat: audit trail export",
          "2026-05-20T13:00:00Z",
          "src/audit/export.js",
        ),
      ],
      "samr/diary": [
        pr(
          7,
          "feat(entries): mood tags",
          "2026-03-01T08:00:00Z",
          "src/entries/mood.js",
        ),
      ],
    },
    releases: {
      "samr/kite": [
        {
          tagName: "v1.1.0",
          publishedAt: "2026-03-10T21:40:00Z",
          name: "v1.1.0",
        },
      ],
    },
    assets: {},
  };
}

/** Builds the synthetic deck under `root`; returns its paths. */
export function buildSyntheticDeck(root) {
  const repo = path.join(root, "kite");
  makeRepo(repo);
  const fixture = path.join(root, "gh.json");
  writeFileSync(fixture, JSON.stringify(ghFixture()));
  const run = path.join(root, "run");
  ok([
    "collect",
    "--out",
    run,
    "--year",
    YEAR,
    "--dirs",
    repo,
    "--gh-fixture",
    fixture,
    "--author",
    AUTHORS,
    "--timezone",
    "UTC",
    "--group",
    "public=public:full",
    "--group",
    "work=org:northwind:generalized",
    "--group",
    "secret=repo:samr/diary:metrics-only",
    "--redact-terms",
    CODE_NAME,
  ]);
  ok(["sanitize", "--run-dir", run]);
  const edition = path.join(run, "editions", "all");
  const stats = path.join(edition, "deck-stats.json");
  const dist = path.join(root, "dist");
  // The deck's sound measures its whole track (seconds of work) each time it
  // is composed or audited: the sound has its own check below, on a short deck.
  ok([
    "render",
    "--stats",
    stats,
    "--name",
    "Sam",
    "--out",
    dist,
    "--no-sound",
  ]);
  return {
    repo,
    run,
    edition,
    stats,
    html: path.join(dist, "index.html"),
    dist,
  };
}

const checks = [];
const check = (name, fn) => checks.push([name, fn]);

let deck;
let scratch;

check("collect, sanitize and render make a deck", () => {
  assert.ok(existsSync(path.join(deck.run, "raw_context.json")));
  assert.ok(existsSync(deck.stats));
  assert.ok(existsSync(path.join(deck.edition, "redaction_manifest.json")));
  assert.ok(existsSync(deck.html));
  assert.ok(existsSync(path.join(deck.dist, "favicon.svg")));
  const stats = JSON.parse(readFileSync(deck.stats, "utf8"));
  assert.ok(stats.totals.merged_prs > 0, "the deck counts pull requests");
  assert.ok(stats.totals.commits > 0, "the deck counts commits");
  assert.ok(Object.keys(stats.builds).length > 0, "the deck has builds");
});

check("the audit passes on the rendered deck", () => {
  const result = cli(["audit", "--html", deck.html, "--stats", deck.stats]);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});

const CREDIT = "github.com/codepressdev/code-wrapped";
const creditLines = (text) =>
  text.match(/<p class="credit\b[^"]*"[^>]*>[\s\S]*?<\/p>/g) ?? [];

check(
  "the last slide carries the credit; --no-credit leaves it out; both pass the audit",
  () => {
    const text = readFileSync(deck.html, "utf8");
    const lines = creditLines(text);
    assert.equal(lines.length, 1, "one credit line");
    assert.match(lines[0], /Make yours/);
    assert.ok(lines[0].includes(CREDIT), "the credit names the skill's home");
    assert.doesNotMatch(lines[0], /<a\b/, "the credit is not a link");
    const sections = text.split("<section ");
    assert.match(
      sections.find((s) => s.includes('class="credit')) ?? "",
      /data-kind="receipt"/,
      "the credit is on the receipt",
    );

    const dist = path.join(scratch, "no-credit-dist");
    ok([
      "render",
      "--stats",
      deck.stats,
      "--name",
      "Sam",
      "--out",
      dist,
      "--no-sound",
      "--no-credit",
    ]);
    const html = path.join(dist, "index.html");
    const plain = readFileSync(html, "utf8");
    assert.equal(creditLines(plain).length, 0, "--no-credit: no credit line");
    assert.ok(!plain.includes(CREDIT), "--no-credit: no address");
    const passed = cli(["audit", "--html", html, "--stats", deck.stats]);
    assert.equal(passed.status, 0, `${passed.stdout}\n${passed.stderr}`);
  },
);

check("private names never reach the stats or the deck", () => {
  for (const file of [deck.stats, deck.html]) {
    const text = readFileSync(file, "utf8").toLowerCase();
    for (const name of HIDDEN)
      assert.ok(
        !text.includes(name.toLowerCase()),
        `${path.basename(file)} names a hidden term`,
      );
  }
});

// An opener as an agent draws it: kit classes, theme variables, bound numbers.
const AGENT_OPENER = [
  '<div class="k-mesh"></div><div class="k-upper"><div class="k-window">',
  '<div class="k-bar">zsh</div><div class="k-code">',
  '<span class="k-line k-type" style="--n:20"><span class="k-c1">❯</span> /code-wrapped {{year|text}}</span>',
  '<span class="k-line k-type" style="--i:1;--n:28"><span class="k-c2">✓</span> {{totals.merged_prs}} pull requests merged</span>',
  '<span class="k-line k-type" style="--i:2;--n:18"><span class="k-c2">✓</span> audit passed <span class="k-caret k-blink"></span></span>',
  "</div></div></div>",
].join("");

check("the default opener is the year in pixels, one square a day", () => {
  const html = readFileSync(deck.html, "utf8");
  const stats = JSON.parse(readFileSync(deck.stats, "utf8"));
  const art = /data-art="opener"[^>]*>([\s\S]*?)<\/div><div class="body">/.exec(
    html,
  );
  assert.ok(art, "the opener has an art layer");
  assert.equal(
    art[1].match(/<rect /g)?.length,
    stats.calendar.daily.length,
    "one square per day of the year",
  );
});

check("an opener drawn by the agent renders and passes the audit", () => {
  const stories = path.join(scratch, "opener-stories.json");
  const dist = path.join(scratch, "opener-dist");
  writeFileSync(
    stories,
    JSON.stringify({
      name: "Sam",
      theme: {
        default: { surface: "#221A16", accents: ["#FF6B35", "#2EC4B6"] },
      },
      slides: [
        { kind: "opener", title: "bottom", visual: { html: AGENT_OPENER } },
        { kind: "receipt" },
      ],
    }),
  );
  ok([
    "render",
    "--stats",
    deck.stats,
    "--stories",
    stories,
    "--out",
    dist,
    "--no-sound",
  ]);
  const html = path.join(dist, "index.html");
  const text = readFileSync(html, "utf8");
  assert.ok(text.includes('class="k-line k-type"'), "the art is in the deck");
  const passed = cli(["audit", "--html", html, "--stats", deck.stats]);
  assert.equal(passed.status, 0, `${passed.stdout}\n${passed.stderr}`);
  // A number typed into the art is one the audit cannot check.
  const typed = path.join(dist, "typed.html");
  writeFileSync(
    typed,
    text.replace(
      'data-art="opener" aria-hidden="true">',
      "$&<span>99 releases</span>",
    ),
  );
  const refused = cli(["audit", "--html", typed, "--stats", deck.stats]);
  assert.equal(refused.status, 2, `${refused.stdout}\n${refused.stderr}`);
  assert.match(refused.stdout + refused.stderr, /unbound-number/);
  // Art that carries a script never renders.
  writeFileSync(
    stories,
    JSON.stringify({
      slides: [
        { kind: "opener", visual: { html: "<script>alert(1)</script>" } },
      ],
    }),
  );
  const bad = cli([
    "render",
    "--stats",
    deck.stats,
    "--stories",
    stories,
    "--out",
    dist,
    "--no-sound",
  ]);
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /may not use <script>/);
});

// Each planted value must make the audit refuse the deck (exit 2) with the
// finding that names it: [value, the audit's rule].
const PLANTED = {
  "a hidden repository name": () => ["northwind/ledger", "leak/term"],
  "a code name": () => [CODE_NAME, "leak/term"],
  "an author's email": () => [SAM, "leak/email"],
  "a local folder": () => [deck.repo, "leak/path"],
  "a file path from a private repository": () => [
    "src/payouts/batch.js",
    "leak/path",
  ],
  "a pull request number": () => ["#101", "leak/pr-number"],
  "a commit SHA": () => [
    execFileSync("git", ["-C", deck.repo, "rev-parse", "HEAD"], {
      encoding: "utf8",
    }).trim(),
    "leak/git-sha",
  ],
};
for (const [what, plant] of Object.entries(PLANTED))
  check(`the audit refuses a deck with ${what} planted in it`, () => {
    const [value, rule] = plant();
    const leaked = path.join(scratch, `leak-${what.replace(/\W+/g, "-")}`);
    cpSync(deck.dist, leaked, { recursive: true });
    const html = path.join(leaked, "index.html");
    const text = readFileSync(html, "utf8");
    assert.ok(text.includes("</body>"));
    writeFileSync(html, text.replace("</body>", `<p>${value}</p></body>`));
    const result = cli(["audit", "--html", html, "--stats", deck.stats]);
    assert.equal(
      result.status,
      2,
      `audit exit ${result.status}\n${result.stdout}\n${result.stderr}`,
    );
    assert.ok(
      `${result.stdout}${result.stderr}`.includes(`[${rule}]`),
      `the audit names ${rule}`,
    );
  });

check("music writes a valid 48 kHz stereo 16-bit WAV, with no ffmpeg", () => {
  const wav = path.join(scratch, "wrapped-music.wav");
  const result = cli(["music", "--html", deck.html, "--out", wav]);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  const bytes = readFileSync(wav);
  assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
  assert.equal(bytes.toString("ascii", 8, 12), "WAVE");
  assert.equal(bytes.readUInt16LE(20), 1, "PCM");
  assert.equal(bytes.readUInt16LE(22), 2, "stereo");
  assert.equal(bytes.readUInt32LE(24), 48000, "48 kHz");
  assert.equal(bytes.readUInt16LE(34), 16, "16-bit");
  const data = bytes.readUInt32LE(40);
  assert.equal(bytes.length, 44 + data);
  // The music is the full cut: every slide whole bars of one tempo, at least
  // 2 s each, 60 s at most.
  const html = readFileSync(deck.html, "utf8");
  const slides = [...html.matchAll(/<section\b[^>]*\bdata-dur="(\d+)"/g)];
  const seconds = data / 4 / 48000;
  assert.ok(
    seconds <= 60.01 && seconds >= 2 * slides.length,
    `${seconds} s of music for ${slides.length} slides`,
  );
  let peak = 0;
  for (let i = 44; i + 1 < bytes.length; i += 2)
    peak = Math.max(peak, Math.abs(bytes.readInt16LE(i)));
  assert.ok(peak > 1000, "the music is not silent");
  assert.ok(peak / 32768 <= 0.8, "the peak stays at -2 dBFS or lower");
});

check("music reads only the deck's slide structure", () => {
  const first = path.join(scratch, "first.wav");
  const again = path.join(scratch, "again.wav");
  const make = (html, file) =>
    ok([
      "music",
      "--html",
      html,
      "--mood",
      "warm",
      "--seed",
      "7",
      "--out",
      file,
    ]);
  make(deck.html, first);
  // The same slides with other words and other files beside them sound the same.
  const other = path.join(scratch, "music-other");
  mkdirSync(other, { recursive: true });
  writeFileSync(path.join(other, "deck-stats.json"), '{"planted":"northwind"}');
  writeFileSync(path.join(other, "redaction_manifest.json"), "{}");
  const text = readFileSync(deck.html, "utf8");
  writeFileSync(
    path.join(other, "index.html"),
    text.replace(/<p>/g, "<p>planted "),
  );
  make(path.join(other, "index.html"), again);
  assert.ok(readFileSync(first).equals(readFileSync(again)));
});

check(
  "a style of your own plays, and a printed mood plays as that mood",
  () => {
    const style = path.join(scratch, "warm-style.json");
    writeFileSync(style, ok(["music", "--print-style", "warm"]));
    const take = (flags, file) =>
      ok([
        "music",
        "--html",
        deck.html,
        "--cut",
        "short",
        "--seed",
        "7",
        ...flags,
        "--out",
        file,
      ]);
    const byMood = path.join(scratch, "by-mood.wav");
    const byStyle = path.join(scratch, "by-style.wav");
    take(["--mood", "warm"], byMood);
    take(["--style", style], byStyle);
    assert.ok(readFileSync(byMood).equals(readFileSync(byStyle)));
    const chiptune = path.join(scratch, "chiptune.wav");
    const example = path.join(
      HERE,
      "..",
      "references",
      "styles",
      "chiptune.json",
    );
    take(["--style", example], chiptune);
    assert.ok(!readFileSync(chiptune).equals(readFileSync(byMood)));
    // A style with a field out of range, or with --mood, writes nothing.
    const bad = path.join(scratch, "bad-style.json");
    writeFileSync(
      bad,
      JSON.stringify({ ...JSON.parse(readFileSync(style, "utf8")), swing: 2 }),
    );
    const refused = cli([
      "music",
      "--html",
      deck.html,
      "--style",
      bad,
      "--out",
      path.join(scratch, "bad.wav"),
    ]);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /style\.swing/);
    const both = cli([
      "music",
      "--html",
      deck.html,
      "--style",
      style,
      "--mood",
      "warm",
      "--out",
      path.join(scratch, "both.wav"),
    ]);
    assert.equal(both.status, 1);
    assert.ok(
      !existsSync(path.join(scratch, "bad.wav")) &&
        !existsSync(path.join(scratch, "both.wav")),
    );
  },
);

check(
  "the deck's sound button plays the score music prints, and the audit guards it",
  () => {
    const stories = path.join(scratch, "sound-stories.json");
    const dist = path.join(scratch, "sound-dist");
    writeFileSync(
      stories,
      JSON.stringify({
        slides: ["opener", "shipped", "receipt"].map((kind) => ({
          kind,
          duration_ms: 2500,
        })),
      }),
    );
    ok(["render", "--stats", deck.stats, "--stories", stories, "--out", dist]);
    const html = readFileSync(path.join(dist, "index.html"), "utf8");
    assert.ok(html.includes('id="snd"'), "the deck has a sound button");
    assert.equal(html.split("<script").length - 1, 1, "one script");
    const embedded = /\/\*SCORE\*\/([\s\S]*?)\/\*ENDSCORE\*\//.exec(html);
    assert.ok(embedded, "the deck carries a score");
    const printed = cli([
      "music",
      "--html",
      path.join(dist, "index.html"),
      "--cut",
      "deck",
      "--print-score",
    ]);
    assert.equal(printed.status, 0, `${printed.stdout}\n${printed.stderr}`);
    assert.deepEqual(JSON.parse(printed.stdout), JSON.parse(embedded[1]));
    const audit = (text) => {
      const file = path.join(dist, "planted.html");
      writeFileSync(file, text);
      return cli(["audit", "--html", file, "--stats", deck.stats]);
    };
    const clean = audit(html);
    assert.equal(clean.status, 0, `${clean.stdout}\n${clean.stderr}`);
    const planted = audit(
      html.replace(
        "return Object.freeze({ createTrackRenderer",
        "fetch('/x');\nreturn Object.freeze({ createTrackRenderer",
      ),
    );
    assert.equal(planted.status, 2, "a network call in the deck is refused");
    assert.ok(`${planted.stdout}${planted.stderr}`.includes("music-network"));
  },
);

function main(argv) {
  const keepAt = argv.indexOf("--keep");
  const keep = keepAt === -1 ? null : argv[keepAt + 1];
  if (keepAt !== -1 && !keep) {
    console.error("usage: selftest.mjs [--keep <dir>]");
    return 1;
  }
  if (keep) {
    if (existsSync(keep)) {
      console.error(`selftest: ${keep} already exists`);
      return 1;
    }
    mkdirSync(keep, { recursive: true });
  }
  scratch = keep
    ? path.resolve(keep)
    : mkdtempSync(path.join(os.tmpdir(), "code-wrapped-selftest-"));
  let failed = 0;
  try {
    deck = buildSyntheticDeck(scratch);
    for (const [name, fn] of checks) {
      try {
        fn();
        console.log(`ok - ${name}`);
      } catch (error) {
        failed += 1;
        console.log(
          `not ok - ${name}\n  ${String(error.message).split("\n").join("\n  ")}`,
        );
      }
    }
  } catch (error) {
    console.error(
      `selftest: could not build the synthetic deck\n${error.message}`,
    );
    return 1;
  } finally {
    if (!keep) rmSync(scratch, { recursive: true, force: true });
  }
  console.log(
    failed
      ? `\n${failed} of ${checks.length} checks failed.`
      : `\nAll ${checks.length} checks passed${keep ? `; the deck is ${deck.html}` : ""}.`,
  );
  return failed ? 1 : 0;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  process.exitCode = main(process.argv.slice(2));
