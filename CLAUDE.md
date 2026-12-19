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

## Checks

Run `scripts/check.sh` before pushing (about a minute: build, JS and Python tests, example server, docs), and
`scripts/check.sh --all` before a release-sized pull request (adds the browser tests, the apps, Streamlit, Open WebUI and
Python without fastmcp). It works from any worktree; `--only python|js|docs|e2e` runs one group, logs in `.check/logs/`.
The recorded conversations: `PYTHONPATH=python/src python docs/examples/server/record.py`, deterministic (a rerun
changes nothing).
