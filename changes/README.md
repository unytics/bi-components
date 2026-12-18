# Changelog fragments

Each pull request writes its entry of the changelog here, in a new file `changes/<topic>.md` (the topic: a short
slug, for instance the name of the branch without `claude/`), never in `CHANGELOG.md`. Two pull requests then never
write in the same file, and never conflict.

The release workflow assembles the fragments into the section of the version in `CHANGELOG.md`
(`scripts/assemble_changelog.mjs`), and deletes them.

## Format

```markdown
An optional intro: one or more paragraphs, before any heading, on what the change is for.

### Added

- One item per thing a user can now do.

### Fixed

- One item per bug fixed.

### Changed: the title of what breaks

What breaks, and what to write instead: a table of before and after, or paragraphs.
```

- Every section is optional; a fragment has at least one. The headings are exactly `### Added`, `### Fixed` and
  `### Changed: <title>`, as in `CHANGELOG.md`: any other heading of level 1 to 3 fails the release, and
  `npm test` (`tests/assemble_changelog.test.mjs` reads the fragments of this folder). Level 4 and code blocks are
  free inside a section.
- `### Added` and `### Fixed` are lists (`- ...`). A fragment may have several `### Changed: ...`.
- Until 2.0.0, a change that breaks the API, the answer contract or the tags says what breaks and what to change in
  a `### Changed: ...` section, with the before and after (see [CLAUDE.md](../CLAUDE.md)).

## What the release makes of them

The section `## <version> (<date>)` holds, in this order, with the fragments read in the order of their names: the
intros, one after the other; one `### Added` with the items of every fragment; one `### Fixed` the same; then each
`### Changed: ...` whole.
