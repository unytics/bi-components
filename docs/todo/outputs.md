---
title: Outputs (specification)
search:
  exclude: true
robots: noindex, nofollow
---

# Outputs: one dashboard, every output

*Specification, 12 December 2026, written on `main` (47c386e). No code yet. It turns the research note « Une boucle, plusieurs sorties » (private) and the decisions the maintainer took on it into what the PR builds. Decisions already taken are stated as such; what is still open is in [§16](#16-open-decisions). Items marked **(unverified)** were not checked against a running client or an official page on that date.*

**Status: a deliberate choice outside the three moves.** The [strategic analysis of 12 December 2026](analyse-strategique-2026-12-12.md) names three next moves (measure ChatGPT and tags against free code, one server, the reference loop in Open Data Analytics). Outputs are none of them. They are taken on purpose, because the first customer needs scheduled reports in its chat tools and in email, and because they make the position concrete: the same tags, written once by a person or a model, answered by any engine, read in a browser, a mailbox, Teams, Slack or Google Chat. The title stays **« Dashboards as code. Any client writes them, any engine answers them. »**; the docs gain a section **« One dashboard, every output »**.

## 0. In one page

- **One artifact.** One HTML document holds the content once (key figures, charts, tables, text, `<tab-group>`), with `id`s. Below it, **one output tag per channel**: `<output-email>`, `<output-teams>`, `<output-slack>`, `<output-chat>` (Google Chat), and two file outputs, `<output-xlsx>` and `<output-png>`. `include="<selector list>"` says what an output takes (CSS-like, any element; absent: the whole document); `for="<output>"` marks a part of the document that belongs to some outputs only. Output tags draw nothing in the dashboard.
- **Rendered, never sent.** BI Components turns the document and the answers of the engine into an email (HTML + PNG + attachments, as a `.eml`), an Adaptive Card, Block Kit blocks, a Google Chat card, an `.xlsx`, PNG files. Who receives it, when and with which secret is the host's (a *delivery*). The example server may send, behind secrets, never on the public demo.
- **Frozen selection.** A static output has no controls: every filter, period and option takes its default, with "today" = the day of the render, and the selection is written in clear ("Week of 7 to 13 December 2026 · Channel: Web").
- **Queries run once.** In a browser the page queries as usual; each output is rendered from the same answers. On a server: `bi-components render plan` lists the queries, the host runs them with its own credentials, `bi-components render` writes the outputs from the answers. Same code in both places: the translators are pure modules.
- **Python without Node.** The Python package ships the renderer as a standalone executable inside platform wheels (Node single executable application, with the WebAssembly build of resvg), and exposes it as typed functions: `plan`, `render`, `render_with_engine`, with helpers that build a MIME message and a Graph `sendMail` body, without sending ([§8](#8-python-the-renderer-inside-the-wheel)).
- **No browser on the server.** Cards, email, XLSX and PNG never need one. Charts become PNG through the server-side SVG rendering of ECharts, then an SVG → PNG converter (resvg). PDF is not in this PR ([§1](#1-goals-and-non-goals)).
- **The validator says, per output, what passes, what is simplified and what is refused**, with the reason, before anything is sent.
- **In the browser and the playground**: 0 or 1 output, the page is a normal dashboard; 2 or more, a tab bar at the top: Dashboard · Email · Teams · Slack · Chat · Excel · PNG (only those declared), each with its preview, its messages and its download.
- **One PR**, built in steps (spec, core, playground, examples, docs, live checks), merged on main when green. Release to npm and PyPI after the maintainer approves.

## 1. Goals and non-goals

**Goals**

1. A person or a model writes one document; it reads as a live dashboard and as every output declared in it.
2. Every figure of an output is an answer of the engine at render time. No figure written in a card or a mail by a model.
3. Each output is native to its channel: Teams draws its own charts (`Chart.*`), Slack its own (`data_visualization`) and its tables, Google Chat gets text and a button, email gets HTML tables and PNG images, Excel gets values.
4. What a channel cannot show is said, before sending, by the validator: simplified (with what was done) or refused (with what to do).
5. The browser preview and the server render give the same output from the same answers (one code path, pure functions).
6. A Python host renders with `pip install bi-components` alone: the renderer (Node-based) is an executable inside the wheel; users never install Node. A Node host uses `bi-components render` from npm.
7. Every output is readable without the images: alternative text listing the main values, fallback text on cards, a "Data at …" line.

**Non-goals (this PR)**

- **Sending**: schedules, recipients, channels, webhook URLs, bot tokens, mail credentials. The host's. The example server gets an optional send, configured by secrets, disabled on the public demo.
- **Threshold alerts** (`<alert-when>` or similar): a later PR. The tag design leaves room for it (an output with a condition).
- **Interactive cards** (buttons that answer, `Action.Execute`, Slack interactivity, Chat apps): read-only outputs only; the one action is "Open the dashboard" (a link).
- **Images in chat messages.** No image of company figures at a public address, even signed. Teams and Slack draw natively; Google Chat gets text.
- **A per-recipient render** (each store gets its figures): the host calls `render` once per scope with its own credentials. Nothing in the library.
- **Templates in cards** (`${...}` of Adaptive Cards templating): later, if a layout the tags cannot say is asked for.
- **PDF (later).** Not in this PR. The tags leave room for an `<output-pdf>` with the same `include`, `for` and `attach`. The note for later:
    - *Reliability comes from rendering a static HTML first* (charts as inline SVG from the server-side rendering of ECharts, no script), then printing a finished page: most failures of headless PDF come from waiting for scripts and asynchronous rendering. The static HTML is the print path that exists (`print.js`, `snapshotHtml`, `sanitizeSnapshot`), produced in Node.
    - *Options*: headless Chromium in its own optional service (for example [Gotenberg](https://github.com/gotenberg/gotenberg), MIT, a Docker API around Chromium, v9), so neither the npm package nor the Python host carries a browser; or [WeasyPrint](https://doc.courtbouillon.org/weasyprint/stable/) (Python, no browser; its documentation, version 70.0, calls flexbox support "works for simple use cases but is not deeply tested" and grid "works for simple cases, but has some limitations"; SVG rendered as vectors), lighter but different from the preview. A programmatic layout (pdfmake, Typst) would be a second layout to maintain.
    - Meanwhile, a PDF of a dashboard is what exists: print from the browser (Ctrl+P, or the Host's print of a sandboxed frame).

**Consequence: no browser is needed anywhere on the server.** PNG comes from ECharts SSR (SVG) converted to PNG; cards, email and XLSX are text and bytes written by pure modules.

## 2. The tags

### 2.1 A complete example

The measures and dimensions are those of the examples (`docs/examples/data/measures.json`).

```html
<h1>Weekly sales</h1>
<period-filter default="last_week"></period-filter>
<value-filter dimension="channel" default="Web"></value-filter>

<section id="kpis">
  <h2>Key figures</h2>
  <bi-row>
    <score-card measure="revenue" compare="previous"></score-card>
    <score-card measure="orders" compare="previous"></score-card>
    <score-card measure="avg_order_value" compare="previous"></score-card>
  </bi-row>
  <p>Web orders made <inline-value measure="web_share"></inline-value> of revenue.</p>
</section>

<tab-group id="detail">
  <section id="by-country">
    <h2>By country</h2>
    <bar-chart id="countries" measure="revenue" by="country" horizontal limit="5"></bar-chart>
  </section>
  <section id="trend">
    <h2>Day by day</h2>
    <line-chart id="daily" measure="revenue, orders" time="day"></line-chart>
  </section>
</tab-group>

<section id="annex" for="xlsx">
  <h2>Detail by category and channel</h2>
  <data-table id="detail-table" by="category, channel" measure="revenue, orders" limit="200"></data-table>
</section>

<output-xlsx id="data" include="#countries, #daily, #detail-table" file-name="weekly-sales"></output-xlsx>
<output-png id="chart" include="#countries"></output-png>
<output-email subject="Weekly sales" include="#kpis, #detail" attach="#data, #chart"></output-email>
<output-teams include="#kpis, #countries"></output-teams>
<output-slack include="#kpis, #countries"></output-slack>
<output-chat include="#kpis, #countries"></output-chat>
```

What each output gets, sent on Monday 14 December 2026:

| Output | Gets |
|---|---|
| Dashboard | Everything except `#annex` (`for="xlsx"`), with live filters. |
| Email | Title, "Week of 7 to 13 December 2026 · Channel: Web", three key figures, the sentence, the two sections of the tab group one below the other (a PNG each), a button "Open the dashboard"; `weekly-sales.xlsx` and `countries.png` attached. |
| Teams | An Adaptive Card: three key figures in a `ColumnSet`, a `Chart.HorizontalBar` of five bars, the selection line, "Open the dashboard". |
| Slack | Blocks: `header`, a `section` with three `fields`, a `data_visualization` bar chart (vertical, see §5), the selection as `context`, a button. |
| Chat | A Cards v2 card: three `decoratedText` in `columns`, five text bars `▇▇▇▇▇▇ 412 k€`, a button. |
| Excel | `weekly-sales.xlsx`: a sheet per selected component (Countries, Daily, Detail), plus an "About" sheet. |
| PNG | `countries.png`: the bar chart, 1200 px wide (600 px at 2×). |

### 2.2 Attributes

Shared by every `<output-*>`:

| Attribute | Type | Default | |
|---|---|---|---|
| `id` | name | none; required when two outputs of one kind exist, or when another output attaches it | Referenced by `attach` and `for`. |
| `include` | selector list ([§3](#3-selection)) | the whole document | What the output takes, in document order. |
| `title` | text | the first `<h1>` of the selection, else of the document, else `<title>` | Heading of the card or mail, name of the file. |
| `link` | https URL | none; the host can give it at render time (`--link`), which wins | Target of "Open the dashboard". No button without it. |
| `max-rows` | integer | per output (§6) | Rows of each `<data-table>` in this output, capped by the channel limit. |
| `lang` | language tag | the document's `lang`, else `en` | Texts and formats of this output (§2.3). |
| `timezone` | IANA zone | `--timezone` of the render, else UTC | "Today", the period, "Data at" (§2.3). |

Per output:

| Tag | Attribute | Type | Default | |
|---|---|---|---|---|
| `<output-email>` | `subject` | text | `title` | Subject line. |
| | `preheader` | text | the selection line | The text a mailbox shows after the subject. |
| | `attach` | list of `#id` | none | File outputs (`<output-xlsx>`, `<output-png>`) attached to the mail. **One form only**: no shorthand such as `attach="xlsx"`. An id that names a non-file output, or no output, is an error. |
| `<output-teams>` | none | | | |
| `<output-slack>` | `text` | text | `title` + first key figure | The notification text (`text` of `chat.postMessage`, required by Slack with blocks). |
| `<output-chat>` | none | | | |
| `<output-xlsx>` | `file-name` | text | `title` | Without extension; cleaned by `fileName` of `export.js`. |
| `<output-png>` | `file-name` | text | the chart's `id` or title | One file per chart: `<file-name>.png`, or `<file-name>-<n>.png` for several. |
| | `width` | integer, 300 to 2000 | 1200 | Pixels of the image; height keeps the chart's ratio. |

Rules the validator enforces:

- An output tag is a direct child of `<body>` (or of `<bi-dashboard>`), after the content; never inside a section, a row or another output. It has no content.
- At most one `<output-email>`, `<output-teams>`, `<output-slack>`, `<output-chat>` per document; file outputs may repeat (two XLSX files), with ids.
- Output tags draw nothing and query nothing in the dashboard.
- The model's reference ([§13](#13-docs-and-tag-surfaces-to-change)) gains a short "Outputs" section.

### 2.3 Titles, dates, time zone, language

- `subject`, `title`, `text` and `file-name` may hold three **placeholders**, replaced at render time and nowhere else: `{period}` (the frozen period, written short: "week of 7 Dec", "December 2026", "7–13 Dec 2026"), `{as_of}` (the date of the data) and `{title}`. Example: `subject="Weekly sales · {period}"` gives "Weekly sales · week of 7 Dec". No other placeholder, no expression: a figure in a subject is a figure the engine did not answer, and the validator refuses digits next to a measure word there as it would in a card (warning `output-literal-figure`). Unknown placeholder: error.
- `lang` and `timezone` (both optional, on every output tag): the language of the texts and formats (default: the `lang` of the document, else English) and the IANA zone in which "today", the period and "Data at" are computed and written (default: `--timezone` of the render, else UTC). Two outputs of one document may differ (an English mail to the group, a French card in a French channel).
- **Every output carries a "Data at …" line** ("Data at 14 December 2026, 07:58 (Europe/Paris)"), from `computed_at` of the answers (the oldest when they differ), in the zone of the output: under the title in email and cards, in the "About" sheet in Excel, in the PNG's alternative text and its file metadata (`tEXt` chunk).

## 3. Selection

### 3.1 `include`

- A comma-separated list of selectors, **a subset of CSS**: type (`bar-chart`, `section`), `#id`, `.class`, `[attr]`, `[attr="value"]`, compounds of these (`section.kpi`, `bar-chart[horizontal]`) and the descendant combinator (`#detail bar-chart`). No pseudo-class, no `>`, `+`, `~` in this PR: the validator refuses them and names the selector. One pure matcher (no DOM) for the browser and Node, on the tree that `dashboardFromHtml` (`src/dashboard_json.js`) already reads.
- Selectors match **content only**: never an output tag, `<script>`, `<style>` or a source tag.
- Any element: a section, a chart, a table, a key figure, a paragraph, a heading, a `<bi-row>`, a `<tab-group>`.
- **Document order**, whatever the order of the list. An element selected twice, or selected with one of its ancestors, is rendered once, in its ancestor.
- An element comes with its content: a `<section>` brings its heading; a chart alone brings its own `title` attribute (or none). Ancestors are not brought: a chart taken out of a `<bi-row>` is alone.
- A selector that matches nothing is an **error** for that output (a typo would silently empty a Monday mail).
- `include` absent: the whole document, minus what `for` keeps out.

### 3.2 `for`

- On any content element: a space- or comma-separated list of output kinds (`email`, `teams`, `slack`, `chat`, `xlsx`, `png`, and `dashboard`) or `#id`s of outputs. The element exists only in those outputs.
- `for="xlsx"`: a detailed table for the Excel file only, hidden in the dashboard. `for="dashboard"`: an explanation or a control for the live page only.
- An element kept out by `for` and named by an output's `include` is an error ("`#annex` is for xlsx only: remove it from include of `<output-email>`, or add email to its for").
- `for` names an output that is not declared: warning (the document may gain it later).

### 3.3 What static outputs do with the live parts

| In the dashboard | In a static output |
|---|---|
| `<period-filter>` | Not drawn. Its `default` is applied with "today" = the render date (`--today`, else today in `--timezone`, UTC by default). The period is written in the selection line. No `default`: no period, and nothing written. |
| `<value-filter>` | Not drawn. Its `default` is applied and written ("Channel: Web"). No `default`: all values, nothing written. `required` without `default`: **refused** for every static output ("a static output cannot ask for a value: give it a default"). |
| `<option-filter>` | Not drawn. Its `default`. Written only if it is a business option. |
| `<url-state>`, source tags | Nothing. Sources still decide who answers in the browser; on a server, the host answers. |
| Click on a bar or a row to filter | None. |
| `<data-table>` sort, search, pages | Its `sort-by` (or the engine's order), no search; rows capped by `max-rows`. |
| `<tab-group>` | Per output: Teams toggles (§5), Chat collapsible sections, stacked sections elsewhere; in Excel, the tab names prefix the sheet names. |
| `download` buttons, tooltips, zoom | None. |
| `link` of a `<data-table>` | A link where the channel has links (email, Teams, Slack, Chat), if `isSafeLink`; else the text. |

The **selection line** ("Week of 7 to 13 December 2026 · Channel: Web · Data at 14 December 2026, 07:58") is written in every output: below the title in email and cards, in the "About" sheet in Excel, not in PNG (in the alternative text). Its words come from `i18n.js` (English, French), in the language of the document.

**The browser preview renders the default selection**, the one that would be sent. When the viewer has changed a filter, each output tab says "Preview of the default selection, as sent" and its queries are the default ones (asked once more if they differ from the page's).

## 4. Validation: passes, simplified, refused

Each output gets a verdict per selected component:

- **passes**: rendered as in the table of §5;
- **simplified**: rendered with less (a warning that says what was dropped: "3 series shown of 5", "reference line dropped", "20 rows of 200: the rest is in the dashboard");
- **refused**: not rendered (an error for that output, with what to do: "heatmap-chart cannot be drawn in Slack: take it out of include, or use a data-table").

Two passes:

1. **Static** (the HTML alone, in `validateDashboard`, browser and Node, ported to Python through the shared fixtures): tag placement, attributes, selectors, `for`/`include` conflicts, `attach` targets, refused components, `required` filters without defaults, the number of charts in Slack.
2. **With answers** (in `render`): sizes and counts that depend on data: bytes of the card (Teams 28 KB), characters of a Slack table, number of points, rows, widgets, bytes of the mail HTML and attachments.

An output with an error is **not rendered**: `render` writes its report and exits 1, so a host never sends a broken Monday mail. Warnings never stop it.

Codes (new, in the validator's format `{ code, line, tag, attribute, message }`, plus `output`):

| Code | Level | Example message |
|---|---|---|
| `output-placement` | error | `<output-teams>` must be a direct child of the page, after the content. |
| `output-duplicate` | error | Two `<output-email>`: one per document. |
| `output-id` | error | Two `<output-xlsx>` need ids. |
| `output-selector` | error | `include` of `<output-slack>`: `:first-child` is not supported (type, #id, .class, [attr], descendant). |
| `output-selector-empty` | error | `#kpi` matches nothing in the document (did you mean `#kpis`?). |
| `output-for-conflict` | error | `#annex` is for xlsx only and is in include of `<output-email>`. |
| `output-attach` | error | `attach="#teams"`: only `<output-xlsx>` and `<output-png>` can be attached. |
| `output-refused` | error | `scatter-chart` cannot be drawn in Teams: take it out of include. |
| `output-required-filter` | error | `<value-filter dimension="store" required>` has no default: a static output cannot ask. |
| `output-simplified` | warning | `area-chart` is drawn as a line in Teams (no filled areas). |
| `output-limit` | error or warning | Teams card 31.4 KB of 28 KB: take a chart out, or lower max-rows. |
| `output-experimental` | warning | Slack `data_visualization`: schema checked on the documentation, rendering not verified yet. |
| `output-for-unknown` | warning | `for="chat"` but the document has no `<output-chat>`. |

## 5. Per-output mapping

From the components of `src/manifest.js`. **✓** rendered as said · **≈** simplified (warning) · **✗** refused (error). Plain HTML (`h1`–`h6`, `p`, lists, links, `strong`, `em`, `code`) is text in every output: Markdown in Teams and Slack (`mrkdwn`), Chat formatting in `textParagraph`, HTML in email, dropped in XLSX and PNG.

| Component | Email | Teams (Adaptive Card 1.5) | Slack (Block Kit) | Chat (Cards v2) | XLSX | PNG |
|---|---|---|---|---|---|---|
| `bar-chart` | ✓ PNG | ✓ `Chart.VerticalBar` / `Chart.HorizontalBar`; with `breakdown-by` `Chart.VerticalBar.Grouped` (grouped or stacked) or `Chart.HorizontalBar.Stacked`; ≈ horizontal grouped → stacked; ≈ `compare` → two series; ≈ `reference`, `annotations` dropped | ✓ `data_visualization` `bar`; ≈ horizontal drawn vertical (no orientation in the schema); ≈ more than 20 bars → 20 | ≈ text bars, one `decoratedText` per bar (`▇▇▇▅ 412 k€`), 10 at most | ✓ sheet of its rows | ✓ |
| `line-chart` | ✓ PNG | ✓ `Chart.Line` (one `data` entry per series, dates as text) **(mobile rendering unverified)** | ✓ `line`; ≈ more than 20 points → last 20 | ≈ sparkline text `▁▂▃▅▇` with first and last values | ✓ | ✓ |
| `area-chart` | ✓ PNG | ≈ `Chart.Line` (no fill) | ✓ `area` | ≈ as `line-chart` | ✓ | ✓ |
| `pie-chart` | ✓ PNG | ✓ `Chart.Pie` | ✓ `pie` (`segments`, values > 0; ≈ zero and negative dropped) | ≈ text bars of shares (%) | ✓ | ✓ |
| `doughnut-chart` | ✓ PNG | ✓ `Chart.Donut` | ≈ `pie` | ≈ as `pie-chart` | ✓ | ✓ |
| `scatter-chart` | ✓ PNG | ✗ | ✗ | ✗ | ✓ | ✓ |
| `histogram-chart` | ✓ PNG | ≈ `Chart.VerticalBar`, bins as categories | ≈ `bar`, bins as categories (20 at most) | ≈ text bars | ✓ | ✓ |
| `heatmap-chart` | ✓ PNG | ✗ | ✗ | ✗ | ✓ | ✓ |
| `funnel-chart` | ✓ PNG | ≈ `Chart.HorizontalBar` of the steps | ≈ `bar` of the steps | ≈ text bars with shares | ✓ | ✓ |
| `waterfall-chart` | ✓ PNG | ≈ `Table` of the steps and total | ≈ `table` of the steps | ≈ `grid` of the steps | ✓ | ✓ |
| `score-card` | ✓ text in a table cell; delta coloured by `good`; ≈ `sparkline` as a small PNG; `target` as text | ✓ `Container` of `TextBlock`s (title, value, delta in `good`/`attention` colour) in a `ColumnSet`; ≈ `sparkline` dropped | ✓ one `field` of a `section` (`*Revenue*\n€851k ▲ 4.2%`), 10 per section; ≈ `sparkline` dropped | ✓ `decoratedText` (`topLabel` title, `text` value, `bottomLabel` delta), two per `columns` | ✓ "Key figures" sheet: one row per card, value and comparison | ✗ |
| `inline-value` | ✓ text | ✓ text | ✓ text | ✓ text | ✓ in "Key figures" | ✗ |
| `data-table` | ✓ HTML table, `max-rows` 25 by default; totals row ✓; ≈ subtotals, `breakdown-by` pivot flattened; ≈ sparkline column dropped | ✓ `Table` (AC 1.5), 10 rows by default; ≈ more columns than fit (6) dropped | ✓ `table` block (100 rows, 20 columns, 10,000 characters), 20 rows by default | ≈ `grid`, 10 rows × 3 columns | ✓ every row the engine returned (up to `limit`), formats as Excel number formats | ✗ |
| `period-filter`, `value-filter`, `option-filter` | frozen, selection line (§3.3) | same | same | same | "About" sheet | alt text |
| `tab-group` | ≈ stacked sections, each with its heading | ✓ one `Container` per section, `Action.ToggleVisibility` buttons; the button rows are duplicated per tab so the open tab is shown | ≈ stacked sections, `divider` between | ✓ one collapsible section per tab, the first open | ✓ sheet names prefixed by the tab name | its charts |
| `bi-row` | ✓ table row, up to 3 cells | ✓ `ColumnSet` | ≈ in order (score cards share one `section`) | ✓ `columns` (2 at most; ≈ more wrap) | — | — |
| `bi-dashboard` | its content | its content | its content | its content | its content | its content |
| `url-state`, `source-*` | nothing | nothing | nothing | nothing | nothing | nothing |
| `bar-chart-grid` | ✓ one PNG per dimension | ✗ | ✗ | ✗ | ✓ one sheet per dimension | ✓ one file per dimension |
| `metrics-explorer` (frozen) | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ |
| `tables-list`, `table-columns` | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ |
| "Open the dashboard" (`link`) | ✓ button (a table cell with a link) | ✓ `Action.OpenUrl` | ✓ `button` with `url` in an `actions` block | ✓ `buttonList` with `openLink` | ✓ link in "About" | — |

Every chart also gets its sentence from `describeChart` (`src/describe.js`): the `alt` of a PNG in email and of a PNG file, the `fallback` of a Teams chart (a `TextBlock`), and the line under each Chat text chart.

Colours: Teams charts use `colorSet` (`categorical`), Slack draws its own; email and PNG use the light print theme of `print_figure` (solid white background, no transparency, for dark mode mailboxes).

## 6. Limits per output

| Output | Limit | Source | Behaviour |
|---|---|---|---|
| Email | Mail HTML under 100 KB (Gmail clips about 102 KB) | email developer sources **(no official page)** | warning above 90 KB, error above 100 KB |
| | No script, no SVG, no `data:` image, no external image: PNG by `cid:` only | caniemail (SVG not shown in Gmail and classic Outlook) | by construction; `sanitizeSnapshot` (extended to allow `cid:`) is the last check |
| | Attachments: 10 MB total | our rule; Graph: under 3 MB per attachment in one request, upload session up to 150 MB; SMTP servers often 25 to 35 MB; base64 adds about 33 % | error above 10 MB |
| | 600 px wide, tables, inline styles, system fonts | practice | by construction |
| Teams | 28 KB per message through a Workflows webhook | Teams docs, checked 12 Dec 2026 | error |
| | 4 requests per second per webhook | same | host |
| | Defaults: 6 components, `Table` 10 rows | ours | warning above |
| Slack | 50 blocks per message | Block Kit docs | error |
| | 2 `data_visualization` per message; 1–12 series (or segments); 1–20 points per series; labels and series names 20 characters; title 50 | `data_visualization` reference, checked 12 Dec 2026 | 3rd chart: refused with "Open the dashboard" suggested; points cut (warning); labels shortened with `…` |
| | `table`: 100 rows, 20 columns, 10,000 characters of cells, across all tables of the message | `table` reference, checked 12 Dec 2026 | rows cut to fit (warning), error if the header alone does not fit |
| | 3,000 characters per text; 10 fields per section | Block Kit docs | split or cut (warning) |
| Chat | 32,000 bytes per message; 100 widgets per card; `columns` 2 | Chat docs (create messages, Cards v2 reference checked 12 Dec 2026) | error above 32,000 bytes; warning when widgets are dropped |
| XLSX | 1,048,575 rows, 16,384 columns, 32,767 characters per cell; sheet names 31 characters | `src/xlsx.js` | error; names shortened and made unique |
| | 10 MB when attached | our rule | as email |
| PNG | 300 to 2000 px wide | ours | error outside |

## 7. Rendering pipeline

### 7.1 One path, two hosts

```
document ──► select (per output) ──► plan (queries, frozen state) ──► answers ──► translate (per output) ──► files + report
                pure                       pure                      engine            pure (+ ECharts SSR, resvg for PNG)
```

- **Select** (`src/outputs/select.js`): the tree of `dashboardFromHtml`, the selector matcher, `for`, the per-output list of components.
- **Plan** (`src/outputs/plan.js`): for each data component of the union of the selections, the query spec as the browser builds it (`buildQuerySpec` of `src/query_spec.js`) with the frozen state (§3.3, `presetRange` of `src/periods.js` with `--today`); deduplicated by a **canonical key**. Pure, Node and browser.
- **Answers**: the host runs them (server) or the page already has them (browser, recorded by a thin wrapper of the connector).
- **Translate** (`src/outputs/email.js`, `teams.js`, `slack.js`, `chat.js`, `xlsx.js`, `png.js`): pure functions `(selection, answers, context) → { files, report }`. They reuse `series.js` and `chart_shapes.js` (rows to series, bins, steps), `format.js` (values, deltas, currencies, languages), `describe.js` (sentences), `export.js` (`toTable`, `fileName`), `xlsx.js` (extended to several sheets: `xlsxFiles({ sheets })`).
- **Charts as images** (email and PNG): the ECharts option of each chart, built by a **pure option builder** extracted from `src/components/echarts.js` and `chart_types.js` (today the option is built inside the component, which needs a DOM). The component and the renderer then call the same builder, so they cannot drift. `echarts.init(null, theme, { renderer: 'svg', ssr: true, width, height })` and `renderToSVGString()` (no DOM; since ECharts 5.3.0, per its handbook; the repo uses 6.1.0), then **resvg** to PNG, in its WebAssembly build (`@resvg/resvg-wasm` 2.6.2, MPL-2.0, about 2.5 MB unpacked; `initWasm(bytes)` then `new Resvg(svg, opts).render().asPng()`), with a bundled font passed as bytes (`font.fontBuffers`: the WebAssembly build has no system fonts), so the image is the same on every server. **Checked by a spike on 12 December 2026**: ECharts 6.1.0 SSR → SVG → resvg-wasm → a 1200 × 600 PNG of a bar chart with readable labels, inside a single compiled executable (§8). The native `@resvg/resvg-js` is faster but is a `.node` addon per platform: not used.
- In the **browser**, email preview PNGs come from the page's ECharts (`getDataURL`, `pixelRatio: 2`, solid background): no new code path for pixels in the page. The server path (SSR + resvg) is tested against them for size and text, not pixel by pixel.

### 7.2 The answers file

It is the frozen block of [frozen-dashboards.md §3.3](frozen-dashboards.md#33-le-format), so frozen documentation pages and outputs share one format and one key:

```json
{ "version": 1, "contract": "1",
  "computed_at": "2026-12-14T06:58:00Z", "as_of": "2026-12-14",
  "frozen_by": "service:weekly-sales",
  "state": { "filters": { "channel": ["Web"] }, "dateRange": ["2026-12-07", "2026-12-13"], "options": {} },
  "answers": { "3f9a0c1d2e4b5a69": { "rows": [], "meta": {} } },
  "errors":  { "8b21d0e44f0c9a12": { "message": "Access denied on store" } } }
```

- **Key**: the query as the connector sees it (after the state is applied), JSON with sorted keys (filter value lists sorted, `metrics` and `dimensions` in their order), SHA-256, 16 hexadecimal characters. Same function in JavaScript and Python, same fixtures (`tests/fixtures/frozen_keys.json`). It does not exist yet: this PR writes it (the phase 1 of frozen-dashboards).
- **`errors`** (new, optional): a refused or failed query. The component renders the same clear state as in the dashboard ("Not available: …"), and `render` exits 1 unless `--allow-errors`: by default nothing incomplete is sent.
- `meta.sql` is dropped from the file by `render plan`'s instructions and ignored by `render`.
- A JSON Schema, `schema/answers.schema.json`, next to `answer.schema.json`.

### 7.3 Command line (Node)

```bash
# 1. The queries, with the frozen state
bi-components render plan page.html --today 2026-12-14 [--timezone Europe/Paris] [--output teams --output #data] > plan.json
# 2. The host runs plan.queries with its own credentials and writes answers.json
# 3. The outputs
bi-components render page.html --answers answers.json [--output email] [--link https://…] [--out dir/] [--json]
```

- `plan.json`: `{ version, as_of, state, queries: [{ key, spec, components: ["#countries"] }], outputs: [{ id, kind, queries: [key] }] }`. The union over the asked outputs: one query once.
- The same commands read one JSON request on stdin and write one JSON result on stdout with `--json` (files base64-encoded): the protocol the Python package uses (§8).
- `render` writes into `--out`: `email.eml` and `email.html` (+ `email/*.png`), `teams.json` (the Adaptive Card, and `teams.message.json` wrapped as a Workflows webhook expects: `{ type: "message", attachments: [{ contentType: "application/vnd.microsoft.card.adaptive", content }] }`), `slack.json` (`{ text, blocks }`, no channel), `chat.json` (`{ text, cardsV2 }`), `<file-name>.xlsx`, `<file-name>.png`, and `report.json` (verdicts per output, sizes). Exit 0, 1 when an asked output has an error, 2 for a wrong usage.
- Also as a module, `bi-components/render`: `planOutputs(html, options)`, `renderOutputs(html, answers, options)` returning `{ files: [{ name, type, bytes }], report }`. Not in `dist/bi-components.js`.
- Dependencies: `echarts` and `@resvg/resvg-wasm` loaded on demand, only for email and PNG ([§16](#16-open-decisions), decision 3); cards and XLSX need nothing. The WebAssembly build of resvg is used everywhere (npm and the Python executable): one code path, no native addon.
- The renderer disposes every ECharts instance and exits explicitly when done (a quick spike on 12 December 2026 showed a compiled renderer that wrote its PNG and then kept running).

### 7.4 The email message

- `multipart/mixed` ⊃ `multipart/related` (`text/html` + PNG parts with `Content-ID`, `Content-Disposition: inline`) + a `text/plain` alternative (the text of the cards: titles, key figures, `describeChart` sentences), then the attachments.
- Written as `.eml` (RFC 5322 headers: `Subject`, `MIME-Version`, `Date`; no `From`/`To`: the host sets them).
- **Sent by the host.** Microsoft Graph `sendMail` takes either JSON (`fileAttachment` with `contentBytes`; for inline images `isInline` and `contentId`) or the MIME message itself, base64-encoded, with `Content-Type: text/plain` (checked 12 Dec 2026; permission `Mail.Send`). So the `.eml` is enough for Graph and for SMTP.

## 8. Python: the renderer inside the wheel

Decided: a Python user never installs Node. The package carries the renderer as one executable and wraps it in typed functions. The npm package keeps the JavaScript entry (`bi-components render`) for Node hosts; both are built from the same `src/outputs/` at the same version.

### 8.1 The executable

- **One file**, `bi_components/_bin/bic-render` (`bic-render.exe` on Windows): the render entry (`plan`, `render`) bundled with ECharts, resvg-wasm (its `.wasm` and the font as embedded assets) and no native addon.
- **Built as a Node single executable application (SEA)**, on the Node LTS the tests run on. Why Node rather than `bun build --compile`: the renderer then runs on the same engine as the npm package and the test suite (V8, the same `Intl` and ICU data for formats and dates), so a Python render and a Node render cannot differ.
    - Node SEA (docs of Node 26.15): "Active development" (stability 1.1); one bundled script (CommonJS, or ES modules with `mainFormat: "module"` on recent versions), assets read with `node:sea` `getAsset`; since 25.5 one step, `node --build-sea sea-config.json`; before, a blob injected with `postject`. Built on each platform's own runner (code cache and snapshot do not cross platforms); macOS binaries signed (`codesign`). CI tests SEA on Windows, macOS arm64 and Linux; **macOS x64 is skipped in Node's own CI** (unverified there: our CI runs it).
    - Bun (`bun build --compile`, 1.4): cross-compiles every target from one machine (`bun-linux-x64`, `bun-linux-arm64`, `-musl` variants, `bun-darwin-x64`, `bun-darwin-arm64`, `bun-windows-x64`, `bun-windows-arm64`) and embeds files with `import … with { type: "file" }`. Kept as the **fallback** if SEA blocks on a platform. The spike above was built with Bun 1.4.4: **113.5 MB** executable, **53 MB** zipped.
    - Size: the Node 22 binary is 124 MB, 43 MB gzipped; the bundle adds about 5 MB (ECharts minified, resvg-wasm, a font). Expected wheel: **45 to 55 MB**.
- **Protocol**: one process per call, a JSON request on stdin, a JSON result on stdout (files base64-encoded), exit codes as the CLI. Start-up is measured in the tests (target under 300 ms); a long-running `--serve` mode is later, if a host renders thousands of outputs.

### 8.2 Wheels

| Wheel | Contains |
|---|---|
| `manylinux_2_28_x86_64`, `manylinux_2_28_aarch64` | the executable for Linux (glibc) |
| `macosx_11_0_arm64`, `macosx_11_0_x86_64` | the executable for macOS, signed |
| `win_amd64` | `bic-render.exe` |
| `py3-none-any` (fallback) | no executable: the bundled render script (`render.mjs`, about 5 MB), run by a system `node` (18 or later) when one is on the `PATH` |

- Order of search: `BIC_RENDER_BIN` (a path, for hosts that bring their own), then the bundled executable, then `node` with the bundled script, else a clear error naming the three ways. Alpine (musl) uses the fallback.
- **PyPI limits** (docs.pypi.org, checked 12 December 2026): **100 MB per file** by default (a wheel of 45 to 55 MB fits), **10 GB per project**. Five platform wheels make about 250 MB per release: about 40 releases before the project limit, and yanking frees nothing. So: no development releases on PyPI (TestPyPI for checks), and a limit request filed before the 20th release with wheels.
- **CI**: a `wheels` job in `release.yml` and, on every PR touching `src/outputs/`, in `tests.yml`: a matrix of runners (ubuntu x64, ubuntu arm64, macOS arm64, macOS x64, Windows x64) that builds the bundle, the executable and the wheel, installs it in a clean virtualenv **without Node on the PATH**, and runs the Python render tests (§14) plus one golden render compared byte for byte with the npm render. `cibuildwheel` is not needed (no compiled Python code): the wheel is tagged by `hatch`/`setuptools` with the platform tag.

### 8.3 Python API

In `bi_components.outputs`, typed (dataclasses), also exported from `bi_components`:

```python
def plan(html: str, output: str | Sequence[str] | None = None, *, today: date | None = None,
         timezone: str = "UTC") -> Plan
#   Plan(as_of: date, state: dict, queries: list[Query], outputs: list[OutputPlan])
#   Query(key: str, spec: dict, components: list[str])

def render(html: str, answers: Answers | Mapping, output: str | Sequence[str] | None = None, *,
           link: str | None = None, today: date | None = None, timezone: str = "UTC",
           allow_errors: bool = False) -> RenderResult
#   RenderResult(ok: bool, outputs: dict[str, OutputResult], messages: list[Message])
#   Message(output, level: "error" | "warning", code, tag, line, message)

def render_with_engine(html: str, engine: Callable[[dict], dict], output=None, *,
                       rights: Mapping[str, list] | None = None, **options) -> RenderResult
#   plan → each query through the package's own path (validate_spec, restrict_filters with `rights`, engine)
#   → Answers with computed_at → render. `engine` is the callable answer_batch takes: a Model from
#   load_measures, cube_engine(...), metricflow_engine(...), dbt_semantic_layer_engine(...), your own.

def answers(plan: Plan, results: Mapping[str, dict], *, computed_at: datetime | None = None,
            errors: Mapping[str, str] | None = None) -> Answers   # the file of §7.2, from your own runs
```

Per output:

| Class | Fields | Helpers (none of them sends) |
|---|---|---|
| `CardOutput` (`teams`, `slack`, `chat`) | `kind`, `card: dict` (Adaptive Card, `{text, blocks}`, `{text, cardsV2}`), `payload: dict` (as posted: Workflows message, `chat.postMessage` body without `channel`, Chat webhook body), `size: int` | `to_json() -> str` |
| `EmailOutput` | `subject`, `html`, `text`, `images: list[InlineImage(content_id, filename, data: bytes)]`, `attachments: list[Attachment(filename, content_type, data: bytes)]` | `to_mime() -> email.message.EmailMessage` (no From/To: set them), `to_eml() -> bytes`, `to_graph_message(to=..., cc=..., save_to_sent_items=True) -> dict` (the `sendMail` body: `fileAttachment`s with `isInline` and `contentId` for images; refuses an attachment over 3 MB and says to use an upload session) |
| `XlsxOutput` | `filename`, `data: bytes`, `sheets: list[str]` | `save(path)` |
| `PngOutput` | `files: list[PngFile(filename, data: bytes, alt: str, width, height)]` | `save(dir)` |

**CLI**, the same functions: `python -m bi_components render plan page.html [--output …] [--today …]`, `python -m bi_components render page.html --answers answers.json [--out dir]`, and `python -m bi_components render page.html --measures measures.json --data orders.csv` (with an engine of the package). Same options, files and exit codes as the Node command.

The example server's `answer_queries` answers a plan as it answers a batch; its optional send (§11) uses `render_with_engine` and `to_graph_message`/`to_mime`.

## 9. Safety and accessibility

### 9.1 Values from the data are text, escaped per channel

The renderer never writes a value of the data, a label or a title into a channel's markup without escaping it for that channel:

| Channel | Escaping |
|---|---|
| Email | HTML escaping of every text and attribute (`&`, `<`, `>`, `"`); `sanitizeSnapshot` (allow-list) as the last pass; no `style` from data. |
| Teams | Markdown of `TextBlock` neutralised: `\` before `*`, `_`, `` ` ``, `[`, `]`, `#`, `>`, `-` and digits followed by `.` at the start of a line; values in `Table` cells and chart labels as plain strings (no Markdown there). HTML is ignored by Teams (docs). |
| Slack | `mrkdwn`: `&`, `<`, `>` written as `&amp;`, `&lt;`, `&gt;`, so `<!channel>`, `<!here>`, `<@U…>`, `<#C…>` and `<url|text>` from the data can neither notify nor link; `*`, `_`, `~`, `` ` `` neutralised (zero-width joiner); `table` and `data_visualization` take `raw_text`/labels, not `mrkdwn`. |
| Google Chat | `textParagraph` and `decoratedText` formatting: `<`, `>`, `&` escaped, `*`, `_`, `~` neutralised; no `<users/…>` mention can be formed. |
| Excel | Values only, never a formula (`xlsx.js` writes no `<f>`): `=1+1` stays a text. CSV-style injection does not apply (no CSV output here). |
| PNG | Text drawn as glyphs: nothing runs. |

**Links**: only the `link` of an output, the `link` template of a `<data-table>` and links written by the author become links, and only when `isSafeLink` accepts them (https, no credentials; an allow-list of hosts given at render time, `--link-host`, when the host wants one). A URL in the data is shown as text.

### 9.2 Accessibility

- Every PNG has an `alt` (and a `.alt.txt` beside a PNG file): the chart's `describeChart` sentence, which names the lowest, highest and total values, plus the title.
- Every Teams chart has a `fallback` `TextBlock` with that sentence; Slack messages have a `text` (notifications, screen readers); Chat text charts carry the sentence under them.
- Email: real text for key figures and tables (`<th scope>`), `role="presentation"` on layout tables, a `lang` attribute, the plain-text alternative part, contrast of the light print theme.
- Key figure deltas are never colour only: an arrow and a sign (`▲ 4.2 %`).

### 9.3 Identity and figures

`render` sees answers only. Who ran the queries, with which rights, decides what an output shows: the guide tells hosts to run a delivery with a service identity scoped to its recipients (frozen-dashboards §3.8), and `render_with_engine(rights=...)` applies `restrict_filters` as the example server does.

## 10. Downloads

| Tab | Download | In a sandboxed frame |
|---|---|---|
| Email | `.eml` (opens in Outlook, Apple Mail, Thunderbird), `.html` | The frame sends `{ subject, html, images }`; the Host cleans the HTML (`sanitizeSnapshot`, with `cid:` allowed for its own parts) and builds the `.eml` itself, as it builds the `.xlsx` from JSON today. |
| Teams | `teams.json` (card), copy button, link to the Adaptive Cards Designer | JSON, parsed and size-checked by the Host |
| Slack | `slack.json`, copy button, link to Block Kit Builder | same |
| Chat | `chat.json`, copy button, link to the Card Builder | same |
| Excel | `.xlsx` | as today: the frame sends tables as JSON, the Host writes the file |
| PNG | `.png` per chart | as today (`pngBytes`, checked by the Host) |

New download types for the Host bridge (`host-bridge.js`): `application/json` (a card) and the email parts. The Host never takes a ZIP or a MIME message from the frame.

## 11. Browser and playground

- **0 or 1 output**: the page is the dashboard, unchanged; output tags are invisible.
- **2 outputs or more**: a tab bar at the very top (`role="tablist"`, keyboard as `<tab-group>`, scrolls sideways on a phone): **Dashboard · Email · Teams · Slack · Chat · Excel · PNG**, only those declared, in that order; two of a kind are named by their id. In a preview (`content="preview"`: the examples, the playground), the messages first in the order of the page, then Dashboard, then the files; the first tab opens. The open tab is the viewer's (not in the URL state).
- **Queries run once**, at load, for the dashboard. Each output tab renders from the recorded answers through the same translators as `render`; a tab is rendered when first opened.
- Each tab shows:
    - the **preview**: email in a 600 px frame (a sandboxed `srcdoc`, the same HTML as sent, PNG from the page's charts); Teams, Slack and Chat as an **approximate mock-up** of the message drawn by BI Components with hand-written CSS (no vendor library: the bot « BI reports » with a generic avatar, its time, the "APP" badge of Slack; native charts drawn with ECharts in the page), labelled as an approximate preview, with **Copy JSON** (what the official tool takes) and **Open the official tool** under it (Block Kit Builder prefilled by its fragment); Excel as a list of sheets with their first rows; PNG as the images;
    - the **messages**: counts of passes, simplified, refused, then each message with its component (a click scrolls to it in the Dashboard tab); the size against the limit ("Teams card 14.2 KB of 28 KB");
    - the **downloads** of §10.
- The tab bar, previews and translators load on demand (`dist/bi-components-outputs.js`) only when a page has two outputs: the core does not grow ([todo item 9](index.md#9-un-coeur-plus-leger)).
- **Playground** (example server): an artifact with outputs shows the same tabs in its panel (`embedDashboard`). The validator's output messages come back to the model in `show_dashboard` and `save_artifact`, as other errors do. Optional **send** (example code, not library): `POST api/outputs/send` with an output id, enabled only when the server has the secrets (`OUTPUTS_SLACK_TOKEN` + channel, `OUTPUTS_TEAMS_WEBHOOK`, `OUTPUTS_CHAT_WEBHOOK`, `OUTPUTS_SMTP_URL` + recipients); the button is not shown otherwise, and the public demo has none of them. Secrets are never sent to the page or the model.
- **Open Data Analytics gallery**: output tags are **ignored** there: the gallery shows the dashboard only (no tab bar, `outputs: false` in the gallery's `embedDashboard`), its rules neither require nor refuse them, and it sends nothing. A page proposed with outputs keeps them in its source, for whoever reuses it.

## 12. Examples to add

(Since then, the static pages are gone: each example is a conversation of the playground, `?c=outputs-<name>`, and their old addresses redirect there; `render.py` reads the dashboards of the conversations.) A new section of the examples, **"One dashboard, every output"**, in `docs/examples/outputs/`, on the shop data, rendered in the browser (static page with `<source-table>`), each with its README and the `render` command that gives the same files on a server:

1. `email/`: weekly sales mail, two attachments.
2. `teams/`: key figures, a bar chart, a tab group as toggles.
3. `slack/`: key figures, two native charts, a table.
4. `chat/`: key figures, text bars, collapsible sections.
5. `xlsx/`: a detailed table for Excel only (`for="xlsx"`).
6. `png/`: one chart as an image.
7. `complete/`: the document of §2.1, every output, the tab bar.

Plus `docs/examples/outputs/render.py`: a 40-line host that plans, answers with the example engine (DuckDB on `orders.csv`) and renders, to show the server path in Python. Cards in `docs/examples/_cards/`, entries in `mkdocs.yml` and the examples README.

## 13. Docs and tag surfaces to change

- **New guide** `docs/guides/outputs.md` ("One dashboard, every output"), under *In your apps*: the tags, selection, the frozen selection, the per-output table (short), render on a server (Node, Python), what the host does (delivery, secrets, identity), security.
- **New reference** `docs/reference/outputs.md`: every attribute, every validator code, the full mapping table, limits with their sources, the CLI and module API, the answers schema.
- `docs/compare/index.md`: a section "One dashboard, every output" (what BI tools call subscriptions, from the same tags); a line in `reports-as-code.md` and `bi-tools.md` where they discuss scheduled reports. The title line stays.
- **Every surface that defines the tags, changed together** in step 2a, so none lags: `src/manifest.js` (the source), the validator (`src/validate.js`, and Python `validate.py` through the shared fixtures), `src/json-schema.js` (the JSON form of a dashboard), `src/dashboard_json.js` (output tags are part of the tree), `packages/attributes.d.ts` (types for React, Vue, Svelte), `packages/markdoc` (`bi-components.markdoc.json`), the A2UI and json-render catalogs (`packages/a2ui`, `packages/json-render`: frozen, so the output tags are left out of them and the catalog tests say so), `src/conformance.js` (nothing to add for engines: outputs send ordinary queries; a test asserts it), and `docs/components.md`.
- **The model's reference teaches the output tags**: a short "Outputs" group in `componentsReference` (JavaScript) and `components_reference` (Python), so `bi_components_reference` of the MCP server and the system prompts of the examples carry it, within `REFERENCE_BUDGET` (measured; a host may leave it out with `outputs=False`). It says: content first with ids, one output tag per channel after it, `include` and `for`, no figure in a subject, filters frozen at their default. `docs/reference/generative-ai.md` and `docs/reference/claude-artifacts.md` get one paragraph.
- **Evaluations**: four cases in `evals/public` ("send this every Monday to Teams and by email with the Excel file", "a Slack summary of this dashboard", "a mail without the detailed table", "a Google Chat card"), scored on validity, on the outputs declared and on the verdicts of the validator (no refused component); the reference run updated.
- `docs/guides/security.md`: rendered content, the identity of a delivery, attachments (aggregates only, no formulas: `xlsx.js` writes values only).
- `docs/reference/mcp-server.md`: output messages in `show_dashboard` and `save_artifact`; the example server's optional send.
- `README.md`: one line. `CHANGELOG.md`: Unreleased. `mkdocs.yml`: nav. `docs/todo/index.md`: this page, then "done".
- `mkdocs build --strict` passes.

## 14. Tests

- **Unit, Node** (`node --test`): selector matcher (each supported form, refusals, document order, ancestors); `for`/`include`; plan (frozen state per filter kind, `--today`, timezone at midnight, deduplication); canonical key (shared fixture, also run in Python); each translator on golden files (`tests/fixtures/outputs/*.json|html`), with the §5 verdicts as a table-driven test so the docs table and the code cannot differ; limits (a card at 28 KB + 1 byte fails); email HTML (no `<script>`, no `<svg>`, no `data:`, every `cid:` has its part, under 100 KB); `.eml` structure (parsed back, parts and Content-IDs); multi-sheet XLSX (opened back, as `xlsx.js` tests do); PNG (signature, width, resvg with the bundled font); Slack and Chat payloads checked against the documented limits; Teams card against the Adaptive Cards 1.5 JSON schema for its standard elements (the `Chart.*` elements are not in the public schema: checked by our own shapes).
- **Validator**: new cases in `tests/fixtures/validate_dashboard.json`, run in JavaScript and Python.
- **Python**: `plan`, `render`, `render_with_engine` (with the DuckDB engine of the examples and `rights`), `to_mime`, `to_eml`, `to_graph_message` (shape checked against the Graph `sendMail` examples), the CLI; run against the bundled executable, then against the fallback with a system `node`.
- **Wheels** (§8.2): built and installed on five runners without Node on the PATH; a golden render identical to the npm render; start-up time recorded.
- **Injection** (§9.1): a fixture of hostile values (`<!channel>`, `<@U123>`, `<https://x|y>`, `*bold*`, `[a](b)`, `<script>`, `=HYPERLINK(...)`, a `javascript:` URL) rendered in every output; each channel's payload contains them as inert text only.
- **Evaluations**: the four new cases run in the `eval` job.
- **End to end** (Playwright, Chromium, as the others): the complete example: tab bar, each tab renders, messages shown, each download is a valid file; a page with one output shows no tab bar; the sandbox path (Host builds `.eml` and `.xlsx`).
- **Live, by hand and recorded** (step 6): the complete example sent to a test Teams channel (desktop, web, iOS, Android), a test Slack workspace (desktop, mobile, notification text), a Google Chat space, and mailboxes (classic and new Outlook, Gmail web and mobile, Apple Mail on iPhone). Screenshots in the PR. Until then, Slack `data_visualization` and Teams charts on mobile ship as **experimental** (warning `output-experimental`).

## 15. Risks

| Risk | Mitigation |
|---|---|
| The chart option lives inside the components: extracting a pure builder touches every chart | Extract one chart type at a time behind the existing tests and screenshots; the builder is called by the component first, then by the renderer. The largest step of the plan. |
| resvg renders text with its own fonts: labels can differ from the browser | A bundled font, the same in the browser print theme; a test on label widths; no emoji in charts. |
| Teams charts on mobile (reports of lines on iPhone, date axes on macOS) **(unverified)** | Dates written as text categories; a `fallback` `TextBlock` per chart; live check in step 6. |
| Slack `data_visualization` is recent (June 2026) **(rendering unverified)**; no orientation, 20 points | Experimental flag; the validator says what is cut; "Open the dashboard". |
| Google Chat has no chart and no private image | Text bars and the button, by design. |
| Email clients | Tables, inline styles, 600 px, PNG; tests in step 6; the plain-text alternative. |
| Grammar growth (the grammar is frozen, the reference has a budget) | Six tags in one group; a short section of the reference, measured against `REFERENCE_BUDGET`; this spec is the named request that lifts the freeze for them. |
| Data leaving by attachment | XLSX: the rows of the components, never raw tables; `limit` caps them; values only; the host's delivery decides recipients. |
| A static output sent with figures from the wrong identity | Not the library's: `render` sees answers only. The guide says to run a delivery with a service identity scoped to its recipients (frozen-dashboards §3.8). |
| Node SEA with an embedded WebAssembly module and assets is not spiked yet (the spike used Bun) | First task of step 2f; Bun as the fallback build. |
| Wheel size (45 to 55 MB) against PyPI's 10 GB per project | No development releases on PyPI; limit request filed early (§8.2). |
| Two runtimes for one render (npm and the executable) | The same bundle; a golden render compared byte for byte in CI. |
| Scope of one PR | Steps that each leave main green on their own commits; the PR merges when all are done and checked. |

## 16. Open decisions

Each with a recommendation; the rest of this spec follows the recommendation.

1. **`<output-png>`: one file per chart, or one image of the whole selection?** Recommendation: **one file per chart** (no browser: ECharts SSR + resvg). A picture of a whole page (key figures, tables) needs a browser; the email and Excel already carry those.
2. **Slack table: `table` or `data_table`?** `table` (August 2025): 100 rows, 10,000 characters, no sorting. `data_table` (May 2026): sorting, pages of 1 to 100, 200 rows, 20,000 characters, newer. Recommendation: **`table`** for this PR (older, read-only is enough), `data_table` later behind the experimental flag.
3. **Node dependencies of the npm package**: `echarts` and `@resvg/resvg-wasm` as `optionalDependencies` loaded on demand (as Playwright is in `eval`), or required? Recommendation: **optional**, with a clear error naming the command to install them; cards and XLSX work without. (The Python executable embeds them either way.)
4. **Default row caps** (email 25, Teams 10, Slack 20, Chat 10): keep, or one number for all? Recommendation: keep per output, overridable by `max-rows`.

## 17. Step plan (one PR)

Sizes as in the roadmap: S about a day of agent work with a review, M two to three days, L a week or more.

| Step | Content | Size |
|---|---|---|
| 1 · Spec | This page, linked from the roadmap | S (done) |
| 2a · Core: grammar | Six tags in `src/manifest.js` (group "output") and every tag surface of §13, static validator rules and codes (JS, Python through fixtures), selector matcher, `for`/`include` | M |
| 2b · Core: plan and answers | Frozen state, canonical key (JS + Python), `render plan`, `schema/answers.schema.json`, recording answers in the browser | M |
| 2c · Core: cards | Teams, Slack, Chat translators, their limits and report | M |
| 2d · Core: charts as images | Pure option builders out of the components, ECharts SSR, resvg, `<output-png>` | M to L |
| 2e · Core: email and Excel | Email HTML, plain text, `.eml`, multi-sheet `xlsx.js`, `attach`, `render`, escaping per channel, accessibility texts | M |
| 2f · Python renderer | SEA spike then build, wheels for five platforms and the fallback, `bi_components.outputs` (typed API, MIME and Graph helpers, `render_with_engine`), CLI, `wheels` CI job | M to L |
| 3 · Browser and playground | Tab bar, previews, messages, downloads, Host bridge types, playground panel, model messages, optional send in the example server | M |
| 4 · Examples | Seven examples, `render.py`, cards and nav | M |
| 5 · Docs and model | Guide, reference, compare section, security, MCP reference, README, CHANGELOG; model reference and four evaluation cases | S to M |
| 6 · Live verification | Teams, Slack, Chat, four mailboxes; screenshots; flags lifted where verified | S, maintainer and agent |

Then the PR merges on green.

**Version**: an additive change (new tags, new commands, new functions; nothing removed or renamed), so a **minor release, 1.15.0**, on npm and PyPI at the same time, with the platform wheels. Published only after the maintainer approves.

## Sources

Checked on 12 December 2026 unless marked.

- Teams: [Charts in Adaptive Cards](https://learn.microsoft.com/en-us/microsoftteams/platform/task-modules-and-cards/cards/charts-in-adaptive-cards) (updated 20 July 2026: `Chart.Donut`, `Chart.Gauge`, `Chart.VerticalBar`, `Chart.VerticalBar.Grouped` grouped or stacked, `Chart.HorizontalBar`, `Chart.HorizontalBar.Stacked`, `Chart.Line`, `Chart.Pie`; samples at version 1.5; `colorSet`, `fallback`); [Incoming webhooks with Workflows](https://learn.microsoft.com/en-us/microsoftteams/platform/webhooks-and-connectors/how-to/add-incoming-webhook) (Office 365 connectors retired May 2026; 28 KB; 4 requests per second). `Table` (1.5), `ColumnSet`, `Action.ToggleVisibility`, `Action.OpenUrl`: Adaptive Cards schema (not re-read today).
- Slack: [data_visualization](https://docs.slack.dev/reference/block-kit/blocks/data-visualization-block), [table](https://docs.slack.dev/reference/block-kit/blocks/table-block), [data_table](https://docs.slack.dev/reference/block-kit/blocks/data-table-block), [blocks](https://docs.slack.dev/reference/block-kit/blocks) (50 per message).
- Google Chat: [Cards v2 reference](https://developers.google.com/workspace/chat/api/reference/rest/v1/cards) (`collapsible`, `uncollapsibleWidgetsCount`, `columns` 2 at most, `grid` text or images, `decoratedText` labels, 100 widgets per card, image by HTTPS URL); [create messages](https://developers.google.com/workspace/chat/create-messages) (32,000 bytes, from the research note); card messages through an incoming webhook **(not re-checked today)**.
- Email: [Graph sendMail](https://learn.microsoft.com/en-us/graph/api/user-sendmail?view=graph-rest-1.0) (JSON or base64 MIME, `Mail.Send`); [Graph large attachments](https://learn.microsoft.com/en-us/graph/outlook-large-attachments) (under 3 MB in one request, upload session to 150 MB, from the research note); [caniemail SVG](https://www.caniemail.com/features/image-svg/).
- ECharts: [server-side rendering](https://echarts.apache.org/handbook/en/how-to/cross-platform/server/) (`ssr: true`, `renderToSVGString`, no DOM, since 5.3.0; PNG needs node-canvas or a converter). resvg: [resvg-js repository](https://github.com/thx/resvg-js) (`new Resvg(svg, opts).render().asPng()`; `@resvg/resvg-wasm` with `initWasm` and `font.fontBuffers`; MPL-2.0; version 2.6.2 on npm).
- Executables and wheels: [Node single executable applications](https://nodejs.org/api/single-executable-applications.html) (Node 26.15 docs: stability 1.1, `--build-sea` since 25.5, `node:sea` assets, cross-platform limits, signing, CI coverage); [Bun single-file executables](https://bun.com/docs/compiler/executables) (targets, embedded files, `.wasm`); [PyPI storage limits](https://docs.pypi.org/project-management/storage-limits/) (100 MB per file, 10 GB per project). Spike: Bun 1.4.4, ECharts 6.1.0, resvg-wasm 2.6.2, 12 December 2026.
- PDF, later: [Gotenberg](https://github.com/gotenberg/gotenberg) (MIT, Chromium and LibreOffice behind a Docker API, v9); [WeasyPrint 70.0 documentation](https://doc.courtbouillon.org/weasyprint/stable/api_reference.html) (flexbox and grid partial, SVG as vectors).
