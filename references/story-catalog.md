# Story catalog

How to turn `deck-stats.json` into a deck people finish and share. Read this before writing `stories.json`.

## The shape of a good deck

1. **Shipped first.** Open with what the person built: the things people can now use. Charts come after, and each chart slide earns its place with one surprising fact.
2. **One idea per slide.** A lead line, one big number, one sentence, one visual. If a slide needs two sentences to explain, split it or cut it.
3. **Say what it does, not what it is.** "You built a way to refund part of an order" beats "Refunds v2 (partial)". Write for the person's friend, who has never seen the codebase.
4. **Show it working.** A screenshot in a frame, a 6-second clip, or a replay of the terminal or checks beats a drawing. Use drawings only when there is no media, or the media cannot be shown.
5. **Numbers are bound, never typed.** Every number comes from `deck-stats.json` through `"number": {"stat": ...}` or `{{path|format}}`. The audit fails a deck whose text and data disagree.
6. **8 to 12 slides.** At most 3 `build` slides; every other shipped build goes in `more`. Drop a chart slide whose fact another slide already tells (a `week` that repeats the `streak`, a `codebases` with one codebase). Fewer if the year was quiet; never pad with weak stats.
7. **Fit it to the person.** Two builders should not get decks of the same shape. Read the person first (step 4 of `SKILL.md`), then pick the slides, their order and their emphasis that tell _their_ year: see [Fit the deck to the person](#fit-the-deck-to-the-person).

## Pick the slides that tell this person's story

Every kind there is, listed in a usual order. It is a menu, not a script: a deck uses 8 to 12 of them. The opener comes first, the shipped work right after it, and the receipt last; between them, lead with what is most this person and leave out what is not. Skip any slide whose stat is missing, zero or dull (a 2-day streak, one language), and any whose fact another slide already tells.

Every slide is a developer artifact on one shared system: the theme's dark or light surface with a slow glow in two accent colours, a one-line monospace caption written as a command or a code comment (`$ git tag --list`, `// longest streak`), the big number in a two-stop gradient, then the sentence and the visual. Colours, type and corners come from the person's own product (see [The theme](#the-theme)).

| #   | `kind`         | Story it tells                                                   | Stat it leads with                         | Visual                                                                          |
| --- | -------------- | ---------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------- |
| 1   | `opener`       | "Sam's 2026, wrapped." Art you draw for this person.             | year, name                                 | your art (see [The opener](#the-opener)) under the deck's name-and-year card    |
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

Years in `ytd.not_collected` were never collected (a stats export that starts later). The chart leaves them out, so it draws bars only for the years in `ytd.by_year`. Never call them zero or compare against them: `ytd.previous` and `ytd.pace` are null when last year is one of them.

Use `custom` for anything else (a milestone, a launch). It takes `lead`, `number`, `sentence` and an `html` visual.

Every slide takes an optional `caption`: one line of at most 80 characters, written as a command or a code comment, with numbers bound like any copy (`"caption": "// {{streak.days}} days, no breaks"`). `"caption": null` hides it. Leave it out for the kind's own caption.

## The opener

The opener is the first thing anyone sees, so draw a new one for each person, in their style. You draw only the art. The deck draws the name, the year and "wrapped." itself, on a legible card over your art, so the name and year are always right.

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

## Fit the deck to the person

`deck-stats.json` has a `cadence` block, and step 4 of `SKILL.md` turns it into a **persona**: a two- to four-word label ("the night-owl launcher", "the steady weekly shipper") and one sentence. Use that persona to choose the slides. Everything here is a suggestion to adapt, not a rule: mix two personas, swap a slide, or ignore a signal that does not ring true for what they built. Three things never change: **shipped first**, 8 to 12 slides, at most 3 `build` slides.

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

"So far" runs from 1 January to the deck's cutoff. A year of fewer than 10 pull requests (or commits, in a commit-counted deck) has `null` ratios, a `null` gap and trend, and no signals: tell a quiet year by what was built, not by its rhythm. A `null` number cannot be bound, so leave it out of the copy.

### Signals and the slides they suggest

| Signal            | Set when                                                    | Slides that lead or matter                              | Leave out or shrink                                |
| ----------------- | ----------------------------------------------------------- | ------------------------------------------------------- | -------------------------------------------------- |
| `night-owl`       | 30% or more landed 9 pm to 4 am                             | `hour` right after the builds; an opener drawn at night | `weekday` unless it adds something                 |
| `early-bird`      | 20% or more landed 5 to 9 am                                | `hour`, told as the morning shift                       | `weekday` unless it adds something                 |
| `weekend-builder` | 35% or more landed on Saturday or Sunday                    | `weekday` (Saturday or Sunday on top)                   | `week`                                             |
| `steady`          | something merged in 75% or more of the weeks                | `streak`, then `ytd`                                    | `week`: one big week is not their story            |
| `sprinter`        | the busiest 4 weeks hold 40% or more of the year            | `week` early, then `releases` or `ytd`                  | `streak` and `weekday`: a rhythm they did not keep |
| `launcher`        | the 3 biggest builds hold half or more of the pull requests | all 3 `build` slides, a `before-after`, `releases`      | `more` when it has little, most charts             |
| `release-machine` | a release every 7 days or more often                        | `releases` right after the builds                       | `ytd` when the pace is flat                        |
| `agent-paired`    | 40% or more co-written with an AI agent                     | `agents`, near the front of the charts                  | nothing: it pairs with any other                   |
| `polyglot`        | 4 or more languages with at least 10% of the lines each     | `languages`                                             | nothing                                            |
| `deep-focus`      | one codebase holds 80% or more of the year                  | `build` slides, `streak`                                | `codebases`                                        |
| `many-projects`   | 6 or more codebases, none with half the year                | `codebases`, `more` with many chips                     | a third `build` slide if they are small            |

With no signals, or ones that do not fit what they built, follow the usual order above and choose by which stats are striking. When two signals pull opposite ways (a `steady` builder whose busiest week is huge), pick the one that is truer to how they talk about their year, or ask them.

### Three decks for three people

The same rules, three different shapes. The persona is written in the agent's own words; the signals only pointed the way.

**1 · "The night-owl launcher"** (signals `night-owl`, `weekend-builder`, `launcher`). Line: "You did your best work after dark, and shipped the big ones on weekends."

1. `opener`: a crescent moon over their contribution graph, the late hours lit.
2. `shipped`
3. `build` ×3: each launch a story, with its strongest media.
4. `hour`: leads the charts, caption `// {{cadence.late_night_pct|pct}} after dark`.
5. `weekday`: Saturday on top.
6. Persona reveal (below).
7. `releases`
8. `receipt`

Left out: `streak` and `week` (no long runs, and the launches already tell the bursts), `codebases` (one codebase).

**2 · "The steady weekly shipper"** (signals `steady`, `release-machine`). Line: "Something shipped almost every week, and a release followed it out the door."

1. `opener`: the year as a contribution graph, every week lit.
2. `shipped`
3. `build` ×2
4. `more`: their many smaller wins, with the best 5 as chips.
5. `streak`: leads the charts.
6. `releases`: "a release every {{releases.every_n_days}} days".
7. `ytd`
8. Persona reveal.
9. `languages`
10. `receipt`

Left out: `week` (one big week is not their story), `hour`.

**3 · "The two-week sprinter"** (signals `sprinter`, `agent-paired`, `polyglot`). Line: "You build in bursts: most of the year landed in a handful of weeks."

1. `opener`: two spikes rising out of a flat line, drawn with `k-grow`.
2. `shipped`
3. `build` ×3
4. `week`: the biggest week, right after the builds.
5. `agents`
6. `languages`
7. Persona reveal.
8. `codebases`
9. `receipt`

Left out: `streak` and `weekday` (a rhythm they did not keep), `ytd` when the pace says little.

### The persona reveal slide

Optional, and built with the `custom` kind (there is no persona kind). It goes after the shipped and build slides and before the receipt, usually among or after the charts. Show the label as the lead, the line as the sentence, two or three cadence numbers that prove the label as chips, and a small drawing for the persona. The chips are bound: write `{{cadence.late_night_pct|pct}}` in the visual's text and the deck binds it, as it does in copy. Draw with the kit's motion classes (`k-lit`, `k-pulse`, `k-drift`, `k-draw`, `k-pill`, `k-row`, `k-stack`) and colour only with the slide's own variables (`var(--a1)`, `var(--a2)`, `var(--a3)`, `var(--ink)`, `var(--mut)`, `var(--bg)`), so it wears the person's theme. Pick chips whose numbers are not `null`.

This one is for the night-owl launcher. Change the drawing and the chips for the person (a calendar row lit week after week for a steady shipper, two tall bars for a sprinter):

```persona-slide
{
  "kind": "custom",
  "caption": "$ whoami",
  "lead": "The night-owl launcher.",
  "number": null,
  "sentence": "You did your best work after dark, and shipped the big ones on weekends.",
  "visual": {
    "html": "<div class=\"k-stack\" style=\"width:100%;height:100%;align-items:center;justify-content:center\"><svg viewBox=\"0 0 160 110\" style=\"max-height:60%\"><path class=\"k-pulse\" d=\"M90 22 A34 34 0 1 0 90 88 A40 40 0 0 1 90 22 Z\" fill=\"var(--a1)\"/><circle class=\"k-lit\" style=\"--i:1\" cx=\"26\" cy=\"22\" r=\"3\" fill=\"var(--a2)\"/><circle class=\"k-lit\" style=\"--i:2\" cx=\"136\" cy=\"18\" r=\"2.5\" fill=\"var(--a3)\"/><circle class=\"k-lit\" style=\"--i:3\" cx=\"142\" cy=\"80\" r=\"2\" fill=\"var(--a2)\"/><circle class=\"k-lit\" style=\"--i:4\" cx=\"18\" cy=\"88\" r=\"2.5\" fill=\"var(--a3)\"/></svg><div class=\"k-row\" style=\"flex-wrap:wrap;justify-content:center\"><span class=\"k-pill k-lit\" style=\"--i:2;color:var(--a1)\">after dark {{cadence.late_night_pct|pct}}</span><span class=\"k-pill k-lit\" style=\"--i:3;color:var(--a2)\">weekends {{cadence.weekend_pct|pct}}</span></div></div>"
  }
}
```

Write the label and the line into `stories.json`'s `persona` too (step 4 of `SKILL.md`); the slide is the same words, shown.

## Telling a build as a story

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
