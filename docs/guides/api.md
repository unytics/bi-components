# JavaScript API

The reference of what scripts can call: `window.dashboard` in a dashboard, `<source-api>` in a page of your own, `embedDashboard` in a Host. The tags and their attributes are in [Components](../components.md).

## How the pieces fit

BI Components are **decoupled from the way queries are executed**. A component only knows one thing: `window.dashboard`. A *connector* installs it, and each [setup](index.md) has its own.

``` text
 <score-card>  <bar-chart>  <line-chart>  <data-table>  <value-filter>   custom scripts
        \            |            |             |            |            /
         +-------------------- window.dashboard ---------------------+
                |                         |                          |
       1 · Static page            2 · Your backend             3 · Sandbox
       duckdb-wasm.js             http-api.js                  iframe-bridge.js, in the frame
       DuckDB-WASM in the         fetch: one POST per          postMessage to the Host
       browser                    batch of queries             (host-bridge.js, in your page)
```

`npm run build` makes two files from [`src/`](https://github.com/unytics/bi-components/tree/main/src):

| File | Where it runs | Connector it installs |
|---|---|---|
| `bi-components.js` | In your page, with `<source-table>` | `duckdb-wasm.js` |
| | In your page, with `<source-api url="...">` | `http-api.js` |
| | In a frame of `embedDashboard`, which marks its document with `<meta name="bi-components" content="embedded">` | `iframe-bridge.js` |
| `bi-components-host.js` | In your page, the Host of sandboxed frames | `host-bridge.js`: the other end of `iframe-bridge.js` |

In a page, `<source-api>` installs `http-api.js` and `<source-table>` DuckDB-WASM, each time one is added: a site that changes pages without reloading them gets the right connector on every page.

## `window.dashboard`

The same members in every setup. See [Custom charts and scripts](custom-charts.md) for how to use them.

| Member | Description |
|---|---|
| `query(specOrName, { timeoutMs = 30000 })` | Returns `Promise<{ rows, meta }>`. Takes a [query](#the-query) object, or the name (string) of a named query: a `<source-view>` of a static page, or a query your server or Host defines (`'region_profile'` is short for `{ mode: 'named', name: 'region_profile' }`). When `filters` / `date_range` are omitted, the current selection is used. |
| `filters.get(dimension)` / `filters.getAll()` | Current selection: `string`, `string[]` or `undefined`. |
| `filters.set(dimension, value)` | Sets a filter, or removes it with `null`. |
| `filters.toggle(dimension, value, { multi })` | What a click does. Simple click: select / unselect the value. `multi: true` (`Ctrl` / `Cmd` + click): add / remove the value of a multi-selection. |
| `filters.clear()` | Removes every dimension filter. |
| `filters.getDateRange()` / `filters.setDateRange([start, end] \| null)` | The period (`"YYYY-MM-DD"` strings), kept apart from dimension filters. |
| `filters.getOptions()` / `filters.setOption(key, value)` | Options of the page (`period_comparison_method`, `date_granularity`, or any key of your own). |
| `variables` | Read-only values given by the Host, such as `locale`, or `messages`: texts of the [dictionary](customization.md#the-dictionary). |
| `theme` | `{ mode: "light" \| "dark", palette: string[] }`. |
| `subscribe(callback)` | `callback({ type })` is called on every change: `filters`, `dateRange`, `options`, `variables`, `theme`, `sourcesReady`, and in a frame `capabilities` (the Host started or stopped accepting downloads or prints). Returns `unsubscribe()`. |
| `sync({ theme, variables, filters, dateRange, options })` | Pushes a state from outside: how a page of your own switches to dark mode, and what a Host's `setState` does in a frame. |
| `registerSource(config)` | Page of its own only. Used by `<source-table>` / `<source-view>`: `{ name, url \| data \| sql, columns, dateColumn }`. DuckDB-WASM takes all of them; `<source-api>` and the connector of a Claude artifact take a view (`{ name, sql, dateColumn }`) and send it with each table-mode query on its name, as `view: { sql, date_column }`; Cube and Supabase refuse the queries on a view. |
| `sql(query)` | Static page only. Runs raw SQL on the local database and returns the rows. |
| `refresh()` | With `<source-api>` only. Every component asks again. |
| `download({ name, type, content })` | Saves a file: what the [`download`](../components.md#download) button of a component calls. `type` is `'text/csv'`, `'image/png'` or the Excel type (`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`); `content` is a string: the text of the CSV, the data URL of the image, or for Excel the table as JSON, `{ columns: [{ key, label, format }], rows }`, from which the file is written. In a frame it exists only when the Host accepts downloads (`downloads`), and the Host saves the file after [its checks](security.md#downloads). Absent from a connector that cannot save a file: the components then show no button. |
| `ready()` | Called automatically when every component has rendered once: a Host gets `onReady`, a page of your own the `dashboard-rendered` event on `document`. |

The page dispatches `dashboard-ready` on `document` each time a connector installs `window.dashboard`. With `<source-api>`, it also dispatches `bic:event` for each query answered or refused, the first figure and the first render: see [Observability](evals.md#on-a-page-with-source-api).

## The query

What a component sends, and what `query()` takes. The presence of the `table` attribute decides its mode.

### Named measures: no `table`

``` html
<bar-chart measure="revenue" by="region" compare="year">
```

sends `{ "mode": "semantic", "metrics": ["revenue"], "dimensions": ["region"], "period_comparison_method": "yoy", ... }`, with the filters and the period of the page. Each field, the attribute it comes from, and what your code answers: [Your metrics engine: from a tag to a query](query-engine.md#from-a-tag-to-a-query).

### SQL expressions: `table="..."`

``` html
<bar-chart table="stocks" measure="avg(stock_value)" by="company" breakdown-by="sector" sort-by="avg(stock_value) desc" limit="20">
```

``` json
{
  "mode": "table",
  "table": "stocks",
  "metrics": ["avg(stock_value)"],
  "dimensions": ["company"],
  "breakdown": "sector",
  "breakdown_limit": 6,
  "attributes": [],
  "filters": { "country": ["US", "FR"] },
  "date_range": ["2026-01-01", "2026-11-30"],
  "sort_by": "avg(stock_value)",
  "sort_ascending": false,
  "limit": 20
}
```

Measures and dimensions are SQL expressions; a trailing alias (`measure="sum(ca) as ca"`) is used as the displayed name. The SQL itself is only written by the connector ([`sql_compiler.js`](https://github.com/unytics/bi-components/blob/main/src/connectors/sql_compiler.js)): `WHERE` (with `IN (...)` for multi-selections and the period when the table has a `date-column`), `GROUP BY`, `ORDER BY`, `LIMIT`. Result rows are keyed by the exact strings of the query (`row["avg(stock_value)"]`).

Optional fields: `where` (a condition, refused from a sandboxed frame), `date_column`, `date_granularity` (from `time`: the rows are grouped by period of the date column), `normalized` (shares of the total instead of values).

### `params`

`param-*` attributes travel as they are, in both modes:

``` html
<score-card measure="revenue" param-scope="like_for_like" param-with-tax>
```

``` json
{ "mode": "semantic", "metrics": ["revenue"], "params": { "scope": "like_for_like", "with_tax": true } }
```

The library carries `params` without interpreting them (they also keep two score cards apart when batching). A Host **drops them unless it validates them**, with `sanitizeParams`.

### `meta`

Optional help for the display, in the answer `{ rows, meta }`: `formats`, `labels`, `time_col`, `comparisons`. See [Your metrics engine: the answer](query-engine.md#the-answer). In a static page, `meta.sql` holds the SQL that was run.

## `<source-api>`

Sends the queries of a page to your server: the [backend setup](backend.md).

``` text
POST <url>   { ...body, "queries": { "q1": query, "q2": query } }
         ->  { "answers": { "q1": { "rows": [...], "meta": {...} }, "q2": { "error": "Unknown metrics: margin" } } }
```

| | |
|---|---|
| `url` attribute | Where the queries go, relative to the page. |
| `body` attribute | A JSON object added to every request: `body='{"profile": "global_hq"}'`. |
| `credentials` attribute | `same-origin` by default: a request to the same site carries its cookies. `include` for an API on another site, which must then allow it with CORS. |
| `body` and `headers` properties | An object, or a function of the dashboard called for each request: ``api.headers = () => ({ authorization: `Bearer ${getToken()}` })``. A `body` property replaces the attribute. |
| `dashboard` property | The dashboard it installed. |
| `refresh()` | Every component asks again. Changing an attribute or a property does it too. |

- The queries a render asks within 10 ms leave together, as one request. A batch of more than 100 queries is split.
- An error of one query goes to the component that asked; a refused request (HTTP 4xx / 5xx) to every query it held, with the `detail` or `error` of its body.
- A new query of a component replaces its previous one, whose answer is ignored. A query times out after 30 s.
- Each `<source-api>` added to the page installs a new `window.dashboard`, with a fresh selection; the components move to it, wherever the element is in the page.

## `embedDashboard`

Shows a dashboard written by someone else in a sandboxed frame, and answers its queries: the [sandbox setup](sandbox.md).

``` js
import { embedDashboard, restrictFilters, validateTableSpec } from 'https://unytics.io/bi-components/dist/bi-components-host.js';

const dashboard = embedDashboard(container, options);
```

`container` is the element the iframe goes in; the iframe takes its width and height.

### Options

| Option | |
|---|---|
| `resolveQuery(query)` | **Required.** Gets every query once validated, and answers it: `{ rows, meta }`, or a promise of it. `query.mode` is `'semantic'`, `'table'` or `'named'`. Throw for what you do not accept: the message is shown in the component that asked. |
| `html` | The dashboard: a string of HTML. Without it, nothing is shown until `load(html)`. |
| `json` | The dashboard in its [JSON form](#the-json-form), in place of `html`. |
| `state` | `{ filters, dateRange, options, variables, theme }` at start. |
| `components` | The address of `bi-components.js`, which each frame loads. By default the file next to `bi-components-host.js`. |
| `resources` | A list of addresses, stylesheets (`.css`), classic scripts (`.js`) and fonts (`.woff2`, `.woff`), every dashboard gets, in this order, before the components. A font is only allowed by the policy of the frame: the `@font-face` of a stylesheet you give loads it. Anything else is refused. |
| `css` | Your own rules, placed after the stylesheets. |
| `layout` | `true` (the default): each frame loads `layout.css`, next to `bi-components.js`, before `resources`. `false`: your own stylesheet lays out the page. See [Layout](customization.md#layout). |
| `theme` | `'light'` or `'dark'` at start. |
| `lang` | The language of the document (`'en'`): the texts of the components, numbers and dates. See [language](customization.md#language). |
| `title` | The title of the iframe, read by screen readers (`'Dashboard'`, `'Tableau de bord'` with `lang: 'fr'`). |
| `sanitizeParams(params)` | Returns the `params` you accept, or throws. Without it, `params` are dropped. |
| `valuesMetric` | The metric to add to a query that asks for the values of a dimension (from `<value-filter>`), for engines that need one. |
| `timeColumn` | The name of the time column of your time series (`'date'`), which a query may sort on. |
| `comparisons` | The comparison methods you accept (`['yoy', 'mom', 'prev_period']`). |
| `maxLimit` | The highest `limit` a query may ask (10000). |
| `maxPendingQueries` | Queries running at the same time (200); the others are refused. |
| `downloads` | `false` by default: a dashboard cannot save a file, and its components show no [download](../components.md#download) button. `true`: the Host saves the files the dashboard asks for, after [its checks](security.md#downloads) (CSV, Excel and PNG only, a name it rebuilds, 20 MB, one per second and five per minute). A function `downloads({ name, type, content })` is called with each checked file before it is saved, to log it or send it to your own export service; return `false` to refuse it, or when you handled it yourself. |
| `print` | `false` by default. `true`: `print()` of the handle can ask the frame for a copy of the dashboard and print it. See [Print a dashboard](sandbox.md#print-a-dashboard) and [its checks](security.md#print). |
| `autoHeight` | `false` by default: the iframe takes the height of `container`. `true`: the iframe takes the height of the dashboard, which its frame reports with a `SIZE` message, at most 5,000 px; a number of pixels is the highest height instead. For a page that grows with its content, a Streamlit app, an [MCP App](mcp-apps.md). See the [security model](security.md#the-height-of-the-frame). |
| `onReady()` | The first render of the dashboard is done. |
| `onStateChange(state)` | The viewer changed a filter, the period or an option. |
| `onRuntimeError({ message, line, stack })` | A script of the dashboard failed. Text written by the dashboard: see the [security model](security.md#what-your-application-must-do). |
| `onLog({ direction, message })` | Every message between the frame and the Host, for debugging. |
| `onEvent(event)` | What happens, to log it: the dashboard loaded, the first figure, each query answered or refused (with its duration), a runtime error, a download, a print. Plain objects with `type`, `time` and `dashboard`, never a data row. An error it throws never reaches the dashboard. See [Observability](evals.md#observability). |
| `dashboardId` | Copied into each event as `dashboard`. Change it with `configure` before `load`. |

An unknown option is refused, with the list of those that exist.

### The handle

| | |
|---|---|
| `setState(partial)` | Pushes theme, filters, period, options or variables to the running dashboard. Nothing is reloaded: `setState({ theme: { mode: 'dark' } })` changes the theme of the frame as it is. |
| `load(html, state)` | Shows another dashboard in the same iframe, without reloading the Host page. Filters, period and options go back to those given at start; theme and variables are kept, or replaced by `state`. Answers to the previous dashboard never reach the new one. With [`createDuckDBEngine`](#createduckdbenginesettings), call `engine.load(html)` first. |
| `configure(rules)` | Changes a rule for the next queries, for instance `{ maxLimit: 500 }` or another `resolveQuery`. |
| `print()` | With the `print` option: prints a checked copy of the dashboard from a frame of the Host. Returns a promise, resolved once the print dialog was asked for. |
| `emit(type, fields)` | An event of your application (the result of `validateDashboard`, a correction) given to `onEvent`, with `time` and `dashboard` added. |
| `state` | The current state, including what the viewer selected. |
| `iframe` | The element it created. |
| `destroy()` | Removes the iframe and stops listening. |

### `createDuckDBEngine(settings)`

DuckDB-WASM in the Host page, for dashboards written with [`<source-table>`](../components.md) and `<source-view>`: the frame has no network, so the Host loads their files and answers the frame with the engine of a page of its own (same download, format detection, gzip, retries and time zones, same SQL, same named measures, same messages). The same HTML gives the same figures in a page of its own and in `embedDashboard`.

``` js
import { embedDashboard, createDuckDBEngine } from 'https://unytics.io/bi-components/dist/bi-components-host.js';

const engine = createDuckDBEngine();
engine.load(html, { base: 'https://example.com/artifacts/sales/' });
const dashboard = embedDashboard(container, { html, resolveQuery: engine.resolveQuery });

// Another dashboard, without reloading the page: DuckDB-WASM stays started, the tables already loaded are kept
engine.load(otherHtml, { base: 'https://example.com/artifacts/stocks/' });
dashboard.load(otherHtml);
```

`createDuckDBEngine` is in `bi-components-host.js`; the engine itself is `bi-components-duckdb.js`, next to it (24 kB compressed, also `import { createDuckDBEngine } from 'bi-components/duckdb'`), imported when the first engine is created. DuckDB-WASM is downloaded from jsDelivr when the first dashboard declares a table: never with these files, never in a frame (`embedDashboard` removes `<source-table>` and `<source-view>` from what it sends to the frame).

| Setting | |
|---|---|
| `maxBytes` | What the tables no dashboard uses may hold before the least recently used are dropped: the size of their files once unzipped, 256 MB by default (DuckDB keeps each file in the memory of the page). `Infinity`: never on its own. |
| `lang` | The language of the messages (`'fr'`); by default that of the Host page. |
| `timeoutMs` | How long a query waits for its table (30 s). |
| `fetch` | The function that downloads the files, for headers of your own. |
| `db` | A DuckDB-WASM database you instantiated yourself (`AsyncDuckDB`, for instance self-hosted), in place of the one from jsDelivr. |

| Method | |
|---|---|
| `load(html, { base, lang })` | Reads the `<source-table>` and `<source-view>` of the dashboard and loads them; `base` is the address their files are relative to (the Host page by default). The same name with the same file (address, `format`, `columns`, `date-column`, `measures-file`) is kept as it is, not downloaded again; the same name with another file replaces the table, and a query asked meanwhile gets the new one. A table that failed is loaded again. Resolves once all are ready or failed: `{ tables, views, errors: [{ name, message }] }`. No need to wait for it: each query waits for its table. |
| `resolveQuery(query)` | The `resolveQuery` of `embedDashboard`. It reaches only the tables and views of the last `load`, refuses any column or function outside them (`validateTableSpec`), and answers as in a page of its own: `{ rows, meta }`, with `meta.sql`. Errors (a file that cannot be downloaded, DuckDB-WASM that cannot start) are thrown with the message a page of its own shows, and appear in the component that asked. |
| `query(query, { names, options, timeoutMs })` | The same, with `names` (the tables and views it may reach) and `options` (`dashboard.state.options`, for the `params` of a file of measures). |
| `retain(names)` | Keeps these tables and views, drops every other one. |
| `sql(text)` | Raw SQL, for your own code; never give it to a frame. |
| `tables` | `[{ name, kind, url, bytes, ready, error }]`. |
| `starts` | How many times DuckDB-WASM was started: 1, unless a start failed and a later `load` tried again. |

### `restrictFilters(filters, allowed)`

Row-level security for `resolveQuery`: **intersects** what the frame asked with what the viewer may see, instead of overwriting it.

``` js
resolveQuery: (query) => callYourEngine({ ...query, filters: restrictFilters(query.filters, { store_code: ['M001', 'M002', 'M003'] }) })
```

- no filter asked on the dimension: the viewer's three stores;
- a click on `M001`: `M001` only, so cross-filtering keeps working on restricted dimensions;
- only values outside the viewer's scope (`M999`): the query is refused with an access error;
- a viewer whose allowed list is empty: refused as well. An empty list never means "no restriction".

### `validateTableSpec(query, tables)`

For queries with SQL expressions: throws unless the table and every column of every expression are in `tables`.

``` js
validateTableSpec(query, { sales: ['date', 'country', 'revenue'] });
```

### `readUrlState(options)` and `writeUrlState(state, options)`

The selection in the address of your page, for a dashboard in a frame. Both are exported by `bi-components-host.js`.

``` js
embedDashboard(element, { html, resolveQuery, state: readUrlState(), onStateChange: writeUrlState });
```

| | |
|---|---|
| `readUrlState({ prefix, mode })` | Returns `{ filters, dateRange, options }` read from the address, with only the keys the address has: what `state` takes. |
| `writeUrlState(state, { prefix, mode })` | Writes `filters`, `dateRange` and `options` in the address with `history.replaceState`, and keeps the other parameters. `variables` and `theme` are never written. |
| `prefix` | For several dashboards in one page: `'sales'` gives `?sales.f.region=North`. |
| `mode` | `'hash'` uses the fragment (`#f.region=North`) instead of the query string. |

The format is `f.<dimension>=<value>` (repeated for several values), `from` and `to`, `o.<option>=<value>`; a number or a boolean is written `json:2026`, `json:true`. Reading is bounded: at most 100 filters, 1000 values per filter and 256 characters per value, dates as `YYYY-MM-DD`. What does not fit is ignored. See [Selection in the address](../components.md#selection-in-the-address).
## `describeView(state, answers, options)`

What the viewer sees, as a short text for a model: the filters, the period and the options, then for each answer its measures and dimensions and its first rows. Pure, in a browser or in Node; exported by `bi-components-host.js`.

``` js
import { embedDashboard, describeView } from 'https://unytics.io/bi-components/dist/bi-components-host.js';

const answers = new Map();  // the latest answer of each query
const dashboard = embedDashboard(container, {
  html,
  async resolveQuery(query) {
    const answer = await yourEngine(query);
    const { filters, date_range, ...same } = query;  // the same chart with another selection replaces its answer
    answers.set(JSON.stringify(same), { spec: query, rows: answer.rows });
    return answer;
  },
});
// For your own agent: "what did I just click?"
const text = describeView(dashboard.state, answers);
```

`answers` is a list or a `Map` of `{ spec, rows }`. `options`: `maxRows` per answer (10), `maxLength` of the text (4,000 characters). Each value is put on one line and clipped to 80 characters. Build it from what your Host holds, never from text the frame sends: then a script of the dashboard cannot write in the context of your model. The values come from your database: text in the data reaches the model.

## `showMcpDashboard(element, options)`

The interface of an [MCP App](mcp-apps.md): a dashboard in the conversation of an assistant. Exported by `bi-components-host.js`. The server writes the `ui://` resource whose page calls it: in Python, `mcp_app_page(script, resources=..., css=..., lang=..., host_styles=...)` and `resource_domains(script, resources)` of `bi_components.mcp_app` give its HTML and the origins of its policy.

The page of that resource calls `showMcpDashboard(element, { resources, css, lang, hostStyles })`. By default the dashboard takes the colours and the font of the client (`hostContext.styles.variables`); `hostStyles: false` keeps the look of the library and of your `resources` (`host_styles=False` of `mcp_app_page`). The theme of the client, light or dark, applies either way. It speaks the protocol of MCP Apps to the client, with no SDK, and shows in `embedDashboard` the `structuredContent.html` of each result of the tool, never its arguments. It shows frozen figures only: a tag whose `table` names an entry of state in the page (`table="q_..."`, a `<script type="application/json" data-bi-state>` written by the server) reads its rows; a tag that cites no result says that the conversation shows results of `query_data` only. No query leaves, no tool is called. A result whose `structuredContent.version` is another version than `version` (the version of the library the server serves) is shown with that version, from jsDelivr, or with the files of the server when jsDelivr cannot give it. Other options: `version`, `timeoutMs` (30,000), `onError(error)`.

## `createConversation(options)`

The conversation loop: `createConversation({ model, measures }).ask(question)` sends the question to your model, validates the dashboard it writes, sends the problems back at most twice, and returns `{ ok, html, reply, problems, warnings, corrections, attempts, history, id }`. Also `import { createConversation } from 'bi-components/conversation'`. The options, the events and the Python and Streamlit versions are in [The conversation loop](generative-ai.md#the-conversation-loop).

## The JSON form

The same tags as JSON, one to one with the HTML, for what speaks JSON: the input or the result of a tool, a catalog of A2UI, a structured output. Exported by `bi-components-host.js`, and by `src/dashboard_json.js`, which runs in Node.

``` js
import { dashboardToHtml, dashboardFromHtml, validateDashboardJson, dashboardJsonSchema } from 'https://unytics.io/bi-components/dist/bi-components-host.js';

dashboardToHtml([{ tag: 'bar-chart', measure: 'revenue', by: 'country', horizontal: true }]);
// -> '<bar-chart measure="revenue" by="country" horizontal></bar-chart>'
```

A dashboard is a list of nodes, or `{ "dashboard": [nodes] }`. A node is a text, or an object: `tag`, its attributes, and the nodes it holds in `children`. An attribute is a text, a number, or `true` for an attribute written without a value; `false` and `null` leave it out. The key is `tag` and not `type`, since `<value-filter>` has an attribute named `type`.

| Function | |
|---|---|
| `dashboardToHtml(json)` | The HTML, one element per line. Throws a `DashboardJsonError` whose `errors` are `{ path, message }`: `dashboard[1].children[0].measure: an attribute is a text, a number or true, not a list`. It checks the shape only: what the tags mean is the job of the validator. |
| `dashboardFromHtml(html)` | The JSON of the HTML: integers as numbers, an attribute without a value as `true`, comments and blank text left out. `dashboardToHtml(dashboardFromHtml(html))` gives the same dashboard. |
| `validateDashboardJson(json, options)` | [`validateDashboard`](#validatedashboardhtml-options) on its HTML, with the same options: `{ ok, errors, warnings, html }`, and each problem has the `path` of its node. A problem of shape is an error of code `json`. |
| `dashboardJsonSchema(options)` | The JSON Schema (2020-12) of `{ "dashboard": [nodes] }`, written from the manifest: one definition per tag, with its attributes, the values of each enum and the attributes it requires, and the elements of the layout (`div`, `h2`, `p`...) with `class`. `{ descriptions: false }` leaves out the descriptions of the attributes: about 20 kB instead of 70, for the input of a tool whose model reads the [reference](generative-ai.md#the-system-prompt) in its prompt. |

## `validateDashboard(html, options)`

Checks the HTML of a dashboard before it is shown: what a browser would ignore without any error. It reads text and runs nothing, in a browser or in Node. The code of `<script>` blocks is not checked.

``` js
import { validateDashboard } from 'bi-components/validate';  // also exported by bi-components-host.js

const { ok, errors, warnings } = validateDashboard(html, {
  setup: 'sandbox',
  dictionary: { metrics: ['revenue'], dimensions: ['region'], attributes: ['city'] },
  tables: { sales: ['date', 'region', 'revenue'] },
});
```

| Option | |
|---|---|
| `setup` | `'page'`, `'backend'` or `'sandbox'`. With `'sandbox'`, what a sandboxed frame refuses is reported. |
| `dictionary` | `{ metrics, dimensions, attributes }`, each a list of names. The names used by the components without `table` are checked against it. `synonyms`, `{ turnover: "revenue" }`, is optional: a word of it gets its name suggested (`Did you mean "revenue"?`) before the closest spelling. `measuresDictionary(model)` of `src/measures.js` builds the whole dictionary from a [file of measures](measures-and-sql.md#a-file-of-measures). |
| `tables` | `{ table: [columns] }`. The expressions of the components with `table` are checked against it, as [`validateTableSpec`](#validatetablespecquery-tables) does. So is a date column that comes from a `<source-table>` or from `dateColumns`. |
| `dateColumns` | `{ table: column }`, as `compileSQL` takes it: the date column of the tables the page does not declare (a Host, a backend). |
| `capabilities` | What the engine answered to `{ mode: 'capabilities' }`, from [`fetchCapabilities`](query-engine.md#reading-it): the modes, comparisons and params it accepts are checked, and its dictionary and tables are used when `dictionary` and `tables` are not given. `null` (an engine that does not answer): nothing more is checked. |
| `frozenOnly` | `true` for a visual of the conversation (the result of `show_dashboard`): every component that shows data reads a result of `query_data` (`table="q_..."`), and the page has no filter (`not-frozen`, `frozen-filter`). In Python: `frozen_only=True`. |

Every option is optional: the checks that need one are skipped without it. A `dictionary`, `tables`, `dateColumns` or `capabilities` of another shape throws, and so does an unknown `setup`: a check is never skipped without a word. `ok` is `false` when there is an error. Each error and warning is an object a model can act on:

``` json
{
  "code": "missing-attribute",
  "line": 12,
  "tag": "bar-chart",
  "attribute": "measure",
  "message": "<bar-chart> needs a \"measure\" attribute. \"metric\" is not \"measure\". As in <bar-chart measure=\"revenue, margin_rate\" by=\"region\" format=\"revenue:eur, margin_rate:pct:line:right\" sort-by=\"revenue desc\" limit=\"10\"></bar-chart>"
}
```

| Error | Case |
|---|---|
| `self-closed-tag` | `<bar-chart ... />`: HTML does not close a custom element this way. |
| `unclosed-tag` | A component, or another custom element, without its closing tag. |
| `invalid-value` | A value that is not one of the choices of the attribute, not a whole number, or not JSON. |
| `missing-attribute` | A tag without an attribute it needs: `measure` on a chart, `dimension` on a `<value-filter>`, `option` on an `<option-filter>`. When an unknown attribute looks like it (`metric`), the message says so. |
| `several-measures` | Several measures on a component that shows one, or not two on a `<scatter-chart>`, or one on a `<funnel-chart>` or a `<waterfall-chart>` without `by`. |
| `conflicting-attributes` | `repeat-by` with `breakdown-by`, or with several measures. |
| `wrong-mode` | An attribute for SQL expressions (`where`, `date-column`...) without `table`, or an attribute for named measures (`compare` on a chart) with `table`. |
| `renamed` | A tag, an attribute or a value of an earlier version, which no component reads any more: `measures`, `<ui-filter>`, `value`, `order_by`, `<table-chart>`, `time="auto"`, `class="bic-row"`... The message gives what to write. |
| `unknown-measure`, `unknown-dimension` | With `dictionary`, or the dictionary of `capabilities`: a name that is not in it. |
| `mode-not-accepted` | With `capabilities`: a tag with `table` for an engine that does not accept SQL expressions, or a measure (or a `<value-filter>` without `choices`) for one that does not accept named measures. |
| `frozen-filter` | A `<period-filter>`, `<value-filter>` or `<option-filter>` in a dashboard with a component that reads a result of `query_data` (`table="q_..."`), or in any dashboard with `frozenOnly`: frozen figures are never filtered. |
| `not-frozen` | With `frozenOnly` (a visual of the conversation, `show_dashboard`): a component that shows data and reads no result of `query_data`. A live dashboard is an artifact. |
| `comparison-not-accepted` | With `capabilities`: a `compare`, or a choice of `<option-filter option="period_comparison_method">`, that is not one of its comparisons. |
| `unknown-param` | With `capabilities`: a `param-*` attribute it does not read. |
| `invalid-table-query` | With `table`: an expression a Host refuses (a statement, a sub-query, an unsafe function), or with `tables`, an unknown table or column. Without `tables`, skipped with `setup: 'page'`, where the SQL is yours. |
| `not-allowed-in-sandbox` | With `setup: 'sandbox'`: a `where` attribute, `<source-table>`, `<source-api>`, and `<source-view>` unless the engine takes [views](sandbox.md#views-written-by-the-model) (`views` in its capabilities). |
| `view-name`, `view-too-long`, `view-limit`, `view-date-column` | With an engine that takes views: a `<source-view>` without a plain name, or with the name of a table, a name given twice, more than 20,000 characters, more views than its `max_views`, or a `date-column` that is not a column of the view. |
| `view-syntax`, `view-not-select`, `view-table`, `view-table-function`, `view-function` | The same, read by the server (Python `validate_dashboard(..., views=registry)`): SQL that does not parse, not one SELECT (a `DELETE`, two statements), a table outside its list, a table function (`read_csv`), a function a view may not call. The browser checks the shape only: the server reads the SQL. |
| `missing-date-column` | With `table`: `time` on a chart or a `<bar-chart-grid>`, `sparkline` or `compare` on a `<score-card>`, or a `sparkline` column in the `format` of a `<data-table>`, on a table with no date column. The date column is the `date-column` of the component, else of the `<source-table>` or `<source-view>` of that name, else of `dateColumns`. A table the page does not declare is checked only with `dateColumns`. |

| Warning | Case |
|---|---|
| `external-resource` | With `setup: 'sandbox'`: a `<script src>`, `<link href>`, `<img src>` or `<iframe src>` with an address, which the frame cannot load. |
| `ignored-in-sandbox` | With `setup: 'sandbox'`: a `<url-state>`, which does nothing in a frame. The app keeps the selection in its address with `readUrlState` and `writeUrlState`. |
| `period-ignored` | A `<period-filter>` in the page, and a component with `table` whose table has no date column (same rule as `missing-date-column`): the period does not filter it. |
| `unknown-attribute` | An attribute the tag does not have, close to one it has (`group-by` for `by`, `granularty`): it is read by nobody. Any other attribute is accepted without a word (`onclick`, `x-data`, `hx-get`): the page may use it. |
| `row-children` | A `<bi-row>` with fewer than two elements: a row of one is a column. |
| `unknown-tag` | A custom element that is not a component. A page may define its own, so it is accepted and its attributes are not checked. The message names the closest component, in case it was a mistake. |
| `no-component` | The document has no component at all. |

`extractViews(html)` (exported by `bi-components-host.js`) gives `{ html, views }`: the dashboard without its `<source-view>` elements, and each view as `{ name, sql, date_column, line }`. `embedDashboard` uses it: a view never reaches the frame. Your server checks the views themselves: see [Views written by the model](sandbox.md#views-written-by-the-model).

The rules come from the [manifest](generative-ai.md#the-system-prompt) of the library, so they follow each release. The same check as a command, for a server in another language or a test:

``` bash
npx bi-components validate dashboard.html --setup sandbox --dictionary dictionary.json --tables tables.json --json
```

`--date-columns orders=date,returns=day` gives `dateColumns`, or a JSON file of it (`--date-columns dates.json`) for a date column written with a comma. `--measures measures.json` takes the dictionary from a [file of measures](measures-and-sql.md#a-file-of-measures) in JSON, instead of `--dictionary`. `--capabilities capabilities.json` gives the [capabilities](query-engine.md#capabilities) of the engine (its answer, or what it holds). `-` instead of the file reads the standard input. Without `--json`, it prints one line per problem. It exits with 0 when the dashboard has no error, 1 when it has one, 2 for a wrong usage.

## Messages between a frame and its Host

A sandboxed frame has no network. `iframe-bridge.js` implements `window.dashboard` with serialized `postMessage` messages only:

| Message | Direction | Payload |
|---|---|---|
| `BRIDGE_READY` | frame → Host | the bridge is installed, waiting for the state |
| `STATE_SYNC` | Host → frame | `{ payload: { filters, dateRange, options, variables, theme } }`, with `capabilities` in the payload when the Host accepts downloads or prints: `{ downloads: true, print: true }`, each key only when it is true |
| `QUERY_REQ` | frame → Host | `{ reqId, spec }` |
| `QUERY_RES` | Host → frame | `{ reqId, rows, meta }` or `{ reqId, error }` |
| `FILTER_SET` | frame → Host | `{ filters, dateRange, options }` after a user interaction |
| `DASHBOARD_READY` | frame → Host | initial render done |
| `RUNTIME_ERROR` | frame → Host | `{ message, line, stack }` from `window.onerror` / unhandled rejections |
| `DOWNLOAD_REQ` | frame → Host | `{ file: { name, type, content } }`: a file to save. Ignored unless the Host passed `downloads`; nothing is answered. |
| `PRINT_REQ` | Host → frame | `{ reqId }`: asks for a copy of the dashboard to print. Sent only with the `print` option. |
| `PRINT_RES` | frame → Host | `{ reqId, html }`: the copy, as HTML. Ignored unless it answers a pending `PRINT_REQ`; the Host [cleans it](security.md#print) before printing. |
| `SIZE` | frame → Host | `{ height }`: the height of the content, in pixels, when it changes. Ignored unless the Host passed `autoHeight`. |

- **Batching**: queries for named measures without dimensions (score cards) that are identical apart from their metrics, issued within 4 ms, travel as one `QUERY_REQ` with all their metrics. Each caller gets back its own metric.
- **Timeouts and replacement**: a request times out after 30 s by default; a new query of a component replaces its previous one, whose late answer is ignored.
- **No flicker**: theme or filter changes are pushed with `STATE_SYNC`; the frame is never reloaded.

What the Host checks in each message, and how the document of the frame is written: [Security model](security.md#what-the-browser-checks-a-first-line).

## Another engine: your own connector

`createDashboard({ query })` and `installDashboard(dashboard)`, from `src/dashboard.js`, install a `window.dashboard` that answers queries with a function of yours: an engine reached another way than DuckDB-WASM, `<source-api>` or a Host. See [Write a connector: a connector in the browser](engines.md#a-connector-in-the-browser).
