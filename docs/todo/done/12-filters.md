---
title: 12 · Filters and periods
search:
  exclude: true
robots: noindex, nofollow
---

# 2 · Filters and periods

Priority 2 of the [roadmap](second-ten.md). Size: L. Better after [item 1](11-signatures.md), which renames the filter tags. Seven parts, in four pull requests that merge one by one: **A** (parts 1 and 2, and the bug), **B** (parts 3 and 4), **C** (part 5, the filter format, no new tag), **D** (parts 6 and 7, after C).

## Why

Every comparison page lists filters that BI Components does not have:

- **Calendar periods.** Evidence ("last month", "this quarter", "previous year"), Lightdash ("the previous complete month", "period to date"), dbt Charts (`last_12_months`, `previous_3_quarters`), Rill (previous complete months). `range_of` in `DateRangeFilter` (`src/components/filters.js`) knows `all`, `<N>d`, `mtd` and `ytd` only.
- **A measure chosen by the viewer.** nao ("a revenue / orders / margin switch above a chart"), Rill ("pick the measure a chart shows"). `buildQuerySpec` (`src/query_spec.js`) follows a page option for `granularity` and `compare` (its `choice()` helper), never for the measure.
- **A search in a long list, and lists that depend on each other.** Evidence, Streamlit, nao, dbt Charts, Mosaic (completion from a column). `UiFilter.init` draws a native `<select>`, and `load_choices` asks the values with `filters: null`.
- **Filters that are not equalities.** A slider or a number range (Evidence, Streamlit, Mosaic with bounds read from the data, dbt Charts), a text field or "contains" (Evidence, Streamlit, nao, Rill, Lightdash's operators). Today a filter is a value or a list of values everywhere: `filters.set` in `src/dashboard.js`, `sanitizeFilters` and `restrictFilters` in `src/connectors/host-bridge.js`, `whereClause` in `src/connectors/sql_compiler.js`, their ports `sanitize_filters`, `restrict_filters` and `_where_clause` in `python/src/bi_components/`, and `encodeState` / `decodeState` in `src/url_state.js`.
- **A filter required before the dashboard shows.** Lightdash, Rill, dbt Charts. Nothing in BI Components holds a component back.

The [first brief](07-filters-first-brief.md) designed parts 1 to 4 and was not built. Since then `src/periods.js` exists (`previousRange`, used by `<score-card compare>` with `table`), `<url-state>` gives filters a value before their `default`, and `FilterElement` rebuilds its control when an attribute changes (`watchAttributes`). The rest of `filters.js` has not changed, and the bug it describes is still there: `update()` runs from `dashboard.subscribe` before `init()` has built the control.

## Goal

```html
<date-range-filter presets="last_month, this_quarter, last_quarter, ytd, last_year, all" default="last_month"></date-range-filter>

<ui-filter option="metric" type="segmented" options="revenue:Revenue, orders:Orders, margin_rate:Margin" default="revenue"></ui-filter>
<line-chart measure-option="metric" granularity="month"></line-chart>

<ui-filter dimension="store" searchable required label="Store"></ui-filter>
<ui-filter dimension="city" depends-on="country"></ui-filter>

<ui-filter dimension="amount" type="range" table="orders" step="10" format="eur"></ui-filter>
<ui-filter dimension="customer_name" type="text" label="Customer"></ui-filter>
```

## Design

With item 1 merged, write `<value-filter>`, `<option-filter>`, `<period-filter>`, `choices` and `time` instead of `<ui-filter dimension>`, `<ui-filter option>`, `<date-range-filter>`, `options` and `granularity`. The design does not change.

### 1. Calendar periods (PR A)

As in the first brief, part 1, with no change: a pure `presetRange(preset, today)` in `src/periods.js`, called by `range_of`; the presets `today`, `yesterday`, `wtd`, `last_week`, `this_month`, `last_month`, `qtd`, `this_quarter`, `last_quarter`, `this_year`, `last_year` and `<N>m`, in UTC from `max` or today, weeks from Monday; labels in English and French with `t()`; a label in the attribute (`presets="last_month:Previous month"`); an unknown preset skipped with a `console.warn`. The default list does not change. Use `shiftMonths` of `periods.js` for `<N>m` and `last_month`. Item 1 may rename the presets: follow it.

### 2. `measure-option`, `by-option`, `breakdown-by-option` (PR A)

As in the first brief, part 2. Resolve the three at the top of `buildQuerySpec`, before `rawMeasures` and `dimensions` are read. `ChartElement.by` (`src/components/base_chart.js`) returns the resolved dimension, so a click filters the dimension shown. Add `measure-option` to the `requires` group of `measure` in `src/manifest.js`. With item 1, `measure` takes a list: the option may hold one (`options="revenue, orders"` is two choices; a choice of two measures is out of scope).

### 3. `searchable` (PR B)

As in the first brief, part 3: a text input with a list under it (roles `combobox` and `listbox`), filtered on the label ignoring case and accents, arrows, Enter and Escape, chips with `multiple`, 200 matches drawn at most.

### 4. `depends-on` (PR B)

As in the first brief, part 4: `load_choices` carries the current filters on the named dimensions (`*`: every other filter and the period), `reloads_on` reloads on their change, a value no longer offered is cleared once. Since part 5 changes what a filter value is, carry the filter as it is (a range on `amount` narrows the stores offered too).

### 5. A filter is a value, a list, or a condition (PR C)

The format of `filters` in a query, today `{ dimension: value }` or `{ dimension: [values] }`, takes a third form: an object with exactly one key, the operator.

| Filter | Meaning | SQL written by `whereClause` |
|---|---|---|
| `"Web"`, `["Web", "Store"]` | Equal to, one of (unchanged) | `channel = 'Web'`, `channel in (...)` |
| `{ "between": [10, 100] }` | From 10 to 100, both included. One end may be `null`: `[10, null]` is "at least 10". Numbers, or two `YYYY-MM-DD` dates. | `amount between 10 and 100`, `amount >= 10` |
| `{ "contains": "dup" }` | The text contains this, ignoring case | `contains(lower(cast(name as varchar)), lower('dup'))` |

One key in the same object, rather than a second field of the query (`conditions`): a dimension has one filter whatever its shape; the code that reads filters (`applicableFilters`, the selection in the address, the Host state) keeps one place to look; and a server written for 1.x fails loudly on an object instead of ignoring a new field and returning rows the viewer did not ask for. `sanitizeFilters` of 1.5 refuses objects, so an old Host refuses a new frame. Operators other than these two (starts with, not in, greater than on a measure) are out of scope; the format leaves room for them.

Change, in this order, with the shared cases in `tests/fixtures/filters.json` and `compile_sql.json` read by both test suites:

1. **`sanitizeFilters` / `sanitize_filters`**: accept an object with one key, `between` (a list of two, each a finite number, a `YYYY-MM-DD` string or `null`, not both `null`, both of the same type) or `contains` (a string of 1 to 256 characters). Anything else: the error of today. Threat: a frame sending a large or nested object, or an operator the compilers do not know; both are refused before `resolveQuery`.
2. **`restrictFilters` / `restrict_filters`**: on a dimension the user is limited on, a condition is evaluated against the allowed values, in the library, and replaced by the list of those that pass (`contains`: lower case, `between`: numbers or ISO dates compared as such). None pass: "Access denied", as today. A condition can then never widen what the rights allow, and the server sees a plain list there. Threat: a `between` or `contains` reaching rows outside the scope.
3. **`whereClause` / `_where_clause`**: the SQL of the table above, values through `literal()` as today. The column part does not change (a word, or an expression in parentheses).
4. **`src/dashboard.js`**: `isEmpty` treats `{ contains: "" }` and `{ between: [null, null] }` as no filter. `toggle` on a dimension that holds a condition starts from an empty selection (a click replaces a range).
5. **Highlights**: `echarts.js` (`selection` in `generate_html`), `datatable.js` and `UiFilter.update` read `[].concat(filters.get(by))`. Ignore a condition there: only equalities highlight.
6. **`src/url_state.js`**: `f.amount=json:{"between":[10,100]}` and `f.name=json:{"contains":"dup"}`. `decodeValue` accepts these two shapes only, with the limits above; anything else is dropped as today.
7. **Servers that answer named measures**: the example of `docs/guides/your-server.md` (the loop over `filters.items()`), `docs/examples/playground/core/semantic_engine.py` and `docs/examples/sandbox-semantic-layer/mock_semantic_backend.js` handle both operators. `docs/guides/your-server.md`: the `filters` row of the table, and a sentence in "What your server must check": a server that does not handle a condition refuses it.

This part adds no attribute and no tag. It merges alone, and changes nothing for a page that never sends a condition.

### 6. `type="range"` and `type="text"` on `<ui-filter dimension>` (PR D)

- **`type="range"`**: two number inputs (from, to) over a slider with two thumbs (two `<input type="range">` stacked, styled in `CSS` at the top of `filters.js` with the theme variables). It sets `{ between: [from, to] }`; an end left at its bound is `null`. The query leaves on `change` (thumb released, Enter, blur), never on each `input` event. Attributes: `min`, `max`, `step`, `format` (the labels, as `formatValue` writes them). With `table` and no `min` or `max`, the bounds are read with one query `{ table, metrics: ["min(amount)", "max(amount)"], dimensions: [], filters: null, date_range: null }`, which `compileSQL` and `checkExpression` already accept. Without `table`, `min` and `max` are required: the control shows an error naming them, and the validator reports it.
- **`type="text"`**: one text input. It sets `{ contains: text }` 400 ms after the last key, or on Enter; an empty text removes the filter. A clear button inside the field.
- `default`: `default="10, 100"` for a range, `default="dup"` for a text.
- Neither type reads `options`, `multiple` or `searchable`; the validator reports them.

### 7. `required` (PR D)

`required` on `<ui-filter dimension>` or `<date-range-filter>`: while that filter has no value, the components of the page do not query. They show "Choose a store to see the data" (`t()`, with the `label` of the filter) in a new state `waiting` of `set_state` (`dataset.state = "waiting"`), which counts as a first render so `dashboard.ready()` is not held back.

- The dashboard keeps the list: `dashboard.filters.require(key, label)` and `missing()`, in `src/dashboard.js`. `key` is a dimension, or `"period"`.
- `installDashboard` reads the required filters of the document before anyone queries, as it reads `<url-state>` today; `FilterElement.connectedCallback` calls `require` too (a filter added later), `disconnectedCallback` removes it. A change emits `filters`, so waiting components render again.
- `ChartElement.render` checks `missing()` first. A component whose `by` is the required dimension is not held back: it is one way to choose. Filters still load their values, and a script's `dashboard.query` is not blocked.
- A `default` or an address from `<url-state>` satisfies it.
- Not an access rule: a server must not rely on it. Rights are row-level filters.

### The bug, on the way (PR A)

As in the first brief: two `<ui-filter dimension>` with `default` log `TypeError ... reading 'querySelectorAll'` (or `'options'`), because the subscription in `FilterElement.connectedCallback` calls `update()` while `init()` awaits `load_choices`. Reproduce it in a browser test first, then skip `update()` until the control is built (`reload()` calls it at the end).

### Manifest, validator, documentation

- `src/manifest.js`: on `<ui-filter>`, `searchable`, `depends-on`, `required`, `min`, `max`, `step`, `format`, and `range`, `text` in `type`; on the charts, values and tables, the three `*-option`; on `<date-range-filter>`, `required`, and the presets in the description. The reference has about 570 characters left of its 12,000 (`tests/manifest.test.mjs`): describe the three `*-option` in one line, keep descriptions to one sentence, and measure before and after. If item 1 is merged it should have freed room; if not, say the count in the PR.
- `src/validate.js`: `min` and `max` required for `type="range"` without `table`; attributes a type does not read.
- `docs/components.md`: sections "Period", "Dimension filter" (range and text with live examples), "Option of the page" (the measure switch), and `required`. `docs/examples/playground/core/system_prompt.md`: the presets, the measure switch, the range. `CHANGELOG.md`: "Added" for the tags and attributes; "Changed" for the filter format, with what a server must do.

## Files

| File | Change |
|---|---|
| `src/periods.js` | `presetRange` |
| `src/query_spec.js`, `src/components/base_chart.js` | `*-option`; the state `waiting` |
| `src/components/filters.js` | Presets, `searchable`, `depends-on`, `range`, `text`, `required`, the bug |
| `src/dashboard.js` | Empty conditions, `toggle`, `require` and `missing`, required filters read at install |
| `src/connectors/host-bridge.js`, `sql_compiler.js` | `sanitizeFilters`, `restrictFilters`, `whereClause` |
| `python/src/bi_components/spec.py`, `sql.py` | The same three |
| `src/url_state.js` | Conditions in the address |
| `src/components/echarts.js`, `datatable.js` | Conditions never highlight |
| `tests/fixtures/filters.json`, `compile_sql.json` | Conditions: accepted, refused, restricted, compiled (both languages) |
| `tests/periods.test.mjs`, `query_spec.test.mjs`, `dashboard.test.mjs`, `url_state.test.mjs` | Presets on a Monday, a 31 March, a 1 January, a 29 February; options; empty conditions, `missing()`; the address |
| `tests/e2e/pages/filters.html`, `tests/e2e/run.mjs` | Measure switch; keyboard in a searchable list; cities after a country; a range in a static page and in the sandbox; a required filter, then a value |
| `docs/guides/your-server.md`, `query-engine.md`, `python.md`, the two example servers | The new filter format |
| `src/manifest.js`, `src/validate.js`, `docs/components.md`, `system_prompt.md`, `CHANGELOG.md` | As above |

## Out of scope

- Filters on a measure (revenue above 1,000: a `having`), excluded values, a pasted list, starts with (Rill, Lightdash).
- A filter builder with several conditions on one dimension (Evidence).
- An interval brushed on a chart (Mosaic): it would set a `between`, but it is a selection on a chart ("Not in the ten" of the [roadmap](second-ten.md)).
- A single date input, radio buttons, a calendar of two months, fiscal years, weeks starting on Sunday.
- Text completion from a column in `type="text"`: `searchable` covers a list.

## Done when

- The examples of "Goal" work in the three setups.
- `last_month` on 31 March gives 1 to 28 or 29 February.
- A range on an allowed dimension of the playground narrows the rows; the same range on a dimension limited by row-level filters never shows a value outside the scope, in JavaScript and in Python, with the same fixtures.
- A query built by 1.5 gives the same SQL as before.
- A required filter: no query leaves before it has a value, and a link with the value shows the data at once.
- The searchable filter can be used with the keyboard alone.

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
