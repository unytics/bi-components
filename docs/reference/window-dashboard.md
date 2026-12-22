# `window.dashboard` and frames

What the scripts of a dashboard can call: `window.dashboard`, the same in every setup, the global `BIComponents`, and the messages a sandboxed frame exchanges with its Host. The tags and their attributes are in [Components](components.md); the queries and their answers in the [Query contract](query-contract.md); the Host page in the [Host library](embed-dashboard.md).

## How the pieces fit

BI Components are **decoupled from the way queries are executed**. A component only knows one thing: `window.dashboard`. A *connector* installs it, and each [setup](../guides/index.md) has its own.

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

The same members in every setup. See [Custom charts and scripts](../guides/custom-charts.md) for how to use them. A [`<script type="dashboard">`](outputs.md#dashboard-script), which the outputs run too, has `query`, `format`, `escape`, `labelOf`, `formatOf`, the `get` of `filters` and `variables`.

| Member | Description |
|---|---|
| `query(specOrName, { timeoutMs = 30000 })` | Returns `Promise<{ contract, columns, rows, meta }>`, the [answer of the contract](query-contract.md#the-answer), refused with a message when it does not follow it (no `columns`, a name of the query without its column). Takes a [query](query-contract.md#from-a-tag-to-a-query) object, or the name (string) of a named query: a `<source-view>` of a static page, or a query your server or Host defines (`'region_profile'` is short for `{ mode: 'named', name: 'region_profile' }`). When `filters` / `date_range` are omitted, the current selection is used. |
| `format(value, format)` | A value as the components write it, in the language of the page: `dashboard.format(1234, 'eur')`, `'int'`, `'#,##0.0'`; `'pct'` takes a ratio (`0.5` is 50%). |
| `escape(text)` | A text made safe to write in HTML. |
| `labelOf(answer, column)` | The displayed name of a column of an answer: its `label`, else its name. `dashboard.labelOf(answer, 'revenue')` → `"Revenue"`. |
| `formatOf(answer, column)` | The format of a column: its `format`; the column of the period compared with takes the format of its measure, a variation `pct` (a ratio) or the format of its measure (absolute). `null` when none is said. |
| `filters.get(dimension)` / `filters.getAll()` | Current selection: `string`, `string[]` or `undefined`. |
| `filters.set(dimension, value)` | Sets a filter, or removes it with `null`. |
| `filters.toggle(dimension, value, { multi })` | What a click does. Simple click: select / unselect the value. `multi: true` (`Ctrl` / `Cmd` + click): add / remove the value of a multi-selection. |
| `filters.clear()` | Removes every dimension filter. |
| `filters.getDateRange()` / `filters.setDateRange([start, end] \| null)` | The period (`"YYYY-MM-DD"` strings), kept apart from dimension filters. |
| `filters.getOptions()` / `filters.setOption(key, value)` | Options of the page (`period_comparison_method`, `date_granularity`, or any key of your own). |
| `filters.getView()` / `filters.setView(name, value)` | [View values](components.md#view-values) of the page: what a component shows (the measure chosen, the table opened, a sort), read by an attribute written `$name` or `$name\|fallback`. Unlike an option, a view value is in no query. `null` removes it; a value `""` leaves out the attribute that reads it. In the address as `v.<name>=<value>`. |
| `variables` | Read-only values given by the Host, such as `locale`, or `messages`: texts of the [dictionary](theme.md#the-dictionary). |
| `theme` | `{ mode: "light" \| "dark", palette: string[] }`. |
| `subscribe(callback)` | `callback({ type })` is called on every change: `filters`, `dateRange`, `options`, `variables`, `theme`, `sourcesReady`, and in a frame `capabilities` (the Host started or stopped accepting downloads or prints). Returns `unsubscribe()`. |
| `sync({ theme, variables, filters, dateRange, options })` | Pushes a state from outside: how a page of your own switches to dark mode, and what a Host's `setState` does in a frame. |
| `registerSource(config)` | Page of its own only. Used by `<source-table>` / `<source-view>`: `{ name, url \| data \| sql, columns, dateColumn }`. DuckDB-WASM takes all of them; `<source-api>` and the connector of a Claude artifact take a view (`{ name, sql, dateColumn }`) and send it with each table-mode query on its name, as `view: { sql, date_column }`; Cube and Supabase refuse the queries on a view. |
| `sql(query)` | Static page only. Runs raw SQL on the local database and returns the rows. |
| `refresh()` | With `<source-api>` only. Every component asks again. |
| `download({ name, type, content })` | Saves a file: what the [`download`](components.md#download) button of a component calls. `type` is `'text/csv'`, `'image/png'` or the Excel type (`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`); `content` is a string: the text of the CSV, the data URL of the image, or for Excel the table as JSON, `{ columns: [{ key, label, format }], rows }`, from which the file is written. In a frame it exists only when the Host accepts downloads (`downloads`), and the Host saves the file after [its checks](security-controls.md#downloads). Absent from a connector that cannot save a file: the components then show no button. |
| `ready()` | Called automatically when every component has rendered once: a Host gets `onReady`, a page of your own the `dashboard-rendered` event on `document`. |

The page dispatches `dashboard-ready` on `document` each time a connector installs `window.dashboard`. With `<source-api>`, it also dispatches `bic:event` for each query answered or refused, the first figure and the first render: see [Observability](evals.md#on-a-page-with-source-api).

## The global `BIComponents` { #bicomponents }

`bi-components.js` defines `window.BIComponents` in every page it runs in:

| Member | |
|---|---|
| `setMessages(lang, texts)` | Adds or replaces texts of the interface for a language: `BIComponents.setMessages('fr', { 'table.search': 'Chercher' })`. See [the dictionary](theme.md#the-dictionary). |
| `messages` | The shipped texts, by language (`en`, `fr`): `BIComponents.messages.en['table.search']`. |
| `librariesFolder(folder)` | The folder `echarts.js` and `ssf.js` are loaded from, set before the first chart; with no argument, the folder in use (`null` for jsDelivr). See [Where `echarts.js` and `ssf.js` come from](install.md#where-echartsjs-and-ssfjs-come-from). |
| `define(definition)` | Defines a component of your own: see [Components of your own](define.md). |
| `definitions()`, `onDefine(listener)` | The components the page defined itself (`define`, a bundle of your own), each as it was written, and a listener of those defined later. Not the components of the library. |
| `builtins()` | The tags of the components of the library the page holds: all of them, or those of a [bundle of your own](bundle.md). |

## Messages between a frame and its Host

A sandboxed frame has no network. `iframe-bridge.js` implements `window.dashboard` with serialized `postMessage` messages only. Every message, both ways, says its `type` and the [contract](query-contract.md#the-contract) of the library that sent it, `"contract": 2`: the frame and its Host may load two versions of BI Components.

| Message | Direction | Payload |
|---|---|---|
| `BRIDGE_READY` | frame → Host | the bridge is installed, waiting for the state |
| `STATE_SYNC` | Host → frame | `{ payload: { filters, dateRange, options, view, variables, theme } }`, with `capabilities` in the payload when the Host accepts downloads or prints: `{ downloads: true, print: true }`, each key only when it is true |
| `QUERY_REQ` | frame → Host | `{ reqId, spec }`, the query with its own `contract` |
| `QUERY_RES` | Host → frame | `{ reqId, columns, rows, meta }` or `{ reqId, error }` |
| `FILTER_SET` | frame → Host | `{ filters, dateRange, options, view }` after a user interaction (`view`: the view values of [the page](components.md#view-values), `{}` when none) |
| `DASHBOARD_READY` | frame → Host | initial render done |
| `RUNTIME_ERROR` | frame → Host | `{ message, line, stack }` from `window.onerror` / unhandled rejections |
| `DOWNLOAD_REQ` | frame → Host | `{ file: { name, type, content } }`: a file to save. Ignored unless the Host passed `downloads`; nothing is answered. |
| `PRINT_REQ` | Host → frame | `{ reqId }`: asks for a copy of the dashboard to print. Sent only with the `print` option. |
| `PRINT_RES` | frame → Host | `{ reqId, html }`: the copy, as HTML. Ignored unless it answers a pending `PRINT_REQ`; the Host [cleans it](security-controls.md#print) before printing. |
| `SIDEBAR_KEY` | frame → Host | Ctrl+B (⌘B on a Mac) was pressed in the dashboard. Sent only to a Host that passed `onSidebarKey` (`capabilities: { sidebarKey: true }`), ignored otherwise. |
| `SIZE` | frame → Host | `{ height }`: the height of the content, in pixels, when it changes. Ignored unless the Host passed `autoHeight`. |

- **Another contract**: the Host answers a query of a frame of another contract, or of none, with an error, and reports the first `BRIDGE_READY` as a runtime error: `The dashboard frame speaks contract 1, this Host speaks contract 2: load the same version of BI Components in both.` The frame fails a `QUERY_RES` of another contract and ignores the other messages. An answer of `resolveQuery` of another contract is refused too.
- **A key of another version**: the keys of `STATE_SYNC` and `FILTER_SET` are the ones above, no others. The frame does not read a `STATE_SYNC` with another key and reports it to the Host as a runtime error; the Host refuses such a `FILTER_SET` the same way, and `setState` or the `state` option with another key throws. The message names the keys: `STATE_SYNC has "layout", which this version of BI Components does not read: the Host and the dashboard frame load different versions of it. Load the same version in both.` A key added to them later is never ignored without a word, so adding one needs no new contract.
- **Batching**: queries for named measures without dimensions (score cards) that are identical apart from their measures, issued within 4 ms, travel as one `QUERY_REQ` with all their measures. Each caller gets back its own measure.
- **Timeouts and replacement**: a request times out after 30 s by default; a new query of a component replaces its previous one, whose late answer is ignored.
- **No flicker**: theme or filter changes are pushed with `STATE_SYNC`; the frame is never reloaded.

What the Host checks in each message, and how the document of the frame is written: [Security model](security-controls.md#what-the-browser-checks-a-first-line).

## Your own connector: `createDashboard`, `installDashboard` { #another-engine-your-own-connector }

``` js
import { createDashboard, installDashboard } from 'bi-components/dashboard';
import { columnsFor } from 'bi-components/answer';

const { dashboard } = createDashboard({
  query: async (spec, { timeoutMs }) => ({ contract: 2, columns: columnsFor(spec), rows: await askMyEngine(spec), meta: {} }),
});
installDashboard(dashboard);
```

| | |
|---|---|
| `createDashboard(engine, initialState)` | A `window.dashboard` whose queries `engine.query(spec, { timeoutMs })` answers with an [answer of the contract](query-contract.md#the-answer), `{ contract: 2, columns, rows, meta }`; `engine.download(file)`, optional, gives the `download` member. It holds the filters, the period, the options, the variables, the theme and the subscriptions, and never touches the network. `initialState`: `{ filters, dateRange, options, view, variables, theme }`. Returns `{ dashboard, sync, emit }`. |
| `installDashboard(dashboard, win, { address })` | Publishes it as `win.dashboard`, reads the selection of a `<url-state>` (unless `address: false`, as in a frame) and the required filters, then dispatches `dashboard-ready`. |

An engine reached another way than DuckDB-WASM, `<source-api>` or a Host: see [Write a connector: a connector in the browser](../guides/write-a-connector.md#a-connector-in-the-browser).

## Former sections of this page { #moved }

This page held the whole JavaScript reference. Each name now has one entry, on the page of its surface, and the former addresses lead there: [The query](query-contract.md#from-a-tag-to-a-query){ #the-query .moved }, [Named measures](query-contract.md#from-a-tag-to-a-query){ #named-measures-no-table .moved }, [SQL expressions](query-contract.md#three-kinds-of-queries){ #sql-expressions-table .moved }, [`params`](query-contract.md#your-own-parameters){ #params .moved }, [`meta`](query-contract.md#the-answer){ #meta .moved }, [`<source-api>`](query-contract.md#source-api){ #source-api .moved }, [`embedDashboard`](embed-dashboard.md){ #embeddashboard .moved }, [`describeView`](embed-dashboard.md#describeview){ #describeviewstate-answers-options .moved }, [`showMcpDashboard`](embed-dashboard.md#showmcpdashboard){ #showmcpdashboardelement-options .moved }, [`createConversation`](generative-ai.md#the-conversation-loop){ #createconversationoptions .moved }, [The JSON form](validate.md#the-json-form){ #the-json-form .moved }, [`validateDashboard`](validate.md#validatedashboardhtml-options){ #validatedashboardhtml-options .moved }.
