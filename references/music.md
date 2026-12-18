# Original music

Code Wrapped can compose its own music: an original score, rendered to a WAV by plain arithmetic in `scripts/music/`. Nothing is downloaded, sampled or fetched, there is no network call and no dependency, so the result is safe to post with no licence to check. **Never download music for the person.**

```bash
node "$W" music --html ./wrapped-dist/index.html --out wrapped-music.wav
```

It writes a 48 kHz stereo 16-bit WAV, needs no ffmpeg, and prints the length, loudness, mood, key and seed. The music is one continuous track at one tempo: every slide is a whole number of 4/4 bars, so every slide change lands on a bar line, and the groove, chords and melody carry straight through it.

Its sound is a **style**: the instruments, grooves, chords, tempo and room, as plain data. Four styles come built in as the moods `bright`, `warm`, `night` and `punchy`. They are starting points, not a menu: when the person wants something else (lo-fi jazz, chiptune, orchestral, anything), write them a style of their own ("Your own style" below).

## A take per Wrapped

Each Wrapped gets its own music. The first `render` of a deck draws a random **seed** and **mood** (its _take_) and records them in the deck. Re-rendering into the same `--out` keeps the take, so fixing a caption never changes the music; `render --new-music` draws a fresh one, and `render --seed <n>` or `--mood <m>` picks one. `render --style <file>` records a style of the person's own instead of a mood; re-rendering keeps it too, and `--new-music` alone goes back to a random built-in mood (`--new-music --style <file>` keeps the style with a fresh seed). `music` and `video` use the deck's recorded take, its own style included, so the deck and its three videos share one track; their own `--seed`, `--mood` and `--style` override it. A deck rendered with `--no-sound` has no take, so each `music` or `video` run there draws its own.

## What it reads

Music is a pure function of the deck's **slide structure** and the take: for each slide, its kind, how long it is held, and whether it counts a number up. The seed is random, never derived from the Wrapped. It never reads `deck-stats.json`, the redaction manifest, the media manifest, repo names, any text or any attribute, and it needs no `--stats`. Change the words, the numbers or the media and nothing about the sound changes (one exception: the short cut picks its slides by the size of their numbers, so a different ranking can pick different slides). Do not look for a way to feed it names or numbers.

## Options

| Option                               | What it does                                                                                                                                                                                                                  |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--cut full\|short\|deck`            | Which cut to score: all slides (up to 140 s, the default), the short cut's own six slides (up to 30 s), or `deck`: every slide held for its own time with nothing scaled down, which is the score the interactive deck plays. |
| `--mood bright\|warm\|night\|punchy` | A built-in style: key and mode, tempo range, chord progressions, groove and instruments. Default: the deck's.                                                                                                                 |
| `--style <file>`                     | A style of the person's own instead of a mood (not with `--mood`). Default: the deck's, when it recorded one.                                                                                                                 |
| `--print-style <mood>`               | Print a built-in mood as a style file to start one's own from (needs no `--html`).                                                                                                                                            |
| `--seed <n>`                         | Another take in the same mood: a different key, tempo, chords, motif and drum and bass patterns. Default: the deck's.                                                                                                         |
| `--score <file>`                     | Use an edited score instead of composing one (leave `--mood`, `--style` and `--seed` out). It needs one section per slide of the cut.                                                                                         |
| `--print-score`                      | Print the score as JSON on stdout (and write no WAV unless `--out` is also given).                                                                                                                                            |
| `--out <file.wav>`                   | Where to write the WAV; a folder gets `wrapped-music.wav`.                                                                                                                                                                    |

The same slides, mood (or style) and seed always give the same samples.

The full and short cuts first scale the slides' holds to fit 140 s or 30 s (each at least 2 s; a deck of default holds fits the full cut whole), then snap each hold to whole bars of the score's tempo. Holds that fill the cap still fill it to within one bar: the bars left over from rounding go to the slides that lost the most. `video` runs this same engine and plans its frames from these bar-snapped holds (`references/video.md`, Music). Use the `music` command to listen to a take, or print and edit a score, before recording. The video's own level is measured on the MP4, not this WAV.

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

The table maps to the four built-in moods because they are ready to use. A persona, or the person, can just as well point at a sound none of them has: a night owl who codes to jazz, a builder who grew up on game music. Then write them a style ("Your own style") and record it with `render --style`.

## How to compose

1. The deck already has a take. If the person wants another sound, suggest a mood that fits their year, as a starting point: `bright` (synth-pop, major, 108-118 bpm), `warm` (lo-fi: electric piano, swing, vinyl crackle, 82-92 bpm), `night` (synthwave: minor, half-time drums, big room, 80-90 bpm), `punchy` (house: four on the floor, off-beat bass, 118-120 bpm). If none of them is what they want, ask what they would like to hear and write a style for it: never say the music can only sound four ways.
2. Try a few takes (`music --seed 1`, `--seed 2`, ... or `--mood`) and keep the one they like. You cannot hear the result: write the WAVs and give the person the paths to listen to. Say which mood and seed each one is. Then `render --seed <n> --mood <m>` into the deck's `--out` so the deck and its videos use it.
3. To change more than that, print the score, edit it, and pass it back:

```bash
node "$W" music --html ./wrapped-dist/index.html --print-score > score.json
node "$W" music --html ./wrapped-dist/index.html --score score.json --out wrapped-music.wav
```

## Your own style

A style is one JSON file of numbers, `true`/`false` and names from fixed lists. It has no name or label field and takes no text, so it cannot carry words. The seed still picks the key, mode, tempo, progressions and groove variations within it, so every Wrapped in a style still gets its own take.

Start from the built-in mood nearest to what the person asked for, change it, and listen back:

```bash
node "$W" music --print-style warm > my-style.json     # every field, written out
# edit my-style.json
node "$W" music --html ./wrapped-dist/index.html --style my-style.json --seed 1 --out try-1.wav
node "$W" music --html ./wrapped-dist/index.html --style my-style.json --seed 2 --out try-2.wav
```

You cannot hear the result: give the person the WAV paths, ask what to change ("brighter drums", "slower", "less busy"), adjust the fields and render again. When they like it, record it in the deck, so the deck and its videos play it:

```bash
node "$W" render --stats <deck-stats.json> --out ./wrapped-dist --style my-style.json
```

A style that breaks a rule is refused with every problem named by field (`style.pad.cut: must be a number from 20 to 12000`), and nothing is written. `references/styles/` has two worked examples to read or start from, `chiptune.json` and `lofi-jazz.json`. They are examples, not defaults: a new Wrapped still draws among the four moods.

What each field does:

- **`tonics`:** The keys a take may be in (`C` to `B`, with `C#`, `Eb`, `F#`, `Ab`, `Bb`).
- **`modes`, or `scale`:** The scale: `modes` lists any of `major`, `minor`, `dorian`, `mixolydian`, `lydian`; or give `scale` instead, 5 to 8 rising semitones from 0 (`[0, 3, 5, 7, 10]` is minor pentatonic).
- **`tempo`:** `[slowest, fastest]` bpm, 60 to 180.
- **`swing`, `human`:** Swing pushes every other sixteenth late (0 straight to 0.5 heavy); `human` loosens timing by up to that many seconds (at most 0.02).
- **`progs`, `alts`:** Chord progressions as scale degrees 1 to 7, 2 to 8 chords each, up to 8 of each. `progs` play through the track; `alts` play in the breakdown.
- **`parts`, `maxDensity`:** For each part (`intro`, `build`, `drop`, `breakdown`, `outro`), which layers play: `kick`, `snare`, `hat`, `perc`, `bass`, `pad`, `keys`, `arp`, `lead`. `maxDensity` (1 to 3) caps how busy a drop gets.
- **`openParts`, `crackle`:** The parts where the open hat plays; `crackle` adds vinyl dust.
- **`pad`, `arp`, `bass`, `lead`, `keys`:** The pitched instruments. Each is a `synth`: `osc`, 1 to 4 oscillators as `[wave, semitones, cents, level]` (wave 0 sine, 1 saw, 2 square, 3 triangle); envelope `a` `d` `s` `r` (attack, decay and release in seconds, sustain 0 to 1); a low-pass filter `cut` (Hz), `res` (0 to 1) and envelope (`fa` octaves, `fd` seconds); `amp`; `rv` reverb send, `dl` delay send; `duck` (how much it dips under the kick). `keys` may instead be `fm`, an electric piano or bell.
- **`padSteps`, `keysSteps`, `arpSteps`; `padLo` and the other `Lo`:** Which scale steps above the chord root each voicing stacks (`[0, 2, 4]` a triad, `[0, 2, 4, 6, 8]` a ninth chord), the arpeggio's order, and the lowest MIDI note each instrument sits from.
- **`bassPat`, `keysPat`:** One bar of hits: `[beat, length, step, velocity]` for the bass (step 99 walks to the next chord) and `[beat, length, velocity]` for keys. Beats run 0 to 4 on eighths of a beat (a 32-step bar).
- **`kick`, `snare`, `hat`, `open`, `perc`, `crash`, `bell`:** The drums: `kick` is a falling sine (`f0` to `f1` Hz, `dec`ay, `click`, `drive`); the others are shaped `noise` (`mode` 0 low, 1 band, 2 high-pass, `cut`, `q`, `d`ecay, an optional pitched `tone`, clap `bursts`). `bell` (an `fm` voice) and `crash` play the accents.
- **`kickPat`, `snarePat`, `openPat`, `percPat`, `hatPats`:** Drum grids: `[beat, velocity]` hits per bar (`kickPat` holds one or two bars that alternate). `hatPats` holds 1 to 3 one-beat patterns, the busier ones for denser parts.
- **`room`, `damp`, `wet`, `delayBeats`, `fb`:** The room: reverb size and damping, how much reverb, the delay time in beats and its feedback.
- **`duck`, `duckS`, `tone`, `comp`:** How deep and how long the mix dips under the kick, a low-pass on the whole mix (Hz, 0 off) for a darker sound, and the bus compressor's threshold.

An instrument's field left out takes its default; `--print-style` shows them all. The loudness, peak ceiling, continuity and the bar grid hold for every style. Above 120 bpm a bar is under 2 s, so each slide of a video gets enough whole bars to stay on screen 2 s. When a 65th note starts, the oldest one fades out within 20 ms, so even the busiest style renders quickly. The limiter holds samples to -2 dBFS, but a bright noise drum with an instant attack (`mode` 2, high-pass, with `a` near 0) can peak higher between samples: if `ffmpeg -af ebur128=peak=true` shows a true peak over -1 dBTP, band-pass that drum (`mode` 1) or soften its attack.

### Worked example: from `bright` to chiptune

`references/styles/chiptune.json` started as `music --print-style bright`. What changed, and why:

1. **Faster and straighter:** `tempo` `[140, 156]`, `swing` 0, `human` 0. Game music is quick and machine-tight.
2. **Square and triangle waves only:** `arp`, `keys` and `lead` use wave 2 (square), `bass` a single triangle (wave 3); every filter opened (`cut` 3000 to 6000, `res` 0, `fa` 0), because old sound chips had no filter.
3. **A dry, small room:** `room` 0.6, `wet` 0.35, `rv` sends near 0, `openParts` empty and no crash wash.
4. **Short noise drums:** a high, short `kick` (`f0` 240, `dec` 0.08), a band-passed noise `snare` (`mode` 1 at 2200 Hz) with a little `tone`, a tick `hat` (`d` 0.015), and a pitched `perc` blip.
5. **A lead with delayed vibrato** (`vib` 0.006 after `vibDelay` 0.18 s), and a fast eight-step `arpSteps` run.

`lofi-jazz.json` did the same from `warm`: slower and more swung (`tempo` `[72, 84]`, `swing` 0.42), ii-V-I `progs`, ninth chords on the electric piano (`keysSteps` `[0, 2, 4, 6, 8]`), a walking bass (`bassPat` on every beat, stepping to the next chord), a brushed snare and a ride, a soft horn-like `lead`, and a dark `tone` of 6000 Hz.

## The score

One JSON file of numbers and short names from fixed lists. Any other key, any text outside the lists, or a file over 64 KB is refused, so a score cannot carry words. A version 1 score from an earlier release is refused: print a fresh one.

- Top level: `version` (2), `seed`, `mood` or `style` (a built-in mood, or a style of the person's own written out in full), `key` (C to B, with sharps and flats as `C#`, `Eb`, ...), `mode` (`major`, `minor`, `dorian`, `mixolydian`, `lydian`, or `scale` when the style has its own), `bpm` (the one tempo of the whole track), `motif` (a two-bar melody, `step`, `at` and `len` in beats, that the lead develops), and `master` (`gainDb`, which is measured again for you, and `ceilingDb`, from -6 to -2 dBFS).
- `sections`, one per slide, in order: `role` (`opener`, `body`, `closer`), `part` (`intro`, `build`, `drop`, `breakdown`, `outro`: which voices play and how hard), `bars` (whole 4/4 bars; `bars * 240000 / bpm` is the slide's hold in ms), `chords` (scale degrees 1 to 7, one per bar), `layers` (any of `kick`, `snare`, `hat`, `perc`, `bass`, `pad`, `keys`, `arp`, `lead`), `density` (1 to 3: how busy the drums and arpeggio are) and `accents` (`sting`, `impact`, `fill`, `hit`, `cadence`, each with a `beat` from the section's start and a `level`).

The accents: a `sting` opens the track, a light `impact` marks each later slide's downbeat, a `fill` on the last beat leads into the next slide, a `hit` lands on a beat as a number counts up, and the `closer` rings out on its `cadence` (softer in a cut of 30 s or less, a trailer, when the slide before it holds under two bars, so the change stays within 6 dB).

Easy edits: take layers out of a slide (a quiet moment), change a slide's `part`, change `mood`, `key` or `mode`, change a chord degree, lower an accent's `level`. Changing `bars` or `bpm` changes the slides' holds: the video follows the score, and the deck needs a new `render`. Chords are diatonic, so any degree sounds consonant. Nothing starts in the last 500 ms.

## Loudness

The music is rendered through one shared bus (stereo delay and reverb, a bass that ducks under the kick, a 16 kHz low-pass so a video's AAC encode keeps the same loudness, gentle compression), measured (ITU-R BS.1770 loudness, with its own meter in `scripts/music/engine.mjs`), given one gain to reach **-14 LUFS**, and run through a look-ahead limiter so no sample passes **-2 dBFS**. The gain is stored in `master.gainDb`. Editing a score and passing it with `--score` measures it again, so an edited score is always at the same level. To check it yourself: `ffmpeg -i wrapped-music.wav -af ebur128=peak=true -f null -`.

## In the deck

`render` snaps each slide's `data-dur` to whole bars of the take's tempo, composes the `deck` score and inlines it, with the engine, in the deck's one script. A round speaker button beside the pause button turns it on; it is off until tapped and plays the one continuous track from the current slide's point in it. From then on it is one stream that never stops, restarts or crossfades: the deck moving on by itself carries it on, and a tap, key or swipe to another slide adds a short accent (a bell note and a light hat in the take's sound) on the next beat of the running track, at most one a beat. Past the last body bars the stream repeats them on their bar lines (`loopRegion`; the closer's own bars and ring-out are not played in the deck), so the music keeps going after the last slide, and turning sound on there plays that loop. If the music drifts more than 80 ms from the deck's clock (a slow start, a stalled tab), it jumps to the right place at its next bar line that is not yet scheduled, with a 6 ms crossfade. It pauses with the deck and resumes where it was; it is hidden in the video modes. The stream is `scripts/music/stream.mjs`, inlined next to the engine and under the same rules (no imports, clock or randomness). The audit checks a recorded style and recomputes the score from the slides and the recorded take (`music-parity`), so changing a slide's `data-dur` or the score by hand needs a new `render`; a deck from an earlier release fails with "render the deck again". `render --no-sound` leaves the music out and keeps the slides' own holds. The choice is not remembered and there is no volume control.
