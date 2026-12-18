# Story catalog

How to turn `deck-stats.json` into a deck people finish and share. Read this before writing `stories.json`.

## The 5-Act Self-Discovery Arc

A good deck works like a recap you keep tapping through to learn more about yourself: each slide answers one question and raises the next. Tell the year in five acts:

| Act | What it does           | The viewer thinks          | Slides it usually holds                                                                                                                                    |
| --- | ---------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I   | The opening hook       | "Wait, how much?"          | `opener`, then the hook you inferred: `ytd`, `benchmark`, `contributions` or a `custom` slide                                                              |
| II  | The capabilities built | "What did all that build?" | `shipped` (optional), 1–3 `build`, `more`, `releases`                                                                                                      |
| III | The behavioural mirror | "It knows how I work."     | `eras`, then the sharpest of `hour`, `dual-shift`, `night-run`, `streak`, `week`, `agents`, `stack`, `models`, `focus`, `deep`, `cares` or a `custom` clue |
| IV  | The Builder Archetype  | "That's who I am."         | `persona`                                                                                                                                                  |
| V   | The trophy             | "I'm posting this."        | `receipt`, wearing the archetype                                                                                                                           |

The arc is the shape; you choose what fills it. Read the person first (step 4 of `SKILL.md`) and infer from their activity and what shipped where they genuinely shine: the hook, how many slides each act needs and which clues are sharpest. A focused or quiet year often tells best in 6 to 8 slides; a rich year with several eras in 9 to 11. Two builders should get decks of different shapes.

1. **Open on what stands out.** Act I's hook is the truest flex in their year: a year-to-date jump, a global standing for a true outlier, the depth of a few flagship builds, a pace that kept climbing, a long run of late nights. Pick one; the rest of the deck backs it up.
2. **Make every slide one they would be proud to share.** No backhanded or weak stats: a global percentile appears only when it is a real outlier (the default deck shows `benchmark` at a bound of 5% or under), and a modest count is told through craft, growth, consistency or creative bursts. Skip any slide whose stat is missing, zero or dull (a 2-day streak, one language).
3. **One idea per slide.** A lead line, one big number, one sentence, one visual. If a slide needs two sentences to explain, split it or cut it.
4. **Show capabilities.** Act II tells what a cluster of work made possible (see [Telling a build as a capability](#telling-a-build-as-a-capability)), with a screenshot, a 6-second clip or a replay of it working wherever one is allowed.
5. **Setup → Reveal.** Each Act III slide leads with a setup and lets the number and sentence land the reveal (see [Writing rules](#writing-rules)).
   When agents write much of the code, the mirror is what the person chose to work on, not how their code looks: with an agent history (`focus` in `deck-stats.json`), prefer `focus`, `deep`, `cares`, `stack` and `models` over code-style slides such as `languages` (see [Focus, deep and cares](#focus-deep-and-cares) and [The model mix](#the-model-mix)). Place `models` right after `stack`.
6. **Numbers are bound, never typed.** Every number comes from `deck-stats.json` through `"number": {"stat": ...}` or `{{path|format}}`. The audit fails a deck whose text and data disagree.
7. **At most 3 `build` slides**; every other shipped build goes in `more`. Drop a slide whose fact another slide already tells (a `week` that repeats the `streak`, a `codebases` with one codebase). Never pad.

## Writing rules

- **Leads are tight.** 75 characters at most, about 12 words. Write for the person's friend, who has never seen the codebase: concrete nouns, no jargon, no internal names.
- **Capabilities, products and unlocks.** A `build` lead names what a cluster of related pull requests made possible, for the people who use it ("You turned refunds into one tap") or for the developers who build on it ("You gave every team a pipeline that checks itself"). A deck with several builds covers both sides when the work has both.
- **No bug-fix trivia.** A single fix ("fixed a frozen screen", "stopped a crash on resume") is never a slide. Fold it into the capability it served ("You made the app pick up right where you left off") or leave it out.
- **Setup → Reveal for Act III.** The lead is the setup, a small question or a contrast; the big number and the sentence are the reveal. "Your team saw you by day." → "11 pm is when you merged most." Avoid dashboard headings ("Merges by hour") and "this, not that" constructions.
- **Positive and true.** Claim only what the data shows, and frame it the way the person would be proud of.

## Pick the slides that tell this person's story

Every kind there is, in the arc's usual order. Pick freely from it: the opener comes first and the receipt last, and between them each act takes what is most this person. Skip any slide whose fact another slide already tells.

Every slide is a developer artifact on one shared system: the theme's dark or light surface with a slow glow in two accent colours, a one-line monospace caption written as a command or a code comment (`$ git tag --list`, `// longest streak`), the big number in a two-stop gradient, then the sentence and the visual. Colours, type and corners come from the person's own product (see [The theme](#the-theme)).

| Act | `kind`          | Story it tells                                                                                                     | Stat it leads with                                                       | Visual                                                                                                                                                        |
| --- | --------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I   | `opener`        | "Sam's 2026 code wrapped." Art you draw for this person.                                                           | year, name                                                               | your art (see [The opener](#the-opener)) under the deck's name-and-year card                                                                                  |
| I   | `ytd`           | Year to date against the same date in earlier years.                                                               | `ytd.current`, `ytd.pace`                                                | one bar per year, this year lit                                                                                                                               |
| I   | `benchmark`     | A true outlier's standing among every GitHub account (an upper bound from GitHub Octoverse).                       | `benchmark.top_pct_bound`                                                | a track: the average account, the person's count and the bound ("★ Top <1%")                                                                                  |
| I   | `contributions` | The GitHub contribution graph: everything the account did on GitHub this year, not only merged pull requests.      | `contributions.total`                                                    | a 53-week graph as two stacked half-years, in the theme's accent at GitHub's five levels, lighting up week by week, with month labels and a Less/More key     |
| II  | `shipped`       | How many things people can actually use now.                                                                       | `totals.shipped_builds`                                                  | merged-PR cards dropping in (a "Merged" pill, the build, its PR count)                                                                                        |
| II  | `build`         | A top capability, one per slide (see below).                                                                       | `builds.<id>.pr_count`                                                   | the media, clip or replay in dark browser chrome with a "▲ Deployed" toast                                                                                    |
| II  | `more`          | "+N more you shipped": the other capabilities.                                                                     | shipped builds after the featured ones                                   | a commit-style log of the chips (or the remaining builds), after any media                                                                                    |
| II  | `before-after`  | Optional: one build where the change is visible.                                                                   | any bound stat                                                           | wipe between two screenshots                                                                                                                                  |
| II  | `releases`      | Releases tagged, and how often.                                                                                    | `totals.releases`, `releases.every_n_days`                               | tags on a gradient branch, the latest lit (numbered unless every group is full)                                                                               |
| III | `eras`          | The year in four chapters: a pace that climbed, or the quarter that held the most.                                 | `patterns.eras.first_to_last_pace` (1.2× or more), else `peak_share_pct` | the four quarters in a 2×2 grid, each with its count and a bar, the peak lit                                                                                  |
| III | `streak`        | The longest run of days with something merged.                                                                     | `streak.days`                                                            | a contribution graph of `calendar.daily`, the run glowing                                                                                                     |
| III | `week`          | The biggest week.                                                                                                  | `biggest_week.count`                                                     | a day-by-day merge chart                                                                                                                                      |
| III | `weekday`       | The shipping day.                                                                                                  | `weekday.top_name`                                                       | a monospace histogram with gradient bars                                                                                                                      |
| III | `hour`          | The peak hour, and how much landed late at night.                                                                  | `hours.peak_hour`                                                        | a 24-hour histogram and "your cron: `0 <hour> * * <day>`"                                                                                                     |
| III | `dual-shift`    | The days with a day shift and a night shift: daytime work, then back after 9 pm the same evening.                  | `patterns.dual_shift_days`                                               | the 24-hour histogram, the day hours in the first accent and 9 pm to 4 am in the second, growing hour by hour over "day" and "night" markers                  |
| III | `night-run`     | The longest run of late nights, and how few of its nights were quiet.                                              | `patterns.night_run.nights`                                              | a moon over one cell per day of the run, the late nights lighting in order and the quiet ones left dim                                                        |
| III | `agents`        | How much was co-written with an AI agent.                                                                          | `agents.share_pct`                                                       | `Co-authored-by:` trailers per agent and a split bar                                                                                                          |
| III | `languages`     | The top language, and the runner-up.                                                                               | `languages.top_share_pct`                                                | editor tabs `main.<ext>` and a bar in each language's colour                                                                                                  |
| III | `focus`         | The problems the person chose to work on with their agents.                                                        | `focus.sessions` (or a theme's `sessions`)                               | bars for the top five themes, each label over its bar with its session count                                                                                  |
| III | `deep`          | Where they went deepest: one theme, week after week.                                                               | `focus.deep.messages`                                                    | one bar per week of the year, the current streak lit and earlier weeks muted, month ticks under them                                                          |
| III | `cares`         | What they kept asking their agents: what they care about.                                                          | the first care's `messages`                                              | chat-bubble pills, one per care, each with how many times it came up                                                                                          |
| III | `stack`         | What kind of builder: full stack, frontend, backend, infra, mobile, agents or data.                                | `stack.top.share_pct`                                                    | one bar per layer touched, biggest first, growing in turn, each share bound                                                                                   |
| III | `models`        | The model mix: how their agent sessions split across Claude, Codex, Gemini, Kimi, Muse and others, month by month. | `models.top.pct`                                                         | a full column per month (the top provider, the second, the rest), month initials, a pill per provider with its session count, and a footnote with the measure |
| III | `codebases`     | How many codebases, and where most of it went.                                                                     | `totals.codebases`, `where.top_label`                                    | a `tree` listing with share meters; metrics-only work is "unnamed"                                                                                            |
| IV  | `persona`       | The Builder Archetype: `stories.json` `persona`'s label, line and proof pills.                                     | `persona.label`                                                          | an emblem (yours or a sun and moon) over up to 3 bound pills                                                                                                  |
| V   | `receipt`       | Everything on one card: the screenshot people post. With a persona, it opens on its banner.                        | all of the above                                                         | a CI run for the year: the Builder Archetype banner and badge, passing checks, `exit 0`                                                                       |

Years in `ytd.not_collected` were never collected (a stats export that starts later). The chart leaves them out, so it draws bars only for the years in `ytd.by_year`. Never call them zero or compare against them: `ytd.previous` and `ytd.pace` are null when last year is one of them.

`benchmark` needs `benchmark.top_pct_bound`: `render` refuses the slide when it is null (a year under 10 units). The bound is honest and only errs high, and the slide shows it plainly; ask for it only when it is a flex.

`contributions` needs `contributions` in `deck-stats.json`: the account's GitHub contribution calendar, which `collect --gh` reads by default and `collect --stats-export` only with `--contributions`. It counts everything the profile graph counts (commits, pull requests, reviews, issues, private work), so it is usually far bigger than the merged pull requests the rest of the deck counts: say "contributions on GitHub", never "merged pull requests". `render` refuses the slide, saying why, when the field is null: no calendar was collected, or the edition is public-only and the calendar counts private work (the Public edition never holds private work, not even as a count). Every number on it is bound; a typed one is refused. Its cells get darker with more contributions, in light and dark themes alike, as contribution graphs are read. No default deck shows it: add `{ "kind": "contributions" }` when the graph is the flex (a long, dense year), usually right after the opener.

`dual-shift` needs `patterns.dual_shift_days`: `render` refuses the slide when it is null or 0, or when `deck-stats.json` predates it. Its default lead is "Your team saw you by day. After dark, you came back."; the number is the dual-shift days and the sentence adds their share of the active days. The histogram reads the same per-hour counts as `hour`, so pick one of the two unless both tell something new.

`night-run` needs `patterns.night_run` and its `map` (one 0 or 1 per day of the run): `render` refuses the slide when the year has no run of 7 or more late nights (a year of fewer than 10 units has none), or when `deck-stats.json` was written before the map existed (run `sanitize` again). Its default lead starts from `{{patterns.night_run.start_label|text}}`; the number is the late nights and the sentence is "of {{patterns.night_run.days}} nights, through {{patterns.night_run.end_label|text}}.".

On `contributions`, `dual-shift` and `night-run` every number in the lead and sentence is bound: `render` refuses a typed one and names the field.

`focus`, `deep` and `cares` need `focus` in `deck-stats.json` (see [Focus, deep and cares](#focus-deep-and-cares)); `render` refuses them, saying why, without it, and refuses a number typed into their lead or sentence.

`models` needs `models` in `deck-stats.json` (see [The model mix](#the-model-mix)); `render` refuses it, saying why, without it, and refuses a number typed into its lead or sentence.

`stack` needs `stack` in `deck-stats.json`: which layers each merged pull request in the year touched, from the paths of its files (the gh source's first 40 files, a stats export's files, a local squash commit's numstat). A pull request counts once in each layer it touched, so the shares are of the pull requests with paths and can add up past 100%. `stack.kind` is a suggestion: `full-stack` when frontend and backend each reach 25%, else the top layer. Override it with your own `lead` when what shipped says otherwise (a backend-heavy year that launched a whole product can still be "Full stack."). The default lead is "So what kind of builder are you?" and the kind's answer ("Full stack.", "Frontend at heart."…), and the default sentence binds the top two shares, naming the second layer only when it holds 10% or more of the pull requests (`STACK_SECOND_MIN_PCT`); below that it ends with the top layer alone. Every number on the slide is bound; a typed one is refused. `stack` is null when fewer than 50 pull requests, or fewer than 20% of them, had paths (a commit-counted year, a stats export without detail, local merge commits), and `sanitize` warns with how many had them; `render` refuses the slide then. It holds counts and layer ids only, the same in every privacy mode: no path or repo name ever reaches it. No default deck shows it: add `{ "kind": "stack" }` to Act III when the split is a clear answer to "what kind of builder?".

The bars run biggest first, so the top layer's bar fills its row and the others are drawn against it.

When agents wrote much of the code (a high `agents.share_pct`), tell the builder through `stack` rather than `languages`: the languages say what the agents typed in, while the layers say which parts of the product the person chose to work on.

The layer of a file is the first rule that matches it. A path never counts when it is a test (`test/`, `tests/`, `__tests__/`, `spec/`, `e2e/`, `*.test.*`, `*_test.*`, `test_*.py`, `conftest.py`, snapshots), a doc (`docs/`, `*.md`, `*.mdx`, `*.rst`, `*.txt`, README, CHANGELOG, LICENSE), a lockfile (`pnpm-lock.yaml`, `package-lock.json`, `yarn.lock`, `go.sum`, `*.lock`…) or built or vendored code (`node_modules/`, `vendor/`, `dist/`, `build/`). Then, in order:

| Layer      | File names                                                                                                                                                                                | Folders (any folder on the path)                                                                                                                                                             | Extensions                                                                                         |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `agents`   | `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `SKILL.md`, `.cursorrules`, `.windsurfrules`, `copilot-instructions.md`, `.mcp.json`, `mcp.json`                                                   | `.claude`, `.cursor`, `.codex`, `.agents`, `agents`, `prompts`, `skills`                                                                                                                     | `.prompt`                                                                                          |
| `infra`    | `Dockerfile*`, `Containerfile`, `Jenkinsfile`, `Procfile`, `.gitlab-ci.yml`, `docker-compose*`, `compose.yml`, `fly.toml`, `vercel.json`, `netlify.toml`, `render.yaml`, `serverless.yml` | `.github`, `.circleci`, `.buildkite`, `.gitlab`, `.devcontainer`, `infra`, `infrastructure`, `terraform`, `deploy`, `deployment(s)`, `k8s`, `kubernetes`, `helm`, `ansible`, `ops`, `docker` | `.tf`, `.tfvars`, `.hcl`                                                                           |
| `data`     |                                                                                                                                                                                           | `migrations`, `alembic`, `dbt`, `etl`, `notebooks`, `warehouse`, `sql`, `seeds`                                                                                                              | `.sql`, `.ipynb`, `.prisma`, `.dbml`                                                               |
| `mobile`   |                                                                                                                                                                                           | `ios`, `android`, `mobile`                                                                                                                                                                   | `.swift`, `.m`, `.mm`, `.dart`, `.storyboard`, `.xib`, `.pbxproj`                                  |
| `frontend` |                                                                                                                                                                                           | `web`, `webapp`, `www`, `frontend`, `client`, `ui`, `components`, `pages`, `styles`, `public`                                                                                                | `.tsx`, `.jsx`, `.vue`, `.svelte`, `.astro`, `.css`, `.scss`, `.sass`, `.less`, `.html`            |
| `backend`  |                                                                                                                                                                                           | `api`, `apis`, `server`, `backend`, `lambda(s)`, `functions`, `worker(s)`                                                                                                                    | `.py`, `.go`, `.rb`, `.rs`, `.java`, `.kt`, `.php`, `.cs`, `.ex`, `.exs`, `.erl`, `.scala`, `.clj` |

An agent's instruction files count as `agents` even though they are Markdown. Frontend and backend folders are weighed together, the innermost first (`web/api/route.ts` is backend), and their extensions only when no folder decided. A file no rule knows (`src/index.ts`) counts in no layer. For a layout the rules misread, collect with `--layer '<glob>=<layer>'` (repeatable): `*` stays in one folder, `**` crosses folders, a glob without `/` matches a file name anywhere, and the first matching `--layer` wins over every default. Tests, docs, lockfiles and built code still never count. The rules are kept in `raw_context.json` and never in `deck-stats.json`.

Use `custom` for anything else: an Act I hook on craft or momentum, an Act III plot twist from `patterns.*` (the one quiet night in a long run, the biggest single day), a milestone or a launch. It takes `lead`, `number`, `sentence` and an `html` visual.

Every slide takes an optional `caption`: one line of at most 80 characters, written as a command or a code comment, with numbers bound like any copy (`"caption": "// {{streak.days}} days, no breaks"`). `"caption": null` hides it. Leave it out for the kind's own caption.

Each slide holds long enough to read: the opener 6 s, a `build`, `receipt`, `more` or `persona` slide 11.5 s, and every other kind 9.5 s. The deck snaps each hold to whole bars of its music, so at any built-in tempo an ordinary slide stays on screen at least 8 s and a big one at least 10 s. The full video keeps these holds (up to 140 s in all); the 30-second trailer shortens them. Leave `duration_ms` out to use them; set it (2500 to 20000 ms) only for a slide that needs more or less time than its kind, and the deck uses it as given.

The 30-second video is a trailer of these acts: the opener, the Act I hook, the top build, the sharpest Act III clue, the `persona` and the `receipt` (`references/video.md`). A deck that follows the arc gets a trailer that does too.

To choose the trailer yourself, add `"trailer": true` to the slides it should show. The trailer is then the opener, the marked slides and the `persona` in deck order, and the last `receipt`: at most 6 slides in all, the opener, persona and receipt included, so mark at most 3 when the deck has all three. `video --cuts short` (and `music --cut short`) refuses more, naming the slides; the full and feed cuts still record. Mark the slide that is most this person's: the contribution graph when its density is the flex, the one build they would demo. A marked `benchmark`, `ytd` or `contributions` slide is also the hook `caption.txt` uses. With no slide marked, the trailer picks its own as above.

```trailer-slide
{ "kind": "contributions", "trailer": true }
```

## Focus, deep and cares

With agents writing much of the code, the person's own messages to their agents say more about their year than their code style: which problems they chose, where they went deep, what they kept asking for. `collect --agent-history` gathers those messages from every source into `agent_history.json` (see step 2 of `SKILL.md`). You read it and write `focus.json`; `sanitize` counts it into `deck-stats.json` `focus`.

**Write `focus.json`** in the run folder (or `editions/<name>/focus.json` for one edition only), before `sanitize`:

```json
{
  "themes": [
    {
      "id": "launch",
      "label": "launch & growth",
      "match": ["launch", "onboarding", "pricing page"]
    },
    {
      "id": "speed",
      "label": "CI speed",
      "match": ["\\bfaster\\b", "flaky", "\\bshards?\\b"]
    }
  ],
  "deep": "launch",
  "cares": [
    {
      "id": "why",
      "label": "why?",
      "match": ["^why\\b", "\\bwhy (?:is|does|did)\\b"]
    },
    {
      "id": "works",
      "label": "make sure it works",
      "match": ["actually works", "make sure it works"]
    }
  ]
}
```

- **Read a sample first.** Read a few hundred messages across the year (the start, the middle, the end, the longest sessions), not only the latest ones.
- **Cluster by the kind of problem**, not by repo or tool: shipping a launch, chasing bugs, speeding up CI, design and UI, data and billing, agent tooling. Up to 8 `themes`; `deep` names the one they returned to most steadily; up to 5 `cares` are what they kept asking for in their own words (why, faster, simpler, make sure it works).
- **`match`** is a list of case-insensitive regular expressions. A theme counts every session where any message matches any of them; a care counts the messages that match. Check a pattern against the sample before you trust it, and keep it specific enough that it does not catch everything.
- **Labels are generic**: 28 characters at most, no client, customer, product code name or person, no repo or org name, no paths, emails or numbers. Each label goes through the same leak checks as the rest of the deck, and a label that leaks stops `sanitize` with a message naming it: rewrite it.
- A theme or care seen in fewer than 3 sessions is left out with a warning. `deep` needs its theme to survive.
- A public-only edition gets `focus: null`: agent history reflects private work too.

**What `sanitize` writes** (`focus` in `deck-stats.json`):

- `sessions`, `messages`: the whole year's agent history.
- `coverage`: `first_label`, `last_label`, `months_active`. For you, never for default copy.
- `themes[]`: `id`, `label`, `sessions`, `messages` (in those sessions), `share_pct` (of all sessions), `first_label`, `last_label`, most sessions first.
- `deep`: `id`, `label`, `sessions`, `messages`, `weeks_active`, `streak_weeks` (consecutive active weeks ending at the latest week with any history), `streak_current` (that streak runs to within a week of when you collected, or of 31 December; the default sentence says "in every one of the last N weeks" only then, and "across N weeks" otherwise), `longest_session_messages`, `longest_session_days`, and `weekly[]` (messages per Monday-start week, from the week of 1 January to the latest week with any history).
- `cares[]`: `id`, `label`, `messages`, in your order; the `cares` slide leads with the first.

**Speak for the year.** The slides never name a start date ("since Oct 15"): they tell the year. When `coverage.first_label` starts late in the year, or `months_active` is low, the history on this machine is not the whole year: before rendering, add the person's other sources (Claude Code and Codex on their other machines, or a CodePress export of their cloud history, passed as `--agent-history <file.jsonl>`), collect and sanitize again. Never caveat the slide instead.

**Frame it positively.** "With agents writing the code, you chose the problems." → the number of sessions; "Where you went deepest: launch & growth." → the messages, the streak and the longest thread. Every number is bound (`{{focus.deep.streak_weeks}}`); a typed one is refused. Never call a streak current in your own copy when `streak_current` is false.

**One theme or one care is not a slide.** With a single surviving theme, a `focus` slide's bar only repeats its number, and a single care does the same on `cares`: leave the slide out, or fold the theme into the `deep` slide.

## The model mix

Most people now code through several models. With `collect --agent-history`, `collect` also keeps one row per agent session: the month, the provider, the model id and its role (lead, worker or chat). The rows come from Claude Code (the first assistant turn's model), Codex (the turn context's model) and export files' `session` lines, which win over the same session's local transcripts; `usage` lines add an optional token mix. Model ids stay in `agent_history.json`; `sanitize` writes counts by provider to `deck-stats.json` `models`:

- `measure` (`"sessions"`) and `sessions`, the year's agent sessions;
- `counted`: which kinds of session were counted (`projects`, `workers`, `chats`, `local` for Claude Code and Codex on the person's machines). The footnote names them;
- `providers[]`: `id`, `label`, `sessions`, `pct`, most sessions first and `other` last. A provider under 0.5% of sessions folds into `other` unless the models slide relabels it (then put `stories.json` in the edition folder and `sanitize` again);
- `top`: `id`, `label`, `pct`;
- `by_month[]`: `month_label`, `total`, `shares` (`{id: pct}`), for months with sessions;
- `leads[]`: each run of adjacent months one provider led: `id`, `label`, `months`, `from_label`/`to_label` ("May", "Sep") and `from_name`/`to_name` ("May", "September");
- `tokens`: `providers[]` (`id`, `label`, `pct`), `first_label`, `last_label`, or null when no export had `usage` lines.

A public-only edition gets `models: null`, like `focus`.

| Provider id   | Model ids                                              | Label         |
| ------------- | ------------------------------------------------------ | ------------- |
| `claude`      | `claude-*` (and `opus`, `sonnet`, `haiku`, `fable`)    | "Claude"      |
| `openai`      | `gpt-*`, `codex*`, `o1`, `o3`, `o4-mini`…              | "Codex"       |
| `gemini`      | `gemini*`                                              | "Gemini"      |
| `kimi`        | `kimi*`, `moonshot*`                                   | "Kimi"        |
| `muse`        | `muse*`                                                | "Muse"        |
| `grok`        | `grok*`                                                | "Grok"        |
| `open-weight` | `openrouter/*` (and `together/*`, `groq/*`)            | "Open-weight" |
| `local`       | `local/*` (and `ollama/*`, `lmstudio/*`, `llamacpp/*`) | "Local"       |
| `other`       | anything else                                          | "Other"       |

A namespaced id is read by its namespace first (`gemini/gemini-4-neon` is `gemini`). An export line's own `provider` is trusted.

**The slide.** The number is `models.top.pct`. The default lead is "Your crew ran on more than one model." (or "one model family"), and the sentence names the top provider and the session count: "of the 3,926 agent sessions you started ran on Claude." When another provider led a run of 3 or more months, it adds that run: "Codex carried your summer, May through September." The visual is a full column per month (the top provider at the foot, the second above it, everything else on top), month initials under the columns, and a pill per provider with its session count. The footnote says what was counted ("Sessions you started: agent projects, worker agents and web chats.") and, with `tokens`, adds the token split and its months.

**Relabel a provider** on the slide with `labels`: `{ "kind": "models", "labels": { "openai": "GPT" } }`. A label is a name of 28 characters at most, with no digit or bracket, and it goes through the edition's leak checks: one that names something the edition hides stops `render`.

**Every model is a good choice.** Tell the mix as the person's crew: no ranking words ("beat", "won", "favourite", "lost to"), no model's flaws, no costs. Say what was counted: sessions, not messages, tokens or spend. Never name a start date.

## The opener

The opener is the first thing anyone sees, so draw a new one for each person, in their style. You draw only the art. The deck draws the name, the year and "code wrapped." itself, on a legible card over your art, so the name and year are always right.

```json
{
  "kind": "opener",
  "title": "bottom",
  "visual": {
    "html": "<div class=\"k-mesh\"></div><div class=\"k-upper\">…</div>"
  }
}
```

- `title` places the card: `"top"`, `"center"` or `"bottom"` (the default). Draw what must be seen in the region the card leaves free: `k-upper` above a card at the bottom, `k-lower` below a card at the top, and either one beside a card in the centre.
- Leave `visual` out and the deck draws its own opener: the year in pixels, a contribution graph of `calendar.daily` with the longest streak glowing, in the region the card leaves free. It works for any year, an empty one included.

### What to draw

- **Draw from this person's world.** Their stack and top language, the kinds of things they shipped, their rhythm (an early bird or a night owl, from `hours`), their codebases (`tracks`), the agent they worked with.
- **Make it coding-native.** Terminals, editors, git graphs, contribution grids, CI runs and deploys, syntax colours. Gradients and motion are welcome.
- **Keep the title legible.** Draw what must be seen in `k-upper` or `k-lower`. Each ends at the card's edge and stays clear of the bands social apps cover in the video. Only a background (`k-mesh`, a glow) belongs under the card.
- **Keep words readable.** Text inside an SVG shrinks with the drawing, so put labels in HTML beside it (a `k-mut` span after the `svg`, in the same region). Put a count after its label (`merged: {{totals.merged_prs}}`), so it reads right for one and while it counts up.
- **Wear their brand.** Colour comes only from the kit's variables, which carry the deck's theme from the brand of what they built. A language's own colour (`--k-l1`) is fine where it means that language. Draw everything yourself as SVG or HTML. Their own product's logo may appear only when the theme provides it for a `full` track. No other logos or trademarks, no mark of the tool that made the deck, and no copy of another product's or person's design.
- **Use only what the deck already shows.** Every number is a binding (`{{totals.merged_prs}}`, `{{year|text}}`, `{{hours.peak_hour|hour}}`), so the audit checks it. A number typed by hand is refused. Labels such as `Q1` or `v2` are fine. Each group's privacy mode holds here too: no names from generalized or metrics-only work, and the audit scans the art like any slide.
- **Start from the worked examples, then make it theirs.** The six below are starting points to adapt or remix, and their invented owners (Sam's Kite, Priya's Harbor, Diego's Ember) show how one design changes with the brand.

### The kit

Write markup that uses these classes. Each is a keyframe animation that the video can seek, that finishes within two seconds, and that shows its finished state under reduced motion.

| Class     | What it does                                                                              |
| --------- | ----------------------------------------------------------------------------------------- |
| `k-mesh`  | A full-bleed gradient in the three accents, slowly moving. Put it first, as an empty div. |
| `k-glow`  | A soft glow in the first accent.                                                          |
| `k-type`  | Types the element in by steps. `--n` is its length in characters, `--i` its line.         |
| `k-draw`  | Draws an SVG stroke. Give the shape `pathLength="1"`; `--i` staggers it.                  |
| `k-lit`   | Lights up from dim, in order of `--i` (a week, an hour, a line).                          |
| `k-grow`  | Grows a bar up from its base, in order of `--i`.                                          |
| `k-drift` | Floats gently up and down, forever.                                                       |
| `k-pulse` | Breathes in and out, forever.                                                             |
| `k-blink` | Blinks, like a caret.                                                                     |

Layout and parts: `k-full` (the whole slide), `k-upper` (from the top margin to the card, or to the middle when the card is at the top), `k-lower` (from the card, or the middle, to the bottom margin), `k-middle` (everything inside the margins, under the card too), `k-stack` (a column), `k-row` (a row aligned at the bottom), `k-window` with a `k-bar` (a window and its title bar), `k-code` with `k-line`s (code or terminal lines; add `k-gutter` for line numbers), `k-caret`, `k-pill`. Text and fill colours: `k-c1`, `k-c2`, `k-c3`, `k-ink`, `k-mut`, and `k-grad` for gradient text. Sizes: `k-big`, `k-small`.

Colour variables: `--k-a1`, `--k-a2`, `--k-a3` (the accents), `--k-bg` (the slide's surface), `--k-ink`, `--k-mut`, `--k-pnl`, `--k-line`, `--k-surface`, `--k-paper`, and `--k-l1`, `--k-l2` (the top two languages' colours). Mix them freely: `color-mix(in oklch, var(--k-a1) 40%, transparent)`.

### What the renderer accepts

`render` refuses opener art that breaks a rule, and says what it refused:

- Tags: `svg`, `g`, `path`, `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon`, `text`, `tspan`, `defs`, `linearGradient`, `radialGradient`, `stop`, `pattern`, `clipPath`, `div` and `span`. No `<script>`, `<style>`, `<foreignObject>`, images, links, or `<animate>` and other SMIL animation (the video cannot seek it; use a kit class).
- Attributes: `class` (kit classes, and your own names starting `x-`), `style`, ids starting `x-`, and SVG geometry and paint. No `on…` handlers, and nothing that points outside the deck: `href` and `url()` only to `#x-…` ids in the art.
- `style` takes custom properties and a few layout and paint properties (`fill`, `stroke`, `background`, `opacity`, `transform`, `width`, `height`, positions, `font-size`, `border-radius`, `flex`, `gap`…).
- Colours only through the kit's variables: no `#hex`, `rgb()` or colour names.
- At most 40 KB of markup.

### Worked examples

Each block is the `visual.html` of an opener; its first line names the `title` it was drawn for. The numbers are bound, so they render for any deck.

**1 · Pixels** (Sam, Kite). Their real year as a contribution graph, two half-years stacked, lighting up week by week; the longest streak glows. Write one `<g class="k-lit" style="--i:W">` per week of `calendar.daily` and one square per day, coloured by how much landed (shown here for two weeks).

```opener title=bottom
<div class="k-upper"><div class="k-stack">
<span class="k-c1">~/{{year|text}} · days with a merge: {{totals.active_days}}</span>
<svg viewBox="0 0 322 184" preserveAspectRatio="xMidYMid meet" style="fill:color-mix(in srgb, var(--k-ink) 9%, transparent)">
<g class="k-lit" style="--i:0"><rect x="0" y="0" width="10" height="10" rx="2.5"/><rect x="0" y="12" width="10" height="10" rx="2.5" style="fill:var(--k-a1)"/><rect x="0" y="24" width="10" height="10" rx="2.5"/></g>
<g class="k-lit" style="--i:1"><rect x="12" y="0" width="10" height="10" rx="2.5" class="k-glow" style="fill:var(--k-a3)"/><rect x="12" y="12" width="10" height="10" rx="2.5" style="fill:var(--k-a2)"/><rect x="12" y="24" width="10" height="10" rx="2.5"/></g>
</svg>
<span class="k-mut k-small">january to december, one square a day</span>
</div></div>
```

**2 · Merge** (Sam, Kite). One gradient branch for each codebase they worked in, all merging into main beneath the title.

```opener title=top
<div class="k-lower"><svg viewBox="0 0 270 300" preserveAspectRatio="xMidYMax meet">
<defs>
<linearGradient id="x-b2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--k-a2)"/><stop offset="1" stop-color="var(--k-a1)"/></linearGradient>
<linearGradient id="x-b3" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--k-a3)"/><stop offset="1" stop-color="var(--k-a1)"/></linearGradient>
</defs>
<path class="k-draw" pathLength="1" d="M135 0 V232" fill="none" stroke="var(--k-a1)" stroke-width="7" stroke-linecap="round"/>
<path class="k-draw" style="--i:1" pathLength="1" d="M50 0 V90 C50 150 135 140 135 200" fill="none" stroke="url(#x-b2)" stroke-width="7" stroke-linecap="round"/>
<path class="k-draw" style="--i:2" pathLength="1" d="M220 0 V50 C220 110 135 100 135 150" fill="none" stroke="url(#x-b3)" stroke-width="7" stroke-linecap="round"/>
<circle class="k-pulse" cx="50" cy="40" r="8" fill="var(--k-bg)" stroke="var(--k-a2)" stroke-width="4"/>
<circle class="k-pulse" style="--i:1" cx="220" cy="22" r="8" fill="var(--k-bg)" stroke="var(--k-a3)" stroke-width="4"/>
<circle class="k-glow" cx="135" cy="200" r="11" fill="var(--k-bg)" stroke="var(--k-a1)" stroke-width="5"/>
</svg>
<span class="k-mut" style="text-align:center">codebases: {{totals.codebases}} → <span class="k-c3">main</span></span></div>
```

**3 · Terminal** (Priya, Harbor). Over a moving gradient, the agent that made the deck types its own command, then prints their totals. Use the command of the agent you are.

```opener title=bottom
<div class="k-mesh"></div>
<div class="k-upper"><div class="k-window"><div class="k-bar">zsh</div><div class="k-code">
<span class="k-line k-type" style="--n:20"><span class="k-c1">❯</span> /code-wrapped {{year|text}}</span>
<span class="k-line k-type" style="--i:1;--n:28"><span class="k-c2">✓</span> pull requests merged: {{totals.merged_prs}}</span>
<span class="k-line k-type" style="--i:2;--n:24"><span class="k-c2">✓</span> things shipped: {{totals.shipped_builds}}</span>
<span class="k-line k-type" style="--i:3;--n:18"><span class="k-c2">✓</span> audit passed <span class="k-caret k-blink"></span></span>
</div></div></div>
```

**4 · Clock** (Priya, Harbor). A sunburst of the hours they merged (`hours.counts`), one ray per hour sized by its count, the peak hour lit. Shown here for three hours; draw all 24.

```opener title=bottom
<div class="k-upper"><svg viewBox="-66 -66 132 132" preserveAspectRatio="xMidYMid meet">
<defs>
<linearGradient id="x-sun" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="var(--k-a2)"/><stop offset="1" stop-color="var(--k-a3)"/></linearGradient>
<radialGradient id="x-core"><stop offset="0" stop-color="var(--k-paper)"/><stop offset="0.5" stop-color="var(--k-a3)"/><stop offset="1" stop-color="var(--k-a2)"/></radialGradient>
</defs>
<circle class="k-pulse" r="15" fill="url(#x-core)"/>
<rect class="k-lit" style="--i:16" x="0" y="-2.2" width="18" height="4.4" rx="2.2" fill="url(#x-sun)" transform="rotate(30) translate(22 0)"/>
<rect class="k-lit k-glow" style="--i:18" x="0" y="-2.2" width="40" height="4.4" rx="2.2" fill="var(--k-a1)" transform="rotate(45) translate(22 0)"/>
<rect class="k-lit" style="--i:20" x="0" y="-2.2" width="26" height="4.4" rx="2.2" fill="url(#x-sun)" transform="rotate(60) translate(22 0)"/>
</svg>
<span class="k-c1" style="text-align:center">peak: {{hours.peak_hour|hour}}</span></div>
```

**5 · Editor** (Diego, Ember). Their year written as code in their top language: `wrapped.js`, `wrapped.py`, `wrapped.rs` or `wrapped.go`, in their product's colours.

```opener title=bottom
<div class="k-mesh"></div>
<div class="k-upper"><div class="k-window"><div class="k-bar"><span class="k-ink">wrapped.js</span><span>README.md</span></div><div class="k-code k-gutter">
<span class="k-line k-lit"><span class="k-c1">export const</span> <span class="k-c2">wrapped</span> = {</span>
<span class="k-line k-lit" style="--i:8">  year: <span class="k-c3">{{year|text}}</span>,</span>
<span class="k-line k-lit" style="--i:16">  shipped: <span class="k-c3">{{totals.shipped_builds}}</span>,</span>
<span class="k-line k-lit" style="--i:24">  merged: <span class="k-c3">{{totals.merged_prs}}</span>,</span>
<span class="k-line k-lit" style="--i:32">  language: <span class="k-c3">"{{languages.top_name|text}}"</span>,</span>
<span class="k-line k-lit" style="--i:40">};</span>
<span class="k-line k-lit k-mut" style="--i:48">// ship it</span>
</div></div></div>
```

**6 · Quarters** (Diego, Ember). Their year by quarter (`calendar.quarters`): four pills in their product's colours, each grown to what they merged that quarter. Set each pill's `height` from the counts.

```opener title=bottom
<div class="k-upper"><div class="k-row" style="height:100%">
<div class="k-stack" style="flex:1;height:100%"><div style="flex:1;position:relative"><div class="k-grow" style="position:absolute;left:0;right:0;bottom:0;height:100%;border-radius:999px;background:var(--k-a1)"></div></div><span class="k-mut k-small" style="text-align:center">Q1 · {{calendar.quarters.0}}</span></div>
<div class="k-stack" style="flex:1;height:100%"><div style="flex:1;position:relative"><div class="k-grow" style="--i:1;position:absolute;left:0;right:0;bottom:0;height:50%;border-radius:999px;background:var(--k-a2)"></div></div><span class="k-mut k-small" style="text-align:center">Q2 · {{calendar.quarters.1}}</span></div>
<div class="k-stack" style="flex:1;height:100%"><div style="flex:1;position:relative"><div class="k-grow" style="--i:2;position:absolute;left:0;right:0;bottom:0;height:70%;border-radius:999px;background:var(--k-a3)"></div></div><span class="k-mut k-small" style="text-align:center">Q3 · {{calendar.quarters.2}}</span></div>
<div class="k-stack" style="flex:1;height:100%"><div style="flex:1;position:relative"><div class="k-grow" style="--i:3;position:absolute;left:0;right:0;bottom:0;height:35%;border-radius:999px;background:var(--k-ink)"></div></div><span class="k-mut k-small" style="text-align:center">Q4 · {{calendar.quarters.3}}</span></div>
</div></div>
```

**An idea, not a template · One lane became many.** For a year that started as one thing and branched out (one product at first, then its tools, its platform and the agents around it), draw a single gradient lane at the top that splits into a lane for each codebase or each kind of work by the bottom: `k-draw` strokes staggered with `--i`, a short `k-mut` label beside each lane from the build tracks (`{{builds.b1.track|text}}`), and the count of lanes bound (`{{totals.codebases}}`). Draw it your own way for the person; it works best when the split really happened in their year.

## Fit the deck to the person

`deck-stats.json` has a `cadence` block and a `patterns` block, and step 4 of `SKILL.md` turns them, with what shipped, into a **persona**: a two- to four-word Builder Archetype ("The Second Shift", "The Deep-Craft Architect") and one sentence. Use it to choose the hook, the slides, their order and their emphasis. Everything here is a suggestion to adapt: mix two personas, swap a slide, or ignore a signal that does not ring true for what they built. The arc stays (opener first, receipt last, at most 3 `build` slides); everything inside it is yours to infer.

### The cadence block

Every field comes from counts the deck already has (days, hours, weekdays, releases, the size of builds, language and codebase shares), so it names nothing and is the same in every privacy mode. Bind its numbers in copy like any other: `{{cadence.weekend_pct|pct}}`.

| Field                 | What it is                                                                                                   |
| --------------------- | ------------------------------------------------------------------------------------------------------------ |
| `weekend_pct`         | Share of the year that landed on Saturday or Sunday.                                                         |
| `late_night_pct`      | Share that landed 9 pm to 4 am (`hours.after_9pm_pct` stays 9 pm to midnight).                               |
| `early_pct`           | Share that landed 5 to 9 am.                                                                                 |
| `active_weeks_pct`    | Weeks (Monday to Sunday) with anything merged, out of the weeks so far.                                      |
| `top_weeks_share_pct` | Share of the year in its busiest 4 weeks: high means bursty.                                                 |
| `longest_gap_days`    | The longest run of days with nothing merged, between two days with something.                                |
| `quarter_trend`       | `rising`, `falling`, `steady` or `spiky`, from each quarter's pace (quarters under a month old are skipped). |
| `builds_per_month`    | Shipped builds per month so far.                                                                             |
| `release_rhythm`      | `none`, `occasional` (rarer than monthly), `regular` (about monthly or more) or `frequent` (weekly or more). |
| `signals`             | Up to 4 tags, strongest first. Hints for you; never show a tag as it is.                                     |

"So far" runs from 1 January to the deck's cutoff. A year of fewer than 10 pull requests (or commits, in a commit-counted deck) has `null` ratios, a `null` gap and trend, and no signals: tell a quiet year by what was built and how carefully. A `null` number cannot be bound, so leave it out of the copy.

### The patterns block

Facts for Act III's clues and for the persona, from the same counts, so they too name nothing. Bind them like any other number: `{{patterns.dual_shift_days}}`, `{{patterns.eras.first_to_last_pace|x}}`, `{{patterns.night_run.quiet_label|text}}`.

| Field             | What it is                                                                                                                                                                                                                                                     |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dual_shift_days` | Days with daytime work (9 am to 6 pm) and a return after 9 pm the same evening.                                                                                                                                                                                |
| `dual_shift_pct`  | Those days as a share of the active days.                                                                                                                                                                                                                      |
| `night_run`       | The longest run of late nights (7 days or more, with up to 2 quiet nights inside): `days`, `nights`, `quiet_nights`, `start_label`, `end_label`, and `quiet_label` (the one quiet night of a run of 21 days or more, a plot twist). `null` when there is none. |
| `biggest_day`     | The single biggest day: `count`, `date`, `label`.                                                                                                                                                                                                              |
| `focus`           | Craft and depth: `top_builds_share_pct` (the top 3 builds' share of the merged pull requests), `top_build_share_pct`, `avg_units_per_build`, `median_lines_changed`.                                                                                           |
| `eras`            | The four quarters: `counts`, `shares_pct`, `peak_label`, `peak_count`, `peak_share_pct`, `first_label`, `last_label`, and `first_to_last_pace` (the last begun quarter's pace per day against the first's).                                                    |

Ratios, the night run and the eras' pace are `null` in a year of fewer than 10 units; the counts stay.

### Signals and the slides they suggest

| Signal            | Set when                                                               | Slides that lead or matter                                       | Leave out or shrink                                |
| ----------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------- |
| `night-owl`       | 30% or more landed 9 pm to 4 am                                        | `hour` or `night-run` early in Act III; an opener drawn at night | `weekday` unless it adds something                 |
| `early-bird`      | 20% or more landed 5 to 9 am                                           | `hour`, told as the morning shift                                | `weekday` unless it adds something                 |
| `weekend-builder` | 35% or more landed on Saturday or Sunday                               | `weekday` (Saturday or Sunday on top)                            | `week`                                             |
| `steady`          | something merged in 75% or more of the weeks                           | `streak`, then `ytd`                                             | `week`: one big week is a different story          |
| `sprinter`        | the busiest 4 weeks hold 40% or more of the year                       | `week` early in Act III, then `releases` or `ytd`                | `streak` and `weekday`: a rhythm they did not keep |
| `launcher`        | the 3 biggest builds hold half or more of the pull requests            | all 3 `build` slides, a `before-after`, `releases`               | `more` when it has little, most charts             |
| `release-machine` | a release every 7 days or more often                                   | `releases` right after the builds                                | `ytd` when the pace is flat                        |
| `agent-paired`    | 40% or more co-written with an AI agent                                | `agents` in Act III                                              | nothing: it pairs with any other                   |
| `polyglot`        | 4 or more languages with at least 10% of the lines each                | `languages`                                                      | nothing                                            |
| `deep-focus`      | one codebase holds 80% or more of the year                             | `build` slides, `streak`, a craft hook from `patterns.focus`     | `codebases`                                        |
| `many-projects`   | 6 or more codebases, none with half the year                           | `codebases`, `more` with many chips                              | a third `build` slide if they are small            |
| `second-shift`    | daytime work and a return after 9 pm on 25% or more of the active days | `dual-shift`, then `night-run` when the year has one; `hour`     | `weekday`                                          |
| `accelerating`    | the last begun quarter ran at twice the first's pace or more           | `eras` leads Act III; a momentum hook                            | `week` when one week repeats the climb             |
| `marathoner`      | a streak of 30 days or more with something landed every day            | `streak` leads Act III                                           | `weekday`                                          |

With no signals, or ones that do not fit what they built, follow the arc's usual order and choose by which stats are striking. When two signals pull opposite ways (a `steady` builder whose busiest week is huge), pick the one that is truer to how they talk about their year, or ask them.

### Four decks for four people

The same arc, four different shapes. Each persona is written in the agent's own words; the stats only pointed the way.

**1 · "The Second Shift"**: a high-volume outlier (signals `second-shift`, `accelerating`, `agent-paired`; `benchmark.top_pct_bound` of 1). Line: "Full speed with your team by day, then back after dark for your boldest builds." Badge: `"Top <{{benchmark.top_pct_bound|text}}%"`. 11 slides:

1. `opener`: a 24-hour clock, the late hours glowing.
2. `ytd`: lead "You didn’t just ship more. You shifted gears."
3. `benchmark`: the outlier flex, right after the jump.
4. `build`: the flagship platform capability, for the developers who build on it.
5. `build`: the product it made possible, for the people who use it.
6. `more`: the other capabilities as chips.
7. `eras`: lead "Your year came in chapters." The pace that climbed is the reveal.
8. `custom` plot twist: lead "Most nights since {{patterns.night_run.start_label|text}}, you came back.", number `patterns.night_run.nights`, sentence "late nights. The one quiet night? {{patterns.night_run.quiet_label|text}}."
9. `agents`: lead "How do you keep that pace?"
10. `persona`, pills `dual-shift {{patterns.dual_shift_days}}d`, `after dark {{hours.after_9pm_pct|pct}}`.
11. `receipt`

Left out: `shipped` (the builds and `more` tell it), `weekday` and `week` (the eras and the night run tell the rhythm better), `codebases`.

**2 · "The Deep-Craft Architect"**: 35 merged pull requests in the year, most of them in two flagship builds (signals `deep-focus`, `launcher`; no benchmark worth showing, so it is left out). Line: "Few changes, each one load-bearing: you built the parts everything else stands on." Badge: `"{{totals.shipped_builds}} shipped"`. 8 slides:

1. `opener`: their year written as code in their top language.
2. `custom` hook: lead "Two builds held most of your year.", number `{ "stat": "patterns.focus.top_builds_share_pct", "format": "pct" }`, sentence "of your merged work went into your flagships."
3. `build`: the first flagship, with its strongest media.
4. `build`: the second flagship.
5. `releases`
6. `streak`: lead "Depth takes patience." The longest run is the reveal.
7. `persona`, pills chosen from `patterns.focus` and the streak.
8. `receipt`

Left out: `benchmark` and `ytd` (volume is a different story from this one), `more` (little to add), `hour`, `weekday`, `codebases`.

**3 · "The Midnight Sprinter"**: a compact year of off-hours bursts (signals `sprinter`, `night-owl`). Line: "You build in bursts, and the best of them landed after dark." 7 slides:

1. `opener`: two spikes rising out of a flat line, drawn with `k-grow`.
2. `build`: the burst's biggest capability.
3. `more`
4. `week`: lead "One week, you went all in." The biggest week is the reveal.
5. `hour`: lead "And when the house went quiet…"
6. `persona`, with the default emblem and auto pills.
7. `receipt`

Left out: `ytd` (a flat pace says little), `streak` and `weekday` (a rhythm they did not keep), `agents`, `languages`.

**4 · "The Night Shift Conductor"**: a founder whose one product dominated the year (signals `deep-focus`, `second-shift`, `accelerating`, `agent-paired`). Most of the work went into the company's product, so the deck is told as what they built and how they work (see [Telling a developer's own story](#telling-a-developers-own-story)). Line: "You built the product by day, then came back most nights for the tools that build it." Badge: `"dual-shift {{patterns.dual_shift_days}}d"`. 11 slides:

1. `opener`: one lane became many (see the opener ideas above), the lanes labelled with what they built.
2. `contributions`: everything they did on GitHub, the hook for a long, dense year.
3. `ytd`: lead "And the pace kept climbing."
4. `build`: a capability they made for the people who use the product.
5. `build`: a capability they made for the developers and agents who build it.
6. `eras`: lead "Your year came in chapters."
7. `dual-shift`: the default lead, "Your team saw you by day. After dark, you came back."
8. `night-run`: lead "From {{patterns.night_run.start_label|text}}, the night shift became a habit."
9. `week`: lead "Then one week, everything landed."
10. `persona`, pills `dual-shift {{patterns.dual_shift_days}}d` and `{{patterns.night_run.nights}} late nights`.
11. `receipt`

Left out: `benchmark` (the volume is the company's as much as theirs), `more` (two capabilities tell it), `hour` (`dual-shift` draws the same hours), `streak` and `weekday`. As `stories.json`, with every number bound:

```worked-deck
{
  "persona": {
    "label": "The Night Shift Conductor",
    "line": "You built the product by day, then came back most nights for the tools that build it.",
    "badge": "dual-shift {{patterns.dual_shift_days}}d"
  },
  "slides": [
    { "kind": "opener" },
    { "kind": "contributions" },
    { "kind": "ytd", "lead": "And the pace kept climbing." },
    {
      "kind": "build",
      "build": "b1",
      "lead": "You built a way for every customer to set up on their own.",
      "sentence": "pull requests, {{builds.b1.span_label|text}}."
    },
    {
      "kind": "build",
      "build": "b2",
      "lead": "You gave your agents a pipeline that checks their own work.",
      "sentence": "pull requests, {{builds.b2.span_label|text}}."
    },
    { "kind": "eras", "lead": "Your year came in chapters." },
    { "kind": "dual-shift" },
    {
      "kind": "night-run",
      "lead": "From {{patterns.night_run.start_label|text}}, the night shift became a habit."
    },
    { "kind": "week", "lead": "Then one week, everything landed." },
    {
      "kind": "persona",
      "pills": [
        "dual-shift {{patterns.dual_shift_days}}d",
        "{{patterns.night_run.nights}} late nights"
      ]
    },
    { "kind": "receipt" }
  ]
}
```

### The persona slide

`{ "kind": "persona" }` reveals `stories.json`'s `persona` (step 4 of `SKILL.md`), so `render` refuses it without one. It belongs in Act IV, after the clues it pays off and before the receipt. The slide shows:

- its caption, `$ whoami --builder-type`, and the lead "Based on your shipping rhythm, you are" (set `lead` for your own setup);
- `persona.label` as its title, wrapping over lines when it is long, and `persona.line` under it (a `sentence` replaces the line);
- an emblem: write `visual.html` (an SVG drawn with the kit's motion classes and the slide's colour variables `var(--a1)`, `var(--a2)`, `var(--a3)`, `var(--ink)`, `var(--mut)`, `var(--bg)`), or leave it out for a sun and a moon in the slide's accents;
- `pills`: up to 3 short proofs, each at most 28 characters as drawn, with numbers bound (`"dual-shift {{patterns.dual_shift_days}}d"`, `"{{streak.days}}-day streak"`). Leave `pills` out and the deck picks the person's strongest non-null numbers. Pick pills whose numbers are not `null`.

```persona-slide
{
  "kind": "persona",
  "pills": [
    "after dark {{cadence.late_night_pct|pct}}",
    "weekends {{cadence.weekend_pct|pct}}"
  ],
  "visual": {
    "html": "<svg viewBox=\"0 0 160 110\"><path class=\"k-pulse\" d=\"M90 22 A34 34 0 1 0 90 88 A40 40 0 0 1 90 22 Z\" fill=\"var(--a1)\"/><circle class=\"k-lit\" style=\"--i:1\" cx=\"26\" cy=\"22\" r=\"3\" fill=\"var(--a2)\"/><circle class=\"k-lit\" style=\"--i:2\" cx=\"136\" cy=\"18\" r=\"2.5\" fill=\"var(--a3)\"/></svg>"
  }
}
```

With a persona, the `receipt` opens on a Builder Archetype banner: the label, and `persona.badge` as its pill (28 characters at most as drawn). Without a badge the banner picks a positive fact itself: a global bound only at 5% or under, else a strong year-over-year or quarter-to-quarter pace, else what shipped. The receipt then keeps its six strongest checks so it fits a short screen. An older deck's `custom` slide captioned `$ whoami` still renders, and the 30-second cut treats it as the reveal.

### The receipt's rows

The receipt chooses its own checks: with a persona its six strongest, without one every non-zero stat. To choose them yourself, give the `receipt` slide `"rows"`: 1 to 6 ids, shown in that order, each value bound to `deck-stats.json`. Pick the checks that prove the archetype, and leave out a count that reads oddly for this person (a huge "things shipped" from many tiny builds, say).

| id              | Check                                           | Stat                                            |
| --------------- | ----------------------------------------------- | ----------------------------------------------- |
| `merged_prs`    | merged PRs                                      | `totals.merged_prs`                             |
| `commits`       | commits                                         | `totals.commits`                                |
| `contributions` | contributions (the GitHub contribution graph's) | `contributions.total`                           |
| `shipped`       | things shipped                                  | `totals.shipped_builds`                         |
| `releases`      | releases                                        | `totals.releases`                               |
| `streak`        | longest streak, in days                         | `streak.days`                                   |
| `dual_shift`    | dual-shift days                                 | `patterns.dual_shift_days`                      |
| `agents`        | with an agent                                   | `agents.share_pct`                              |
| `eras_pace`     | last vs first quarter                           | `patterns.eras.first_to_last_pace`              |
| `ytd_pace`      | vs last year                                    | `ytd.pace`                                      |
| `busiest_week`  | busiest week                                    | `biggest_week.count`                            |
| `peak_hour`     | peak hour                                       | `hours.peak_hour`                               |
| `shipping_day`  | shipping day                                    | `weekday.top_name`                              |
| `languages`     | top language and its share                      | `languages.top_name`, `languages.top_share_pct` |
| `codebases`     | codebases                                       | `totals.codebases`                              |

`render` refuses an unknown id, a repeat, more than 6, and a row whose stat is `null` in this edition (no contribution calendar, say), and lists the ids this deck can show. Leave `rows` out for the receipt's own choice.

```receipt-slide
{ "kind": "receipt", "rows": ["merged_prs", "contributions", "streak", "dual_shift", "eras_pace", "ytd_pace"] }
```

## Telling a build as a capability

`deck-stats.json` lists builds `b1`, `b2`… in order of how much went into them. Each is a cluster of related pull requests, with `pr_count`, `span_label` ("March to June"), `track`, and in full groups a `title`, `label` and `releases`.

Read across the cluster and name what it adds up to: a capability, a product or an unlock. When the titles are thin, sample a few of its merged pull requests or the code they changed in the person's local clone (for a generalized build, `generalization_brief.json`) to understand it, and copy no names, numbers or paths from them. Cover both sides when the work has both: what it lets people do, and what it lets developers build.

For each featured build, write:

- **lead**: "You built …", "You turned …", "You gave …": one sentence about what it makes possible. 75 characters at most. Concrete nouns, no jargon, no internal names, and never a single bug fix.
- **number**: the PR count is the default. Something else that is bound and more striking is better, if `deck-stats.json` has it.
- **sentence**: the context for the number. "pull requests, January to March." is the default.
- **visual**: pick the strongest that is allowed:
  1. `clip`: a 6-second loop of it working.
  2. `frame`: a screenshot in a browser frame, or `"device": "phone"` for a mobile screen. Tall screenshots pan slowly.
  3. `scan`: a screenshot swept by a check line and stamped PASS. Good for anything about tests, checks or reliability.
  4. `replay`: typed terminal lines (`style: "terminal"`) or a checklist ticking green (`style: "checks"`). Good for CLIs, APIs, pipelines and anything with no screen. Write up to 8 short lines (46 characters each) that show the feature doing its job; invent nothing the feature does not do, and keep real names, hosts, IDs and numbers out of them.
  5. Leave it out for a product mock drawn in the theme's colours.
- **visual.title** (optional): what the browser frame's title bar says, 48 characters at most. A generalized build's frame says "Something new in Work" by default; a short title that names the capability ("Your AI lead", "Refund drafts") reads better. It follows the same rules as the lead: no names, identifiers or numbers. `render` refuses a hidden name or term in it.

**Showing the capability itself.** A screenshot of the person's app often says more than any pull request's demo:

- Prefer the app as it is today. If the feature still ships, a current screenshot shows what it became, not its first draft.
- Crop to the feature, so it fills the frame and leaves out navigation, other tabs, personal data and anything confidential.
- Add it with `media --add <build>=<file>` (see the media step in `SKILL.md`). In a generalized group it stays frosted until the person looks at it crisp and approves its id.
- Give the frame a title that names the capability.

Then read the lead aloud. If it would not make sense to someone outside the team, rewrite it. "You built a way to refund part of an order" tells a stranger far more than "Refunds v2 (partial)".

### Before → after

When one change is easy to see (a redesign, a faster page, an error that is gone), use a `before-after` slide with two media ids: `"media": ["b3-1", "b3-2"]`. The visual wipes from the first to the second.

## Telling a developer's own story

Some years are mostly one product: a founder's company, or the one team someone works on all year. The deck can then drift into the company's story, its launches and its growth, and the person fades out of their own Wrapped. A few suggestions for keeping it theirs:

- **Tell it as what they built.** Name each build as a capability they made: "You built a way for every customer to set up on their own", "You gave your agents a pipeline that checks their own work". The product is where it lives; the person is who made it.
- **Keep the company's own milestones out.** Funding, customers, headcount, revenue and launch dates belong to the company, and `deck-stats.json` holds none of them anyway. A launch can still be a build when they built it: tell what they made for it.
- **Let Act III be about how they work.** The clues that are only theirs carry most of the personal story: when they work (`hour`, `dual-shift`, `night-run`), how their pace changed (`ytd`, `eras`), what they leaned on (`agents`), their biggest week.
- **Make the archetype about them.** The persona describes how they build ("The Night Shift Conductor"), and leaves what the company is to the company.
- **Ask when unsure.** If it is not clear which builds they think of as theirs, ask them before writing the Act II leads.

"The Night Shift Conductor" in [Four decks for four people](#four-decks-for-four-people) is a deck of this shape.

## Confidentiality rewriting (generalized groups)

Generalized builds have no title in `deck-stats.json`. `generalization_brief.json` (local only) says what each one touched so you can describe it. You are writing for strangers about someone's employer's work. Follow every rule:

1. **No names.** No product, project, code name, customer, partner, team, repo, service, feature flag or internal tool. Not even a partial or misspelled one, and not in a visual.
2. **No identifiers.** No PR or issue numbers, SHAs, branch names, ticket keys, version numbers of private software, hostnames, URLs, file paths, table names or emails.
3. **No numbers that are not in `deck-stats.json`.** No revenue, user counts, latency figures or dates from the PRs.
4. **Describe the category and leave the instance unnamed.** Write "a way to refund part of an order" and leave out the payment provider; "a dashboard for the support team" without its name; "a faster checkout" without the conversion figure.
5. **Keep it true and modest.** Say what was built; do not claim outcomes the data does not show.
6. **Tracks stay aliased.** Use `{{builds.b1.track|text}}` ("Work", "Track A") wherever the group would be named.
7. **Media stays frosted** unless the person approved the crisp item by id after looking at it. Never approve on their behalf. Never use work media in a Public edition.
8. **Replays show the shape of the work as fiction.** Generic commands and messages only.
9. **When in doubt, cut it.** A shorter deck is always fine, and a leak never is.

The audit catches names, terms, emails, paths, PR numbers, SHAs and unapproved media. It cannot catch a description that gives away a confidential project in plain words. That part is your job.

Metrics-only groups are never described at all: no builds, no media, only their share of the totals.

## Visual craft

- **Contrast.** The renderer keeps the sentence at 4.5:1 and the big number at 3:1 against the surface and every point of its glow, whatever the theme. A slide's own `bg`, `ink` or `text_ink` (6-digit hex) overrides that: keep the ink readable (4.5:1 or better) yourself.
- **One focal point.** Let the big number or the visual lead, and keep the other quiet. Long leads shrink the number automatically; if a slide still feels crowded, shorten the lead.
- **Chips** (on `more`): at most 5, under 28 characters each. Ones that do not fit on a short screen are hidden, so put the best first.
- **Media.** Prefer screenshots where the feature fills the frame. Crop out chrome and personal data before collecting if you can. Short clips beat long ones.
- **Captions** on the wall are 2–3 words.
- **Custom SVG** (`visual.html`) must be inline SVG or plain markup: no scripts, event handlers, links, external URLs or `<image>` tags. Size it with a `viewBox` and no fixed width or height.

## The critique loop

Before handing the deck over, get a fresh pair of eyes:

1. Render, then screenshot every slide at 390×844 and at 382×580 (open `index.html?slide=N` for each N from 0, or call `window.__wrapped.seek(N, 6000)` from a browser automation tool).
2. Start a **fresh subagent** (no access to `raw_context.json` or `generalization_brief.json`) and give it only the screenshots and `stories.json`. Ask it, as a stranger seeing the deck on their phone:
   - Which slide would make you stop scrolling? Which would make you tap past?
   - Is any lead confusing, jargon-heavy or longer than it needs to be?
   - Does any text overlap, clip, wrap badly or sit on a busy background?
   - Could you guess the company, product or customer from any slide? Which words gave it away?
   - Is any number unclear without context?
   - Does each slide make you want to see the next one? Where does the curiosity drop: a hook that lands late, a build that reads like a changelog, a chart with no reveal?
   - Would the builder feel proud sharing every slide, with no backhanded or weak stats? Which slide would they rather hide?
   - Does the Builder Archetype feel earned by the slides before it?
   - Is any `build` slide a single bug fix, or any lead over 75 characters?
3. Fix what it finds: rewrite copy, swap visuals, drop weak slides. Re-render and re-run `audit`.
4. Repeat once more if the first pass found more than two problems.

Report to the person what the reviewer flagged and what you changed.

## The theme

The deck wears the brand of what the person built. `collect` reads each local clone that is not metrics-only for brand tokens (Tailwind theme colours, CSS custom properties and `@theme` blocks, a web manifest's `theme_color`, `<meta name="theme-color">`, a logo's fills, `font-family` declarations). It reads a fixed list of files, each size-capped, and runs nothing. `sanitize` writes what a deck may use to `editions/<name>/brand-candidates.json`, keyed by track id: colours and a type style for full and generalized tracks (a colour names nothing), token names and a logo for full tracks only.

Read it, then choose a theme in the spirit of their product and write it to `stories.json`:

```json
"theme": {
  "default": {
    "surface": "#221A16",
    "paper": "#FFF5E9",
    "accents": ["#FF6B35", "#2EC4B6", "#FFC145"],
    "type": "rounded",
    "corners": "round"
  },
  "tracks": { "t2": { "accents": ["#4F7CFF", "#FF6F61"], "type": "serif", "corners": "square" } }
}
```

- `surface` and `paper` are the dark and light grounds; slides alternate between them. `accents` are 2–3 colours: the first two make the number's gradient and the glow. Only 3- or 6-digit hex is accepted.
- `type` is `sans`, `serif`, `mono` or `rounded`, mapped to system fonts (no font files). `corners` is `round`, `soft` or `square`.
- `tracks` gives one track (by its `deck-stats.json` id) its own theme: its `build` slides wear it. Every other slide uses `default`.
- Anything else (a named colour, `url(...)`, a font name) is ignored with a warning, and the deck still renders.
- Without a `theme`, `render` uses the main track's top candidates; with none, a neutral fallback palette.
- A product logo shows on the year summary only for a full track, as inline SVG. Generalized and metrics-only work never shows one.
