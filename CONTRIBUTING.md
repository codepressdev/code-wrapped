# Contributing to Code Wrapped

Thanks for helping. Issues and pull requests are welcome here.

## How changes land

Code Wrapped is developed upstream, in a private repository, and this repository is a one-way mirror of it. Every upstream change arrives here as a commit of its own, by the GitHub Actions bot, with a `Source-Commit:` trailer. Nothing is merged on this repository directly, so a sync never overwrites your work:

1. Open a pull request here as usual. CI runs the self-test on Linux, macOS and Windows with Node 24.
2. A maintainer reviews it here. Once it is accepted, they port the change upstream with you credited as co-author there.
3. The next sync brings the change here, and the maintainer closes your pull request with a link to the commit that carries it.

Bug reports and feature requests go in issues. Please never paste a real `raw_context.json`, `redaction_manifest.json` or deck built from private work into an issue: use made-up data, as the self-test does.

## Developing

You need Node 24 or newer and git; there is nothing to install.

```bash
node scripts/selftest.mjs            # the checks CI runs
node scripts/code_wrapped.mjs help   # every command and option
```

To look at a deck built from the self-test's made-up data, keep its run:

```bash
node scripts/selftest.mjs --keep ../wrapped-selftest
open ../wrapped-selftest/dist/index.html          # or xdg-open, or start
```

Add `?slide=N` to the address to open slide N (counted from 0).

`docs/demo.gif` was made from that run: the `video` command's 20-second cut, turned into a GIF with ffmpeg.

```bash
node scripts/code_wrapped.mjs video --html ../wrapped-selftest/dist/index.html \
  --stats ../wrapped-selftest/run/editions/all/deck-stats.json \
  --out ../wrapped-selftest/video --cuts short
ffmpeg -i ../wrapped-selftest/video/wrapped-9x16-short.mp4 -map_metadata -1 \
  -vf "fps=10,scale=320:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle" \
  docs/demo.gif
```

## Ground rules

- No dependencies: the skill must keep running with only Node and git.
- Every number a deck shows comes from `deck-stats.json`, and the audit must keep refusing anything it cannot account for. A change that makes the audit pass by looking at less is not one we can take.
- Use only made-up names, emails and repositories in tests and examples (`example.com`, `acme/…`).
