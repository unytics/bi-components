---
title: 14 · Chart settings and annotations
search:
  exclude: true
robots: noindex, nofollow
---

# 4 · Chart settings and annotations

Priority 4 of the [roadmap](second-ten.md). Size: M. Better after [item 1](11-signatures.md): it turns `reference-line` and `reference-label` into `reference`, which part 4 extends, and frees room in the components reference. The six parts are independent: one pull request each is fine. Part 6 changes a behaviour.

## Why

Five comparison pages ask for the usual settings of a chart:

- **Values on the marks**: dbt Charts ("value labels on the marks, names of the series beside their lines"), Evidence ("data labels"), Lightdash ("data labels", "totals on stacked bars"), nao ("data labels", "a total series").
- **Axis bounds and a logarithmic axis**: dbt Charts, Evidence, Lightdash, nao.
- **A color per series**: Lightdash, nao.
- **Annotations beyond a reference line**: dbt Charts ("a point or a period with a text"), Evidence ("an area (a promotion), a point with a label").
- **More measures in the tooltip than drawn**: Evidence.
- **A click on a legend that filters**: Mosaic.

Today a chart has `title`, `height`, `hide-axis-names`, `horizontal`, `stacked`, `formats`, `lines`, `right-axis` and `reference-line` + `reference-label` (`series_options` of `Chart` in `src/components/echarts.js`). `generate_html` sets no `label` on a series, builds value axes in `value_axis(index)` with `min` and `max` set only for `stacked="percent"` and to make room for reference lines (`axisBounds` in `src/components/series.js`), takes colors from the palette in order (`palette[k % palette.length]`), draws reference lines as a `markLine` on the first series, and shows in the tooltip only the series drawn. A click on the legend hides a series (the ECharts default), while a click on a bar or a slice filters the page (`mount_chart`).

The components reference has about 570 characters left of its budget of 12,000 (`tests/manifest.test.mjs`). Six settings as six or more attributes each would not fit. This brief adds five attributes, each grouping several settings, and extends one.

## Goal

```html
<bar-chart by="month" breakdown-by="channel" measure="revenue" stacked
           labels="total" colors="Web:#2563eb, Store:#f59e0b"
           tooltip="orders, avg_basket"></bar-chart>

<line-chart granularity="day" measures="revenue, margin_rate" right-axis="margin_rate"
            axis="0..150000, right 0..1" labels="last"
            reference-line="100000" reference-label="Target"
            annotations="2026-03-01..2026-03-15:Spring sale, 2026-06-12:Launch"></line-chart>

<bar-chart by="store" measure="revenue" axis="log" horizontal></bar-chart>
```

## Design

With item 1 merged: `reference="100000:Target"` instead of `reference-line` and `reference-label`, `measure` as a list, `format="margin_rate:pct:right"` instead of `right-axis`. Item 1's `format` words could also carry a color per measure (`format="revenue:eur:#2563eb"`), but `colors` is still needed for the values of `breakdown-by`, which are not measures: keep one attribute.

Parsing goes in pure functions of `src/components/series.js`, tested in `tests/series.test.mjs`; a value that cannot be read throws a message for the author from `checkSeriesOptions`, before any query, as today. The six parts apply to `<bar-chart>`, `<line-chart>`, `<area-chart>` and `<generic-chart>`; `colors`, `labels` and `tooltip` also to `<pie-chart>` and `<doughnut-chart>`. The validator reports them on other tags.

### 1. `labels`: values on the marks

| Value | Drawing |
|---|---|
| `labels` | The value on each bar or point, in the format of its measure, compact (`formatValue(value, format, { compact: true })`). Above a bar, right of a horizontal bar, inside a stacked one. |
| `labels="last"` | Lines and areas: the name of the series and its last value at the end of each line (ECharts `endLabel`), and no legend. |
| `labels="total"` | Stacked bars: the total of each stack above it. A pure `stackTotals(series)` adds the values of each label, as `toPercent` does. |

On a pie, `labels` writes the value and the share in each slice. Above 60 labels on an axis, values are drawn on every second one only, as `showSymbol` already stops at 60.

### 2. `axis`: bounds and scale

`axis="0..120000"`, `axis="..1"` (a maximum only), `axis="log"`, `axis="log 1..1000000"`. With two value axes, a second group for the right one: `axis="0..150000, right 0..1"`. A pure `parseAxis(text)` gives `[{ min, max, log }, { min, max, log }]`.

- Bounds go to `min` and `max` of `value_axis(index)`. A bound written wins over the room made for a reference line (`axisBounds`).
- `log`: `type: 'log'`. A value at or below zero cannot be drawn on it: the component shows an error naming the measure. Refused with `stacked="percent"`.
- The label axis is not concerned: a period is set by the filters.

### 3. `colors`: a color per series

- `colors="revenue:#2563eb, margin_rate:#f59e0b"`: by series name, which is a measure (its name or its alias, as `namesMeasure` reads them), a value of `breakdown-by`, or on a pie a value of `by`. Series not named keep the palette.
- `colors="#2563eb, #f59e0b"`: the palette of this chart, in order.
- A color is `#rgb`, `#rrggbb`, a CSS color name, or `var(--name)`, resolved with `cssColor` (so `var(--bic-success)` follows the theme). Anything else is an error in the component. The color is given to ECharts, which draws on a canvas: it never reaches a `style` attribute.
- The comparison period and the selection keep their rules: dashed, faded.

### 4. Annotations: bands and events

Two kinds, one attribute each, both with the syntax `place:text` and a list separated by commas (`splitList`: a text with a comma goes between quotes, `2026-06-12:'Launch, v2'`).

- **On the value axis**, the reference line takes a range: `reference-line="80000..100000" reference-label="Target zone"` draws a band (`markArea`) instead of a line. With item 1: `reference="80000..100000:Target zone"`.
- **On the label axis**, the new `annotations`: `2026-03-01..2026-03-15:Spring sale` draws a band over that period with its text at the top; `2026-06-12:Launch` a vertical dashed line with the text. On a time axis any date between the ends works; on a category axis the place is a label (`annotations="Paris:Flagship"`). A place not on the axis (filtered out) is skipped without error.
- Drawn like the reference line today: on the first series of the first axis, `silent`, in the color of the text, the bands at 10 % opacity.
- A pure `parseAnnotations(text)` returns `[{ from, to, text }]`.

Annotations read from a query (a table of events) are out of scope.

### 5. `tooltip`: measures shown, not drawn

- `tooltip="orders, avg_basket"`: these measures are added to `metrics` of the query (in `Chart.build_spec`, after `buildQuerySpec`, without duplicates) and shown in the tooltip under the series drawn, each in its format. `buildSeries` gets the drawn measures only; a pure `tooltipRows(rows, labelKey, measures)` gives their values per label.
- The query keeps its shape: more metrics. No engine change. The CSV of `download` has them too (`export_columns` reads `spec.metrics`).
- Refused with `breakdown-by`: the SQL of a breakdown carries one measure (`compileBreakdown` in `src/connectors/sql_compiler.js`). `formats` may name a tooltip measure (`checkSeriesOptions` accepts them).
- The tooltip becomes a `formatter` for the whole axis (`trigger: 'axis'`) when `tooltip` is present.

### 6. A click on a legend filters

When the legend lists values of a dimension (a chart with `breakdown-by`, or a pie), a click on an item filters that dimension instead of hiding the series: it adds or removes the value, as Ctrl + click on a bar. The selected values keep their color, the others fade, in the series and in the legend. When the legend lists measures or the comparison period, a click still hides the series.

- The chart excludes the filter on its `breakdown-by` from its own query, as it already does for `by` (`excludeOwnFilter` in `buildQuerySpec`): it keeps showing every series, with the selection highlighted. This changes what a chart with `breakdown-by="channel"` shows when another component filters `channel`: every channel, the selected ones in color, as a chart `by="channel"` does today. Write it under "Changed" in the changelog.
- How to catch the click is for the implementer to check in ECharts 6: with `selectedMode: false` a legend item may send no event. One way that works with the default mode: listen to `legendselectchanged`, put the legend back with `dispatchAction({ type: 'legendAllSelect' })`, then toggle the filter. Test it in a browser, with the pointer on the legend item.

### Manifest, validator, documentation

- `src/manifest.js`: `labels` (enum: `last`, `total`, or empty), `axis`, `colors`, `annotations`, `tooltip`, one sentence each, in `SERIES_CHART` so they print once in "Shared attributes"; `colors`, `labels`, `tooltip` also on the pies; `reference-line` says it takes a range. Measure the reference before and after. If item 1 or part 0 of [item 3](13-chart-types.md) has not made room, give the numbers in the PR and propose a budget; do not shorten other tags.
- `src/validate.js`: the values it can check without data (`axis`, `labels`, a color, a range of `reference-line` with two numbers).
- `docs/components.md`: a section "Settings of a chart" after "Several measures", with one live example per part; the legend click in "What every component does". `docs/examples/playground/core/system_prompt.md`: one line for `labels`, `axis` and `annotations`. `CHANGELOG.md`: "Added" for parts 1 to 5, "Changed" for part 6.

## Files

| File | Change |
|---|---|
| `src/components/series.js` | `parseAxis`, `parseColors`, `parseAnnotations`, `stackTotals`, `tooltipRows`, ranges in references, the checks |
| `src/components/echarts.js` | Labels, axes, colors, bands and events, tooltip, legend click |
| `src/query_spec.js` | The filter on `breakdown-by` excluded with `excludeOwnFilter` |
| `tests/series.test.mjs`, `tests/query_spec.test.mjs` | Each parser, good and bad values; the excluded filter |
| `tests/e2e/pages/chart_settings.html`, `tests/e2e/run.mjs` | Each Goal example renders with no console error in a static page and in the sandbox; a legend click filters a table on the page and keeps every series of the chart |
| `src/manifest.js`, `src/validate.js`, `docs/components.md`, `system_prompt.md`, `CHANGELOG.md` | As above |

## Out of scope

- Annotations from a query, and annotations a viewer adds.
- Zoom and pan (Evidence), an interval brushed on an axis (Mosaic).
- Bounds and titles of the label axis, a subtitle, an information icon, missing values drawn as zero.
- A type per series beyond bars and lines (Lightdash: points, areas mixed).
- Themes beyond light and dark (dbt Charts).

## Done when

- The examples of "Goal" render in the three setups, and a chart without the new attributes draws as before.
- A wrong value (`axis="zero..10"`, `colors="url(x)"`, `labels="all"`) shows a message naming the attribute, and the validator reports it with its line.
- With `tooltip`, the query has the extra metrics and the tooltip lists them; with `breakdown-by` it is refused.
- A click on a legend value filters the other components, Ctrl not needed, and a second click removes it.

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

[Back to the list](second-ten.md)
