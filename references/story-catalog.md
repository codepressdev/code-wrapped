# Story catalog

How to turn `deck-stats.json` into a deck people finish and share. Read this before writing `stories.json`.

## The shape of a good deck

1. **Shipped first.** Open with what the person built: the things people can now use. Charts come after, and each chart slide earns its place with one surprising fact.
2. **One idea per slide.** A lead line, one big number, one sentence, one visual. If a slide needs two sentences to explain, split it or cut it.
3. **Say what it does, not what it is.** "You built a way to refund part of an order" beats "Refunds v2 (partial)". Write for the person's friend, who has never seen the codebase.
4. **Show it working.** A screenshot in a frame, a 6-second clip, or a replay of the terminal or checks beats a drawing. Use drawings only when there is no media, or the media cannot be shown.
5. **Numbers are bound, never typed.** Every number comes from `deck-stats.json` through `"number": {"stat": ...}` or `{{path|format}}`. The audit fails a deck whose text and data disagree.
6. **12 to 16 slides.** Fewer if the year was quiet; never pad with weak stats.

## The 16 slides

The default order. Skip any slide whose stat is missing, zero or dull (a 2-day streak, one language).

Every slide is a developer artifact on one shared system: the theme's dark or light surface with a slow glow in two accent colours, a one-line monospace caption written as a command or a code comment (`$ git tag --list`, `// longest streak`), the big number in a two-stop gradient, then the sentence and the visual. Colours, type and corners come from the person's own product (see [The theme](#the-theme)).

| #   | `kind`         | Story it tells                                                   | Stat it leads with                         | Visual                                                                          |
| --- | -------------- | ---------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------- |
| 1   | `opener`       | "Sam's 2026, wrapped." The year in the theme's gradient.         | year, name                                 | name, year and `$ wrapped --year` caption                                       |
| 2   | `shipped`      | How many things people can actually use now.                     | `totals.shipped_builds`                    | merged-PR cards dropping in (a "Merged" pill, the build, its PR count)          |
| 3–5 | `build`        | The top builds, one per slide, each told as a story (see below). | `builds.<id>.pr_count`                     | the media, clip or replay in dark browser chrome with a "▲ Deployed" toast      |
| 6   | `more`         | "+N more you shipped": smaller wins.                             | shipped builds after the featured ones     | a commit-style log of the chips (or the remaining builds), after any media      |
| –   | `before-after` | Optional: one build where the change is visible.                 | any bound stat                             | wipe between two screenshots                                                    |
| 7   | `ytd`          | Year to date against the same date in earlier years.             | `ytd.current`, `ytd.pace`                  | one bar per year, this year lit                                                 |
| 8   | `releases`     | Releases tagged, and how often.                                  | `totals.releases`, `releases.every_n_days` | tags on a gradient branch, the latest lit (numbered unless every group is full) |
| 9   | `streak`       | The longest run of days with something merged.                   | `streak.days`                              | a contribution graph of `calendar.daily`, the run glowing                       |
| 10  | `weekday`      | The shipping day.                                                | `weekday.top_name`                         | a monospace histogram with gradient bars                                        |
| 11  | `week`         | The biggest week.                                                | `biggest_week.count`                       | a day-by-day merge chart                                                        |
| 12  | `languages`    | The top language, and the runner-up.                             | `languages.top_share_pct`                  | editor tabs `main.<ext>` and a bar in each language's colour                    |
| 13  | `hour`         | The peak hour, and how much landed late at night.                | `hours.peak_hour`                          | a 24-hour histogram and "your cron: `0 <hour> * * <day>`"                       |
| 14  | `agents`       | How much was co-written with an AI agent.                        | `agents.share_pct`                         | `Co-authored-by:` trailers per agent and a split bar                            |
| 15  | `codebases`    | How many codebases, and where most of it went.                   | `totals.codebases`, `where.top_label`      | a `tree` listing with share meters; metrics-only work is "unnamed"              |
| 16  | `receipt`      | Everything on one card: the screenshot people post.              | all of the above                           | a CI run for the year: every stat a passing check, ending `exit 0`              |

Years in `ytd.not_collected` were never collected (a stats export that starts later). The bars draw them as "not collected". Never call them zero or compare against them: `ytd.previous` and `ytd.pace` are null when last year is one of them.

Use `custom` for anything else (a milestone, a launch). It takes `lead`, `number`, `sentence` and an `html` visual.

Every slide takes an optional `caption`: one line of at most 80 characters, written as a command or a code comment, with numbers bound like any copy (`"caption": "// {{streak.days}} days, no breaks"`). `"caption": null` hides it. Leave it out for the kind's own caption.

## Telling a build as a story

`deck-stats.json` lists builds `b1`, `b2`… in order of how much went into them. Each has `pr_count`, `span_label` ("March to June"), `track`, and in full groups a `title`, `label` and `releases`.

For each featured build, write:

- **lead**: "You built …", one sentence about what it lets someone do. Under 110 characters. Concrete nouns, no jargon, no internal names.
- **number**: the PR count is the default. Something else that is bound and more striking is better, if `deck-stats.json` has it.
- **sentence**: the context for the number. "pull requests, January to March." is the default.
- **visual**: pick the strongest that is allowed:
  1. `clip`: a 6-second loop of it working.
  2. `frame`: a screenshot in a browser frame, or `"device": "phone"` for a mobile screen. Tall screenshots pan slowly.
  3. `scan`: a screenshot swept by a check line and stamped PASS. Good for anything about tests, checks or reliability.
  4. `replay`: typed terminal lines (`style: "terminal"`) or a checklist ticking green (`style: "checks"`). Good for CLIs, APIs, pipelines and anything with no screen. Write up to 8 short lines (46 characters each) that show the feature doing its job; invent nothing the feature does not do, and keep real names, hosts, IDs and numbers out of them.
  5. Leave it out for a product mock drawn in the theme's colours.

Then read the lead aloud. If it would not make sense to someone outside the team, rewrite it.

### Before → after

When one change is easy to see (a redesign, a faster page, an error that is gone), use a `before-after` slide with two media ids: `"media": ["b3-1", "b3-2"]`. The visual wipes from the first to the second.

## Confidentiality rewriting (generalized groups)

Generalized builds have no title in `deck-stats.json`. `generalization_brief.json` (local only) says what each one touched so you can describe it. You are writing for strangers about someone's employer's work. Follow every rule:

1. **No names.** No product, project, code name, customer, partner, team, repo, service, feature flag or internal tool. Not even a partial or misspelled one, and not in a visual.
2. **No identifiers.** No PR or issue numbers, SHAs, branch names, ticket keys, version numbers of private software, hostnames, URLs, file paths, table names or emails.
3. **No numbers that are not in `deck-stats.json`.** No revenue, user counts, latency figures or dates from the PRs.
4. **Describe the category, not the instance.** "a way to refund part of an order", not the payment provider. "a dashboard for the support team", not its name. "a faster checkout", not the conversion figure.
5. **Keep it true and modest.** Say what was built; do not claim outcomes the data does not show.
6. **Tracks stay aliased.** Use `{{builds.b1.track|text}}` ("Work", "Track A") rather than naming the group.
7. **Media stays frosted** unless the person approved the crisp item by id after looking at it. Never approve on their behalf. Never use work media in a Public edition.
8. **Replays are fiction about the shape, not a transcript.** Generic commands and messages only.
9. **When in doubt, cut it.** A shorter deck is fine; a leak is not.

The audit catches names, terms, emails, paths, PR numbers, SHAs and unapproved media. It cannot catch a description that gives away a confidential project in plain words. That part is your job.

Metrics-only groups are never described at all: no builds, no media, only their share of the totals.

## Visual craft

- **Contrast.** The renderer keeps the sentence at 4.5:1 and the big number at 3:1 against the surface and every point of its glow, whatever the theme. A slide's own `bg`, `ink` or `text_ink` (6-digit hex) overrides that: keep the ink readable (4.5:1 or better) yourself.
- **One focal point.** The big number or the visual, not both fighting. Long leads shrink the number automatically; if a slide still feels crowded, shorten the lead.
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
3. Fix what it finds: rewrite copy, swap visuals, drop weak slides. Re-render and re-run `audit`.
4. Repeat once more if the first pass found more than two problems.

Report to the person what the reviewer flagged and what you changed.

## The theme

The deck wears the brand of what the person built, not ours. `collect` reads each local clone that is not metrics-only for brand tokens (Tailwind theme colours, CSS custom properties and `@theme` blocks, a web manifest's `theme_color`, `<meta name="theme-color">`, a logo's fills, `font-family` declarations). It reads a fixed list of files, each size-capped, and runs nothing. `sanitize` writes what a deck may use to `editions/<name>/brand-candidates.json`, keyed by track id: colours and a type style for full and generalized tracks (a colour names nothing), token names and a logo for full tracks only.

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
