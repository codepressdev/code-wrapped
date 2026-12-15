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

| #   | `kind`         | Story it tells                                                   | Stat it leads with                         | Default visual                    |
| --- | -------------- | ---------------------------------------------------------------- | ------------------------------------------ | --------------------------------- |
| 1   | `opener`       | "Sam's 2026, wrapped." A gift tag on wrapping paper.             | year, name                                 | gift tag                          |
| 2   | `shipped`      | How many things people can actually use now.                     | `totals.shipped_builds`                    | stacked parcels                   |
| 3–5 | `build`        | The top builds, one per slide, each told as a story (see below). | `builds.<id>.pr_count`                     | media frame, scan, clip or replay |
| 6   | `more`         | "+N more you shipped": a wall of smaller wins and chips.         | shipped builds after the featured ones     | polaroid wall of media, chips     |
| –   | `before-after` | Optional: one build where the change is visible.                 | any bound stat                             | wipe between two screenshots      |
| 7   | `ytd`          | Year to date against the same date in earlier years.             | `ytd.current`, `ytd.pace`                  | bars per year                     |
| 8   | `releases`     | Releases tagged, and how often.                                  | `totals.releases`, `releases.every_n_days` | tags on a string                  |
| 9   | `streak`       | The longest run of days with something merged.                   | `streak.days`                              | calendar with the run lit         |
| 10  | `weekday`      | The shipping day.                                                | `weekday.top_name`                         | bars per weekday                  |
| 11  | `week`         | The biggest week.                                                | `biggest_week.count`                       | skyline, one tower per day        |
| 12  | `languages`    | The top language, and the runner-up.                             | `languages.top_share_pct`                  | layer cake                        |
| 13  | `hour`         | The peak hour, and how much landed late at night.                | `hours.peak_hour`                          | clock with the hour lit           |
| 14  | `agents`       | How much was co-written with an AI agent.                        | `agents.share_pct`                         | people and robots                 |
| 15  | `codebases`    | How many codebases, and where most of it went.                   | `totals.codebases`, `where.top_label`      | orbits                            |
| 16  | `receipt`      | Everything on one receipt: the screenshot people post.           | all of the above                           | printed receipt                   |

Years in `ytd.not_collected` were never collected (a stats export that starts later). The bars draw them as "not collected". Never call them zero or compare against them: `ytd.previous` and `ytd.pace` are null when last year is one of them.

Use `custom` for anything else (a milestone, a launch). It takes `lead`, `number`, `sentence` and an `html` visual.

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
  5. Leave it out for a drawn illustration.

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

- **Contrast.** Each kind has a background and ink pair that works. If you change `bg` or `ink`, keep the ink readable (4.5:1 or better).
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
