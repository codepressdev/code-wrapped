# Code Wrapped

> **Mirrored from CodePress.** This repository is a one-way mirror, synced on every upstream change. Issues and pull requests are welcome here: see [CONTRIBUTING.md](./CONTRIBUTING.md).

Code Wrapped is an agent skill that turns your year of commits and merged pull requests into a story you can share: a phone-shaped, tap-through deck of full-bleed slides in one offline `index.html`, plus videos for social apps. The deck tells your year in five acts, the way a good recap keeps you tapping: it opens on the scale of your year, shows the capabilities you built as what they let people do, holds up a mirror to how you work (your eras, your hours, your streaks), reveals your Builder Archetype, and ends on a receipt card made to be posted. Your agent picks the angle, the length and the archetype from what you actually shipped.

<p align="center"><img src="docs/demo.gif" width="320" alt="A short Code Wrapped video: an opener with Sam's 2026 wrapped over a contribution graph that lights up week by week, slides for what was shipped, a languages chart and a shipping receipt."></p>

<p align="center"><sub>The 20-second cut, recorded by the <code>video</code> command from the self-test's made-up 2026. Its opener is the built-in year in pixels; your agent draws one of its own for you.</sub></p>

Everything runs on your machine. Raw data never leaves it; only the videos and the final deck are meant to be shared, and they go online only when you ask (see [Share a link](#share-a-link)).

## Install

Paste this into any coding agent (Claude Code, Codex, or another one that can run commands):

```text
Use the skill at https://github.com/codepressdev/code-wrapped to make my Code Wrapped for this year.
```

The agent fetches the skill into a temporary folder and runs it. You get the videos, with their original soundtrack, and the deck.

### Or install it as a skill

Code Wrapped is a folder with a `SKILL.md`. Put it where your agent looks for skills.

**Claude Code**

```bash
git clone https://github.com/codepressdev/code-wrapped ~/.claude/skills/code-wrapped
```

Start a new session and type `/code-wrapped`, or ask for "my year in code".

**Codex**

```bash
git clone https://github.com/codepressdev/code-wrapped ~/.codex/skills/code-wrapped
```

**Any agent that reads `SKILL.md` skills**: clone the repository into that agent's skills folder. Or point the agent at `SKILL.md` and let it follow the steps; it runs everything through one script.

On Windows, clone into `%USERPROFILE%\.claude\skills\code-wrapped` (or `.codex\skills`).

## Requirements

- **Node 24 or newer** and **git**. Nothing to install: the script has no dependencies.
- Optional: the [GitHub CLI](https://cli.github.com) (`gh`), signed in, to count merged pull requests and releases, not just local commits.
- Optional: **ffmpeg**, for screenshots and clips from pull requests and for the videos.
- Optional: **Chrome, Chromium or Edge**, for the videos.

Without the optional tools the deck still renders, with drawn visuals, and still passes the audit.

## How it works

```
discover → collect → sanitize → media → (write stories.json) → render → audit → video → (publish)
```

Your agent runs these steps for you, ending with the videos, and asks what it cannot find out: which year, and how private each group of repositories is. It also draws your deck's opener in your style, from your own year and the brand of what you built. You can also run the script yourself:

```bash
node scripts/code_wrapped.mjs help
```

### Privacy modes

Each group of repositories gets one mode:

| Mode           | What the deck shows                                                                                                  |
| -------------- | -------------------------------------------------------------------------------------------------------------------- |
| `full`         | Repository names, build titles, labels and release tags; media shown crisp. For public or personal work you own.     |
| `generalized`  | The work, told without names ("You built a way to refund part of an order"). Media is blurred unless you approve it. |
| `metrics-only` | Counted in the totals and charts, never named or described, no media.                                                |

Private and organization repositories default to `generalized`. With `--split-by-group`, each group gets its own deck, so a public edition never holds private work at all.

`collect` writes `raw_context.json`, which holds real names, titles, paths and commit SHAs. It stays on your machine. With `--agent-history`, it also reads your own messages to your coding agents (Claude Code and Codex on this machine, plus any export files you pass) into `agent_history.json`, so the deck can show what you chose to work on, where you went deep and what you kept asking. That file holds your own words: it stays on your machine, `render` never reads it, and `audit`, `video` and `publish` refuse a deck folder that holds it. Your agent writes `focus.json` (generic theme labels and the patterns that find them), and `sanitize` puts only counts and those labels in the deck, after the same leak checks as every other word. `sanitize` writes `deck-stats.json`, the only numbers and words a deck may use, and `redaction_manifest.json`, everything the audit looks for.

### The audit gate

`audit` must pass before a deck is shared, and `video` runs it again before recording. It fails (exit 2) when:

- a number on a slide does not match `deck-stats.json`;
- the deck has more than one script, an event handler, an external request or a `javascript:` link;
- an image or clip is not in the media manifest, or is shown crisp without approval;
- any hidden repository name, code name, redacted term, email, local path, private file path, pull request number or commit SHA appears anywhere: text, attributes, `<meta>`, SVG or the embedded data.

### Videos

`video` records an audited deck in a headless browser and encodes it with ffmpeg. It writes:

| File                     | Size      | For                                    |
| ------------------------ | --------- | -------------------------------------- |
| `wrapped-9x16.mp4`       | 1080×1920 | Reels, TikTok, YouTube Shorts, Stories |
| `wrapped-9x16-short.mp4` | 1080×1920 | a 20-second cut                        |
| `wrapped-4x5.mp4`        | 1080×1350 | X, LinkedIn and Instagram feed posts   |
| `cover.png`              | 1080×1920 | the cover or thumbnail                 |
| `caption.txt`            | text      | the caption, alt text and hashtags     |

The videos carry no metadata, and text stays clear of the bands where social apps draw their own buttons. See [references/video.md](./references/video.md).

### Original music

```bash
node scripts/code_wrapped.mjs music --html index.html --out wrapped-music.wav
```

The `music` command composes an original score for the deck's slide timing and writes a 48 kHz stereo WAV at -14 LUFS. Nothing is downloaded or sampled, and it needs no ffmpeg. It reads only each slide's kind, hold time and whether it counts a number up, never the deck's words or stats. `--mood bright|warm|night|punchy` and `--seed` change the take, and `--style <file>` plays a style of your own (start from `--print-style warm`; examples in `references/styles/`); `--print-score` writes the score as JSON to edit and pass back with `--score`. See [references/music.md](./references/music.md).

The interactive deck plays the same score: `render` inlines it with the engine, and a round speaker button beside pause turns it on (off until tapped, hidden in the video modes). `music --cut deck` prints that score and `render --no-sound` leaves the button out.

### Sharing

The last slide ends with one small line in the deck's own colours: "Make yours" and `github.com/codepressdev/code-wrapped`. `render --no-credit` leaves it out; the audit passes either way. When the deck carries it, `caption.txt` adds the same address. A deck hosted at a web address shows a Share button beside pause that opens the browser's share sheet, or copies the page's address. Opened as a file, or recorded as a video, it has none. The deck sends nothing itself.

### Share a link

After the hand-over, your agent offers to put the deck and videos online at a CodePress link anyone can open. It publishes only when you say yes:

```bash
node scripts/code_wrapped.mjs publish --html wrapped-dist/index.html \
  --stats wrapped-run/editions/public/deck-stats.json --videos wrapped-social
```

- It runs the same audit as `video`, plus the caption check, and sends nothing when either fails.
- It uploads `index.html`, `favicon.svg`, the three cuts and `cover.png`. `caption.txt`, `raw_context.json`, `agent_history.json` and the other run files stay on your machine.
- The uploaded copy of the deck gets preview tags (its title and the cover image) and a Download video button beside Share, with the vertical cut, the 20-second cut and the feed cut. Your local `index.html` is not changed.
- Hosting serves files up to 20 MiB. A longer cut goes up as a smaller web copy made with ffmpeg; your own file stays as it is. Without ffmpeg, that cut stays on your machine. Over 150 MiB in all, it stops before sending anything.
- It prints the live link to post, a Manage link to keep private (it controls the link), and the date the link goes down. The link stays up 7 days; sign in from the Manage link to keep it for free.
- It keeps the link's key in `.wrapped-publish.json` next to `index.html`, readable only by you, and the web copies in `.wrapped-publish-copies/`, so a rerun uploads the same bytes. Run `publish` again to update the same link; `--new` makes a fresh one. Keep both on your machine.
- `--json` prints the result for an agent. `CODE_WRAPPED_PUBLISH_API` or `--api` points it at another server.

## What is in this repository

| Path                          | What                                                      |
| ----------------------------- | --------------------------------------------------------- |
| `SKILL.md`                    | the instructions your agent follows                       |
| `scripts/code_wrapped.mjs`    | the whole CLI: discover, collect, sanitize, render, audit |
| `scripts/video/`              | the `video` command: recording, encoding, the caption     |
| `scripts/publish/`            | the `publish` command: archives, upload, web copies       |
| `scripts/music/`              | the `music` command: the score, the synthesizer, the WAV  |
| `scripts/selftest.mjs`        | the self-test                                             |
| `assets/template.html`        | the deck template                                         |
| `references/story-catalog.md` | the five-act arc, the slide types and how to write each   |
| `references/video.md`         | the video outputs in detail                               |
| `references/music.md`         | composing the original music                              |

## Self-test

```bash
node scripts/selftest.mjs
```

It needs only Node 24 and git. It builds a deck from made-up data (collect over a scratch git repository, sanitize, render, audit), checks that private names never reach it, and checks that the audit refuses a deck with a hidden name, email, local path, pull request number or commit SHA planted in it. It renders an opener drawn the way an agent draws one, and checks that it passes the audit and that a number typed into its art does not. It also composes the deck's music with `music` and checks the WAV's header, length and level. CI runs it on Linux, macOS and Windows.

## License

[MIT](./LICENSE).
