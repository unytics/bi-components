---
title: 16 · Table cells and columns
search:
  exclude: true
robots: noindex, nofollow
---

# 6 · Table cells and columns

Priority 6 of the [roadmap](second-ten.md). Size: L. Better after [item 1](11-signatures.md). [Item 5](15-pivot-table.md) changes the same files (`datatable.js`, `table_helpers.js`): merge one before starting the other. The five parts are independent: one pull request each is fine.

## Why

Six comparison pages ask for more in the cells of a table:

- [dbt Charts](../../compare/reports-as-code.md#dbt-charts): "Sparklines in cells, links per cell, conditional formats with rules, frozen columns."
- [Evidence](../../compare/reports-as-code.md#evidence): "A sparkline in a cell. Conditional colors for a row. A link per row, images, groups of columns, frozen columns."
- [Lightdash](../../compare/bi-tools.md#lightdash): "Conditional formats on rules: a color when a value is above a threshold, on a cell or a key figure. Frozen columns, hidden columns."
- [nao](../../compare/assistants.md#nao): "Conditional formats in a table. BI Components has three fixed cell formats."
- [Rill](../../compare/bi-tools.md#rill): "Column widths, wrapping, alignment and a label per column. Conditional formats by rules."
- [Streamlit](../../reference/python.md#streamlit-alone-or-with-bi-components): "Column types: a link, an image, a sparkline. Pinned columns."

What BI Components does today:

- `formats` on `<data-table>` takes, per column, a number format and a cell format: `formats="Revenue:eur:bar, Price:heatmap, Growth:pct:delta"`. `parseColumnFormats` (`src/format.js`) reads the words of an entry from the end: a word of `CELL_FORMATS` (`bar`, `heatmap`, `delta`) is the cell format, any other word the number format. `cell_look` in `src/components/datatable.js` turns them into a class and a style; `columnScale`, `barOf` and `shareOf` (`src/components/table_helpers.js`) measure bars and shades on the rows loaded.
- `<score-card>` (`src/components/score_cards.js`) colors only its badge (`good="up|down|none"`). Its `format` may be a spreadsheet pattern (SSF), read by `format()` at the top of the file.
- `<score-card>` draws a sparkline with a third query (`extra_specs`, `sparkline-granularity` or `sparkline-by`), drawn by `sparklinePoints` (`src/components/sparkline.js`).
- A row is clickable: it filters the page on the first dimension. There are no links. A sandboxed frame (`sandbox="allow-scripts"`, set in `embedDashboard`, `src/connectors/host-bridge.js`) cannot open a page: no `allow-popups`, no `allow-top-navigation`.
- Labels already exist: an alias in table mode (`sum(revenue) as "Chiffre d'affaires"`, read by `splitAlias` in `src/query_spec.js`), `meta.labels` from the server otherwise. They are not documented for tables.
- Column widths come from the browser. The header is sticky at the top; no column is sticky at the left.

## Goal

```html
<data-table table="orders" by="store" measures="sum(revenue) as Revenue, sum(margin) / sum(revenue) as Margin_rate"
            formats="store:14em, Revenue:eur:sparkline, Margin_rate:pct:bad<0.1:good>=0.3"
            sparkline-by="date_trunc('month', date)"
            link="https://shop.example.com/stores/{store}"></data-table>

<score-card measure="margin_rate" format="pct:bad<0.1:warn<0.2:good>=0.3"></score-card>
```

## Design

The reference for a model has a budget (`REFERENCE_BUDGET = 12000` in `tests/manifest.test.mjs`) and about 570 characters left. So: new words in `formats` rather than new attributes. This item adds one attribute name (`link`) and gives `<data-table>` two names `<score-card>` already has (`sparkline-granularity`, `sparkline-by`). With [item 1](11-signatures.md) merged, the words go in `format` (`format="Revenue:eur:sparkline"`), and `sparkline="month"` replaces the two sparkline attributes.

### 1. Rules: a color when a value crosses a threshold

- A new kind of word in an entry of `formats`: `<level><operator><number>`, with `level` among `good`, `bad`, `warn`, and `operator` among `<`, `<=`, `>`, `>=`, `=`. Several per column; the first that matches wins: `Margin_rate:pct:bad<0.1:warn<0.2:good>=0.3`.
- The colors are theme variables: `good` is `--bic-success`, `bad` is `--bic-error`, `warn` a new `--bic-warning` (amber, with a dark-theme value; add it next to the others in `src/dashboard.js`, `var(--color-warning, ...)` as they do, and to `docs/guides/customization.md`). The cell gets the color on its text and 14 % of it as background, as the badge of `<score-card>`.
- A rule compares the raw value, not the formatted text. A rule is absolute, so it applies to the total row too (unlike `bar` and `heatmap`). A rule wins over the colors of `delta`.
- `parseColumnFormats` returns `rules: [{ level, operator, value }]` for each entry. Put the matching in a pure function `ruleOf(value, rules)` in `src/format.js`.
- On `<score-card>` and `<simple-value>`: the same words after the format, `format="pct:bad<0.1"`. Only trailing words that match the rule pattern are taken off; what is left is the format, so an SSF pattern with a colon (`h:mm`) still works. The value gets the color.
- Charts are out of scope: a bar colored by a threshold is another design.

### 2. `sparkline`: a line in a cell

- A new cell format: `formats="Revenue:eur:sparkline"`. It adds a column after the measure, with no header text, drawn with `sparklinePoints` in an inline SVG of 80 × 20 pixels, stroke `--bic-primary`.
- The time step comes from `sparkline-granularity` (named measures; without a value it follows the `date_granularity` option, as on the card) or `sparkline-by` (with `table`, an SQL expression). With `table` and no `sparkline-by`, the component shows an error: "sparkline needs sparkline-by with table".
- One more query, sent after the rows arrive: the query of the table with the time step added (`date_granularity`, or `sparkline-by` at the end of `dimensions`), no attribute, no limit, sorted on time, and a filter on the first dimension with the values of the rows loaded (at most 500; rows beyond get no line). Key `${uid}:sparkline`. One query for every row, not one per row. If it fails, the column stays empty.
- `search`, `page-size` and the CSV ignore the sparkline column.

### 3. `link`: a link per row

- `link="https://shop.example.com/stores/{store}"`: a template; each `{column}` is replaced by the value of that column in the row, passed through `encodeURIComponent`. The column named first in the template (here `store`) shows its value as a link. The rest of the row still filters the page on a click.
- Only `https:`, `http:` and addresses relative to the page. Anything else (`javascript:`, `data:`) is not drawn as a link, and the validator reports it.
- Static page and `<source-api>`: an `<a href target="_blank" rel="noopener noreferrer">`.
- Sandbox: the frame cannot open a page. It asks its Host with a new message `OPEN_REQ { url }`, as `DOWNLOAD_REQ` does for files (`src/connectors/iframe-bridge.js`). `dashboard.open(url)` exists only when the Host said it accepts links in `capabilities` of `STATE_SYNC`; without it, the value is drawn as text. New option of `embedDashboard`: `links`, off by default: a list of address prefixes (`['https://shop.example.com/']`) or a function called with each URL. The Host checks the URL against it, opens it with `window.open(url, '_blank', 'noopener,noreferrer')`, and accepts at most one per second. Threat addressed: a dashboard written by a model, or a value in the data, that sends the viewer to a page of its choice, or puts the data the viewer sees in the address of another site. A click in the frame activates the Host page too (user activation is shared with ancestors), so the browser lets it open the tab: prove it in a browser test.

### 4. Frozen dimensions

- No attribute: when the table is wider than its box, the columns of `by` stay in view while it scrolls sideways (`position: sticky; left: ...`, offsets measured after drawing). The header cell at the corner stays above the others.
- Nothing changes for a table that fits its box, which is every table today. Pivots of [item 5](15-pivot-table.md) are the wide tables this is for.

### 5. Widths and labels

- A width is a word of `formats` too: a number with `em`, `rem`, `ch`, `px` or `%` (`store:14em`). It sets the width of the column; long text wraps, as it does now.
- Labels: no new attribute. Document what works today: an alias in table mode, quoted when it has spaces (`sum(revenue) as "Chiffre d'affaires"`), and `meta.labels` from the server.

### Manifest, validator, docs

- `src/format.js`: `CELL_FORMATS` gets `sparkline`. Rule words and widths are read by `parseColumnFormats`, not listed there.
- `src/manifest.js`: `link`, `sparkline-granularity`, `sparkline-by` on `data-table`; a few words in the descriptions of `tableFormats` and `valueFormat`. Count the characters of the reference before and after.
- `src/validate.js`, `checkFormats`: accept rule words and widths, report a rule with an unknown level or a number that is not one (`bad<ten`), and a width with an unknown unit. Report `link` with a scheme other than http(s), and a `{column}` that is not a column of the table.
- `docs/components.md`: "Data table" (rules, sparkline, link, widths, labels, frozen dimensions) and "Score card" (rules). `docs/guides/model-in-your-app.md` and `docs/guides/security.md`: the `links` option. `docs/examples/playground/core/system_prompt.md`: one line for rules.

## Files

| File | Change |
|---|---|
| `src/format.js` | `parseColumnFormats` reads rules and widths; `ruleOf` |
| `src/components/datatable.js` | Rules, sparkline column, link, sticky columns, widths |
| `src/components/score_cards.js` | Rules on the value |
| `src/connectors/iframe-bridge.js`, `host-bridge.js` | `OPEN_REQ`, `dashboard.open`, the `links` option |
| `src/connectors/duckdb-wasm.js`, `http-api.js`, `src/dashboard.js` | `dashboard.open` in a page |
| `src/dashboard.js` | `--bic-warning`, light and dark |
| `tests/dashboard.test.mjs` | Parsing of rules and widths (next to the tests of `parseColumnFormats`), `ruleOf` |
| `tests/host_bridge.test.mjs`, `tests/iframe_bridge.test.mjs` | Links refused without the option, outside the prefixes, too often |
| `tests/e2e/pages/data_table.html`, `export_host.html`, `tests/e2e/run.mjs` | Colors of a rule, a sparkline per row, a link opened from a sandboxed frame, a column frozen while scrolling |
| `src/manifest.js`, `src/validate.js`, `tests/validate.test.mjs` | As above |
| `docs/components.md`, `docs/guides/customization.md`, `docs/guides/model-in-your-app.md`, `docs/guides/security.md`, `docs/examples/playground/core/system_prompt.md` | As above |
| `CHANGELOG.md` | One entry under "Added" |

## Out of scope

- Images in cells, groups of columns, hidden or reordered columns.
- A color for a whole row (Evidence). Rules color one cell.
- Rules on charts.
- A link on several columns of one row.

## Done when

- The two examples of "Goal" work in the three setups; in the sandbox, the link works only with the `links` option and a matching prefix.
- `bad<0.1` colors a cell of 0.05 and not one of 0.1, in light and dark themes.
- A sparkline column sends one query for the whole table.
- A table and a card without the new words render as before.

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
