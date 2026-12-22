# CLAUDE.md

## Compatibility before 2.0.0

Until 2.0.0, prefer the clean design over backward compatibility. A minor version (1.x.0) may break the API, the
answer contract (`columns`, the rows), the attributes of the tags or the Python API:

- Do not keep a legacy shape, alias or fallback next to the new one "for compatibility". Change every reader and
  writer in the repository (components, outputs, engines, Python, schemas, docs, examples, fixtures) to the new shape.
- When an old shape can still arrive (a server written by someone else), refuse it with a message that says what to
  write instead, rather than reading it silently or ignoring it.
- Say what breaks and what to change in a changelog fragment, `changes/<topic>.md` (never in `CHANGELOG.md`), in a
  `### Changed: ...` section, with the before and after. The format is in `changes/README.md`; the release assembles
  the fragments into the section of the version. Never set the version by hand: the release does it.

From 2.0.0, versions follow semantic versioning: only a major version breaks an existing dashboard or integration.

## The contract number

Backward compatibility is not handled now, but it must be possible to add it from 2.0.0 without a new break. So every
format that two different versions of the library may exchange, or that is saved and read again later, carries
`contract`: one integer for all of them, raised when any of them breaks.

- It is carried by: each query and each answer (rows, error, capabilities), each message between a frame and its Host,
  the measures file, and the answers file of the outputs. Not by exchanges inside one loaded library (the envelope of
  `render --stdin`, which the Python package runs with its own renderer, carries none). Nor by a document written in
  the tags or in Markdown (the HTML of an artifact, a skill): its version is `library_version`, and the answers frozen
  in it carry their own `contract`.
- Before 2.0.0, one contract only: a reader refuses another contract, or none, with a message that names both and what
  to update. Never a silent guess. Every function that rebuilds a query or an answer keeps `contract`.
- From 2.0.0, a server may answer several contracts, converting at its boundary to the one the query asks. Write
  nothing of that now.
- A new format gets `contract` when its two ends may run different versions of the library, or when it is saved.

## Working fast

Time is lost waiting, rarely writing: a fix found and written in 3 minutes once took 32, because full browser suites ran
locally before each push. Aim for a small fix pushed within 5 minutes and a contained feature within 20, the time of the
CI (about 6 minutes) aside. A larger request: say so at the start, and push it in steps.

- **Do what was asked.** The smallest change that answers it. An improvement, a redirect or a refactoring seen on the way
  is proposed, not done. A mechanical change over many files is one script.
- **Test what changed, in seconds.** While working, run only the tests concerned: `node --test tests/<file>.test.mjs`,
  `python -m pytest <file> -k <name>`, `ONLY="chat kit" node tests/e2e/run.mjs` (the checks whose name contains it).
- **Push early.** Open a draft pull request as soon as the core works: the CI tests three browsers while you write the
  docs, the examples and the changelog. Never run locally, before a push, a full suite that the CI runs.
- **Fix a red CI in one round.** Read every failed job first. Reproduce each failure with its own check in its own
  browser (`BROWSER=firefox ONLY="..." node tests/e2e/run.mjs`; a browser missing takes 20 seconds to install with
  `npx playwright install firefox`), never by guessing from the log. Fix them all, run those checks again, push.
- **Never wait idle.** What takes more than a minute runs in the background while you do the next thing. No chain of
  `sleep`. When only the CI is left, hand back.
- **Step back.** Before any wait of more than a minute, after 10 minutes without a push, and when a second attempt
  fails, ask: what takes the time, is it needed, what is the shortest proof? Change the approach, or say what blocks.
  Past twice the expected time, say so with the reason.
- **PyPI is the signal of a release.** Once PyPI serves the version, say so and hand back: the next request can start.
  npm takes 5 to 15 minutes more to show it: never wait for it, nor make the release wait. Check it in the background,
  and speak of it again only if it is still missing after 20 minutes.
- **Delegate small.** A brief holds one result, the decisions already taken, the files and the tests to run. A red CI
  goes to a new agent with the failed logs, not to the one that carries the whole history.

Fast is not careless: a test is never skipped or loosened to go faster, and nothing is merged on a red CI.

## Checks

Before pushing: the tests of what changed, then `scripts/check.sh` (about a minute: build, JS and Python tests, example
server, docs). When only JavaScript changed since main, it leaves the Python tests to the CI, which runs them all.
The browser tests in Chromium, Firefox and WebKit, and the apps, are the work of the CI;
`scripts/check.sh --all` runs those of Chromium locally, for when there is no CI. It works from any worktree;
`--only python|js|docs|e2e` runs one group, logs in `.check/logs/`.
The recorded conversations: `PYTHONPATH=python/src python docs/examples/server/record.py`, deterministic (a rerun
changes nothing).
