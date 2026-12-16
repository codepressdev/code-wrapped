---
name: code-wrapped
description: "Turn your year of commits and merged PRs into a shareable 9:16 story deck (offline index.html, plus a social video), with shipped work first. Privacy per repo group (full, generalized or metrics-only); an audit blocks leaks. Triggers: 'code wrapped', 'year in code', 'shipping wrapped', 'github wrapped', 'my year wrapped', '/code-wrapped'."
user_invocable: true
---

# Code Wrapped

Turn a year of commits and merged pull requests into a story the person wants to share: a phone-shaped, tap-through deck of full-bleed slides. **Shipped work comes first.** Each of their top builds gets its own slide, told as what it lets people do, shown with a screenshot, a short clip or a replay of it working. The numbers (streaks, busiest week, peak hour, languages, agents) come after and stay short.

Everything runs on this machine. Raw data never leaves it. What the person shares are the videos and the deck; with their yes, `publish` puts those two online at a link (step 8, Share a link).

```
discover → collect → sanitize → media → (read the person, write stories.json) → render → audit → video → (publish)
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
- `collect` writes `raw_context.json`. It holds names, titles, file paths and SHAs. **It stays on this machine.** Never paste it into chat, a deck or a commit.
- `sanitize` writes, per edition under `editions/<name>/`:
  - `deck-stats.json`: the only numbers and words a deck may use. Builds in generalized groups have no title; tracks are aliased.
  - `redaction_manifest.json`: every hidden term, path, email, SHA prefix and pattern the audit will look for. It lists the very names it hides, so it stays on this machine too.
  - `generalization_brief.json` (local only): for each generalized build, what it was about, so you can write a description that says what it does without naming it. Read it; never copy from it.
  - `edition_plan.json` (local only).

Check the YTD comparison makes sense: prior years are counted through the same month and day.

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

If ffmpeg is missing, `media` says so and skips. The deck still renders, with product mocks drawn in the theme's colours, and still passes audit. Tell the person how to install it (`brew install ffmpeg`, `sudo apt install ffmpeg`, or `winget install ffmpeg`) if they want real screenshots.

## 4. Read the person

Before writing a slide, work out what kind of builder this is, so the deck and its music fit them and not everyone. Read `deck-stats.json` only (never `raw_context.json`, commit messages or PR bodies for this):

- **What they built:** the builds, how many and how big (`totals.shipped_builds`, `builds.<id>.pr_count`), the languages, the codebases, the share co-written with an agent.
- **How they shipped:** the `cadence` block. Its `signals` are hints (`night-owl`, `steady`, `sprinter`, `release-machine`…), each with a threshold listed in "Fit the deck to the person" in `references/story-catalog.md`. A year of fewer than 10 units has none.

Then sum them up as a **persona**: a two- to four-word label in your own words ("the night-owl launcher", "the steady weekly shipper") and one sentence. Never show a signal tag as it is. Write it into `stories.json`:

```json
"persona": {
  "label": "the night-owl launcher",
  "line": "You did your best work after dark: {{cadence.late_night_pct|pct}} of it landed late at night."
}
```

The persona is copy: numbers are bound (`render` refuses a typed number, so write "late at night", not a typed hour), no confidential names, and `render` and `audit` check it against the redaction manifest like any slide. Let it drive:

- **the slides:** which kinds lead, which are left out, their order and emphasis, and an optional persona reveal slide (`references/story-catalog.md`, "Fit the deck to the person");
- **the music:** a mood that fits (`references/music.md`, "Fit it to them").

Personas are suggestions you adapt, not boxes. Tell the person the persona you read and why; if they dislike it, rewrite it. They have the last word.

## 5. Write the stories

Read `references/story-catalog.md` before writing. It has the slide kinds to pick from (a deck uses 8 to 12 of them, with at most 3 `build` slides, shipped work first), how to fit them to the persona, how to tell each build as a story, the visual options, and the confidentiality rewriting rules.

Write `stories.json` next to the edition:

```json
{
  "name": "Sam",
  "slides": [
    {
      "kind": "opener",
      "title": "bottom",
      "visual": {
        "html": "<div class=\"k-mesh\"></div><div class=\"k-upper\">…</div>"
      }
    },
    { "kind": "shipped" },
    {
      "kind": "build",
      "build": "b1",
      "lead": "You built a way to refund part of an order, with every cent accounted for.",
      "visual": { "type": "frame", "media": "b1-1" }
    },
    {
      "kind": "build",
      "build": "b2",
      "visual": {
        "type": "replay",
        "title": "Live from your desktop",
        "lines": ["$ rocket launch --dry-run", "checks passed ✓"]
      }
    },
    {
      "kind": "more",
      "media": ["b3-1", "b4-1"],
      "chips": ["Dark mode", "Search"]
    },
    { "kind": "ytd" },
    { "kind": "streak" },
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

**Draw their opener.** The first slide is art you make for this person, in their style: their contribution graph lighting up, their codebases merging into main, a terminal typing your own command, a sunburst of the hours they ship, their year written as code in their top language, or something of your own. Write it as SVG or HTML with the kit's classes (`k-mesh`, `k-type`, `k-draw`, `k-lit`…) and colour variables (`--k-a1`…), which wear the deck's theme. The deck draws the name, year and "wrapped." on a card over it at `title` (`top`, `center` or `bottom`); draw what must be seen in `k-upper` or `k-lower`, which end at the card, and keep labels in HTML. Bind every number (`{{totals.merged_prs}}`); use no colours, logos or names of your own. "The opener" in `references/story-catalog.md` has the guidelines, the kit and six worked examples to start from. Leave `visual` out for the built-in year in pixels.

**Theme it from their brand.** Read `editions/<name>/brand-candidates.json` (colours, type style and, for full tracks only, a logo that `collect` found in their own repos) and choose a `theme` in the spirit of what they built. The rules are in "The theme" in `references/story-catalog.md`. Leave `theme` out to use the top candidates.

Rules the renderer enforces:

- **Numbers come only from `deck-stats.json`.** Put a number in copy as `{{path|format}}` (formats: `int`, `pct`, `x`, `hour`, `text`), e.g. `"{{builds.b1.pr_count}} pull requests, {{builds.b1.span_label|text}}."`. The big number is `"number": { "stat": "streak.days" }` (optional `format`, `prefix`, `suffix`, `offset`). Never type a number by hand.
- Any slot you leave out gets sensible default copy, so `{ "kind": "weekday" }` is a complete slide.
- The opener's art: kit classes and `x-…` names only, colours only from `--k-…` variables, no scripts, styles, SMIL, links or `url()` outside the art, at most 40 KB. `render` names anything it refuses.
- `visual.type`: `frame` (browser or `"device": "phone"`), `scan` (frame with a check sweep and a PASS stamp), `clip`, `replay` (`style: "terminal"` or `"checks"`, up to 8 lines), `html` (inline SVG only, no scripts, links or external URLs), or leave it out for a product mock drawn in the theme's colours.
- `caption` is the slide's one-line command or code comment (80 characters at most, numbers bound); `null` hides it.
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

It writes `wrapped-9x16.mp4` (Reels, TikTok, Shorts, Stories), `wrapped-9x16-short.mp4` (a 20 s cut), `wrapped-4x5.mp4` (X, LinkedIn and Instagram feed), `cover.png` and `caption.txt`. It audits the deck again first and refuses (exit 2) on any finding, including one only the caption would put together: fix the copy, re-render and record again. Each cut carries an original score composed for it (no licence to check); `--mood`, `--style`, `--seed` or `--score` change it, `--no-music` writes silent files, and `--audio <file>` replaces it with a track the person gave you and has the right to post.

Without Chrome, Chromium or Edge, or without ffmpeg, it exits 3, writes nothing and prints what to install on this OS. Then hand over the deck anyway (step 8), quote the install command it printed, and end by asking whether you should run that command now and record the videos. The deck never waits on the videos.

Watch the files before handing them over. Never upload or post them unless the person asks.

### Original music

`video` already carries it. Each Wrapped gets its own music: the first `render` draws a random seed and mood and records them in the deck, re-rendering into the same `--out` keeps them, and `render --new-music` draws another take. `node "$W" music --html ./wrapped-dist/index.html --out wrapped-music.wav` writes the deck's score as a WAV to listen to before recording (no ffmpeg, no download). Read `references/music.md` to pick a mood and seed, write a style, or edit the score. It reads only the slide structure and the take, never the deck's words or stats, and you cannot hear it: give the person the files to listen to. The deck itself carries the score behind a sound button (see Hand over); `--cut deck` prints that score.

**Fit it to them.** Pick the mood from the persona (`references/music.md`, "Fit it to them") and pass it to `render --mood <m>`; leave `--seed` out so the take stays new for this Wrapped.

**The moods are suggestions.** Offer `bright`, `warm`, `night` and `punchy` as starting points, not as the only choices. If the person wants another sound (lo-fi jazz, chiptune, orchestral, anything), write them a style rather than saying it can't be done: start from `music --print-style <nearest mood>`, change it, render WAVs for them to listen to, adjust, then record it with `render --style <file>` (`references/music.md`, "Your own style"; examples in `references/styles/`).

## 8. Hand over

Lead with the videos, in this order, each with its path:

1. `wrapped-9x16.mp4`, the one to post (Reels, TikTok, Shorts, Stories). Say it has an original soundtrack composed for it.
2. `wrapped-9x16-short.mp4`, the 20-second cut.
3. `wrapped-4x5.mp4`, for X, LinkedIn and Instagram feed posts.
4. `caption.txt` (the caption, alt text and hashtags) and `cover.png` (the cover frame).

Then give the path to `index.html`, say which edition it is and what privacy each group had, and tell them:

- the persona you read them as, which slides it led you to lead with or leave out, and the music's mood and why it fits; offer another take (`render --new-music`, or another mood) and to rewrite the persona if it does not feel like them;

- tap the right or left side (or press the arrow keys or Space) to move, hold to pause, press `k` to pause or play;
- the round speaker button beside pause turns on the deck's original music; it is off until tapped (`render --no-sound` leaves it out);
- the last slide ends with one small "Make yours" line pointing to `github.com/codepressdev/code-wrapped`, in the deck's own colours; offer to re-render with `--no-credit` if they would rather not have it (the audit passes either way);
- hosted at a web address, the deck shows a Share button beside pause that opens the phone's share sheet or copies the page's address; opened as a file, it has none;
- put online with `publish`, it also shows a Download video button beside Share, offering the vertical cut, the 20-second cut and the feed cut;
- the file works offline and can be hosted anywhere as a static page;
- only the files from `video`, `index.html` and `favicon.svg` are meant to be shared: `raw_context.json`, `stats-export.json`, `.collect-cache/`, `generalization_brief.json`, `redaction_manifest.json` and `media/raw/` stay on this machine and should be deleted when they are done. `.wrapped-publish.json` and `.wrapped-publish-copies/`, which `publish` writes next to `index.html`, stay here too: the first holds the key that updates the link, the second the web copies a rerun uploads again.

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
