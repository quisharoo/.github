# the public repo standard

every public Quisharoo repo follows the same shape, so a reader knows where to look and an agent can't drift from it. [check-repo.mjs](check-repo.mjs) enforces every rule here; if a rule isn't checked, it isn't a rule.

## readme

```
# <repo name, hyphens may be spaces>

<one sentence: what it is and who it's for. identical to the GitHub description.>

<any sections you like>

## license
<spdx name>, see [LICENSE](LICENSE).
```

- a tool shows how to install, run or check it in at least one code block.
- `## license` is the last section.
- describe only what exists. delete roadmap, coming next, coming soon, planned, todo, future work and future plans sections and track them as beads.
- no badges, no emoji, at most 120 lines.
- a repo with the `writing` or `website` topic isn't a tool to install, so it doesn't need a code block.

## repo

- [the PR check](independent-pr/check.mjs) rejects work stacked on another open PR. wait for the parent to merge, then rebase onto main. if both branches have advanced, the older PR keeps the shared commits.

- a `LICENSE` file. new code is MIT.
- one instructions file for agents: `AGENTS.md`. a `CLAUDE.md` may only contain `@AGENTS.md`.
- every link in tracked markdown and html resolves, without redirects.
- a repo's own required status checks are listed in `.github/required-checks`, one per line; `settings.sh` requires them and nothing else is required. github actions must post each one, unless its line starts with `any source: ` for a status another account posts, such as `codex-review`. a line `require: up to date` is not a check: it makes the default branch require pull requests to be up to date before they merge, for a repo whose auto-merge depends on it. revisit if the file is mostly edited to catch up with changes made in github's settings: then have `settings.sh` read the ruleset instead.
- `.github/workflows/standard.yml` calls the shared workflow, so the checks run on every pull request, every push to main and weekly.
- it also calls [the Dependabot workflow](.github/workflows/dependabot-automerge.yml), so Dependabot pull requests merge once required checks pass. nobody reviews a bump; a red check is the signal, and it gets fixed like any other failure.

## nothing private

the checker scans tracked files for private network names and addresses, personal paths and email, SSH aliases in host position, private key headers and common token formats. it prints the file, line and rule without quoting the match. remove private data from unpublished commits before pushing. for a harmless example only, add a comment containing `public-ok:` and a reason on that line.

on every pull request the standard also applies these rules to the PR title, body and every commit message, which are public as soon as they are pushed. machine nicknames in prose pass; in host position they are still private. an edited body is checked again on the next push.

the same checker runs before push on the owner's machines for public GitHub origins. it checks outgoing objects, including intermediate commits. a line that is already in the same file on the origin remote passes, since it is public already; a regenerated file can carry an existing example unchanged. the weekly run checks all fetched history (`--history` on a full clone). only this history scan skips owner-approved versions listed by repository and full Git blob ID in private-data.mjs. edits and tracked files still get the full scan. a historical finding names the blob so you can locate it with `git log --all --find-object=<blob>`. rotate exposed credentials immediately.

## settings

[settings.sh](settings.sh) applies these to every public repo, and the checker reads them back. the [settings workflow](.github/workflows/settings.yml) runs it hourly and when it changes, so a merged `.github/required-checks` takes effect without anyone running it; until then the checker warns on pull requests and pushes, and fails on the weekly run:

- the default branch can't be deleted or force-pushed, takes changes only through pull requests, and needs `standard / check` to pass. no approvals are required; admins can override a pull request, not push past it.
- squash merges only, and the branch is deleted after. Auto-merge is allowed, so the owner's PRs merge once required checks pass.
- dependabot alerts and security fixes, secret scanning, push protection and private vulnerability reporting are on.
- the default workflow token is read-only and can't approve pull requests; a workflow that writes declares its own `permissions:`.
- actions must be pinned to a full commit SHA, with the version in a comment. `.github/dependabot.yml` keeps the pins current through the `github-actions` ecosystem, and covers each package manager the repo uses. updates are grouped, one pull request per ecosystem.

[SECURITY.md](SECURITY.md) and [CONTRIBUTING.md](CONTRIBUTING.md) here apply to every repo that has none of its own.

## fix it

```sh
node check-repo.mjs <path-to-repo> --fix
```

`--fix` copies the readme summary to the GitHub description. `gh workflow run settings.yml -R Quisharoo/.github` applies the settings now; `./settings.sh <repo>` does the same from your machine. everything else is yours to fix.
