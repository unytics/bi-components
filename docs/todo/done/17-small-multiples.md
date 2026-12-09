---
title: 17 · Small multiples
search:
  exclude: true
robots: noindex, nofollow
---

# 7 · Small multiples

Priority 7 of the [roadmap](second-ten.md). Size: M. Better after [item 1](11-signatures.md), which also fixes half of the bug below. If [item 5](15-pivot-table.md) is merged first, `compileBreakdown` already takes several measures: see part 1.

## Why

Three comparison pages ask for it:

- [dbt Charts](../../compare/reports-as-code.md#dbt-charts): "Small multiples: one small chart per value of a column."
- [Evidence](../../compare/reports-as-code.md#evidence): "A block repeated for each value of a dimension: small multiples, one section per region."
- [Mosaic](../../compare/reports-as-code.md#mosaic): "Small multiples: the same chart repeated for each value of a dimension."

"Revenue by month, one chart per region, on the same scale" is a common question. Today the author writes one `<line-chart>` per region, each with a `where` (refused in a sandboxed dashboard) or a page filter, and the value axes differ from chart to chart, so the eye compares the wrong things.

What BI Components has today:

- `<bar-chart-grid>` (`src/components/bar_chart_grid.js`) repeats charts, but one per **dimension**, not per value: `by="channel, country"` gives a bar chart by channel and another by country, each its own component with its own query and its own axes. It is a tool to explore a table. Its `generate_html` writes child `<bar-chart>` and `<line-chart>` tags with forwarded attributes.
- `breakdown-by` already asks the data small multiples need. With `table`, `buildQuerySpec` (`src/query_spec.js`) sets `spec.breakdown` and `spec.breakdown_limit`, and `compileBreakdown` (`src/connectors/sql_compiler.js`) returns long rows for the top values. Without `table`, the breakdown is appended to `dimensions`. `buildSeries` (`src/components/series.js`) turns the rows into one series per value, drawn in one chart.
- One chart is one ECharts instance: `mount_chart` in `src/components/echarts.js` sets `this.chart`, and `generate_html` builds its whole option (about 170 lines).

## Goal

```html
<line-chart measure="revenue" granularity="month" repeat-by="region"></line-chart>

<bar-chart table="orders" measure="sum(revenue) as Revenue" by="channel" repeat-by="country" horizontal></bar-chart>
```

One small chart per region, in a grid that wraps with the width of the page, with the same label axis and the same value axis in every panel.

## Design

The choice: a `repeat-by` attribute on charts, not a container tag.

- One query for all panels: it is the query of `breakdown-by`, drawn differently. Nothing changes in the query format, in `sanitizeSpec` or in the engines.
- Shared axes are easy inside one component, which holds all the rows. A container of separate charts would have to wait for N answers and then push bounds into N components.
- A container would need a filter per child (`region = 'North'`), which no component has today (only `where`, refused in the sandbox), and N queries.
- `<bar-chart-grid>` stays what it is: a tool that repeats over dimensions to explore a table. It is not extended.

A container that repeats any block (a card, a chart and a table per region, as Evidence does) is out of scope; it needs that filter per child first.

### 1. `repeat-by`: the query

- On `<bar-chart>`, `<line-chart>` and `<area-chart>`. `buildQuerySpec` reads `repeat-by` into the same place as `breakdown-by`: `spec.breakdown` with `table`, the end of `dimensions` without. `breakdown_limit` is 12 for `repeat-by` (6 stays the default of `breakdown-by`).
- `repeat-by` with `breakdown-by` is an error shown in the component, from `checkSeriesOptions` (`src/components/series.js`): one second dimension per chart. Several measures with `repeat-by` are refused the same way, unless [item 5](15-pivot-table.md) is merged (it makes `compileBreakdown` take several measures); then they are allowed, one series per measure in each panel.
- The filter on `by` is excluded from the query, as today. A filter on the `repeat-by` dimension applies: filtering on one region leaves one panel.

### 2. The panels

- A new pure function in `src/components/series.js`: `splitPanels(rows, { repeat, labelKey, metrics, max = 12 })` returns `{ panels: [{ value, rows }], labels, extent, cut }`. `labels` is the union of the labels of all panels, in the order of the rows, so every panel has the same categories (the same months, the same channels). `extent` is the smallest and largest value drawn, over all panels.
- Panels are in ascending order of their value. With `table` the engine already kept the 12 values with the largest measure. Without, the server returns what it has; the chart keeps 12 and writes "12 of 30" under the grid when it cut.
- Drawing: one ECharts instance per panel, in a CSS grid of the shadow root, `repeat(auto-fill, minmax(min(100%, 16rem), 1fr))` as in `bar_chart_grid.js`. Each panel has the value as its title. `height` is the height of a panel (200px by default with `repeat-by`).
- Refactor `generate_html` in `echarts.js` so that the option of one chart is built by a method that takes rows, labels and value bounds; call it once without `repeat-by`, once per panel with it. A chart without `repeat-by` must get exactly the same option as before.
- Shared value axis: the same `min` and `max` on every panel, from `extent` (zero included, as a value axis does now) and `axisBounds` when there are reference lines.
- Connect the panels with `echarts.connect`: the tooltip and the pointer of one month show on every panel. `export_png` uses `getConnectedDataURL`, which draws them all in one image. The CSV has one row per (panel, label), as the answer.
- A click on a bar or a point filters on `by`, as today. A click on the title of a panel does nothing in this item.
- Theme change, resize and `disconnectedCallback` dispose every instance, not only `this.chart`.

### 3. The three setups

The query is one that already exists (`breakdown`). Static page, `<source-api>` and sandbox need no change. A server with named measures receives one more dimension, as for `breakdown-by`: say so in `docs/guides/query-engine.md`.

### A bug to fix on the way: `time-by` in `<bar-chart-grid>`

In `bar_chart_grid.js`, line 84, with `table`, `time-by="month"` becomes `by="date_trunc('month', date)"`. It assumes the table has a column named `date`, and the axis of the line chart is named after the expression (`displayName` of `by` in `echarts.js`). Other grains (`week`, `quarter`, `year`) are not translated: they are read as a column. A table whose date column is `order_date` gets an SQL error.

Fix:

- If [item 1](11-signatures.md) is merged: the grid gives its line charts `time="month"`, and the engine truncates the date column of the table. Nothing else to do here, apart from the test.
- Otherwise: for a grain (`day`, `week`, `month`, `quarter`, `year`), write `by="date_trunc('<grain>', <date column>) as <Label>"`, where `<Label>` is the grain in the language of the page (`t('Mois', 'Month')`). The alias names the axis; a filter set by a click still works, since `whereClause` takes the alias off (`sql()` in `sql_compiler.js`). The date column is the `date-column` of the grid; without it, the one of `<source-table date-column>`, which only the DuckDB-WASM connector knows (`this.dateColumns`): make its `describe` answer carry `meta.date_column`, and let the grid ask `describe` when it needs it. In the sandbox and with `<source-api>`, `describe` is refused (`sanitizeSpec` knows no such mode): without `date-column` the grid shows an error in the component, "time-by needs date-column with table". Any other value of `time-by` stays an expression, as today.
- The validator (`src/validate.js`) reports `<bar-chart-grid table time-by>` without `date-column` when the setup is the sandbox or an API.
- Test: an e2e page with a table whose date column is `order_date`, and `time-by="month"` and `time-by="quarter"`.

### Names after item 1

With [item 1](11-signatures.md), `granularity` is `time`, and `measures` is `measure` with a list. `repeat-by` keeps its name.

## Files

| File | Change |
|---|---|
| `src/query_spec.js` | `repeat-by` into `breakdown`, limit 12 |
| `src/components/series.js` | `splitPanels`; `checkSeriesOptions` refuses `repeat-by` with `breakdown-by` |
| `src/components/echarts.js` | Option of one chart in its own method; panels; connected instances; PNG |
| `src/components/bar_chart_grid.js` | The `time-by` fix |
| `src/connectors/duckdb-wasm.js` | `meta.date_column` in the `describe` answer |
| `tests/series.test.mjs`, `tests/query_spec.test.mjs` | Panels, shared labels and extent, the cut; the query of `repeat-by` |
| `tests/e2e/pages/multi_measures.html` (or a new `small_multiples.html`), `tests/e2e/run.mjs` | Same value axis on every panel; one query; the grid on a table with `order_date` |
| `src/manifest.js` | `repeat-by` on the three charts, in `SERIES_CHART`. About 570 characters are left in the reference (`tests/manifest.test.mjs`); one short description |
| `src/validate.js` | `repeat-by` with `breakdown-by`; the grid without `date-column` |
| `docs/components.md` | A section "Small multiples" under "Charts", one live example; the fix in "Bar chart grid" |
| `docs/examples/playground/core/system_prompt.md` | One line |
| `CHANGELOG.md` | "Added" for `repeat-by`, "Fixed" for the grid |

## Out of scope

- A container that repeats any block per value, with a filter per child.
- Independent axes per panel (an attribute such as `repeat-scale="free"`).
- `repeat-by` on pie charts and score cards.
- A click on a panel title that filters the page.

## Done when

- The two examples of "Goal" work in the three setups, with one query each.
- Every panel has the same labels and the same value axis; a browser test reads the axis of two panels.
- A chart without `repeat-by` renders as before (existing browser tests unchanged).
- `<bar-chart-grid table="..." time-by="month">` works on a table without a `date` column.

## Rules of the repository

Read `CONTRIBUTING.md` first. What matters most for this task:

- Vanilla ES modules in `src/`, no build step needed to run them, no new runtime dependency. `npm run build` (esbuild, `scripts/build.mjs`) only bundles `src/` into `dist/`.
- A component never builds SQL and never imports a connector. It turns its attributes into a query (`buildQuerySpec` in `src/query_spec.js`), asks `window.dashboard.query(spec)`, and draws `{ rows, meta }`. Keep it that way.
- The same dashboard must work in the three setups: a static page (DuckDB-WASM, `src/connectors/duckdb-wasm.js`), your backend (`<source-api>`, `src/connectors/http-api.js`) and the sandbox (`embedDashboard`, `src/connectors/host-bridge.js` and `iframe-bridge.js`).
- A field added to the query must be accepted by `sanitizeSpec` in `src/connectors/host-bridge.js`, which builds a clean copy and drops what it does not know. Anything that touches the sandboxed frame or the validation of its queries must say which threat it addresses.
- Use the attribute names of [item 1](11-signatures.md) if it is merged; otherwise the current ones.
- Code that can be tested without a browser goes in a pure module (no DOM, no CDN import), as `src/query_spec.js` and `src/format.js` do. `src/components/echarts.js` imports ECharts from a CDN and cannot be imported in Node.
- A change in behaviour comes with a test and a line in `CHANGELOG.md`, under the section of the next version, at the top of `CHANGELOG.md`.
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
