---
title: 18 · A whole dashboard on paper
search:
  exclude: true
robots: noindex, nofollow
---

# 8 · A whole dashboard on paper

Priority 8 of the [roadmap](second-ten.md). Size: L, in three parts, one pull request each: print (M), print in the sandbox (M), Excel (S). Better after [item 1](11-signatures.md), whose names it uses if merged. It builds on the download button of 1.5.0.

## Why

Five comparisons ask for it. dbt Charts renders a whole board as PDF, PNG or SVG, on the server. Evidence has an Excel export and "a page that prints well: page breaks, blocks kept together, content for print only". Lightdash exports Excel and a PDF of a dashboard. nao exports a story to PDF. Rill exports a canvas as PDF or Excel. The "What X has that BI Components does not" sections of `docs/compare/reports-as-code.md#dbt-charts`, `evidence.md`, `lightdash.md`, `nao.md` and `rill.md` list it.

What exists today:

- `download` (attribute on every chart, key figure and table) saves one component as CSV or PNG. `ChartElement.download_file` (`src/components/base_chart.js`) builds the content with `export_csv()` (`toCsv` of `src/export.js`) or `export_png()` (`src/components/echarts.js`, `chart.getDataURL`), then calls `dashboard.download({ name, type, content })`.
- In a page, the connector saves the file with `saveFile` (`src/export.js`). In a sandboxed frame, `iframe-bridge.js` posts `DOWNLOAD_REQ`; `HostBridge` (`src/connectors/host-bridge.js`) ignores it unless the Host passed `downloads`, then rebuilds the file with `sanitizeDownload` (type `text/csv` or `image/png` only, name and extension rebuilt by `fileName`, 20 MB at most, cells protected again by `sanitizeCsv`) and rate-limits it (one per second, five per minute).
- Nothing prints well. A chart is an ECharts canvas: printed as a bitmap at screen size, cut or blurred. A `<data-table>` with `max-height` or `page-size` prints its scroll box or one page. The download button and the search box print. A dark dashboard prints light text on a white sheet (browsers drop backgrounds).
- A sandboxed dashboard cannot be printed at all. `embedDashboard` gives the frame a fixed height (`height: 100%`), and browsers print an iframe as one block, cut at the end of the first sheet. The frame cannot call `window.print()` either: `sandbox="allow-scripts"` has no `allow-modals`, on purpose.

## Goal

A dashboard author writes nothing new for print. Ctrl+P on a page gives every chart as a vector drawing at the width of the sheet, every row loaded in each table, no buttons, a light theme, and components kept whole on a sheet. "Save as PDF" in the print dialog gives the PDF.

```html
<data-table by="store" measures="revenue, margin_rate" download="csv, xlsx"></data-table>
<div class="print-only">Figures as of the date printed below.</div>
<section class="page-break">...</section>
```

A Host of the sandbox prints with its own button:

```js
const dashboard = embedDashboard(container, { html, resolveQuery, print: true, downloads: true });
printButton.onclick = () => dashboard.print();
```

## Design

### 1. Print in a page (setups 1 and 2)

**Print styles of the components.** Add an `@media print` block to `BASE_CSS` in `base_chart.js`: `:host { break-inside: avoid; }`, `.bic-download { display: none; }`. In `datatable.js`: no `max-height`, no sticky header or footer, the search box and the page buttons hidden, and every loaded row drawn (the rows of `pageOf` are a screen thing; `limit` still bounds what was asked). `<thead>` repeats on each sheet by itself once the table is out of its scroll box. In `filters.js`: a filter prints as text, "Region: North, South", "Period: 1 Jan 2026 – 31 Mar 2026", not as a control.

**Print styles of the page.** `createDashboard` (`src/dashboard.js`) already adds `<style id="bic-theme">` to the page. Add to it, under `@media print`: the light values of the `--bic-*` variables whatever the theme; `.page-break { break-before: page; }`; `.print-only { display: none; }` on screen and shown in print; `.no-print { display: none; }` in print. These three classes are the whole vocabulary: document them, add them to `system_prompt.md`. They are classes, not attributes: nothing in `src/manifest.js` (the validator does not read classes).

**Charts redrawn at print size.** A new module `src/print.js` listens to `beforeprint` and `afterprint` on `window` (and `matchMedia('print')` for Safari). On `beforeprint`, each chart that is `ready` draws its current option a second time with ECharts server-side rendering: `echarts.init(null, null, { renderer: 'svg', ssr: true, width, height })`, `setOption(option with animation: false and the light theme)`, `renderToSVGString()`. `width` is the width of the component, at most 720 px (an A4 or Letter sheet with margins); `height` keeps the ratio. The SVG goes in a `<div class="bic-print-figure">` of the shadow DOM, shown only in print, with `width: 100%; height: auto`: a vector drawing scales to the sheet without blur. On `afterprint` it is removed. `beforeprint` handlers are synchronous and so is `renderToSVGString`: the drawing is ready before the browser lays out the sheets. Put the work in a method `print_figure()` of `EChartsElement`, and keep in `print.js` only the listener and the loop over components (a component registers itself in `connectedCallback`, as it does for the resize observer). A custom chart (a script calling `window.echarts.init`) prints as its canvas: say so in `docs/guides/custom-charts.md`.

**Score cards and sparklines** are HTML and SVG already: only the light colours.

### 2. Print in the sandbox, by the Host

A frame cannot print itself without `allow-modals`, which would also give a dashboard `alert` and `prompt`: a dashboard written by a model could ask the viewer for a password. So the frame never prints. It gives the Host a **snapshot**: a static copy of itself with no script, and the Host prints that copy in a frame of its own.

- New Host option `print` in `BRIDGE_OPTIONS` (`false` by default, as `downloads`). `STATE_SYNC` then carries `capabilities: { downloads, print }`.
- New method `print()` on the handle `embedDashboard` returns. It posts `PRINT_REQ` to the frame, waits for `PRINT_RES` (10 s at most), builds the print document, and prints it.
- In the frame (`iframe-bridge.js`): on `PRINT_REQ`, wait until no component is `loading` (5 s at most), call `print_html()` on each component, and serialize the document: the `<style>` elements of the head and the body (the playground's Tailwind writes its CSS in a `<style>` at run time), then the body, with each component replaced by its `print_html()`: the SVG of section 1 for a chart, a plain `<table>` of the loaded rows with formatted values for a table, the inner HTML of the shadow root for a key figure, the text of section 1 for a filter. Post `PRINT_RES { html }`. A `PRINT_REQ` without the `print` capability is ignored.
- In the Host, a pure function `buildPrintDocument({ html, css, styles })` in `host-bridge.js`:
  - parses `html` with `DOMParser` (inert: nothing runs) and keeps only an allowlist of elements (text, layout, tables, lists, headings, `svg` and its drawing elements, `img` with a `data:` address, `style`) and of attributes (`class`, `style`, `colspan`, `rowspan`, the drawing attributes of SVG, `aria-*`). It drops every `on*` attribute, `<script>`, `<meta>` (a `refresh` would navigate the frame to an address carrying the data), `<base>`, `<link>`, `<form>`, `<iframe>`, `<object>`, `<embed>`, `<foreignObject>`, and any `href`;
  - writes a document with the CSP `default-src 'none'; style-src 'unsafe-inline' <styles of the Host's resources>; img-src data:; font-src data:; form-action 'none'; base-uri 'none'; script-src 'sha256-<hash>'`, where the hash is that of the one script of the Host in it: `addEventListener('message', (e) => e.data === 'print' && print())`.
- The Host puts the document in a new `<iframe sandbox="allow-scripts allow-modals">`, out of sight (`position: fixed; left: -10000px; width: 210mm`), waits for its `load`, posts `'print'`, and removes it on `afterprint` or after 60 s. The only script that can run in it is the Host's; the copy of the dashboard has none. Printing this frame prints its whole document, on as many sheets as needed.
- Threats, to write in `docs/guides/security.md`: a dashboard that prints by itself (it cannot: only `dashboard.print()` of the Host starts it); a snapshot that runs code (no script passes the CSP and the allowlist); a snapshot that sends data out (no network in the CSP, no `<meta>`, no link, no form); a very large snapshot (refused above 20 MB, as a download).
- Ctrl+P on the Host page still prints the frame cut at its height. Say in `docs/guides/sandbox.md` that a Host offers a print button.

**PDF.** In every setup, the PDF is "Save as PDF" in the print dialog. A PDF made on a server, for an e-mail, is out of scope; `docs/guides/backend.md` gets a short recipe: open a page of setup 1 or 2 in Playwright and call `page.pdf()`, which uses the same print styles.

### 3. Excel: `download="xlsx"`

An `.xlsx` file is a ZIP of a few XML files. A writer of one sheet needs no library: about 200 lines in a pure module `src/xlsx.js`.

- `toXlsx({ columns, rows })` returns a `Promise<Uint8Array>`. `columns` is `[{ key, label, format }]`, `rows` a list of objects. Files: `[Content_Types].xml`, `_rels/.rels`, `xl/workbook.xml`, `xl/_rels/workbook.xml.rels`, `xl/styles.xml`, `xl/worksheets/sheet1.xml`. Strings as inline strings (`t="inlineStr"`), so no shared strings table; a bold header row; a frozen first row; a column width from the longest text (capped at 60).
- Values: a number is a number cell; `YYYY-MM-DD` is a date (a serial number with a date format); a boolean is a boolean; anything else is text. A text cell is never a formula in an xlsx (a formula needs an `<f>` element, which the writer never writes), so no apostrophe is needed: `=1+1` is text, `-12` is a number.
- Number formats from `meta.formats` or the `formats` of the tag: `eur` → `#,##0.00 "€"`, `pct` → `0.0%`, `int` → `#,##0`, `dec` → `#,##0.00`; a spreadsheet pattern of a key figure (`#,##0`) is used as it is, after escaping for XML.
- The ZIP: a CRC-32 table, local headers, a central directory. Deflate with `CompressionStream('deflate-raw')` (browsers and Node 18+), or store when it is missing. Bound: 1,048,576 rows and 16,384 columns (Excel's limits).
- The component: `export_formats` gains `xlsx` everywhere `csv` is. The content passed to `dashboard.download` is the table as JSON (`{ columns, rows }`), type `XLSX` (`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`), and whoever saves builds the file: `saveFile` in a page calls `toXlsx`.
- The Host never takes a ZIP from the frame: a ZIP may hold macros, external links or objects that Excel opens. `sanitizeDownload` accepts the type `XLSX` with a JSON content, checks it (cells are strings of 32,767 characters at most, numbers, booleans or null; the limits above; 20 MB), and builds the file with `toXlsx`. `EXTENSIONS` gains `xlsx`.
- `download` alone now offers `xlsx` too: the menu has three entries on a chart. Say it in the changelog. With item 1, nothing else changes: `download` keeps its name.

## Files

| File | Change |
|---|---|
| `src/print.js` | New: the listeners, the loop over components |
| `src/xlsx.js` | New, pure: `toXlsx`, CRC-32, ZIP |
| `src/export.js` | `XLSX`, `EXTENSIONS`, `saveFile` builds an xlsx |
| `src/dashboard.js` | Print rules in `#bic-theme` |
| `src/components/base_chart.js` | `@media print`, `print_html()`, `xlsx` in `export_formats` |
| `src/components/echarts.js` | `print_figure()`, SVG server-side rendering |
| `src/components/datatable.js`, `filters.js`, `score_cards.js` | Print styles, `print_html()` |
| `src/connectors/iframe-bridge.js` | `PRINT_REQ`, `PRINT_RES`, `capabilities.print` |
| `src/connectors/host-bridge.js` | `print` option, `dashboard.print()`, `buildPrintDocument`, xlsx in `sanitizeDownload` |
| `src/manifest.js` | `xlsx` in the description of `download`. Budget of the reference: 12,000 characters, `tests/manifest.test.mjs` |
| `tests/xlsx.test.mjs` | Unzip the file in the test (a small reader, or `node:zlib`'s `inflateRawSync`): XML well formed, numbers, dates, `=1+1` as text, accents, formats |
| `tests/host_bridge.test.mjs` | `buildPrintDocument` drops scripts, `on*`, `<meta>`, links, `foreignObject`; xlsx refused without `downloads`, wrong cells refused |
| `tests/e2e/pages/print.html`, `print_host.html`, `tests/e2e/run.mjs` | `page.emulateMedia({ media: 'print' })` after `beforeprint`: an SVG per chart, all rows, no button; `page.pdf()` of the snapshot of a sandboxed dashboard has more than one page; an `.xlsx` downloaded and read back |
| `docs/components.md` | "Print" section: what prints, the three classes; `xlsx` in `download` |
| `docs/guides/api.md` | `print` option, `dashboard.print()`, `PRINT_REQ` / `PRINT_RES` |
| `docs/guides/security.md`, `sandbox.md`, `backend.md`, `custom-charts.md` | As said above |
| `docs/examples/playground/core/system_prompt.md` | The three classes, one line |
| `CHANGELOG.md` | One entry under "Added" |

## Out of scope

- A PDF made on a server, scheduled reports by e-mail.
- An Excel file of the whole dashboard (one sheet per component), Parquet, Google Sheets.
- Every row of a table beyond `limit`.
- A layout of print different from the screen (landscape per section, headers and footers with page numbers). `@page` in the author's CSS does it.

## Done when

- Ctrl+P on `docs/examples/sales-dashboard` shows sharp charts, whole tables and no buttons, in light colours even when the page is dark.
- A sandboxed dashboard of three screens prints on several sheets from `dashboard.print()`, and only when the Host passed `print`.
- A snapshot that holds `<script>`, `onerror`, `<meta http-equiv="refresh">` or `<a href>` prints without them, and no request leaves the print frame (checked in the e2e test with `page.on('request')`).
- `download="xlsx"` opens in Excel and LibreOffice with numbers as numbers, dates as dates, formats applied, and accents right.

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
