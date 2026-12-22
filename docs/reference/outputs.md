# Outputs

The guide: [One dashboard, every output](../guides/outputs.md). This page holds the detail: the files of each tag, what each channel does with each component, the codes of the validator, the limits, the command line, the module and the Python API, the answers file, and how each channel escapes the data.

## The tags

An output tag draws nothing in the dashboard. Each gives one output, written by a render in these files:

| Tag | Gives | Files of a render |
|---|---|---|
| `<output-email>` | An email: key figures and tables as text, charts as PNG images by `cid:`, files of other outputs attached. | `email.eml`, `email.html`, `email/chart-N.png` |
| `<output-teams>` | A Microsoft Teams card: Adaptive Card 1.5, with the charts Teams draws (`Chart.*`). | `teams.json` (the card), `teams.message.json` (for a Workflows webhook) |
| `<output-slack>` | A Slack message for a bot: Block Kit, with the charts (`data_visualization`) and tables (`table`) Slack draws. No image. | `slack.json` (`{ text, blocks }`) |
| `<output-google-chat>` | A Google Chat card (`cardsV2`): key figures, charts as text bars, tables as grids. No image. | `google_chat.json` (`{ text, cardsV2 }`) |
| `<output-xlsx>` | An Excel file: a sheet per chart or table, with every row, the key figures, an About sheet. | `<file-name>.xlsx` |
| `<output-png>` | A PNG image per chart. | `<name>.png` and `<name>.alt.txt` |

Their attributes, `for` included: [Attributes of the output tags](components.md#output-attributes). Former addresses: [Attributes of every output tag](components.md#output-attributes){ #attributes-of-every-output-tag .moved }, [Attributes of one tag](components.md#output-attributes){ #attributes-of-one-tag .moved }, [`for`](components.md#output-attributes){ #for .moved }.

## What each channel does with each component

`yes`: drawn as in the dashboard. `simplified`: drawn another way, with a warning that says how. `no`: refused, an error: take it out of `include`.

| Component | Email | Teams | Slack | Google Chat | Excel | PNG |
|---|---|---|---|---|---|---|
| `<bar-chart>` | yes | yes | yes | simplified | yes | yes |
| `<line-chart>` | yes | yes | yes | simplified | yes | yes |
| `<area-chart>` | yes | simplified | yes | simplified | yes | yes |
| `<pie-chart>` | yes | yes | yes | simplified | yes | yes |
| `<doughnut-chart>` | yes | yes | simplified | simplified | yes | yes |
| `<scatter-chart>` | yes | no | no | no | yes | yes |
| `<histogram-chart>` | yes | simplified | simplified | simplified | yes | yes |
| `<heatmap-chart>` | yes | no | no | no | yes | yes |
| `<funnel-chart>` | yes | simplified | simplified | simplified | yes | yes |
| `<waterfall-chart>` | yes | simplified | simplified | simplified | yes | yes |
| `<score-card>` | yes | yes | yes | yes | yes | no |
| `<bi-value>` | yes | yes | yes | yes | yes | no |
| `<data-table>` | yes | yes | yes | simplified | yes | no |
| `<leaderboard-table>` | yes | simplified | simplified | simplified | yes | yes |
| `<period-table>` | no | no | no | no | no | no |
| `<active-filters>` | no | no | no | no | no | no |
| `<bar-chart-grid>` | yes | no | no | no | yes | yes |
| `<measures-explorer>` | no | no | no | no | no | no |
| `<tables-list>` | no | no | no | no | no | no |
| `<table-columns>` | no | no | no | no | no | no |
| `<tab-group>` | simplified | yes | simplified | yes | yes | yes |
| `<bi-markdown>` | yes | yes | yes | yes | simplified | no |

Simplified, and how:

- **Teams**: an area is drawn as a line; a histogram as vertical bars, its bins as categories; a funnel as horizontal bars; a waterfall as a table of its steps; horizontal bars with `breakdown-by` (and not `stacked`) as stacked bars; a comparison as a second series. Each chart has a text fallback (its description). `reference` and `annotations` are dropped. A tab group becomes buttons that show one tab at a time. **Charts on mobile are experimental**: their rendering in the iOS and Android apps is not verified yet.
- **Slack**: **charts are experimental** (their blocks follow Slack's documentation; their rendering is not verified yet). Bars are vertical, a doughnut is a pie, a histogram and a funnel are bars; two charts per message, the others as tables; a waterfall is a table of its steps; 20 points per chart (the last 20 of a time series); tabs are stacked sections.
- **Google Chat**: bars, pies, histograms and funnels are text bars (10 at most, with their shares for pies and funnels); a line or an area is a sparkline of text with its first and last values; a waterfall and a table are grids of 10 rows and 3 columns at most; tabs are collapsible sections.
- **Email**: tabs are stacked sections; a sparkline of a key figure is left out.
- **Excel**: a `<bi-markdown>` leaves its text out of the file; its values are in the sheet "Key figures".
- **Text** (`<bi-markdown>`): each channel writes it with its own format, the values formatted as in the dashboard and coloured by their change where the channel can: the email in HTML, Teams in TextBlocks, Slack in `mrkdwn`, Google Chat in its HTML subset. A quote is a quote in the email and Slack, a container in Teams, italics in Google Chat; a list inside an item is indented. Every character of the text and of the data is escaped for the channel, and a link keeps `https:`, `http:` or `mailto:` only.
- **A list of entities**: a `<data-table by="customer, city" limit="20">` without a measure gives its rows in the email and in Teams, as on the page.
- **Every card**: a `<data-table>` with `breakdown-by` is flattened (the breakdown becomes a column), subtotals are left out; a key figure loses its sparkline.

Not drawn anywhere but the dashboard: filters (frozen at their default, and written in the selection line), `<url-state>`, the sources, ordinary scripts, the rows of a [`<static-data>`](components.md#static-data) (the components that read them are drawn). A `<script type="dashboard">` is [run for every output](#dashboard-script).

A component of your own says what each channel does with it in `outputs` of its [definition](define.md#outputs): without it, a chart is an image of its option in the email and a PNG, and a table of its data in a message. A render on a server draws it once given its module (`--components`, `components=[...]` in Python); one a dashboard defines in its own `<script>` is a table of its data. See [Add your own components](../guides/own-components.md).

A `<histogram-chart table="...">` needs `bin-width`, and a `<bar-chart-grid>` needs `by`, in any output: a static output knows its queries before their answers (only a [dashboard script](#dashboard-script) asks after another answer).

## The dashboard script { #dashboard-script }

One `<script type="dashboard">` per page, run by the dashboard and by every output: [the example of the guide](../guides/outputs.md#dashboard-script). It is the body of an `async` function: `await` works at its top level. An error of the script fails the render, with its line; in the dashboard, it is shown at the top of the page, left as it was written.

| It has | |
|---|---|
| `dashboard` | `query(spec)`: any [query](query-contract.md#from-a-tag-to-a-query), with the selection of the page when `filters` or `date_range` is omitted, answered `{ contract, columns, rows, meta }`. `format(value, format)`, `escape(text)`, `labelOf(answer, column)`, `formatOf(answer, column)`, `filters.get`, `getAll`, `getDateRange`, `getOptions`, `getView`, and `variables`. The members of [`window.dashboard`](window-dashboard.md#windowdashboard), read only. |
| `document` | The page as it was written, before any script: read it, write texts and HTML, set attributes (`subject` and `title` of an output included), add, move and remove elements. An element removed or hidden (`hidden`, `display: none`) is in no output. A chart, a table or a key figure it adds asks its own query. |
| `window` | `window.document` and `window.dashboard`, nothing else. |
| JavaScript | The whole language. `new Date()` and `Date.now()` give the day of the render at 00:00 UTC, and local times are UTC, whatever the machine; `Math.random()` gives the same sequence all day. The dashboard and the outputs then write the same page. |

Ask together the queries that do not depend on one another: `await Promise.all([dashboard.query(...), dashboard.query(...)])`. A value of the data written in HTML, in a text or in an attribute, goes through `dashboard.escape`; `textContent` and `setAttribute` need nothing.

A query the engine refuses throws its message at the `await`: `try { ... } catch (error) { ... }` around it, or it fails the script. On a server the message is the one of the [answers file](#the-answers-file), "Query failed" with the Python engine.

| Limit | |
|---|---|
| 5 rounds of queries | Those asked together, with `Promise.all`, are one round. |
| 20 different queries asked by the script | The same query asked twice counts once, and is answered once. |
| 20 charts, tables and key figures added | |
| 1 second on a server | In a browser, a loop that never ends blocks the dashboard. |

Refused, each with a message that says what to write instead (most are found by the validator, `dashboard-script`):

- the network, timers, events (`addEventListener`, `onclick`), the size of the screen, storage, the address;
- a [named query](query-contract.md#from-a-tag-to-a-query), `dashboard.sql`, `subscribe`, a change of filter;
- `Intl`, `toLocaleString`, `localeCompare` and the like, which depend on the machine: `dashboard.format(value, 'eur')`, `a < b`;
- adding a script of any type, an `<iframe>`, a style sheet, an `on...` attribute, a `javascript:` address, a filter, a source or an output;
- changing the query of a filter or a source, and removing an output;
- in an output, a link it writes to a host you did not name: [below](#dashboard-script-links).

It runs again from the top each time the selection changes. The page stays as it is until the new result is ready, and then changes only where the result differs: a chart that did not change stays drawn, a field keeps its focus, and what an ordinary script wrote since is kept. A run made obsolete by another change of filter is dropped.

### The links it writes { #dashboard-script-links }

An address a script writes (an `href`, the `link` of a component or of an output, a link in a `<bi-markdown>`) could carry figures to another site. An output refuses it (`output-script-link`, an error: nothing is rendered) unless its host is in `linkHosts` (`link_hosts` in Python, `--link-host`). Without it none is accepted, and `mailto:` never is. The links written in the page are unchanged, also when the script writes the same address again.

The preview in the page knows no host list: it shows such a link as its text, with the message in **Details**. So it never shows a link the sent output refuses.

### A component on one value { #dashboard-script-value }

No attribute of a component filters on a value by itself. Declare a parameter in your engine, here in the [file of measures](measures-file.md), and write it on the component: `param-only-country="${dashboard.escape(row.country)}"`. The engine gives the value to the database as a query parameter, never as SQL. In a sandboxed dashboard, [`sanitizeParams`](query-contract.md#your-own-parameters) must accept it. Do not write a value in `where` or in a `measure`: those are SQL.

``` yaml
params:
  only_country:
    type: string
    where: country = {value}
```

Or draw rows the script has, with no other query: [`<static-data>`](components.md#static-data).

A query of the script needs no parameter: `dashboard.query({ measures: ['revenue'], filters: { ...dashboard.filters.getAll(), country: row.country } })`.

### If your server runs the queries itself { #dashboard-script-plans }

A page with a script takes several plans: the script is run from its start with the answers known, and the plan gives the queries still missing, until `complete` is true. `Artifact.render`, the schedules and the tabs of the outputs do it for you.

```js
const answers = { contract: 2, as_of: today, computed_at: new Date().toISOString(), answers: {}, errors: {} };
let plan;
do {
  plan = await planOutputs(html, { today, answers });
  for (const { key, spec } of plan.queries) {
    answers.answers[key] = await engine.query(spec);   // with the rights of whoever the output is for
  }
} while (!plan.complete);
const { files } = await renderOutputs(html, answers);
```

In Node, the script needs `quickjs-emscripten-core` and `@jitl/quickjs-wasmfile-release-sync`, optional dependencies npm installs with the package; the Python package has them.

## The validator

`validateDashboard` (JavaScript) and `Artifact.validate` (Python) check the outputs of a page with the rest: same codes, same messages, with an `output` key naming the output (its id, else its kind). The checks that need the answers (sizes, rows) are made by the render.

| Code | Level | When |
|---|---|---|
| `output-placement` | error | An output tag inside a section, or with content. |
| `output-duplicate` | error | Two `<output-email>` (or Teams, Slack, Google Chat). |
| `output-id` | error | Two `<output-xlsx>` (or PNG) without an id, or one id for two outputs. |
| `output-selector` | error | A selector of `include` that is not supported. |
| `output-selector-empty` | error | A selector that matches nothing (with the closest id: did you mean `#kpis`?). |
| `output-for-conflict` | error | `include` takes an element whose `for` keeps it from this output. |
| `output-for-unknown` | warning | A word of `for` that names no output of the page. |
| `output-attach` | error | `attach` names no output, or an output that is not a file. |
| `output-attribute` | error | `link` not https, an unknown `timezone`, `max-rows` not a number, `width` out of 300–2000. |
| `output-placeholder` | error | A placeholder other than `{period}`, `{as_of}` and `{title}`. |
| `output-literal-figure` | warning | A figure written in a subject, a title or a text. |
| `output-required-filter` | error | A filter with `required` and no `default`: a static output cannot ask. |
| `output-refused` | error | A component the channel cannot draw (the table above). |
| `output-simplified` | warning | A component the channel draws another way. |
| `output-limit` | error or warning | Over a limit of the channel (below); rows cut. |
| `output-experimental` | warning | Slack charts, Teams charts on mobile. |
| `output-answers` | error | At render: a query of the output failed, or has no answer (`--allow-errors` renders it with "Not available"). |

## Limits

| Channel | Limit | What the render does | Source |
|---|---|---|---|
| Email | HTML under 100 KB (Gmail clips longer mails) | warning at 90 KB, error at 100 KB | Gmail |
| Email | attachments and images: 10 MB | error | common SMTP limits |
| Teams | a card of 28 KB | error | [Teams: format cards](https://learn.microsoft.com/en-us/microsoftteams/platform/task-modules-and-cards/cards/cards-format) |
| Teams | 6 columns per table | the first 6, a warning | Adaptive Cards `Table` |
| Teams | 6 components read well | warning | |
| Slack | 50 blocks per message | error | [Block Kit](https://docs.slack.dev/reference/block-kit/blocks) |
| Slack | 2 `data_visualization` per message, 20 points, 12 series or pie segments, labels of 20 characters | the others as tables; cut | [data_visualization block](https://docs.slack.dev/reference/block-kit/blocks/data-visualization-block) |
| Slack | tables: 100 rows, 20 columns, 10,000 characters across the tables of a message | cut, with a warning | [table block](https://docs.slack.dev/reference/block-kit/blocks/table-block) |
| Google Chat | 32,000 bytes, 100 widgets | error | [Cards v2](https://developers.google.com/workspace/chat/api/reference/rest/v1/cards) |
| PNG | 300 to 2000 pixels wide | error | |
| Microsoft Graph | 3 MB per attachment in JSON | `to_graph_message` refuses; send the `.eml` instead | [sendMail](https://learn.microsoft.com/en-us/graph/api/user-sendmail) |

## In the browser

- **0 or 1 output**: the page is the dashboard, unchanged; the output tags draw nothing.
- **2 outputs or more**: a tab bar at the top, **Dashboard · Email · Teams · Slack · Google Chat · Excel · PNG**, only those declared. Each tab renders from the answers of the page, through the same code as `render`: first the preview (the email in a 600 px frame, an approximate mock-up of each card, the Excel file as a spreadsheet with its sheet tabs, the images); under it a line with the period of the default selection; one row of actions (the official tool, the files); a status line (the checks, the size against the limit), the errors in view, the warnings and each check in **Details**, open when something is refused. Its code, `bi-components-outputs.js`, loads only then.
- `<meta name="bi-components-outputs" content="always">` shows the tab bar for one output too, `content="off"` never. `content="preview"`, for a page that previews its outputs (the playground): the tab bar for one output too, the messages (email, Teams, Slack, Chat) first in the order of the page, then Dashboard, then the files (Excel, PNG), and the first tab opens. Otherwise Dashboard comes first and opens.
- A Teams, Slack or Google Chat tab: **Preview | Code** at its top, Preview first. **Code** shows the JSON, pretty-printed, with **Copy** in its corner, in two forms: **Card** (the Adaptive Card alone, for the Designer; the `blocks` for the Block Kit Builder; the `card` of `cardsV2` for the Card Builder) and **Message** (what a webhook or an API takes: `teams.message.json`, `slack.json`, `google_chat.json`). These tabs offer no download: copy from Code, and paste in the official tool for the exact rendering. In a sandboxed frame the Host copies for the click (`clipboard`, on by default), else the JSON is selected for Ctrl+C.
- The files keep their buttons: the `.eml`, the `.xlsx`, the `.png`. In a sandboxed frame, the `outputs` option of [`embedDashboard`](embed-dashboard.md) writes that line, and the Host [checks and saves](security-controls.md#downloads) the files with `downloads`.
- No tab sends: the library renders, your server sends ([Sending](security-controls.md#sending)). **Send** and **Schedules** of the [chat kit](python/artifacts.md#destinations) render on its server with `Artifact.render` and post each output.
- An element whose `for` does not name `dashboard` is hidden in the dashboard.
- The [Open Data Analytics](https://opendata.unytics.io) gallery shows the dashboard only (`outputs: false`): its rules neither require nor refuse output tags, it sends nothing, and a page keeps them in its source for whoever reuses it.

## Command line

`bi-components render` (npm), and `python -m bi_components render` with the same arguments (the Python package runs its own renderer).

```bash
# 1. The queries, with the filters frozen at their defaults
bi-components render plan page.html --today 2026-12-14 --timezone Europe/Paris > plan.json
# 2. Your engine answers plan.queries, with your credentials, into answers.json (below)
#    While plan.complete is false (a dashboard script): the same command with --answers answers.json, and answer the rest
# 3. The outputs
bi-components render page.html --answers answers.json --link https://example.com/dashboards/sales --out outputs/
```

Every option, the plan it prints and the files it writes: [`bi-components render`](cli.md#render). Exit code: 1 when an asked output has an error, so nothing incomplete is sent by default.

## The answers file

The frozen block of a dashboard: the answer of each query by its key. JSON Schema: [answers.schema.json](https://unytics.io/bi-components/schema/answers.schema.json).

```json
{ "contract": 2,
  "computed_at": "2026-12-14T06:58:00Z", "as_of": "2026-12-14", "timezone": "Europe/Paris",
  "state": { "filters": { "channel": "Web" }, "dateRange": ["2026-12-07", "2026-12-13"], "options": {} },
  "answers": { "3f9a0c1d2e4b5a69": { "contract": 2, "columns": [{ "name": "revenue", "label": "Revenue", "format": "eur" }], "rows": [], "meta": {} } },
  "errors":  { "8b21d0e44f0c9a12": { "message": "Access denied on store" } } }
```

- `contract`: `2`, the [contract](query-contract.md#the-contract) of this version of BI Components. A file of another contract, or without one (a file of before, with `version`), is refused: `answers file: contract is 2 (this version of BI Components), not 1`. Each answer may say its contract too, as an engine answers it; another one than `2` is refused.
- Each answer is an [answer of the contract](query-contract.md#the-answer): its `columns` (label, format, `variation`, the columns of role `previous` and `variation`, `date` for a time series) and its `rows`. An answer without `columns`, or with a key of `meta` of contract 1, is refused with a message that says what to write. A `variation` column is shown as it is in every output, never recomputed from `previous`.
- **Key**: the SHA-256 of the canonical JSON of the query (keys sorted, the values of each filter sorted, `measures` and `dimensions` in their order), 16 hexadecimal characters. `queryKey` in JavaScript, `query_key` in Python: the same, on the same cases.
- `computed_at` is the "Data at" line of every output. `meta.sql` is dropped.
- `errors`: a query refused or failed. Its component shows "Not available", and the render fails unless `--allow-errors`.

## The module

`bi-components/render`, for Node 18 and later. Not in `dist/bi-components.js`.

```js
import { planOutputs, renderOutputs } from 'bi-components/render';

const plan = await planOutputs(html, { today: '2026-12-14', timezone: 'Europe/Paris' });
// ... your engine answers plan.queries, into answers
const { ok, files, report, results } = await renderOutputs(html, answers, { link: 'https://example.com/dashboards/sales' });
```

Charts as images need `echarts` and `@resvg/resvg-wasm`, optional dependencies of the npm package; cards and Excel files need neither.

| Export | |
|---|---|
| `planOutputs(html, { today, timezone, outputs, answers })` | Resolves to the plan: `{ as_of, today, timezone, state, selection, complete, queries: [{ key, spec, components }], outputs }`. `answers`: the answers file so far; `queries` are those it does not have. `complete` is false while a [dashboard script](#dashboard-script) asks more: plan again with the answers. |
| `renderOutputs(html, answers, { today, timezone, outputs, link, linkHosts, allowErrors, lang, now })` | Resolves to `{ ok, files, report, results }`. `files`: `[{ name, type, bytes }]`. `results`: each output by name, as data (the card, the HTML of the email and its images). |
| `checkAnswersFile(answers)` | Throws a `TypeError` for an answers file of another contract, or without one. `planOutputs` and `renderOutputs` call it first. |
| `checkOutputs(root)` | The problems of the output tags of a tree, as the [validator](#the-validator) reports them. |
| `parseTree(html)` | The tree the outputs read: `{ tag, attrs, children, offset }`, without a DOM. |
| `toEml(email, { date })` | The bytes of an `.eml` from the email of `results`. |
| `queryKey(spec)`, `canonicalJson(spec)` | The [key](#the-answers-file) of a query, and the canonical JSON it hashes. |
| `verdictTable()` | The [table of verdicts](#what-each-channel-does-with-each-component), as data. |
| `KINDS`, `LIMITS`, `DEFAULT_ROWS` | The kinds of output in the order of the tab bar, the [limits](#limits) of each channel, the rows of a `<data-table>` per output. |
| `handleRequest(request)`, `PROTOCOL_VERSION` | The JSON protocol of `render --stdin` and of the renderer of the Python package: one request in, one result out, files base64-encoded. It never throws. |

## Python

`bi_components.outputs`, with no Node to install: [Outputs and channels](python/outputs.md#outputs).

## Security

A value of the data, a label or a title becomes inert text in every channel; each channel has its own markup, so its own escaping:

- **Email**: HTML-escaped, in a table layout with inline styles; no script, no style sheet, no class. Links: https only, no credentials.
- **Teams**: TextBlock Markdown escaped (`*`, `_`, `[`, `]`, `#`, lists…): a value cannot write a link nor a format. Chart labels are plain text.
- **Slack**: `&`, `<` and `>` as entities, so `<!channel>`, `<@U123>` and `<https://x|y>` written in the data neither notify nor link; `*`, `_`, `~` and `` ` `` neutralised. Headers, chart labels and table cells are plain text.
- **Google Chat**: `<`, `>` and `&` escaped (its format is a few HTML tags); no `<users/...>` mention can be formed.
- **Links**: `link` and `--link` must be https; `--link-host` limits them to your hosts, and is the only way to accept one [a dashboard script writes](#dashboard-script-links).

Rendering never touches the network; `bi_components.channels` is an optional sending brick, stateless, with no scheduling. The host delivers, with its own credentials (SMTP or Microsoft Graph, a Slack bot token, a Teams workflow, a Google Chat webhook). The queries of a render are those of the dashboard with its default filters, and those of its [dashboard script](#dashboard-script), round after round; each is asked once, by the host, with the rights of whoever the output is for (`rights` in Python, `restrictFilters` in JavaScript).
