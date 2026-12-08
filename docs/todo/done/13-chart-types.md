---
title: 13 · More chart types
search:
  exclude: true
robots: noindex, nofollow
---

# 3 · More chart types

Priority 3 of the [roadmap](second-ten.md). Size: M. Better after [item 1](11-signatures.md): it shortens the components reference, which these tags need room in. Part 0 goes first; then one pull request per tag, in any order. Only the histogram changes the query format.

## Why

Every comparison page lists chart types BI Components does not draw:

- **Scatter**: dbt Charts, Evidence (and bubble), Lightdash, nao, Rill, Streamlit, Mosaic (one that stays readable with a million points).
- **Histogram**: dbt Charts, Evidence, Rill, Mosaic ("bins computed by the database").
- **Heatmap**: dbt Charts, Evidence, Rill, Mosaic.
- **Funnel**: dbt Charts, Evidence, Lightdash, Rill.
- **Waterfall**: Evidence, Rill.

BI Components draws bars, lines, areas, pies and doughnuts. They are all one class, `Chart` in `src/components/echarts.js`, with thin subclasses (`LineChart`, `AreaChart`, `BarChart`, `PieChart`, `DoughnutChart`) that set `chart_type` and `default_sort`. `Chart.generate_html` turns `{ rows, meta }` into series with `buildSeries` (`src/components/series.js`, pure, tested in Node), then calls `this.chart.setOption`. A click goes through `mount_chart`: `label_of(params)` gives the label, `label_values` its raw value, and `dashboard.filters.toggle(this.by, value)` filters the page. Anything else needs a [custom chart](../../guides/custom-charts.md), a script, which needs the sandbox.

The ECharts build loaded from the CDN (`echarts.esm.min.js`) is the full one: scatter, heatmap, funnel and `visualMap` are already in it.

## Goal

```html
<scatter-chart by="store" measures="revenue, margin_rate" size="orders" color="region"></scatter-chart>

<histogram-chart table="orders" by="amount" bins="20"></histogram-chart>
<histogram-chart by="basket_amount" measure="orders" bin-width="50"></histogram-chart>

<heatmap-chart by="weekday, hour" measure="orders"></heatmap-chart>
<heatmap-chart by="store" granularity="month" measure="revenue"></heatmap-chart>

<funnel-chart measures="visits, carts, orders"></funnel-chart>
<funnel-chart by="step" measure="users" sort-by="step_order"></funnel-chart>

<waterfall-chart measures="revenue_2025, price_effect, volume_effect, mix_effect" total="Revenue 2026"></waterfall-chart>
<waterfall-chart by="month" measure="net_new_customers"></waterfall-chart>
```

## Design

With item 1 merged, `measures` is `measure` (a list) and `granularity` is `time`; the design does not change.

### 0. Room in the reference

`componentsReference()` (`src/manifest.js`) is about 11,430 characters of a budget of 12,000 (`REFERENCE_BUDGET` in `tests/manifest.test.mjs`). Five tags cost about 1,500. Before adding them:

- A tag whose shared attributes are the same as those of a tag printed before it says so in a few words: `Shared attributes: as <pie-chart>.` `<doughnut-chart>`, `<area-chart>` and `<line-chart>` already repeat a list of about 200 characters.
- New attributes reuse the objects of the manifest (`measure`, `by`, `formats`, `height`, `limit`), so they print once, in "Shared attributes".
- Measure before and after, and write both numbers in the PR. If item 1 is merged and the five tags still do not fit, propose a new budget in the PR; do not cut the description of another tag.

### 1. Where the code goes

- A new pure module `src/components/chart_shapes.js` (no ECharts, no DOM), like `series.js`: one function per tag that turns rows into what the tag draws, plus the checks of its attributes (an error thrown with a message for the author, as `checkSeriesOptions` does). Tests in `tests/chart_shapes.test.mjs`.
- One class per tag in `echarts.js`, extending `Chart`: each overrides `generate_html`, `default_sort`, `multi_measures` and, where a mark is not a category of an axis, `label_of`. They keep `mount_chart`, the theme, `download` (CSV of the rows, PNG) and the states of `ChartElement`.
- Colors come from `this.dashboard.theme.palette`, and `--bic-success`, `--bic-error`, `--bic-primary` through `cssColor`, as the reference line does.

### 2. `<scatter-chart>`

- `by` (required): one point per value. `measures`: two, X then Y. `size`: a third measure, the area of the point. `color`: a dimension that describes `by` (a store's region), one color per value, with a legend.
- Query: `metrics: [x, y, size]`, `dimensions: [by]`, `attributes: [color]`. `<data-table>` already sends this shape (`attributes`), so no engine changes.
- Tooltip: the value of `by`, then each measure with its format (`formats`, else `format`, else `meta.formats`), then `color`.
- A click filters `by`, the selection is highlighted as on bars. Default `limit`: 2000; when the rows reach it, a line under the chart says the points are the first 2,000 by `sort-by`. ECharts `large: true` above 1,000 points.
- Not two measures (or more than two with no `size`): an error in the component.

### 3. `<histogram-chart>`: bins computed by the engine

The browser never has the rows, so the bins are a grouping the engine does. A component never writes SQL, so the query says what it wants and the compilers write it.

- New optional field of the query, in both modes: `bins: { "amount": 50 }`. The dimension named (one of `dimensions`) is grouped by `floor(x / 50) * 50`; its value in a row is the start of the bin. Rows come back sorted by it.
- `compileSQL` and `compile_sql` write that expression for the dimension (the width through `literal()`), and nothing else changes. `sanitizeSpec` (`host-bridge.js`) and `validate_spec` (Python) keep the field when it has one key, which is one of the dimensions, and a finite number above 0; anything else is refused. Threat: a frame asking for a width of 0.000001, so millions of groups. The component always sends a `limit` (1,000 bins), which `sanitizeLimit` caps; a server that answers named measures caps it too.
- Answer: a server that computes bins says so in `meta.bins: { "amount": 50 }`. The component shows "This server does not compute bins" when it is missing, instead of drawing one bar per raw value. Semantic engines that do not support it refuse the field.
- `bin-width="50"`: the width. `bins="20"`: about this many bins (default 20), with `table` only: the component first asks the bounds, `{ table, metrics: ["min(amount)", "max(amount)"], dimensions: [] }` with the filters of the chart, then picks a round width (1, 2 or 5 times a power of ten) with a pure `binWidth(min, max, count)`. This is the one place a component wraps the author's expression in an aggregate; the expression is checked as any other. Without `table`, `bin-width` is required (named measures have no bounds to ask); the validator says so.
- `measure`: optional with `table` (`count(*)` by default), required without.
- Drawn as bars with no gap, the label axis a value axis with the bounds of each bin. A click filters `by` with `{ between: [start, start + width] }` when the filters of [item 2](12-filters.md) (part 5) are merged; before, a click does nothing. Its own filter on `by` is removed from its query, as `excludeOwnFilter` does for the other charts.

### 4. `<heatmap-chart>`

- Two dimensions, `by="weekday, hour"`: the first on X, the second on Y. Or one dimension and a time axis: `by="store" granularity="month"` puts time on X and the stores on Y. The query is the one `<data-table by="a, b">` already sends: no engine change.
- One measure. The shade goes from the background to `--bic-primary` (ECharts `visualMap`, continuous, its labels in the format of the measure). Values in the cells when there are fewer than 200.
- Labels are sorted as the query returns them (`sort-by`, else the two dimensions A to Z). Say in the docs that day names sort as text: use `isodow(date)` or a dimension that sorts.
- A click filters the first dimension, as `ChartElement.by` does for every chart.

### 5. `<funnel-chart>`

- Two forms. `measures="visits, carts, orders"` with no `by`: one row, each measure a step, in the order written. Or `by="step" measure="users"`: one step per value, biggest first, or in the order of `sort-by`.
- Each step shows its value and its share of the first step ("38 %"); the tooltip adds the share of the step before.
- With `by`, a click filters it. With `measures`, nothing to filter.

### 6. `<waterfall-chart>`

- Same two forms: `measures` with no `by` (a bridge: the first is the start, the others are changes), or `by="month" measure="net_new_customers"` (one change per value, in the order of `by`).
- `total`: a last bar with the sum; `total="Revenue 2026"` names it (default "Total", with `t()`).
- Pure `waterfallSteps(values)` in `chart_shapes.js`: for each step its base, its value and its kind (up, down, total). Drawn as two stacked bar series, the base transparent. Up in `--bic-success`, down in `--bic-error`, start and total in `--bic-primary`.
- With `by`, a click filters it.

### Manifest, validator, documentation

- `src/manifest.js`: the five tags, `kind: 'chart'`, each with an example and a one-sentence summary; new attributes `size`, `color`, `bins`, `bin-width`, `total`. `requires`: `by` on the scatter, the histogram and the heatmap; `measure` or `measures` on the funnel and the waterfall.
- `src/validate.js`: the rules above that the manifest cannot say (two measures on a scatter, `bin-width` without `table`).
- `docs/components.md`: one section per tag under "Charts", each with a live example on the orders table of the docs. `docs/guides/query-engine.md`: "A histogram" under "What each component expects" (the `bins` field, `meta.bins`). `docs/guides/python.md`: `bins` in `validate_spec` and `compile_sql`. `docs/examples/playground/core/system_prompt.md`: one line per tag. `docs/examples/playground/core/semantic_engine.py`: `bins`, so the playground can draw a histogram.
- `CHANGELOG.md`: "Added", one entry for the tags, one for the `bins` field, saying what a server does with it.

## Files

| File | Change |
|---|---|
| `src/components/chart_shapes.js` | New, pure: points, bins, cells, steps, and their checks |
| `src/components/echarts.js` | Five classes, five `customElements.define` |
| `src/connectors/host-bridge.js`, `sql_compiler.js` | `bins` in `sanitizeSpec` and `compileSQL` |
| `python/src/bi_components/spec.py`, `sql.py` | The same |
| `tests/fixtures/validate_spec.json`, `compile_sql.json` | `bins`: kept, refused (0, negative, a name that is not a dimension), compiled |
| `tests/chart_shapes.test.mjs` | New |
| `tests/e2e/pages/chart_types.html`, `tests/e2e/run.mjs` | Each tag renders with no console error in a static page and in the sandbox; a click on a scatter point and a funnel step filters; the bins of a histogram add up to the count of the table |
| `src/manifest.js`, `src/validate.js`, `docs/components.md`, `docs/guides/*.md`, `system_prompt.md`, `semantic_engine.py`, `CHANGELOG.md` | As above |

## Out of scope

- Maps (later: tiles, shapes and their hosts in the sandbox).
- Density and hexbins for a million points (Mosaic); a scatter of raw rows with no `by`.
- Sankey, treemap, radar, box plot, gauge, bullet, calendar heatmap.
- A histogram on dates (use a bar chart with `granularity`), or with bins of unequal width.
- Brushing an interval on a histogram ("Not in the ten" of the [roadmap](second-ten.md)).

## Done when

- The examples of "Goal" render in the three setups.
- A histogram with `table` and the same one with `<source-api>` and the playground engine show the same bars.
- Behind a Host or a server of 1.5, which drop or ignore `bins`, the histogram shows its message, never bars per raw value.
- `npm test` passes with the reference within its budget, or the PR gives the numbers and a proposed budget.

## Rules of the repository

Read `CONTRIBUTING.md` first. What matters most for this task:

- Vanilla ES modules in `src/`, no build step needed to run them, no new runtime dependency. `npm run build` (esbuild, `scripts/build.mjs`) only bundles `src/` into `dist/`.
- A component never builds SQL and never imports a connector. It turns its attributes into a query (`buildQuerySpec` in `src/query_spec.js`), asks `window.dashboard.query(spec)`, and draws `{ rows, meta }`. Keep it that way.
- The same dashboard must work in the three setups: a static page (DuckDB-WASM, `src/connectors/duckdb-wasm.js`), your backend (`<source-api>`, `src/connectors/http-api.js`) and the sandbox (`embedDashboard`, `src/connectors/host-bridge.js` and `iframe-bridge.js`).
- A field added to the query must be accepted by `sanitizeSpec` in `src/connectors/host-bridge.js`, which builds a clean copy and drops what it does not know. Anything that touches the sandboxed frame or the validation of its queries must say which threat it addresses.
- Use the attribute names of [item 1](11-signatures.md) if it is merged; otherwise the current ones.
- Code that can be tested without a browser goes in a pure module (no DOM, no CDN import), as `src/query_spec.js` and `src/format.js` do. `src/components/echarts.js` imports ECharts from a CDN and cannot be imported in Node.
- A change in behaviour comes with a test and a line in `CHANGELOG.md`, under the section of the next version, at the top of CHANGELOG.md.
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

```bash
npm ci && npm run build && pip install -r docs/examples/playground/servers/fastapi/requirements.txt -r docs/examples/playground/servers/streamlit/requirements.txt httpx && python3 -m unittest discover python/tests && python3 -m unittest docs/examples/playground/test_playground.py
```

[Back to the list](second-ten.md)
