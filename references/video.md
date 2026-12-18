# Code Wrapped video export

`video` turns an audited deck into files to post on social apps. Recording is the default last step of every run: once `audit` passes, the agent records the default cuts without being asked and hands over `wrapped-9x16.mp4` first. Everything stays on this machine: the agent never uploads, posts or shares them unless the person asks it to.

```bash
node "$W" video --html ./wrapped-dist/index.html \
  --stats ./wrapped-run/editions/all/deck-stats.json \
  --out ./wrapped-social
```

Options: `--manifest` and `--media-manifest` (default: the files next to `--stats`), `--cuts full,short,feed` (default: all three), `--chrome <path>`, `--fps 30`, and for the sound `--mood`, `--seed`, `--score <file>`, `--no-music` and `--audio <file>` (see Music).

## What it writes

| File                     | Size      | Post it to                                    | Length                                                                     |
| ------------------------ | --------- | --------------------------------------------- | -------------------------------------------------------------------------- |
| `wrapped-9x16.mp4`       | 1080×1920 | Reels, TikTok, YouTube Shorts                 | every slide at its hold time, 140 s (2 min 20 s) at most                   |
| `wrapped-9x16-short.mp4` | 1080×1920 | Stories and quick posts                       | 30 s at most: a five-act trailer of up to six slides (below)               |
| `wrapped-4x5.mp4`        | 1080×1350 | X, LinkedIn and Instagram feed posts          | the full cut, the 9:16 stage centred on each slide's own background colour |
| `cover.png`              | 1080×1920 | the cover or thumbnail frame, where asked for | the opener once its tag has swung in                                       |
| `caption.txt`            | text      | the post's caption, alt text and hashtags     | the archetype-led caption, the credit address and hashtags, in 280 chars   |

The 30-second cut is the slides the deck marked with `"trailer": true`, when it marked any: the opener first, then the marked slides and the `persona` reveal in deck order, then the last `receipt` (each end and the reveal only when the deck has it). That is at most six slides, the opener, persona and receipt included; a deck that marks more is refused before anything is recorded when the run includes the short cut, with the slides named, and nothing is written. The full and feed cuts are every slide either way and record whatever is marked.

With no slide marked, the 30-second cut is a trailer of the deck's five acts, in deck order and never more than six slides:

1. the opener;
2. the Act I hook: `benchmark` when the deck has it, else `ytd`, else `contributions`, else a `custom` slide you placed before the first build, else `shipped`;
3. the top `build`;
4. the sharpest behavioural clue: `eras`, else `hour`, `streak`, `week` or `agents`, else a `custom` slide after the builds;
5. the `persona` reveal (or an older deck's `custom` slide captioned `$ whoami`), always when the deck has one;
6. the last `receipt`.

A deck without a persona, a hook or a build fills each free place with its biggest remaining number, so an older deck still gets up to six slides. Each slide holds at least 2 s. To change what the trailer shows, change the deck: mark the slides it should show (`references/story-catalog.md`), or move them. It reads only the slides' kinds, order and marks.

The names never change. They never include a repo, edition or person's name, so the file name itself cannot leak anything.

The full cut may run up to 140 s (2 min 20 s), so a deck of default holds usually keeps every slide's own hold: a 14-slide deck runs about 120 to 140 s. At some tempos its bars add up a little past 140 s, and the cut then takes a bar off a few slides, each still 8 s or more. 140 s is the longest video X takes from a standard account; Instagram Reels and YouTube Shorts take up to 3 minutes, and TikTok and LinkedIn take longer still, so the full cut posts whole to each of them. A Story splits anything over 60 s into clips, so post the 30-second cut there. When a full deck runs over 140 s, or a trailer over 30 s, every slide's hold is scaled down by the same factor, and no slide gets less than 2 s. With the original score, each scaled hold is then snapped to whole bars of the music's tempo, never past the cut's cap and never under 2 s, so every slide change lands on a bar line (see Music). Entrance animations still play at their natural speed; the rest of each slide moves faster so its progress bar fills.

## Encoding

H.264 High profile, `yuv420p`, constant 30 fps, BT.709 colour, a keyframe every 2 s, `+faststart` (the index sits before the media, so a post starts playing at once), and an AAC stereo track at 48 kHz. Video is capped at 4 Mbit/s, which keeps a 140 s cut at about 70 MB (75 MB with the audio track), well below X's 512 MB and every other upload limit of the networks above.

No metadata: `-map_metadata -1`, `-fflags +bitexact` (no encoder name), and x264's settings note is removed from the stream. `cover.png` keeps only the chunks it needs to draw, so it has no text, time or EXIF data.

## Safe zones

Social apps draw their own buttons, captions and profile over a vertical video: roughly the top 12% and the bottom 20% of the frame. The 9:16 cuts record the deck in `video-safe` mode, which keeps every line of text between those bands. That leaves the contribution graph's panel wide and short, so in this mode the graph draws its two half-years side by side, one row of weeks across the panel as GitHub draws the year. The 4:5 feed cut shows the same frames, centred.

The short cut and the cover hide the 16 progress bars, because they show only a few slides. The pause, sound, Share and Download video buttons and tap hints never appear in any video. The last slide's "Make yours" credit sits inside the safe area, above the bottom band.

## Music

Every cut carries an **original score**, composed for it by the `music` engine (`music.md`): plain arithmetic, nothing downloaded or sampled, no licence to check. It is composed in the deck's own take (the seed and mood `render` recorded), so the deck and its videos share one track identity.

- **One track per composition.** The full 9:16 file and the 4:5 file come from one recording and share one track, so their audio is identical. The short file gets its own score, composed for its six slides.
- **On the bar grid.** The music comes first: the cut's scaled holds are snapped to whole 4/4 bars at the score's one tempo, and the frame plan is built from those holds, so each slide's first frame is within a frame of a bar line. A cut that fills its cap still fills it to within one bar. The opener starts with a sting, fills lead into each change, and the last slide resolves to a settled chord that rings out and ends in silence. The 1 s fade-out at the end stays.
- **Social loudness.** About -14 LUFS integrated with true peak at most -1 dBTP, measured on the finished MP4s, not on the WAV. Check with `ffmpeg -i wrapped-9x16.mp4 -af ebur128=peak=true -f null -`.
- **What it reads.** Only the slide kinds and hold times of the HTML `video` already audited, whether a slide counts a number up, and the take recorded in its music block. Never `deck-stats.json`, a manifest, text or media, so changing those changes no sound. A deck rendered with `--no-sound` gets music too, in a take drawn for that run. A deck rendered by an earlier release fails the audit ("render the deck again") and nothing is written.
- **Options.** `--mood bright|warm|night|punchy` and `--seed <n>` choose another take (both apply to every composed cut). `--score <file>` uses an edited score (print one with `music --cut <cut> --print-score`): its bars and tempo set the holds, it needs one section per slide of the cut and may not run past the cut's cap, so record `--cuts short` and `--cuts full,feed` in two runs when using it. `--no-music` writes the silent track and `--audio <file>` (MP3, M4A, WAV or anything ffmpeg reads) uses the person's own track; both compose nothing and keep the scaled holds as they are. `--audio` with `--no-music`, and `--mood`, `--seed` or `--score` with either, are errors that write nothing.
- **Where the WAVs live.** In the run's private temp folder, removed with it on success, failure and Ctrl-C. `--out` never gets a WAV; to keep one, use the `music` command.

You cannot hear the result. Say which mood and seed each cut got (the command prints them), give the person the files to listen to, and offer another `--seed` or `--mood`; a rerun is the only way to change it.

A track the person passes with `--audio` is theirs: it starts at the beginning, is cut to the video's length (or padded with silence) with a 1 s fade-out, and use only music they have the right to post. Most social apps mute or remove a video with music they cannot match to a licence. Often the better choice is to post the silent file (`--no-music`) and pick a song in the app's own music library, which the app licenses for that post. Never download music for the person.

## Privacy

`video` repeats the audit before it records anything:

1. It audits the exact bytes of `index.html` it will record, with the same `deck-stats.json`, `redaction_manifest.json` and `media-manifest.json` as `audit`. On any finding it exits 2, names each one, and writes no file. A deck edited after its audit is caught here.
2. `caption.txt` is built only from words on the slides (the opener's tag, each slide's lead, big number and sentence, the persona's title and the receipt's Builder Archetype banner). It never reads attributes, embedded data or the stats file. The caption leads like the trailer: the opener, the Builder Archetype reveal (the persona slide's lead and title, else the receipt's banner), the Act I hook (a `benchmark`, `ytd` or `contributions` slide marked for the trailer, else `benchmark`, else `ytd`, else `contributions`), the persona's line, then what shipped and the top build, keeping only whole sentences that fit: one that does not is left out, and the next is tried. The alt text opens "A 10-slide story video", or "An" before a count said with a vowel sound ("An 11-slide story video"). When the deck carries the credit (`render` adds it unless `--no-credit`), the caption ends with `Make yours: github.com/codepressdev/code-wrapped` before the hashtags; to stay within 280 characters, hashtags are dropped from the end until the first sentence fits, and before any words are clipped. The caption, and the same words with every tag removed between them, go through the same leak scan; a finding exits 2 and writes nothing.
3. The browser loads a private copy of the audited bytes, offline, with every network request blocked. Frosted media stays frosted, because the video is a recording of that page and nothing else.
4. Files land in `--out` only after every one of them is finished. A failure leaves `--out` as it was.

## What it needs

- **A Chrome, Chromium or Edge.** `video` drives it headless over the Chrome DevTools Protocol, with no npm packages. It looks at `--chrome`, then `CHROME_PATH`, then the usual install folders on macOS, Linux and Windows, then PATH.
- **ffmpeg** on PATH.

Without either, `video` exits 3 with the install command for this machine's OS and writes nothing. The deck's `index.html` works as before.

Recording takes a while: every frame is drawn on its own, a few tabs at a time. Expect a few minutes for all three cuts. Each frame is taken at a fixed moment of the deck, never at whatever moment the machine reaches, so a slow machine gives the same video, only later. Two recordings of one deck look the same; they are not byte-identical files, because the browser's antialiasing varies by a grey level or so at edges.

## Before posting

Watch every file before handing it over. Check the first and last second of each cut, the 9:16 frames for text under where the apps put their buttons, and the caption's wording. Then tell the person which file goes where (the table above), and that `cover.png` is for networks that ask for a cover image.
