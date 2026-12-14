# Code Wrapped video export

`video` turns an audited deck into files to post on social apps. Everything stays on this machine: the agent never uploads, posts or shares them unless the person asks it to.

```bash
node "$W" video --html ./wrapped-dist/index.html \
  --stats ./wrapped-run/editions/all/deck-stats.json \
  --out ./wrapped-social
```

Options: `--manifest` and `--media-manifest` (default: the files next to `--stats`), `--cuts full,short,feed` (default: all three), `--audio <file>`, `--chrome <path>`, `--fps 30`.

## What it writes

| File                     | Size      | Post it to                                    | Length                                                                     |
| ------------------------ | --------- | --------------------------------------------- | -------------------------------------------------------------------------- |
| `wrapped-9x16.mp4`       | 1080×1920 | Reels, TikTok, YouTube Shorts, Stories        | every slide at its hold time, 90 s at most                                 |
| `wrapped-9x16-short.mp4` | 1080×1920 | Stories and quick posts                       | 20 s at most: opener, top build, the three biggest numbers, receipt        |
| `wrapped-4x5.mp4`        | 1080×1350 | X, LinkedIn and Instagram feed posts          | the full cut, the 9:16 stage centred on each slide's own background colour |
| `cover.png`              | 1080×1920 | the cover or thumbnail frame, where asked for | the opener once its tag has swung in                                       |
| `caption.txt`            | text      | the post's caption, alt text and hashtags     | the caption fits X's 280 characters with the hashtags                      |

The names never change. They never include a repo, edition or person's name, so the file name itself cannot leak anything.

When a full deck runs over 90 s, every slide's hold is scaled down by the same factor, and no slide gets less than 2 s. Entrance animations still play at their natural speed; the rest of each slide moves faster so its progress bar fills.

## Encoding

H.264 High profile, `yuv420p`, constant 30 fps, BT.709 colour, a keyframe every 2 s, `+faststart` (the index sits before the media, so a post starts playing at once), and an AAC stereo track at 48 kHz. Video is capped at 4 Mbit/s, which keeps a 90 s cut under 50 MB, below every upload limit of the networks above.

No metadata: `-map_metadata -1`, `-fflags +bitexact` (no encoder name), and x264's settings note is removed from the stream. `cover.png` keeps only the chunks it needs to draw, so it has no text, time or EXIF data.

## Safe zones

Social apps draw their own buttons, captions and profile over a vertical video: roughly the top 12% and the bottom 20% of the frame. The 9:16 cuts record the deck in `video-safe` mode, which keeps every line of text between those bands. The 4:5 feed cut shows the same frames, centred.

The short cut and the cover hide the 16 progress bars, because they show only a few slides. The pause button and tap hints never appear in any video.

## Music

The videos carry a silent track unless the person passes `--audio <file>` (MP3, M4A, WAV or anything ffmpeg reads). The track starts at the beginning, is cut to the video's length with a 1 s fade-out, or padded with silence if it is shorter. A separate `--audio` run is cheap to redo with another song.

Use only music the person has the right to post. Most social apps will mute or remove a video with music they cannot match to a licence. Often the better choice is to post the silent file and pick a song in the app's own music library, which the app licenses for that post. Never download music for the person. To give them a track that needs no licence, compose original music with the `music` command (see `music.md`) and pass the WAV as `--audio` (compose with `--cut full` for the full and feed cuts, and with `--cut short` for a separate `--cuts short` run).

## Privacy

`video` repeats the audit before it records anything:

1. It audits the exact bytes of `index.html` it will record, with the same `deck-stats.json`, `redaction_manifest.json` and `media-manifest.json` as `audit`. On any finding it exits 2, names each one, and writes no file. A deck edited after its audit is caught here.
2. `caption.txt` is built only from words on the slides (the opener's tag, each slide's lead, big number and sentence). It never reads attributes, embedded data or the stats file. The caption, and the same words with every tag removed between them, go through the same leak scan; a finding exits 2 and writes nothing.
3. The browser loads a private copy of the audited bytes, offline, with every network request blocked. Frosted media stays frosted, because the video is a recording of that page and nothing else.
4. Files land in `--out` only after every one of them is finished. A failure leaves `--out` as it was.

## What it needs

- **A Chrome, Chromium or Edge.** `video` drives it headless over the Chrome DevTools Protocol, with no npm packages. It looks at `--chrome`, then `CHROME_PATH`, then the usual install folders on macOS, Linux and Windows, then PATH.
- **ffmpeg** on PATH.

Without either, `video` exits 3 with the install command for this machine's OS and writes nothing. The deck's `index.html` works as before.

Recording takes a while: every frame is drawn on its own, a few tabs at a time. Expect a few minutes for all three cuts. Each frame is taken at a fixed moment of the deck, never at whatever moment the machine reaches, so a slow machine gives the same video, only later. Two recordings of one deck look the same; they are not byte-identical files, because the browser's antialiasing varies by a grey level or so at edges.

## Before posting

Watch every file before handing it over. Check the first and last second of each cut, the 9:16 frames for text under where the apps put their buttons, and the caption's wording. Then tell the person which file goes where (the table above), and that `cover.png` is for networks that ask for a cover image.
