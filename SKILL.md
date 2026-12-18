---
name: code-wrapped
description: "Turn your year of commits and merged PRs into a shareable 9:16 story deck (offline index.html, plus a social video), as a five-act story. Privacy per repo group (full, generalized or metrics-only); an audit blocks leaks. Triggers: 'code wrapped', 'year in code', 'shipping wrapped', 'github wrapped', 'my year wrapped', '/code-wrapped'."
user_invocable: true
---

# Code Wrapped

Turn a year of commits and merged pull requests into a story the person wants to share: a phone-shaped, tap-through deck of full-bleed slides told as a **5-Act Self-Discovery Storyboard**. It hooks them with what stands out about their year, shows the capabilities they built (each told as what it lets people do, with a screenshot, a short clip or a replay of it working), holds up a mirror to how they work, reveals their Builder Archetype, and ends on a receipt worth posting. You infer the angle, the length and the archetype from their activity and what shipped.

Everything runs on this machine. Raw data never leaves it. What the person shares are the videos and the deck; with their yes, `publish` puts those two online at a link (step 8, Share a link).

```
discover → collect → (write focus.json) → sanitize → media → (read the person, write stories.json) → render → audit → video → (publish)
```

All commands live in one script with no dependencies (Node 24 or newer):

```bash
W="<this skill's folder>/scripts/code_wrapped.mjs"
node "$W" help
```

### Run it from the link

If you have only this file (the person gave you the GitHub link), get the whole skill into a temporary folder first. With git:

```bash
git clone --depth 1 https://github.com/codepressdev/code-wrapped "<tmp>/code-wrapped"
```

`<tmp>` is the system's temporary folder: `$TMPDIR` (or `/tmp`) on macOS and Linux, `$env:TEMP` in PowerShell on Windows. Where git is missing, download `https://github.com/codepressdev/code-wrapped/archive/refs/heads/main.zip` into it and unpack it (`curl -L -o` and `unzip` on macOS and Linux, `Invoke-WebRequest` and `Expand-Archive` on Windows); the folder inside is `code-wrapped-main`. Then set `W` to that folder's `scripts/code_wrapped.mjs` and follow the steps below. Nothing else is installed.

## 1. Ask, then discover

Ask only what you cannot find out:

1. **Which year?** Default: this year, compared through today's date against earlier years.
2. **Which work, and how private?** Run `discover` first, then propose groups:

```bash
node "$W" discover --dirs ~/code,~/work --gh --author sam@example.com,samgh
```

It lists the local repos under those folders and the repos gh knows the person contributed to this year (`--orgs` narrows to some organizations), each with its visibility, its activity for the year and a suggested group. When an organization hides private activity from GitHub's contribution counts, `discover` finds those repos through pull request search instead; on a busy account that takes a minute or two. Propose a grouping and a privacy mode per group, and let the person correct it:

| Mode           | What the deck shows                                                                                                                             |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `full`         | Repo names, build titles, labels, release tags. Media is shown crisp. Use for public or personal work they own.                                 |
| `generalized`  | The work, told without names: "You built a way to refund part of an order." Repos become "Work" or "Track A". Media is frosted unless approved. |
| `metrics-only` | Counted in the totals and the charts, never named or described, no media.                                                                       |

Default to `generalized` for anything private or owned by an organization, `full` for public repos the person owns. Never pick `full` for an employer's private repos without the person saying so.

If the person wants a public post and a private version, plan **editions** with `--split-by-group`: each group gets its own deck, and the Public edition never contains private work at all (not even frosted).

## 2. Collect and sanitize

**Where the GitHub data comes from.** If your tools include `export_github_stats_for_wrapped` (a terminal that already keeps your GitHub stats), call it first with `{year, path: "<run>/stats-export.json"}`, then pass `--stats-export <run>/stats-export.json` to `collect` (and to `discover` and `media`) instead of `--gh`. `collect` then makes no GitHub calls at all, and only `media` fetches screenshots. Otherwise use `--gh`, as below. `--repos`, `--group`, `--dirs` and the privacy modes work the same with either. Read `references/stats-export.md` for the file format and what `collect` warns about: years before the store starts are left out of the year-to-date chart (never shown as zero), a store last synced over a day ago misses newer work, and the export holds only the signed-in account, so `--author` may name no other handle. The export is raw data like `raw_context.json`: it stays on this machine.

```bash
node "$W" collect --out ./wrapped-run --year 2026 \
  --dirs ~/code/rocket,~/work --gh \
  --author sam@example.com,old@example.com,samgh \
  --group oss=public:full \
  --group work=org:acme:generalized \
  --group side=repo:sam/diary:metrics-only \
  --redact-terms "Project Falcon,Falcon" --timezone America/Denver

node "$W" sanitize --run-dir ./wrapped-run          # add --split-by-group for editions
```

- Pass the repos the person chose with `--repos owner/name,...` (plus `--dirs` for local clones) so `collect` does not search everything again. `collect --gh` reads many repos per request (their details and releases 50 at a time, pull requests in searches across several repos and all four years at once), so it spends little of the person's own GitHub quota. Its time grows with the pull requests read (25 a request, about 20 requests a minute), not with the number of repos: a few hundred pull requests take a minute or two, and thousands take longer. Busy stretches are split into date windows, so a year of thousands of pull requests still counts every one. A repo GitHub will not show to this login (renamed away, deleted or no access) is skipped with a line saying so.
- `collect --gh` waits out GitHub's blips and rate limits on its own (it says how long) and saves every answer under `<out>/.collect-cache/`. If it still stops, run the same command with the same `--out`: it resumes from what it already fetched. Answers saved more than a day ago are fetched again on their own, so a later run sees new pull requests; `--fresh` empties the folder and fetches everything again now. Pass `--out` to `discover` too and `collect` reuses its answers. The folder holds the same raw data as `raw_context.json` (titles, bodies, emails) and is local only like it.
- `--author` takes every email and handle the person has used. Co-authored commits count; squash merges and merge commits are matched back to their pull requests; the same PR seen locally and on GitHub counts once.
- Group selectors: `public`, `private`, `org:<name>`, `repo:<owner/name>`, a folder path or glob, or `*`. The last `:segment` is the privacy mode; leave it off for `--default-privacy`. A repo belongs to the first group that matches it: a group whose repos all belong to earlier groups is left out with a warning, and a selector that matches no repo stops `collect` before it fetches anything.
- `--redact-terms` adds code names, customers or anything else that must never appear.
- `--layer '<glob>=<layer>'` (repeatable) tells the stack split where an unusual layout keeps a layer, such as `--layer 'services/**=backend'`. Layers: `frontend`, `backend`, `infra`, `mobile`, `agents`, `data`. The rules stay in `raw_context.json` and never reach a deck. See the layer table in `references/story-catalog.md`.
- `collect --gh` also reads the account's GitHub contribution calendar for the year through the cutoff (the profile graph, "N contributions"), in one more request: the `contributions` slide's total and graph. With `--stats-export`, add `--contributions` to read it: that is the run's only GitHub call while collecting (one GraphQL request, saved under `.collect-cache/`). Leave it off and the export run stays free of GitHub calls, and the deck has no `contributions` slide. If GitHub will not give the calendar, `collect` says so in one line and carries on without it.
- `collect` writes `raw_context.json`. It holds names, titles, file paths and SHAs. **It stays on this machine.** Never paste it into chat, a deck or a commit.
- `sanitize` writes, per edition under `editions/<name>/`:
  - `deck-stats.json`: the only numbers and words a deck may use. Builds in generalized groups have no title; tracks are aliased.
  - `redaction_manifest.json`: every hidden term, path, email, SHA prefix and pattern the audit will look for. It lists the very names it hides, so it stays on this machine too.
  - `generalization_brief.json` (local only): for each generalized build, what it was about, so you can write a description that says what it does without naming it. Read it; never copy from it.
  - `edition_plan.json` (local only).

Check the YTD comparison makes sense: prior years are counted through the same month and day.

### Agent history (opt-in)

With agents writing much of the code, what someone chose to work on says more than their style of code. With the person's yes, add `--agent-history` to `collect`. It reads their own messages to their coding agents for the year, from every source it is given, and merges them into one year:

- **Claude Code** on this machine: `~/.claude/projects/*/*.jsonl` (or `$CLAUDE_CONFIG_DIR`);
- **Codex** on this machine: `~/.codex/sessions/**/*.jsonl` (or `$CODEX_HOME`);
- **export files**: `--agent-history <file.jsonl>`, repeatable, for history this machine does not hold (another machine, or a CodePress App export of cloud and Orchestrator history). One JSON object per line:

```json
{
  "v": 1,
  "type": "message",
  "at": "2026-03-04T10:15:00Z",
  "session": "<opaque id>",
  "source": "<where it came from>",
  "text": "<the person's own words>"
}
```

A line without `type` is a message. A line that is not version 1, or a message with no `at`, `session` or `text`, is skipped. Two more types feed the model mix:

```json
{"v": 1, "type": "session", "at": "2026-03-04T10:14:00Z", "session": "<opaque id>", "source": "<where>", "role": "lead", "provider": "claude", "model": "claude-opus-5-5"}
{"v": 1, "type": "usage", "month": "2026-10", "provider": "claude", "tokens": 1250000, "events": 42}
```

`role` is `lead` (an Orchestrator project), `worker` (a worker agent) or `chat` (a web chat); `provider` is one of `claude`, `openai`, `gemini`, `kimi`, `muse`, `grok`, `open-weight`, `local`, `other`. Session lines dedupe on `session` + `role` + `model`, usage lines on `month` + `provider`.

```bash
node "$W" collect --out ./wrapped-run --year 2026 --gh … \
  --agent-history --agent-history ~/Downloads/agent-history.jsonl
```

Only the words the person typed are kept: no tool results, meta or system notices, turns a harness wrote (task notifications, hook feedback, image attachments), command wrappers or resumed-session summaries, and nothing that looks like a machine brief (starting "You are", over 4,000 characters, or a known platform notice). A message whose first 30 characters (digits read alike) open messages in 20 or more sessions, at a median length of 120 characters or more, is a template (an automation's fixed prompt, or a notice some tool writes into the chat) and is dropped too, as is every message of a session an agent or program drove (a sub-agent transcript, a Claude Code SDK or `claude -p` run, a `codex exec` or Codex SDK run, a Codex sub-agent thread, or one under a folder given with `--agent-dirs <folder or glob>`, repeatable, for any tool that runs agents in folders of its own). To drop the notices your own tools write, pass `--history-ignore <file>` (repeatable): one regular expression a line, matched at the start of each message, with blank lines and `#` comments skipped (write `\#` for a pattern that starts with one); `collect` warns about a line that does not compile, by its number, and prints how many messages it dropped for each reason, counts only. Identical text counts once within a session, and once across sources when two sources saw the same message. `collect` writes `agent_history.json` in the run folder, and `raw_context.json` gets counts only (`agent_history: {messages, sessions, first, last, by_week}`).

The same flag reads the **model mix**: one row per agent session with its month, provider, model id and role, from Claude Code (the model of the session's first assistant turn), Codex (the turn context's model) and export `session` lines. An export counts each of its sessions once, so a local transcript gives way to it when it has the same session id, when it shares a typed message of five or more words with an export session on the same provider, or when it ran in an Orchestrator checkout or worktree (an `orchestrator-checkouts` or `orchestrator-worktrees` folder) within 30 minutes after an export lead or worker session line on the same provider whose source is not a cloud one (a cloud source's leads and workers ran on no machine of yours). Any other transcript counts on its own. These are matches, not proof: a session that matches none of them counts twice, and a session of your own in an Orchestrator folder that starts in such a window gives way to that line. Export `usage` lines add an optional token mix (Gemini and Muse have none; their sessions still count). The measure is sessions, never spend. The rows and their model ids stay in `agent_history.json`; `raw_context.json` gets `models: {sessions_by_month_provider, tokens_by_month_provider, counted}`, counts only. `sanitize` turns them into `deck-stats.json` `models` (provider ids, labels and shares, no model id) for the `models` slide; `references/story-catalog.md`, "The model mix", has the provider table, the fields and the copy rules.

**`agent_history.json` is local only**, like `raw_context.json`: it holds the person's own words and the model behind each session. Never paste it into chat, a deck, a commit or an issue. `render` never reads it. `audit`, `video` and `publish` refuse a deck or video folder that holds it (or `focus.json`).

Then, in this order:

1. Read `agent_history.json` (a sample across the year, not only the latest) and write `<run>/focus.json`: up to 8 `themes`, the `deep` one, and up to 5 `cares`, each with a generic label and the regexes that find it. `references/story-catalog.md`, "Focus, deep and cares", has the format and the rules: cluster by the kind of problem, generic labels, no client or person names.
2. Run `sanitize`. It counts each theme and care into `deck-stats.json` `focus` (sessions, messages, the deep theme's weekly bars and streak, the cares' counts), leaves out any seen in fewer than 3 sessions with a warning, and stops on a label that leaks, naming it. It also writes `models`, the model mix. A public-only edition gets `focus: null` and `models: null`.

If `focus.coverage.first_label` starts late in the year, the history here is not the whole year: ask for the person's other sources and add them before rendering. Never caveat the slides with a start date.

## 3. Media

```bash
node "$W" media --run-dir ./wrapped-run
```

Pulls images and short clips from merged PR descriptions (a `Demo` section first, badges skipped), converts them with ffmpeg (images to ≤900 px, clips to 6 s silent MP4 ≤1.5 MB), and writes a `contact-sheet.html` of every candidate. Media from generalized private work is **frosted** (blurred) by default.

**Show the person the contact sheet before using anything.** They pick what goes in. To show a private item crisp, they must approve it by id:

```bash
node "$W" media --run-dir ./wrapped-run --approve b2-1,b4-1
```

Only approve after they have looked at the crisp image and said it shows nothing confidential (customer names, internal URLs, dashboards with real numbers). Work media is never used in a Public edition.

**Their own screenshot or clip.** When a build's best picture is not in a pull request (the app as it looks today, a screen they captured), add the file to that build:

```bash
node "$W" media --run-dir ./wrapped-run --add b9=./shot.png
```

It takes png, jpg, webp, gif, mp4, webm or mov up to 25 MB, becomes the build's next id (`b9-4`), shows on the contact sheet, and follows the same rules: crisp in a full group, frosted in a generalized group until the person approves its id with `--approve`, refused for a metrics-only build, never in a Public edition from private work. Later `media` runs keep it and its approval; adding the same file with new bytes keeps the id and drops the approval, so they look again. The manifests record its sha256, never the file's path. `media` refuses a missing file, an unknown build, another type or a file over the cap, and writes nothing.

If ffmpeg is missing, `media` says so and skips. The deck still renders, with product mocks drawn in the theme's colours, and still passes audit. Tell the person how to install it (`brew install ffmpeg`, `sudo apt install ffmpeg`, or `winget install ffmpeg`) if they want real screenshots.

## 4. Read the person

Before writing a slide, work out what kind of builder this is and where they genuinely shine. Everything after this (the opening hook, the deck's length, the archetype, the badge on the receipt and the music) follows from it. Read `deck-stats.json` for this; it holds every number a deck may show.

- **What they built:** the builds, how many and how big (`totals.shipped_builds`, `builds.<id>.pr_count`), the languages, the codebases, the share co-written with an agent.
- **What kind of builder:** `stack`, which layers their merged pull requests touched (frontend, backend, infra, mobile, agents, data) and a suggested `kind` (`full-stack` or the top layer) that you may override from what shipped. It is null with too few pull requests with file paths; `sanitize` says how many had them.
- **How they shipped:** the `cadence` block. Its `signals` are hints (`night-owl`, `steady`, `sprinter`, `second-shift`, `accelerating`, `marathoner`…), each with its threshold in "Fit the deck to the person" in `references/story-catalog.md`. A year of fewer than 10 units has none.
- **What they chose to work on:** with an agent history, the `focus` block: the themes they spent their sessions on, where they went deep (`focus.deep`) and what they kept asking (`focus.cares`). With agents writing much of the code, these tell more than code style.
- **What their patterns say:** the `patterns` block. `dual_shift_days` and `dual_shift_pct` (days with daytime work and a return after 9 pm), `night_run` (the longest run of late nights, and the one quiet night inside it), `biggest_day`, `focus` (how much of the work the top builds hold, the typical change size) and `eras` (the four quarters, the peak and the pace from the first to the last).
- **Where they stand:** `ytd.pace` against earlier years, and `benchmark` (an upper bound on how many GitHub accounts could match their count, from GitHub Octoverse). The benchmark is a flex for true outliers only: a default deck shows it at a bound of 5% or under. Above that, leave it out and say nothing about a global standing.

Then infer the angle that makes them proudest and is true. There is no ladder to climb and no formula: look at what shipped and how, and pick what genuinely stands out. A few of the angles that work:

- an outlier volume, told with the year-to-date jump and the benchmark;
- growth: a year that outran the last (`ytd.pace`) or a pace that kept climbing (`patterns.eras`);
- craft and depth: a few flagship builds that hold most of the work and big, considered changes (`patterns.focus`), for someone with a modest count;
- rhythm: a long streak, a steady weekly cadence, or the second shift after dark (`patterns.dual_shift_days`, `patterns.night_run`);
- range: many codebases, several languages, a strong agent partnership.

Every slide must be one the person would be proud to share. Leave out any stat that reads as weak or backhanded (a 2-day streak, a quiet quarter, a modest share). Size the deck to the year: about 6 to 8 slides for a focused or quiet year, 9 to 11 for a rich year with several eras; never pad it.

Sum it up as a **persona**, in your own words: a two- to four-word Builder Archetype (`label`, at most 48 characters: "The Second Shift", "The Deep-Craft Architect", "The Compounding Conductor"), one sentence (`line`, at most 200), and optionally a `badge`, the short pill the receipt's Builder Archetype banner wears (28 characters at most as drawn, e.g. `"Top <{{benchmark.top_pct_bound|text}}%"`, `"{{ytd.pace|x}} YoY"`, `"{{streak.days}}-day streak"`). Without a badge the receipt picks a positive fact itself. Never show a signal tag as it is. Write it into `stories.json`:

```json
"persona": {
  "label": "The Second Shift",
  "line": "Full speed with your team by day, then back after dark for your boldest builds.",
  "badge": "dual-shift {{patterns.dual_shift_days}}d"
}
```

The persona is copy: numbers are bound (`render` refuses a typed number, so write "after dark" in words), no confidential names, and `render` and `audit` check every field against the redaction manifest like any slide. Let it drive:

- **the story:** the opening hook, which slides lead, which are left out, their order, and the `persona` reveal slide (`references/story-catalog.md`, "The 5-Act Self-Discovery Arc" and "Fit the deck to the person");
- **the 30-second cut and the caption:** both lead with the persona reveal when the deck has one (`references/video.md`);
- **the music:** a mood that fits (`references/music.md`, "Fit it to them").

Treat each persona as a starting point to adapt. Tell the person the archetype you read and why; if they dislike it, rewrite it. They have the last word.

## 5. Write the stories

Read `references/story-catalog.md` before writing. It has the five-act arc, the slide kinds to pick from (with at most 3 `build` slides), how to fit them to the persona, how to tell each build as a capability, how to tell a developer's own story when one product held most of their year, the visual options and the confidentiality rewriting rules.

**The 5-Act Self-Discovery Storyboard.** Each act makes the viewer want the next one:

1. **Act I, the opening hook.** The opener you draw, then the hook you inferred in step 4: the year-to-date jump (`ytd`), the global standing (`benchmark`, outliers only), or a `custom` slide on craft, focus or momentum.
2. **Act II, the capabilities built.** One to three `build` slides, each a capability, product or unlock synthesized from a cluster of related pull requests, then `more` for the rest (`shipped` may lead into them).
3. **Act III, the behavioural mirror.** Two or three clues about how they work: `eras`, then the sharpest of `hour`, `dual-shift` (the days with a day shift and a night shift), `night-run` (the longest run of late nights), `streak`, `week`, `agents`, `stack`, `models` (the model mix, right after `stack`), `focus`, `deep`, `cares` or a `custom` plot twist built from `patterns.*`. With an agent history, prefer `focus`, `deep`, `cares` and `models` over code-style slides (`languages`). Write each as **Setup → Reveal**: the lead sets up a question, the number and sentence answer it ("Your team saw you by day." → "11 pm is when you merged most.").
4. **Act IV, the Builder Archetype.** The `persona` slide pays off the clues: your label as its title, your line under it, two or three bound proof `pills`.
5. **Act V, the trophy.** The `receipt`, which wears the archetype and your badge in its banner, ready to screenshot and post.

**Copy stays tight.** A lead is 75 characters at most (about 12 words), one idea per slide.

**Show capabilities.** A `build` slide tells what a cluster of work made possible, for the people who use it (a product, a flow, an outcome) and for the developers who build on it (a platform, a workflow, an unlock). Read across a build's pull requests and name the capability they add up to. When a build's titles are thin, look closer before writing: sample a few of its merged pull requests or the code they changed in the person's local clone (for a generalized build, read `generalization_brief.json`), to understand it. Copy no names, numbers or paths from what you read. A single bug fix ("fixed a frozen screen") is never a story: fold it into the capability it served, or leave it out.

Write `stories.json` next to the edition. A 9-slide deck for a builder who grew fast and shipped after dark:

```json
{
  "name": "Sam",
  "persona": {
    "label": "The Second Shift",
    "line": "Full speed with your team by day, then back after dark for your boldest builds.",
    "badge": "{{ytd.pace|x}} YoY"
  },
  "slides": [
    {
      "kind": "opener",
      "title": "bottom",
      "visual": {
        "html": "<div class=\"k-mesh\"></div><div class=\"k-upper\">…</div>"
      }
    },
    { "kind": "ytd", "lead": "You didn’t just ship more. You shifted gears." },
    {
      "kind": "build",
      "build": "b1",
      "lead": "You turned refunds into one tap, with every cent accounted for.",
      "visual": { "type": "frame", "media": "b1-1" }
    },
    {
      "kind": "build",
      "build": "b2",
      "lead": "You gave every team a release pipeline that checks itself.",
      "visual": {
        "type": "replay",
        "style": "checks",
        "lines": ["build passes", "staging deploys", "release tagged ✓"]
      }
    },
    {
      "kind": "more",
      "media": ["b3-1", "b4-1"],
      "chips": ["Dark mode", "Search"]
    },
    { "kind": "eras", "lead": "Your year came in chapters." },
    {
      "kind": "hour",
      "lead": "Your team saw you by day. Your best merges came later:"
    },
    {
      "kind": "persona",
      "pills": [
        "dual-shift {{patterns.dual_shift_days}}d",
        "after dark {{hours.after_9pm_pct|pct}}"
      ]
    },
    { "kind": "receipt" }
  ],
  "theme": {
    "default": {
      "surface": "#221A16",
      "paper": "#FFF5E9",
      "accents": ["#FF6B35", "#2EC4B6"],
      "type": "rounded",
      "corners": "round"
    }
  }
}
```

**Draw their opener.** The first slide is art you make for this person, in their style: their contribution graph lighting up, their codebases merging into main, a terminal typing your own command, a sunburst of the hours they ship, their year written as code in their top language, or something of your own. Write it as SVG or HTML with the kit's classes (`k-mesh`, `k-type`, `k-draw`, `k-lit`…) and colour variables (`--k-a1`…), which wear the deck's theme. The deck draws the name, year and "code wrapped." on a card over it at `title` (`top`, `center` or `bottom`); draw what must be seen in `k-upper` or `k-lower`, which end at the card, and keep labels in HTML. Bind every number (`{{totals.merged_prs}}`); use no colours, logos or names of your own. "The opener" in `references/story-catalog.md` has the guidelines, the kit and six worked examples to start from. Leave `visual` out for the built-in year in pixels.

**Theme it from their brand.** Read `editions/<name>/brand-candidates.json` (colours, type style and, for full tracks only, a logo that `collect` found in their own repos) and choose a `theme` in the spirit of what they built. The rules are in "The theme" in `references/story-catalog.md`. Leave `theme` out to use the top candidates.

Rules the renderer enforces:

- **Numbers come only from `deck-stats.json`.** Put a number in copy as `{{path|format}}` (formats: `int`, `pct`, `x`, `hour`, `text`), e.g. `"{{builds.b1.pr_count}} pull requests, {{builds.b1.span_label|text}}."`. The big number is `"number": { "stat": "streak.days" }` (optional `format`, `prefix`, `suffix`, `offset`). Never type a number by hand.
- Any slot you leave out gets sensible default copy, so `{ "kind": "weekday" }` is a complete slide.
- The opener's art: kit classes and `x-…` names only, colours only from `--k-…` variables, no scripts, styles, SMIL, links or `url()` outside the art, at most 40 KB. `render` names anything it refuses.
- `visual.type`: `frame` (browser or `"device": "phone"`), `scan` (frame with a check sweep and a PASS stamp), `clip`, `replay` (`style: "terminal"` or `"checks"`, up to 8 lines), `html` (inline SVG only, no scripts, links or external URLs), or leave it out for a product mock drawn in the theme's colours.
- `visual.title` on a build slide replaces the browser frame's title (the build's name, or "Something new in Work" for a generalized build): 48 characters at most. `render` refuses one that names anything the edition hides, and the audit checks it.
- `caption` is the slide's one-line command or code comment (80 characters at most, numbers bound); `null` hides it.
- Leave `duration_ms` out: each kind's default hold is long enough to read (see "Each slide holds long enough to read" in `references/story-catalog.md`). Set it (2500–20000 ms) only for a slide that needs a different time.
- Per-slide colours are optional 6-digit hex in `bg`, `ink`, `text_ink`; the theme covers the rest.

## 6. Render, look, audit

```bash
node "$W" render --stats ./wrapped-run/editions/all/deck-stats.json \
  --stories ./wrapped-run/editions/all/stories.json --out ./wrapped-dist
node "$W" audit --html ./wrapped-dist/index.html \
  --stats ./wrapped-run/editions/all/deck-stats.json
```

`render` embeds everything (media as data URIs) into one offline `index.html` plus `favicon.svg`. It reads `brand-candidates.json` next to the stats and the `theme` in `stories.json`, and prints a warning for any theme value it ignores. Media from `media-manifest.json` next to the stats is picked up automatically.

**Look at every slide before calling it done.** Open the deck in a browser at a phone size (390×844) and a short window (382×580). Add `?slide=N` to the address to open slide N (counted from 0). Then run the critique loop in `references/story-catalog.md`: a fresh subagent reviews the screenshots and the copy, you fix what it finds, and you re-render.

`audit` must pass (exit 0) before you hand the deck over. It checks:

- every number on a slide matches `deck-stats.json`, and the embedded data matches too;
- one script, no event handlers, no external requests, no `javascript:` links;
- every embedded image or clip is in `media-manifest.json`, frosted or approved as its rules require, and allowed in this edition;
- no hidden repo name, code name, redact term, email, local path, hidden file path, PR number or commit SHA anywhere: text, attributes, `<meta>`, SVG, or the embedded data.

On exit 2, fix the cause (usually your copy) and re-render. Never edit the manifest to make a finding go away.

## 7. Make the videos

Every run ends with the videos: once `audit` passes, record the deck with the default cuts, without waiting to be asked. Read `references/video.md` first.

```bash
node "$W" video --html ./wrapped-dist/index.html \
  --stats ./wrapped-run/editions/all/deck-stats.json --out ./wrapped-social
```

Recording takes a few minutes. Before you start it, tell the person the deck is ready (with its path) and that the videos are recording.

It writes `wrapped-9x16.mp4` (Reels, TikTok, Shorts, Stories), `wrapped-9x16-short.mp4` (a 30 s cut), `wrapped-4x5.mp4` (X, LinkedIn and Instagram feed), `cover.png` and `caption.txt`. It audits the deck again first and refuses (exit 2) on any finding, including one only the caption would put together: fix the copy, re-render and record again. Each cut carries an original score composed for it (no licence to check); `--mood`, `--style`, `--seed` or `--score` change it, `--no-music` writes silent files, and `--audio <file>` replaces it with a track the person gave you and has the right to post.

Without Chrome, Chromium or Edge, or without ffmpeg, it exits 3, writes nothing and prints what to install on this OS. Then hand over the deck anyway (step 8), quote the install command it printed, and end by asking whether you should run that command now and record the videos. The deck never waits on the videos.

Watch the files before handing them over. Never upload or post them unless the person asks.

### Original music

`video` already carries it. Each Wrapped gets its own music: the first `render` draws a random seed and mood and records them in the deck, re-rendering into the same `--out` keeps them, and `render --new-music` draws another take. `node "$W" music --html ./wrapped-dist/index.html --out wrapped-music.wav` writes the deck's score as a WAV to listen to before recording (no ffmpeg, no download). Read `references/music.md` to pick a mood and seed, write a style, or edit the score. It reads only the slide structure and the take, never the deck's words or stats, and you cannot hear it: give the person the files to listen to. The deck itself carries the score behind a sound button (see Hand over); `--cut deck` prints that score.

**Fit it to them.** Pick the mood from the persona (`references/music.md`, "Fit it to them") and pass it to `render --mood <m>`; leave `--seed` out so the take stays new for this Wrapped.

**The moods are suggestions.** Offer `bright`, `warm`, `night` and `punchy` as starting points; any other sound is welcome. If the person wants one (lo-fi jazz, chiptune, orchestral, anything), write them a style: start from `music --print-style <nearest mood>`, change it, render WAVs for them to listen to, adjust, then record it with `render --style <file>` (`references/music.md`, "Your own style"; examples in `references/styles/`).

## 8. Hand over

Lead with the videos, in this order, each with its path:

1. `wrapped-9x16.mp4`, the one to post (Reels, TikTok, Shorts, Stories). Say it has an original soundtrack composed for it.
2. `wrapped-9x16-short.mp4`, the 30-second cut.
3. `wrapped-4x5.mp4`, for X, LinkedIn and Instagram feed posts.
4. `caption.txt` (the caption, alt text and hashtags) and `cover.png` (the cover frame).

Then give the path to `index.html`, say which edition it is and what privacy each group had, and tell them:

- the persona you read them as, which slides it led you to lead with or leave out, and the music's mood and why it fits; offer another take (`render --new-music`, or another mood) and to rewrite the persona if it does not feel like them;

- tap the right or left side (or press the arrow keys or Space) to move, hold to pause, press `k` to pause or play;
- the round speaker button beside pause turns on the deck's original music; it is off until tapped (`render --no-sound` leaves it out);
- the last slide ends with one small "Make yours" line pointing to `github.com/codepressdev/code-wrapped`, in the deck's own colours; offer to re-render with `--no-credit` if they would rather not have it (the audit passes either way);
- hosted at a web address, the deck shows a Share button beside pause that opens the phone's share sheet or copies the page's address; opened as a file, it has none;
- put online with `publish`, it also shows a Download video button beside Share, offering the vertical cut, the 30-second cut and the feed cut;
- the file works offline and can be hosted anywhere as a static page;
- only the files from `video`, `index.html` and `favicon.svg` are meant to be shared: `raw_context.json`, `agent_history.json`, `focus.json`, `stats-export.json`, `.collect-cache/`, `generalization_brief.json`, `redaction_manifest.json` and `media/raw/` stay on this machine and should be deleted when they are done. `.wrapped-publish.json` and `.wrapped-publish-copies/`, which `publish` writes next to `index.html`, stay here too: the first holds the key that updates the link, the second the web copies a rerun uploads again.

### Share a link

After the hand-over, offer one link, in these words: "I can put your deck and videos online at a CodePress link anyone can open; it stays up 7 days, and you can keep it for free by signing in." Publish only when the person says yes. With editions, publish only the one they name; offer Public first.

```bash
node "$W" publish --html ./wrapped-dist/index.html \
  --stats ./wrapped-run/editions/public/deck-stats.json --videos ./wrapped-social --json
```

`publish` runs the same audit as `video` (and the caption scan) and refuses with exit 2 before sending anything. It uploads `index.html`, `favicon.svg`, the three cuts and `cover.png`; `caption.txt` and the run files stay here. The uploaded copy gets preview tags (title, cover image) and the Download video button; the local `index.html` is not changed. Hosting serves files up to 20 MiB, so a longer cut goes up as a smaller web copy made with ffmpeg (the local file stays as it is); without ffmpeg that cut stays on this machine and `publish` says so. If the server will not take the videos, the link holds the deck alone and the output says the videos stayed here. Over 150 MiB in all, it stops before any request: pass `--videos` a folder with fewer cuts.

Hand over, from the output:

- `live_url`: the link to post;
- `manage_url`: private, since it controls the link; the person keeps it to themselves and signs in from it to keep the link for free;
- `expires_at`: the date the link goes down unless they keep it.

Running `publish` again for the same deck makes a new release at the same link; `--new` starts a fresh link. When the output says the link changed, say so and give the new one. When it says the deck now lives in CodePress, tell the person to update it there from the Manage link, or run with `--new` for a fresh link. Every other failure names its next step; follow it.

## For video export

The deck exposes `window.__wrapped`:

- `slideCount` and `durations` (ms per slide);
- `seek(slideIndex, ms)`, which pauses autoplay and sets every animation, count-up and canvas to that time, so the same `(slideIndex, ms)` always draws the same frame; it returns a promise that resolves when the frame is ready;
- `setMode('interactive' | 'video' | 'video-safe')`: `video` hides the pause, sound, Share and Download video buttons and tap hints; `video-safe` also keeps text out of the top 12% and bottom 20% of the frame, where social apps draw their own controls.

The audit is exported as `auditDeck({ html, stats, manifest, mediaManifest })` for scripts that check a deck before recording it.
