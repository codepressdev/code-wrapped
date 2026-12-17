# Code Wrapped stats export, version 1

`collect --stats-export <file>` builds the whole Wrapped from one JSON file that a GitHub stats store already holds, instead of asking GitHub again. It makes no GitHub call while collecting. Only `media` reaches GitHub, to fetch a featured build's screenshots and clips. Screenshots or clips from this machine come in with `media --add <build>=<file>` instead, and reach no one.

A tool that keeps your GitHub stats writes the file: `export_github_stats_for_wrapped {year, path}`, where it is available. Anything else may write one too, as long as it follows this format.

## Format

```
{ kind:"code-wrapped-stats-export", version:1, generated_at,
  viewer:{login},
  coverage:{from, through, prs, prs_with_detail},
  repos:[{nameWithOwner, isPrivate (bool|null), owner:{login}, primaryLanguage:{name}|null}],
  pulls:{ "<owner/name>":[{number, title, mergedAt, headRefName, author:{login}, mergedBy:{login}|null,
      labels:[{name}], milestone:{title}|null, files:[{path,additions,deletions}], files_complete,
      commits:[{oid, authoredDate, messageHeadline, messageBody, authors:[{login}]}] }] },
  releases:{ "<owner/name>":[{tagName, name, publishedAt}] } }
```

`kind` and `version` must be exactly these. `collect` refuses any other kind or version with an error that says so.

## Fields

| Field                      | Meaning                                                                                                                                                                                      |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `generated_at`             | When the file was written (ISO 8601).                                                                                                                                                        |
| `viewer.login`             | The signed-in GitHub account. The export holds only this account's work, so `--author` may name no other handle (emails stay allowed, for local clones under `--dirs`).                      |
| `coverage.from`            | The first moment the store holds, clamped to the requested range (January 1 three years before the year, at local midnight). Its year becomes `first_year`; earlier years are not collected. |
| `coverage.through`         | How far the store has synced. Older than 24 hours: `collect` warns that newer work is missing.                                                                                               |
| `coverage.prs`             | Merged pull requests in the file.                                                                                                                                                            |
| `coverage.prs_with_detail` | Of those, how many carry their branch, labels, milestone, merger and files. When it is lower, `collect` warns: builds group those pull requests by their titles only.                        |
| `repos[].isPrivate`        | `true`, `false`, or `null` when the store does not know. `null` counts as private: generalized by default, and never matched by the `public` group selector.                                 |
| `pulls`                    | Merged pull requests attributed to the viewer, keyed by `owner/name`.                                                                                                                        |
| `pulls[].headRefName`      | The branch name, `""` without detail.                                                                                                                                                        |
| `pulls[].labels`, `files`  | `[]` without detail. `files` may be cut short; `files_complete` says whether it is the whole list.                                                                                           |
| `pulls[].mergedBy`         | `null` without detail.                                                                                                                                                                       |
| `pulls[].commits`          | The pull request's commits by the viewer. `messageHeadline` is `""` without detail.                                                                                                          |
| `commits[].messageBody`    | Only the commit's `Co-authored-by: name <email>` lines. Agents are counted from them.                                                                                                        |
| `commits[].authors`        | The commit's authors by login.                                                                                                                                                               |
| `releases`                 | Releases published in the repos, keyed by `owner/name`.                                                                                                                                      |

`collect` reads every file path and commit the export holds; it does not cut them to the smaller limits `--gh` fetches.

## The contribution calendar

The export holds no GitHub contribution calendar. `collect --stats-export <file> --contributions` reads it from GitHub for the signed-in gh account, January 1 of `--year` through the cutoff, in exactly one GraphQL request (retried and saved under `<out>/.collect-cache/` like the `--gh` answers). Without `--contributions`, `collect` makes no GitHub call. A calendar gh reads for another account than `viewer.login`, or one GitHub will not give, is left out with one line, and the run carries on.

It lands in `raw_context.json` as `contributions: { total, restricted, daily: [{date, count}] }` (`restricted` is the private work GitHub counts without naming), and `sanitize` writes counts only to `deck-stats.json`:

| Field                       | Meaning                                                                                            |
| --------------------------- | -------------------------------------------------------------------------------------------------- |
| `contributions.total`       | GitHub's total for the year so far, as the profile's "N contributions" counts it.                  |
| `contributions.daily`       | One count per day of the year, on the same days as `calendar.daily` (days after the cutoff are 0). |
| `contributions.active_days` | Days with any contribution.                                                                        |
| `contributions.best_day`    | `{count, label}` of the busiest day (`label` like "Mar 4", null in an empty year).                 |
| `contributions.levels`      | GitHub's shade per day: 0 for none, then 1 to 4 by the quartiles of the year's non-empty days.     |

`contributions` is `null` when no calendar was read, and in a public-only edition unless `restricted` is 0: its total would count private work.

## Years the store does not cover

The year-to-date slide compares the year against up to three earlier years. A year before `coverage.from` was never collected, so it is not zero: `raw_context.json` lists it in `years_not_collected`, `deck-stats.json` in `ytd.not_collected`, and the chart leaves it out: it never draws a bar for it and never treats it as zero. `ytd.previous` and `ytd.pace` are null when last year is one of them, so no slide can say "+N%" against it. When `coverage.from` falls after January 1, that first year counts only from then, and `collect` warns that its total is low.

## Privacy

The export is raw data, like `raw_context.json`: repo names, titles, file paths, commit ids and logins. Keep it on this machine, next to the run (for example `<run>/stats-export.json`). Never paste it into a chat, a deck, a commit or an issue, and delete it with the rest of the run when you are done. Only the audited `index.html` (and the video files) are meant to be shared.
