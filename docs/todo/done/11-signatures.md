---
title: 11 · Signatures before 2.0
search:
  exclude: true
robots: noindex, nofollow
---

# 1 · Signatures before 2.0

Priority 1 of the [roadmap](second-ten.md). Size: M. Needs a decision first: the "Decisions" section lists what to settle before any code. Every other item adds attributes, so this one goes first: renaming later costs a migration for every new attribute.

## Why

The attributes grew one feature at a time. Each choice was reasonable when it was made, but together they now say the same thing in several ways. A model reads the [components reference](../../dist/components-reference.txt) once and writes from it: every second way to say something is a second chance to mix them. The validator catches a wrong name, but the best error is the one a model cannot make.

What the reference shows today (`componentsReference()` in `src/manifest.js`, 151 lines, about 11,400 characters of a budget of 12,000):

- **Two names for the measures.** `measure` (one) and `measures` (several) on charts, `measures` only on `<data-table>`, `measure` only on cards. A chart takes either.
- **Four ways to put time on an axis.** `granularity="month"` with named measures, `by="date_trunc('month', date)"` with `table`, `sparkline-granularity` and `sparkline-by` on `<score-card>`, `time-by` on `<bar-chart-grid>`. The SQL one makes the author name the date column, which the page already knows (`date-column` of `<source-table>`, `dateColumns` in `compileSQL`). `bar_chart_grid.js` even assumes a column named `date`.
- **One name, two meanings.** `formats` on a chart takes number formats; on a table it also takes cell formats (`bar`, `heatmap`, `delta`). The reference has to print two `formats` lines. Next to it, `format` (one format for all) and, on cards only, a spreadsheet pattern.
- **Parallel lists of measure names.** `lines="margin_rate" right-axis="margin_rate" formats="margin_rate:pct"`: three attributes repeat the same name to say how one measure is drawn.
- **Pairs of attributes.** `reference-line` + `reference-label` (two lists that must stay in the same order), `target` + `target-label`.
- **`option` and `options` on the same tag.** On `<ui-filter>`, `option` is the option of the page this control drives, `options` the choices it offers.
- **Tag names that do not say what they are.** `ui-filter` (all the others are named after what they show), `tables-list-chart` and `table-description-chart` (tables, not charts), `simple-value`.
- **Names of values.** `compare="prev_period"` next to `yoy` and `mom`. Presets `all, 30d, mtd, ytd`.

1.5 is not released, and the API may change between minor versions until 2.0 (top of `CHANGELOG.md`). This is the moment.

## Principles

1. **One name per idea**, the same on every tag. An attribute a tag does not take is an error, not another meaning.
2. **Say it once.** What belongs to one measure is written next to it, not in a parallel list.
3. **The common case is the short one.** One measure, one format, a time axis by month: one attribute each.
4. **The engine knows the data.** The author names a grain, not a SQL expression on a date column.
5. **Fewer attributes, not more.** Each one costs space in the prompt of every model that writes a dashboard.

## Recommendations

### Measures and how each is drawn

| Today | Proposed | Why |
|---|---|---|
| `measure`, `measures` | `measure`, which takes a list where a component draws several: `measure="revenue, margin_rate"` | One name. A card or a pie takes one, and the validator says so. |
| `format`, `formats`, `lines`, `right-axis`, cell formats in `formats` | `format`: one format for everything (`format="eur"`), or a list per measure or column, `name:word:word` (`format="revenue:eur, margin_rate:pct:line:right"`; on a table `format="revenue:eur:bar, growth:pct:delta"`). The words are a number format (`eur`, `pct`, `int`, `dec`, or a spreadsheet pattern), and how the measure is drawn: `line`, `right` on charts, `bar`, `heatmap`, `delta` in tables. | Everything about one measure in one place. It extends the syntax already chosen for the table (`parseColumnFormats` in `src/format.js`) to charts, and removes three attributes. |
| `reference-line="80000, 100000" reference-label="Minimum, Target"` | `reference="80000:Minimum, 100000:Target"` | No lists to keep in the same order. |
| `target="1200000" target-label="Budget"` | `target="1200000:Budget"` | Same. |

A point to check while doing it: a name in `format` is a measure name or an alias, never an SQL expression. An expression may hold `::` (a DuckDB cast), which the `name:word` syntax would split. The validator should say "name the measure with `as`".

### Time

| Today | Proposed | Why |
|---|---|---|
| `granularity="month"` (named measures), `by="date_trunc('month', date)"` (`table`) | `time="month"`, in both modes. With `table`, the engine truncates the date column of the table: `date-column` of the component, else the one of `<source-table>` (`dateColumns` in `compileSQL`). | One way, and no SQL to write for the most common chart. |
| `sparkline-granularity="month"`, `sparkline-by="..."` | `sparkline="month"` | Same rule; `sparkline` alone follows the page, as `compare` does. |
| `time-by` on `<bar-chart-grid>` | `time` | Same name. Fixes the `date` column assumed in `bar_chart_grid.js`. |
| `granularity` empty or `auto` follows the option `date_granularity` | `time` empty follows the option | Unchanged behaviour, new name. |
| `compare="yoy | mom | prev_period"` | `compare="year | month | previous"` (the period one year, one month earlier, or just before) | Words, not abbreviations. Keep `yoy` and `mom` as accepted spellings. |

`by` stays for dimensions, and `by="date_trunc(...)"` keeps working with `table` for what `time` does not cover (a fiscal week).

### Filters

| Today | Proposed | Why |
|---|---|---|
| `<ui-filter dimension="...">` | `<value-filter dimension="...">` | Named after what it filters, like the other tags. |
| `<ui-filter option="...">` | `<option-filter option="...">` | A switch of the page is not a filter on the data; one tag each makes the attributes simple (`value` only makes sense on one). |
| `<date-range-filter>` | `<period-filter>` | The word the docs already use ("the period of the page"). |
| `options="Web, Store"` (the choices) | `choices="Web, Store"` | No more `option` next to `options`. |

### Other tags

| Today | Proposed |
|---|---|
| `<simple-value>` | `<inline-value>`: a value inside a sentence |
| `<tables-list-chart>`, `<table-description-chart>` | `<tables-list>`, `<table-columns>` |
| `<table-chart>`, `<date-range-picker>`, `<generic-chart>` (historical, hidden) | Removed in 2.0, with an entry in the migration table |

### What stays

`table`, `by`, `breakdown-by`, `sort-by`, `limit`, `where`, `title`, `height`, `stacked`, `download`, `param-*`, `totals`, `search`, `page-size`, the data sources and `<url-state>` are clear and used the same way everywhere. `hide-axis-names` is a negative name, but a default that shows the names needs one; leave it.

## How to ship it

1. **Decide** (section below), then write the table of every rename in `CHANGELOG.md`, in a section "Changed: renamed attributes and tags".
2. **The manifest first.** Rename in `src/manifest.js`. Each old name goes into `mistakes` of the new attribute, so the validator answers `"granularity" is now "time"` with the line. Old tag names become `deprecated` with `replacedBy`.
3. **The components read the new names only.** `buildQuerySpec` in `src/query_spec.js`, `echarts.js`, `series.js`, `datatable.js`, `score_cards.js`, `filters.js`, `bar_chart_grid.js`. For one minor version, the old names may still be read with a `console.warn` naming the new one; decide in "Decisions".
4. **The engines.** `time` with `table` adds a truncation in `compileSQL` (`src/connectors/sql_compiler.js`) and in the Python port (`python/src/bi_components`), and a field the Host accepts (`sanitizeSpec` in `host-bridge.js`). The query spec may keep `date_granularity`: the rename is in HTML, not necessarily on the wire. Say which in the PR.
5. **A rewrite command.** `npx bi-components migrate dashboard.html` rewrites the old names (it can reuse `scanHtml` of `src/validate.js`). Dashboards written by models and stored by users exist: they need a way forward.
6. **Everything that shows HTML:** `docs/components.md`, the guides, `docs/examples/**`, the playground's `system_prompt.md` and its examples, the e2e pages, the comparison pages' BI Components examples, `README.md`.
7. **Measure the reference** before and after: the goal is fewer lines and fewer characters.

## Decisions

To settle with the maintainer before coding:

1. **Old names: an error or a warning?** Recommended: read them for one minor version with a warning, then error in 2.0. The validator reports them as errors from the start, so models learn the new names at once.
2. **`format` with drawing words, or a separate `draw`?** Recommended: one `format`, as the table already does. Against it: "line" is not a format. The alternative is `format="revenue:eur, margin_rate:pct"` plus `draw="margin_rate:line:right"`.
3. **`time`, or `by="month"`?** `by="month"` reads well, but `by` would then hold a dimension or a grain, and a dimension named `month` would be ambiguous. Recommended: `time`.
4. **Rename `<ui-filter>` in two tags, or keep one tag with new attribute names?** Recommended: two tags.
5. **The wire format** (the query spec): keep it, or rename `date_granularity`, `breakdown` and others at the same time? Recommended: keep it in this item. Servers written for 1.x then keep working; only HTML changes.

## Files

| File | Change |
|---|---|
| `src/manifest.js` | New names, old ones in `mistakes`, tags `deprecated` |
| `src/query_spec.js`, `src/format.js` | `measure` lists, `format` with words, `time`, `reference`, `target` |
| `src/components/*.js` | Read the new names |
| `src/connectors/sql_compiler.js`, `host-bridge.js`, `python/src/bi_components/` | `time` with `table` |
| `src/validate.js`, `bin/bi-components.mjs` | The `migrate` command |
| `tests/*.test.mjs`, `tests/e2e/pages/*`, `tests/e2e/run.mjs` | Every page in the new names; one page in the old names to test the migration |
| `docs/**`, `README.md`, `docs/examples/playground/core/system_prompt.md` | The new names everywhere |
| `CHANGELOG.md` | The table of renames |

## Out of scope

- New features. Only names change, and `time` with `table`, which the new name needs.
- The JavaScript API (`window.dashboard`, `embedDashboard`) and the query format on the wire (decision 5).

## Done when

- The reference is shorter, has one `format` line and no attribute that repeats a measure name.
- Every example of the docs and of the playground uses the new names, and the validator passes on all of them.
- `npx bi-components migrate` turns each e2e page written in the old names into one that renders the same.
- A model given the new reference writes the dashboards of `docs/examples/playground/core/system_prompt.md` without an old name (check with the playground).

## Rules of the repository

Read `CONTRIBUTING.md` first. What matters most for this task:

- Vanilla ES modules in `src/`, no build step needed to run them, no new runtime dependency. `npm run build` (esbuild, `scripts/build.mjs`) only bundles `src/` into `dist/`.
- A component never builds SQL and never imports a connector. It turns its attributes into a query (`buildQuerySpec` in `src/query_spec.js`), asks `window.dashboard.query(spec)`, and draws `{ rows, meta }`. Keep it that way.
- The same dashboard must work in the three setups: a static page (DuckDB-WASM, `src/connectors/duckdb-wasm.js`), your backend (`<source-api>`, `src/connectors/http-api.js`) and the sandbox (`embedDashboard`, `src/connectors/host-bridge.js` and `iframe-bridge.js`).
- A field added to the query must be accepted by `sanitizeSpec` in `src/connectors/host-bridge.js`, which builds a clean copy and drops what it does not know. Anything that touches the sandboxed frame or the validation of its queries must say which threat it addresses.
- This item breaks names on purpose. Nothing else changes: same queries, same drawings.
- Code that can be tested without a browser goes in a pure module (no DOM, no CDN import), as `src/query_spec.js` and `src/format.js` do.
- A change in behaviour comes with a test and a line in `CHANGELOG.md`, under the section of the next version, at the top of the file.
- Documentation is in English, in short plain sentences. Every tag and attribute is listed in `docs/components.md`.

Checks to run before you finish:

```bash
npm test
```

```bash
npm install && npm install --no-save playwright && npx playwright install chromium && npm run test:e2e
```

```bash
pip install mkdocs-material mkdocs-redirects && mkdocs build --strict
```

[Back to the list](second-ten.md)
