# Original music

Code Wrapped can compose its own music: an original score, rendered to a WAV by plain arithmetic in `scripts/music/`. Nothing is downloaded, sampled or fetched, there is no network call and no dependency, so the result is safe to post with no licence to check. **Never download music for the person.**

```bash
node "$W" music --html ./wrapped-dist/index.html --out wrapped-music.wav
```

It writes a 48 kHz stereo 16-bit WAV, needs no ffmpeg, and prints the length, loudness, mood, key and seed. The music is one continuous track at one tempo: every slide is a whole number of 4/4 bars, so every slide change lands on a bar line, and the groove, chords and melody carry straight through it.

## A take per Wrapped

Each Wrapped gets its own music. The first `render` of a deck draws a random **seed** and **mood** (its _take_) and records them in the deck. Re-rendering into the same `--out` keeps the take, so fixing a caption never changes the music; `render --new-music` draws a fresh one, and `render --seed <n>` or `--mood <m>` picks one. `music` and `video` use the deck's recorded take, so the deck and its three videos share one track; their own `--seed` and `--mood` override it. A deck rendered with `--no-sound` has no take, so each `music` or `video` run there draws its own.

## What it reads

Music is a pure function of the deck's **slide structure** and the take: for each slide, its kind, how long it is held, and whether it counts a number up. The seed is random, never derived from the Wrapped. It never reads `deck-stats.json`, the redaction manifest, the media manifest, repo names, any text or any attribute, and it needs no `--stats`. Change the words, the numbers or the media and nothing about the sound changes (one exception: the short cut picks its slides by the size of their numbers, so a different ranking can pick different slides). Do not look for a way to feed it names or numbers.

## Options

| Option                               | What it does                                                                                                                                                                                                                 |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--cut full\|short\|deck`            | Which cut to score: all slides (up to 60 s, the default), the short cut's own six slides (up to 20 s), or `deck`: every slide held for its own time with nothing scaled down, which is the score the interactive deck plays. |
| `--mood bright\|warm\|night\|punchy` | The style: key and mode, tempo range, chord progressions, groove and instruments. Default: the deck's.                                                                                                                       |
| `--seed <n>`                         | Another take in the same mood: a different key, tempo, chords, motif and drum and bass patterns. Default: the deck's.                                                                                                        |
| `--score <file>`                     | Use an edited score instead of composing one (leave `--mood` and `--seed` out). It needs one section per slide of the cut.                                                                                                   |
| `--print-score`                      | Print the score as JSON on stdout (and write no WAV unless `--out` is also given).                                                                                                                                           |
| `--out <file.wav>`                   | Where to write the WAV; a folder gets `wrapped-music.wav`.                                                                                                                                                                   |

The same slides, mood and seed always give the same samples.

The full and short cuts first scale the slides' holds to fit 60 s or 20 s (each at least 2 s), then snap each hold to whole bars of the score's tempo. Holds that fill the cap still fill it to within one bar: the bars left over from rounding go to the slides that lost the most. `video` runs this same engine and plans its frames from these bar-snapped holds (`references/video.md`, Music). Use the `music` command to listen to a take, or print and edit a score, before recording. The video's own level is measured on the MP4, not this WAV.

## Fit it to them

The music should sound like the person the deck is about. You choose it, from the persona you read in step 4 of `SKILL.md` (which came from the sanitized `deck-stats.json` only); the engine still hears nothing but the slides and the take. These are suggestions: mix them, follow the strongest signal, or follow what the person says they like.

| Persona, or its strongest signal            | Mood                          | Energy                                                  |
| ------------------------------------------- | ----------------------------- | ------------------------------------------------------- |
| `night-owl`                                 | `night`                       | low and wide: slow, spacious, minor                     |
| `steady`, `deep-focus`                      | `warm`                        | relaxed and even: soft, swung, unhurried                |
| `weekend-builder`                           | `warm`                        | relaxed; `bright` if their year was a burst of launches |
| `sprinter`, `release-machine`               | `punchy`                      | high and driving                                        |
| `launcher`, `early-bird`                    | `bright`                      | lifted and bouncy, major                                |
| `agent-paired`, `polyglot`, `many-projects` | the mood of their next signal | these say what, not how fast                            |
| no signals (a quiet year)                   | `warm`                        | gentle                                                  |

1. Pick the mood, and pass it to `render` with the deck's `--out`: `render --mood night`. Leave `--seed` out: the seed stays random, so this Wrapped's take is still its own and no two people with the same persona get the same track.
2. Tell the person which persona you read, which mood you picked and why ("mostly after dark, so a slow night mood"), and offer another take: `render --new-music --mood <m>` for a new take in the same mood, or another mood.
3. Do not try to feed the persona, a signal or a number to the music: it composes only from the slide structure and the take.

## How to compose

1. The deck already has a take. If the person wants another sound, pick a mood that fits their year: `bright` (synth-pop, major, 108-118 bpm), `warm` (lo-fi: electric piano, swing, vinyl crackle, 82-92 bpm), `night` (synthwave: minor, half-time drums, big room, 80-90 bpm), `punchy` (house: four on the floor, off-beat bass, 118-120 bpm).
2. Try a few takes (`music --seed 1`, `--seed 2`, ... or `--mood`) and keep the one they like. You cannot hear the result: write the WAVs and give the person the paths to listen to. Say which mood and seed each one is. Then `render --seed <n> --mood <m>` into the deck's `--out` so the deck and its videos use it.
3. To change more than that, print the score, edit it, and pass it back:

```bash
node "$W" music --html ./wrapped-dist/index.html --print-score > score.json
node "$W" music --html ./wrapped-dist/index.html --score score.json --out wrapped-music.wav
```

## The score

One JSON file of numbers and short names from fixed lists. Any other key, any text outside the lists, or a file over 64 KB is refused, so a score cannot carry words. A version 1 score from an earlier release is refused: print a fresh one.

- Top level: `version` (2), `seed`, `mood`, `key` (C to B, with sharps and flats as `C#`, `Eb`, ...), `mode` (`major`, `minor`, `dorian`, `mixolydian`, `lydian`), `bpm` (the one tempo of the whole track), `motif` (a two-bar melody, `step`, `at` and `len` in beats, that the lead develops), and `master` (`gainDb`, which is measured again for you, and `ceilingDb`, from -6 to -2 dBFS).
- `sections`, one per slide, in order: `role` (`opener`, `body`, `closer`), `part` (`intro`, `build`, `drop`, `breakdown`, `outro`: which voices play and how hard), `bars` (whole 4/4 bars; `bars * 240000 / bpm` is the slide's hold in ms), `chords` (scale degrees 1 to 7, one per bar), `layers` (any of `kick`, `snare`, `hat`, `perc`, `bass`, `pad`, `keys`, `arp`, `lead`), `density` (1 to 3: how busy the drums and arpeggio are) and `accents` (`sting`, `impact`, `fill`, `hit`, `cadence`, each with a `beat` from the section's start and a `level`).

The accents: a `sting` opens the track, a light `impact` marks each later slide's downbeat, a `fill` on the last beat leads into the next slide, a `hit` lands on a beat as a number counts up, and the `closer` rings out on its `cadence`.

Easy edits: take layers out of a slide (a quiet moment), change a slide's `part`, change `mood`, `key` or `mode`, change a chord degree, lower an accent's `level`. Changing `bars` or `bpm` changes the slides' holds: the video follows the score, and the deck needs a new `render`. Chords are diatonic, so any degree sounds consonant. Nothing starts in the last 500 ms.

## Loudness

The music is rendered through one shared bus (stereo delay and reverb, a bass that ducks under the kick, a 16 kHz low-pass so a video's AAC encode keeps the same loudness, gentle compression), measured (ITU-R BS.1770 loudness, with its own meter in `scripts/music/engine.mjs`), given one gain to reach **-14 LUFS**, and run through a look-ahead limiter so no sample passes **-2 dBFS**. The gain is stored in `master.gainDb`. Editing a score and passing it with `--score` measures it again, so an edited score is always at the same level. To check it yourself: `ffmpeg -i wrapped-music.wav -af ebur128=peak=true -f null -`.

## In the deck

`render` snaps each slide's `data-dur` to whole bars of the take's tempo, composes the `deck` score and inlines it, with the engine, in the deck's one script. A round speaker button beside the pause button turns it on; it is off until tapped and plays the one continuous track from the current slide's point in it. From then on it is one stream that never stops, restarts or crossfades: the deck moving on by itself carries it on, and a tap, key or swipe to another slide adds a short accent (a bell note and a light hat in the take's sound) on the next beat of the running track, at most one a beat. Past the last body bars the stream repeats them on their bar lines (`loopRegion`; the closer's own bars and ring-out are not played in the deck), so the music keeps going after the last slide, and turning sound on there plays that loop. If the music drifts more than 80 ms from the deck's clock (a slow start, a stalled tab), it jumps to the right place at its next bar line that is not yet scheduled, with a 6 ms crossfade. It pauses with the deck and resumes where it was; it is hidden in the video modes. The stream is `scripts/music/stream.mjs`, inlined next to the engine and under the same rules (no imports, clock or randomness). The audit recomputes the score from the slides and the recorded take (`music-parity`), so changing a slide's `data-dur` or the score by hand needs a new `render`; a deck from an earlier release fails with "render the deck again". `render --no-sound` leaves the music out and keeps the slides' own holds. The choice is not remembered and there is no volume control.
