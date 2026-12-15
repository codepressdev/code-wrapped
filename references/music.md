# Original music

Code Wrapped can compose its own music: an original score, rendered to a WAV by plain arithmetic in `scripts/music/`. Nothing is downloaded, sampled or fetched, there is no network call and no dependency, so the result is safe to post with no licence to check. **Never download music for the person.**

```bash
node "$W" music --html ./wrapped-dist/index.html --out wrapped-music.wav
```

It writes a 48 kHz stereo 16-bit WAV, needs no ffmpeg, and prints the length, loudness, mood, key and seed. The score follows the deck's own timing: a slide never lasts less than two beats, and every slide change lands on a downbeat.

## What it reads

Music is a pure function of the deck's **slide structure**: for each slide, its kind, how long it is held, and whether it counts a number up. It never reads `deck-stats.json`, the redaction manifest, the media manifest, repo names, any text or any attribute, and it needs no `--stats`. Change the words, the numbers or the media and nothing about the sound changes (one exception: the short cut picks its slides by the size of their numbers, so a different ranking can pick different slides). Do not look for a way to feed it names or numbers.

## Options

| Option                               | What it does                                                                                                                                                                                                                 |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--cut full\|short\|deck`            | Which cut to score: all slides (up to 60 s, the default), the short cut's own six slides (up to 20 s), or `deck`: every slide held for its own time with nothing scaled down, which is the score the interactive deck plays. |
| `--mood bright\|warm\|night\|punchy` | The style: key and mode, tempo range, chord progressions and instruments. Default: picked from the deck.                                                                                                                     |
| `--seed <n>`                         | Another take in the same mood: a different key, chords, motif and patterns. Default: from the deck.                                                                                                                          |
| `--score <file>`                     | Use an edited score instead of composing one (leave `--mood` and `--seed` out).                                                                                                                                              |
| `--print-score`                      | Print the score as JSON on stdout (and write no WAV unless `--out` is also given).                                                                                                                                           |
| `--out <file.wav>`                   | Where to write the WAV; a folder gets `wrapped-music.wav`.                                                                                                                                                                   |

The same deck, mood and seed always give the same samples.

`video` runs this same engine for you: each cut it records gets its own score, composed from that cut's frame plan (`references/video.md`, Music), and `video --mood`, `--seed` and `--score` mean what they mean here. Use the `music` command to listen to a take, or print and edit a score, before recording. The video's own level is measured on the MP4, not this WAV.

## How to compose

1. Pick a mood that fits the person's year and how they want to sound: `bright` (major, bouncy), `warm` (relaxed, soft), `night` (minor, slow, spacious), `punchy` (driving, minor). When they have no preference, leave it out.
2. Render, then try a few seeds (`--seed 1`, `--seed 2`, ...) and keep the one they like. You cannot hear the result: write the WAVs and give the person the paths to listen to. Say which mood and seed each one is.
3. To change more than that, print the score, edit it, and pass it back:

```bash
node "$W" music --html ./wrapped-dist/index.html --print-score > score.json
node "$W" music --html ./wrapped-dist/index.html --score score.json --out wrapped-music.wav
```

## The score

One JSON file of numbers and short names from fixed lists. Any other key, any text outside the lists, or a file over 64 KB is refused, so a score cannot carry words.

- Top level: `version` (1), `seed`, `mood`, `key` (C to B, with sharps and flats as `C#`, `Eb`, ...), `mode` (`major`, `minor`, `dorian`, `mixolydian`, `lydian`), `bpm` (the base tempo), `motif` (a short melody: `step`, `at` and `len` in beats), and `master` (`gainDb`, which is measured again for you, and `ceilingDb`, from -6 to -2 dBFS).
- `sections`, one per slide, in order: `role` (`opener`, `body`, `closer`), `beats` (even, at least 2), `bpm` (this slide's tempo; `beats * 60000 / bpm` is the slide's hold in ms, so keep it unless the slides changed), `chords` (scale degrees 1 to 7, one for each bar of four beats), `layers` (any of `kick`, `hat`, `bass`, `pad`, `arp`, `lead`, `tick`), `density` (1 to 3: how busy the arpeggio is) and `accents` (`sting`, `tick`, `riser`, `hit`, `cadence`, each with `atMs`, `lenMs` and `level`).

Easy edits: take layers out of a slide (a quiet moment), change `mood` or `key` or `mode`, change a chord degree, lower an accent's `level`. Chords are diatonic, so any degree sounds consonant. The `closer` slide keeps the tonic chord and its `cadence`; the slide before it ends on chord 5 to lead into it. Nothing starts in the last 500 ms.

## Loudness

The music is rendered, measured (ITU-R BS.1770 loudness, with its own meter in `scripts/music/engine.mjs`), given one gain to reach **-14 LUFS**, and run through a look-ahead limiter so no sample passes **-2 dBFS**. The gain is stored in `master.gainDb`. Editing a score and passing it with `--score` measures it again, so an edited score is always at the same level. To check it yourself: `ffmpeg -i wrapped-music.wav -af ebur128=peak=true -f null -`.

## In the deck

`render` composes the `deck` score for the deck's slides and inlines it, with the engine, in the deck's one script. A round speaker button beside the pause button turns it on; it is off until tapped, restarts at each slide's downbeat when the viewer moves, pauses with the deck and is hidden in the video modes. The audit recomputes the score from the slides (`music-parity`), so changing a slide's `data-dur` by hand needs a new `render`. `render --no-sound` leaves the button out. The choice is not remembered and there is no volume control.
