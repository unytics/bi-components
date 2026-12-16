# Outputs

The guide: [One dashboard, every output](../guides/outputs.md). This page holds the detail: every attribute, what each channel does with each component, the codes of the validator, the limits, the command line, the module and the Python API, the answers file, and how each channel escapes the data.

## The tags

An output tag is a direct child of the page (or of `<bi-dashboard>`), after the content. It draws nothing in the dashboard and has no content. One `<output-email>`, `<output-teams>`, `<output-slack>` and `<output-google-chat>` per page; as many `<output-xlsx>` and `<output-png>` as you like, each with its `id`.

| Tag | Gives | Files of a render |
|---|---|---|
| `<output-email>` | An email: key figures and tables as text, charts as PNG images by `cid:`, files of other outputs attached. | `email.eml`, `email.html`, `email/chart-N.png` |
| `<output-teams>` | A Microsoft Teams card: Adaptive Card 1.5, with the charts Teams draws (`Chart.*`). | `teams.json` (the card), `teams.message.json` (for a Workflows webhook) |
| `<output-slack>` | A Slack message for a bot: Block Kit, with the charts (`data_visualization`) and tables (`table`) Slack draws. No image. | `slack.json` (`{ text, blocks }`) |
| `<output-google-chat>` | A Google Chat card (`cardsV2`): key figures, charts as text bars, tables as grids. No image. | `google_chat.json` (`{ text, cardsV2 }`) |
| `<output-xlsx>` | An Excel file: a sheet per chart or table, with every row, the key figures, an About sheet. | `<file-name>.xlsx` |
| `<output-png>` | A PNG image per chart. | `<name>.png` and `<name>.alt.txt` |

### Attributes of every output tag

| Attribute | |
|---|---|
| `include` | What the output takes: selectors separated by commas, in the order of the page. A tag (`bar-chart`), `#id`, `.class`, `[attr]`, `[attr="value"]`, compounds (`section.kpi`), and descendants (`#detail bar-chart`). No `>`, `+`, `~`, `*` nor pseudo-classes. Without it, the whole page. A selector that matches nothing is an error. |
| `title` | The heading of the card or mail, the name of the file: the first `<h1>` by default. |
| `link` | The https address of "Open the dashboard". No button without it; `--link` of the render wins over it. |
| `max-rows` | The rows of each `<data-table>`: email 25, Teams 10, Slack 20, Google Chat 10 by default, at most 500, 50, 100 and 50. The Excel file takes every row. |
| `lang` | The language of its texts and formats (`en`, `fr`): the `lang` of the page by default. |
| `timezone` | The IANA time zone of today, of the period and of "Data at" (`UTC` by default). |
| `id` | Names the output in `attach`, `for` and `--output`; required when a page has two outputs of one kind. |

### Attributes of one tag

| Tag | Attribute | |
|---|---|---|
| `<output-email>` | `subject` | The subject: the title by default. |
| | `preheader` | The text a mailbox shows after the subject: the selection by default. |
| | `attach` | The `#id`s of `<output-xlsx>` and `<output-png>` to attach: `attach="#data, #chart"`. |
| `<output-slack>` | `text` | The text of the notification: the title and the first key figure by default. |
| `<output-xlsx>`, `<output-png>` | `file-name` | The name of the file, without extension: the title by default (`-2`, `-3` after it for several images). |
| `<output-png>` | `width` | The width of the images in pixels, 300 to 2000 (1200). |

In `subject`, `preheader`, `title`, `text` and `file-name`, `{period}` (November 2026), `{as_of}` (1 December 2026) and `{title}` are replaced. Never write a figure there: the validator warns (`output-literal-figure`), since it would not change with the data.

### `for`

`for="xlsx"` on any element keeps it, and what it holds, to those outputs: the kinds (`email`, `teams`, `slack`, `google_chat`, `xlsx`, `png`), `dashboard` (the live page), or the `#id` of an output. An element with `for` and without `dashboard` is hidden in the dashboard. `<label for>` and `<output for>` keep their HTML meaning.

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
| `<heatmap-chart>` | yes | no | no | no | yes | yes |
| `<histogram-chart>` | yes | simplified | simplified | simplified | yes | yes |
| `<funnel-chart>` | yes | simplified | simplified | simplified | yes | yes |
| `<waterfall-chart>` | yes | simplified | simplified | simplified | yes | yes |
| `<score-card>` | yes | yes | yes | yes | yes | no |
| `<bi-value>` | yes | yes | yes | yes | yes | no |
| `<bi-markdown>` | yes | yes | yes | yes | simplified | no |
| `<data-table>` | yes | yes | yes | simplified | yes | no |
| `<bar-chart-grid>` | yes | no | no | no | yes | yes |
| `<measures-explorer>` | no | no | no | no | no | no |
| `<tables-list>` | no | no | no | no | no | no |
| `<table-columns>` | no | no | no | no | no | no |
| `<tab-group>` | simplified | yes | simplified | yes | yes | yes |

Simplified, and how:

- **Teams**: an area is drawn as a line; a histogram as vertical bars, its bins as categories; a funnel as horizontal bars; a waterfall as a table of its steps; horizontal bars with `breakdown-by` (and not `stacked`) as stacked bars; a comparison as a second series. Each chart has a text fallback (its description). `reference` and `annotations` are dropped. A tab group becomes buttons that show one tab at a time. **Charts on mobile are experimental**: their rendering in the iOS and Android apps is not verified yet.
- **Slack**: **charts are experimental** (their blocks follow Slack's documentation; their rendering is not verified yet). Bars are vertical, a doughnut is a pie, a histogram and a funnel are bars; two charts per message, the others as tables; a waterfall is a table of its steps; 20 points per chart (the last 20 of a time series); tabs are stacked sections.
- **Google Chat**: bars, pies, histograms and funnels are text bars (10 at most, with their shares for pies and funnels); a line or an area is a sparkline of text with its first and last values; a waterfall and a table are grids of 10 rows and 3 columns at most; tabs are collapsible sections.
- **Email**: tabs are stacked sections; a sparkline of a key figure is left out.
- **Excel**: a `<bi-markdown>` leaves its text out of the file; its values are in the sheet "Key figures".
- **Text** (`<bi-markdown>`): each channel writes it with its own format, the values formatted as in the dashboard and coloured by their change where the channel can: the email in HTML, Teams in TextBlocks, Slack in `mrkdwn`, Google Chat in its HTML subset. A quote is a quote in the email and Slack, a container in Teams, italics in Google Chat; a list inside an item is indented. Every character of the text and of the data is escaped for the channel, and a link keeps `https:`, `http:` or `mailto:` only.
- **Every card**: a `<data-table>` with `breakdown-by` is flattened (the breakdown becomes a column), subtotals are left out; a key figure loses its sparkline.

Not drawn anywhere but the dashboard: filters (frozen at their default, and written in the selection line), `<url-state>`, the sources, scripts.

A `<histogram-chart table="...">` needs `bin-width`, and a `<bar-chart-grid>` needs `by`, in any output: a static output asks its queries once.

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
- No tab sends: the library renders, your server sends ([Sending](security-controls.md#sending)). The playground's **Schedule** and its **Send now** render on its server with `Artifact.render` and post each output.
- An element whose `for` does not name `dashboard` is hidden in the dashboard.
- The [Open Data Analytics](https://opendata.unytics.io) gallery shows the dashboard only (`outputs: false`): its rules neither require nor refuse output tags, it sends nothing, and a page keeps them in its source for whoever reuses it.

## Command line

`bi-components render` (npm), and `python -m bi_components render` with the same arguments (the Python package runs its own renderer).

```bash
# 1. The queries, with the filters frozen at their defaults
bi-components render plan page.html --today 2026-12-14 --timezone Europe/Paris > plan.json
# 2. Your engine answers plan.queries, with your credentials, into answers.json (below)
# 3. The outputs
bi-components render page.html --answers answers.json --link https://example.com/dashboards/sales --out outputs/
```

| Option | |
|---|---|
| `--today YYYY-MM-DD` | The day the periods are computed from: today in `--timezone` for `plan`, `as_of` of the answers for a render. |
| `--timezone zone` | The IANA time zone of today and of "Data at" (`UTC`). |
| `--output id\|kind` | Only this output (repeat it); all by default. |
| `--answers file.json` | The answers of the plan. |
| `--link https://...` | The address of "Open the dashboard" (wins over the `link` attribute). |
| `--link-host host` | Links only to this host (repeat it). |
| `--allow-errors` | Render an output whose queries failed, with "Not available" in their place. |
| `--out dir` | Where the files go (`.`). |
| `--json` | Print `{ ok, report, files }` (files base64-encoded) instead of writing files. |
| `--stdin` | One request `{ "command": "plan" \| "render", "html", "answers", "options" }` on stdin, one JSON result on stdout. |

Exit code: 0; 1 when an asked output has an error (nothing incomplete is sent by default); 2 for a wrong usage. `report.json` holds the verdicts of each output, its size and its messages.

The plan: `{ version, as_of, timezone, state, selection, queries: [{ key, spec, components }], outputs: [{ id, kind, queries }] }`. A query the outputs share is in it once.

## The answers file

The frozen block of a dashboard: the answer of each query by its key. JSON Schema: [answers.schema.json](https://unytics.io/bi-components/schema/answers.schema.json).

```json
{ "version": 1, "contract": "1",
  "computed_at": "2026-12-14T06:58:00Z", "as_of": "2026-12-14", "timezone": "Europe/Paris",
  "state": { "filters": { "channel": "Web" }, "dateRange": ["2026-12-07", "2026-12-13"], "options": {} },
  "answers": { "3f9a0c1d2e4b5a69": { "rows": [], "meta": {} } },
  "errors":  { "8b21d0e44f0c9a12": { "message": "Access denied on store" } } }
```

- **Key**: the SHA-256 of the canonical JSON of the query (keys sorted, the values of each filter sorted, `measures` and `dimensions` in their order), 16 hexadecimal characters. `queryKey` in JavaScript, `query_key` in Python: the same, on the same cases.
- `computed_at` is the "Data at" line of every output. `meta.sql` is dropped.
- `errors`: a query refused or failed. Its component shows "Not available", and the render fails unless `--allow-errors`.

## The module

`bi-components/render`, for Node 18 and later. Not in `dist/bi-components.js`.

```js
import { planOutputs, renderOutputs } from 'bi-components/render';

const plan = planOutputs(html, { today: '2026-12-14', timezone: 'Europe/Paris' });
// ... your engine answers plan.queries, into answers
const { ok, files, report, results } = await renderOutputs(html, answers, { link: 'https://example.com/dashboards/sales' });
```

`files`: `[{ name, type, bytes }]`. `results`: each output by name, as data (the card, the HTML of the email and its images). Also `checkOutputs`, `queryKey`, `toEml`, `verdictTable`. Charts as images need `echarts` and `@resvg/resvg-wasm`, optional dependencies of the npm package; cards and Excel files need neither.

## Python

`bi_components.outputs`, with no Node to install: a wheel of your platform carries the renderer as one executable (Linux x64 and arm64, macOS, Windows). The pure wheel runs it with the system's `node` (18 or later). `BIC_RENDER_BIN` names a renderer of your own.

```python
from bi_components import Artifact

result = Artifact(html=html).render(engine, today="2026-12-14", timezone="Europe/Paris",
                                    rights={"store": ["M001", "M002"]}, link="https://example.com/dashboards/sales")
smtp.send_message(result.email.to_mime(sender="reports@example.com", to=["team@example.com"]))
requests.post(teams_workflow_url, json=result.teams.payload)
```

The steps one by one, for a host that runs the queries itself:

```python
plan = Artifact(html=html).plan(today="2026-12-14", timezone="Europe/Paris")
answers = plan.answers(engine, rights=rights)        # or plan.answers_from(run), or plan.answers_from_results({key: result}, errors={key: message})
result = plan.render(answers, link="https://example.com/dashboards/sales")
```

| Method | |
|---|---|
| `artifact.plan(*, outputs=None, today=None, timezone=None)` | The `Plan` (the outputs named in `outputs`, or all): `as_of`, `state`, `queries` (`Query(key, spec, components)`), `outputs`. |
| `plan.answers(engine, *, rights, frozen_by=None, computed_at=None)` | The answers file, each query answered by `engine.query(spec, rights=rights)`. A query that raises is written in `errors` as "Query failed", what a reader of the output may see; the exception goes to the log (logger `bi_components`). |
| `plan.answers_from(run, *, frozen_by=None, computed_at=None)` | The same from your function `run(spec) -> {"rows", "meta"}`, which applies the rights itself. |
| `plan.answers_from_results(results, *, errors=None, frozen_by=None, computed_at=None)` | The same from your own results by key, and your own `errors` by key: write messages a reader may see. |
| `plan.render(answers, *, outputs=None, link, link_hosts, allow_errors, today, timezone, lang, now)` | The `RenderResult`: `ok`, `files`, `report`, `messages`, `outputs`, and `email`, `teams`, `slack`, `google_chat`. `write(folder)` writes every file; `send(deliveries)` sends them ([channels](python/outputs.md#channels)). |
| `Artifact(html=html).render(engine, *, rights, outputs=None, ...)` | Plan, answer with the engine and render. `rights` is required ([Rights](python/index.md#rights): `rights=None` reads every row). Each query takes the path of a query of a page: `engine.query(spec, rights=rights)`, which checks it (`sanitize_spec`) and applies `rights` (`restrict_filters`). The outputs say "Query failed" for a query that failed; `result.query_errors` gives the host the exception of each, by query key. `artifact.outputs` lists the outputs it declares. |

`EmailOutput`: `subject`, `html`, `text`, `images` (with their `content_id`), `attachments`, `eml`; `to_mime(sender=, to=, cc=, reply_to=)` (an `email.message.EmailMessage` for `smtplib`), `to_eml(...)`, `to_graph_message(to=, cc=)` (the JSON of Microsoft Graph `sendMail`). `CardOutput`: `card`, `payload` (what to post), `size`. `XlsxOutput`: `filename`, `data`, `sheets`. `PngOutput`: `images`.

## Security

A value of the data, a label or a title becomes inert text in every channel; each channel has its own markup, so its own escaping:

- **Email**: HTML-escaped, in a table layout with inline styles; no script, no style sheet, no class. Links: https only, no credentials.
- **Teams**: TextBlock Markdown escaped (`*`, `_`, `[`, `]`, `#`, lists…): a value cannot write a link nor a format. Chart labels are plain text.
- **Slack**: `&`, `<` and `>` as entities, so `<!channel>`, `<@U123>` and `<https://x|y>` written in the data neither notify nor link; `*`, `_`, `~` and `` ` `` neutralised. Headers, chart labels and table cells are plain text.
- **Google Chat**: `<`, `>` and `&` escaped (its format is a few HTML tags); no `<users/...>` mention can be formed.
- **Links**: `link` and `--link` must be https; `--link-host` limits them to your hosts.

Rendering never touches the network; `bi_components.channels` is an optional sending brick, stateless, with no scheduling. The host delivers, with its own credentials (SMTP or Microsoft Graph, a Slack bot token, a Teams workflow, a Google Chat webhook). The queries of a render are those of the dashboard with its default filters, asked once, by the host, with the rights of whoever the output is for (`rights` in Python, `restrictFilters` in JavaScript).
