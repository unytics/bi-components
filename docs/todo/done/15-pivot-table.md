---
title: 15 · Pivot table and subtotals
search:
  exclude: true
robots: noindex, nofollow
---

# 5 · Pivot table and subtotals

Priority 5 of the [roadmap](second-ten.md). Size: L. Better after [item 1](11-signatures.md). [Item 6](16-table-cells.md) changes the same files (`datatable.js`, `table_helpers.js`): merge one before starting the other. The two parts below are independent: one pull request each is fine.

## Why

Four comparison pages ask for it:

- [dbt Charts](../../compare/reports-as-code.md#dbt-charts): "Pivots: values of a column as columns."
- [Evidence](../../compare/reports-as-code.md#evidence): "Pivots: dimensions in columns. Subtotal rows, groups that open and close. BI Components has one total row."
- [Lightdash](../../compare/bi-tools.md#lightdash): "Pivots: dimensions in columns, and totals per row and per column. Subtotals, with groups that open and close."
- [Rill](../../compare/bi-tools.md#rill): "Pivots: dimensions in columns, measures on rows, rows that open and close."

What BI Components does today:

- `<data-table>` (`src/components/datatable.js`) draws one column per dimension, attribute and measure, in that order (`generate_html`). Each row of the answer is a row of the table.
- `totals` sends a second query, built by `totalsSpec(spec)` in `src/components/table_helpers.js`: the same query without dimensions, attributes, order and limit. It is sent with its own key (`${this.uid}:totals`) in `get_data`, and drawn in a `<tfoot>` by `total_row`. A total of a rate is therefore the rate of the whole, computed by the engine.
- The query already has a pivot-like shape: `breakdown`. With `table="..."`, `buildQuerySpec` (`src/query_spec.js`) puts `breakdown-by` in `spec.breakdown` and `breakdown_limit` (6 by default), and `compileBreakdown` (`src/connectors/sql_compiler.js`) returns long rows: one per (dimension, breakdown value), for the top `breakdown_limit` values. Without `table`, the breakdown is appended to `dimensions`. Charts turn these long rows into series (`buildSeries` in `src/components/series.js`). A table today shows them as long rows.
- `compileBreakdown` only uses `spec.dimensions[0]` and `spec.metrics[0]`. The Python port (`_compile_breakdown` in `python/src/bi_components/sql.py`) does the same.

## Goal

```html
<!-- Channels in columns, a total per row and per column -->
<data-table table="orders" by="country" breakdown-by="channel"
            measures="sum(revenue) as Revenue, sum(margin) / sum(revenue) as Margin_rate"
            formats="Revenue:eur, Margin_rate:pct" totals></data-table>

<!-- A subtotal per country, the categories under it, groups that open and close -->
<data-table by="country, category" measures="revenue, margin_rate" subtotals totals></data-table>
```

## Design

The choice: attributes of `<data-table>`, not a new tag. A pivot keeps everything a table does: `formats`, the click on a row that filters, `search`, `page-size`, `download`, the total row. A new tag would copy all of it. Only one name is new (`subtotals`); `breakdown-by` and `breakdown-limit` already exist on charts, with the same meaning: split each measure by the values of a second dimension.

Every number is computed by the engine. The browser only places numbers in a grid: it never adds, averages or divides them. A subtotal or a total of a rate is a query, not a sum of rows.

### 1. `breakdown-by`: dimensions in columns

- `breakdown-by="channel"`: one group of columns per value of `channel`, one column per measure in each group. With one measure, one header row (the values); with several, two header rows (the values over a `colspan`, then the measures).
- The query is the one `buildQuerySpec` builds today: no new field. With `table`, `compileBreakdown` answers. Without, the server gets `dimensions: [...by, breakdown]`, as for a chart.
- Extend `compileBreakdown` to every dimension and every measure: `__by__` and `__groups__` group by all of `spec.dimensions`, the join is on all of them, and every measure is selected. The top values of the breakdown stay chosen on the first measure. Charts send one dimension and one measure: their SQL does not change. Same change in `_compile_breakdown` (Python), with new cases in `tests/fixtures/compile_sql.json`, which both test suites read.
- `breakdown-limit` keeps the top N column values. A table sends 12 by default (a year of months); charts keep 6. Add an option `defaultBreakdownLimit` to `buildQuerySpec`. Without `table`, the server decides what it returns: the table keeps the first 12 values in its answer and writes "12 of 40 columns" under the table when it cut.
- Columns are in ascending order of their value (months and years read left to right).
- `totals` with `breakdown-by` adds a "Total" column at the right (the row without the breakdown) and the total row (each column without the rows). Three queries besides the cells, all built from the spec by a pure function:

| Key | Query | Gives |
|---|---|---|
| `${uid}` | the spec | the cells |
| `${uid}:rows` | without `breakdown` (table mode), or without the last dimension (semantic mode) | the "Total" column |
| `${uid}:columns` | `dimensions: [breakdown]` only, no order, no limit | the total row |
| `${uid}:totals` | `totalsSpec(spec)` | the corner cell |

- A click on a row filters on the first dimension, as today. A click on a value header does nothing in this item; the headers of the measures under a value are not sortable (the engine cannot sort on one value of the breakdown). The header of the "Total" column sorts, through the engine, as any measure.
- Cells formats: `bar` and `heatmap` are measured over every cell of the measure, all values together.
- Without `table`, `limit` counts the pairs the server returns, as for a chart with `breakdown-by`. Say so in the docs: leave `limit` out, or set it high.

### 2. `subtotals`: groups that open and close

- With two dimensions or more in `by`, a subtotal row before each group of the first dimension: its value, the measures computed by the engine, and an arrow that closes and opens the group. With three dimensions, two levels.
- One query per level, built from the spec: the first k dimensions of `by`, attributes removed, same filters, same `breakdown`. Key `${uid}:sub${k}`. The order of the groups is the order of that query (`sort_by` kept when it is a measure, dropped when it is a dimension the level does not have). The rows of a group keep the order of the main query.
- `limit` cuts the rows, not the groups' subtotals: a subtotal counts every row of its group, as the total row counts the rows cut by `limit`. A note under the table says so when the answer has `limit` rows.
- Groups are open at start. The open or closed state is local to the table, like the search text: it is not a filter of the page.
- A click on the subtotal row (not on the arrow) filters on its value, as a click on a row does.
- `search` keeps a group when one of its rows matches. `page-size` counts the rows, not the subtotal rows; a group cut by a page repeats its subtotal row at the top of the next page.
- With `breakdown-by`, subtotals have their columns too: the subtotal query keeps `breakdown`.

### Where the code goes

- A new pure module `src/components/pivot.js`: `pivotSpecs(spec, { breakdown, subtotals, totals })` returns the keyed queries of the table above, and `pivotGrid(answers, { dimensions, breakdown, metrics })` returns `{ headers, rows }` where a row is `{ kind: 'row' | 'subtotal', level, key, cells }`. No DOM. `totalsSpec` stays where it is and is reused.
- `DataTable.get_data` sends all queries together (one request with `<source-api>`), each with its key. A query besides the cells that fails is left out, as the total row is today.
- `export_columns` and `export_csv` (`src/components/base_chart.js`): the CSV of a pivot is the grid as shown, with a column per (value, measure), named "Web · Revenue"; subtotal and total rows are written, marked in the first column.

### The three setups

No new field in the query, so nothing changes in `sanitizeSpec` (`src/connectors/host-bridge.js`) or in the Python `validate_spec`. `breakdown_limit` is already capped at 100 there. A server with named measures gets ordinary queries: one with an extra dimension, others with fewer. Write it in `docs/guides/query-engine.md`, "What each component expects".

### Names after item 1

If [item 1](11-signatures.md) is merged, use its names: `measure` with a list instead of `measures`, `format` instead of `formats`. `breakdown-by` and `subtotals` do not change.

## Files

| File | Change |
|---|---|
| `src/components/pivot.js` | New, pure |
| `src/components/datatable.js` | Header rows, subtotal rows, arrows, the Total column |
| `src/components/table_helpers.js` | `searchRows` and `pageOf` learn subtotal rows |
| `src/query_spec.js` | `defaultBreakdownLimit` option |
| `src/connectors/sql_compiler.js`, `python/src/bi_components/sql.py` | `compileBreakdown` on every dimension and measure |
| `tests/fixtures/compile_sql.json` | Breakdown with two dimensions and two measures |
| `tests/pivot.test.mjs` | New: the queries, and the grid from given answers |
| `tests/e2e/pages/data_table.html`, `data_table_api.html`, `tests/e2e/run.mjs` | A rate in a pivot: each cell, each row total, each column total and the corner equal what DuckDB returns; close a group; click a subtotal row |
| `src/manifest.js` | `breakdown-by`, `breakdown-limit`, `subtotals` on `data-table`. Mind the budget: the reference has about 570 characters left (`REFERENCE_BUDGET` in `tests/manifest.test.mjs`); reuse the shared definitions |
| `src/validate.js` | `subtotals` with one dimension: a warning |
| `docs/components.md` | Section "Data table": two live examples, the attributes |
| `docs/guides/query-engine.md` | The queries of a pivot |
| `docs/examples/playground/core/system_prompt.md` | One line for a pivot |
| `CHANGELOG.md` | One entry under "Added" |

## Out of scope

- Several dimensions in columns (`breakdown-by="year, channel"`).
- Measures as rows (Rill, Lightdash "metrics shown as rows").
- Calculations on the result: running totals, percent of the column. Lightdash has them; they need a new query shape.
- `grouping sets` or `rollup` in one query. It would save scans, but every engine would have to answer it. A later optimisation of `compileSQL` only.
- Pivots on charts: `breakdown-by` already draws series.

## Done when

- The two examples of "Goal" work in the three setups.
- In a pivot of a rate, every cell, subtotal, row total, column total and the corner are computed by the engine: a browser test compares each with DuckDB.
- A table without `breakdown-by` and `subtotals` sends the same queries and renders as before.
- A chart with `breakdown-by` gets the same SQL as before (the existing fixtures pass unchanged).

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
