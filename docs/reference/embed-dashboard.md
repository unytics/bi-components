# `embedDashboard` options

Shows a dashboard written by someone else in a sandboxed frame, and answers its queries: [A model in your app](../guides/model-in-your-app.md).

``` js
import { embedDashboard, restrictFilters, validateTableSpec } from 'https://unytics.io/bi-components/dist/bi-components-host.js';

const dashboard = embedDashboard(container, options);
```

`container` is the element the iframe goes in; the iframe takes its width and height.

## Options

| Option | |
|---|---|
| `resolveQuery(query)` | **Required.** Gets every query once validated, and answers it: `{ rows, meta }`, or a promise of it. `query.mode` is `'semantic'`, `'table'` or `'named'`. Throw for what you do not accept: the message is shown in the component that asked. On an endpoint of yours: `httpResolver(url)`, below. |
| `html` | The dashboard: a string of HTML. Without it, nothing is shown until `load(html)`. |
| `json` | The dashboard in its [JSON form](../guides/api.md#the-json-form), in place of `html`. |
| `state` | `{ filters, dateRange, options, variables, theme }` at start. |
| `components` | The address of `bi-components.js`, which each frame loads. By default the file next to `bi-components-host.js`. |
| `resources` | A list of addresses, stylesheets (`.css`), classic scripts (`.js`) and fonts (`.woff2`, `.woff`), every dashboard gets, in this order, before the components. A font is only allowed by the policy of the frame: the `@font-face` of a stylesheet you give loads it. Anything else is refused. |
| `css` | Your own rules, placed after the stylesheets. |
| `layout` | `true` (the default): each frame loads `layout.css`, next to `bi-components.js`, before `resources`. `false`: your own stylesheet lays out the page. See [Layout](../guides/customization.md#layout). |
| `theme` | `'light'` or `'dark'` at start. |
| `lang` | The language of the document (`'en'`): the texts of the components, numbers and dates. See [language](../guides/customization.md#language). |
| `title` | The title of the iframe, read by screen readers (`'Dashboard'`, `'Tableau de bord'` with `lang: 'fr'`). |
| `sanitizeParams(params)` | Returns the `params` you accept, or throws. Without it, `params` are dropped. |
| `valuesMetric` | The metric to add to a query that asks for the values of a dimension (from `<value-filter>`), for engines that need one. |
| `timeColumn` | The name of the time column of your time series (`'date'`), which a query may sort on. |
| `comparisons` | The comparison methods you accept (`['yoy', 'mom', 'prev_period']`). |
| `maxLimit` | The highest `limit` a query may ask (10000). |
| `maxPendingQueries` | Queries running at the same time (200); the others are refused. |
| `downloads` | `false` by default: a dashboard cannot save a file, and its components show no [download](../components.md#download) button. `true`: the Host saves the files the dashboard asks for, after [its checks](security-controls.md#downloads) (CSV, Excel and PNG; with [outputs](outputs.md), the files of the Email, Excel and PNG tabs: `.eml`, `.xlsx`, `.png`, never the cards, which are copied from their Code view; a name it rebuilds, 20 MB, one per second and five per minute). A function `downloads({ name, type, content })` is called with each checked file before it is saved, to log it or send it to your own export service; return `false` to refuse it, or when you handled it yourself. |
| `clipboard` | `true` by default: **Copy** in the Code view of a card of the [outputs](outputs.md) asks the Host to copy the JSON, as the frame may not write the clipboard. The Host copies only a JSON object or list of 1 MB at most, only right after a click of the viewer, and tells the frame, which shows the JSON to copy by hand otherwise. `false`: the request is ignored. See [its checks](security-controls.md#copy-the-code-of-a-card). |
| `send` | None by default. A function of your page, `send(output)`: each tab of the [outputs](outputs.md) shows **Send…**, and a click gives your function the output as rendered, checked by the Host: `{ kind, channel, name, message }` for a Teams, Slack or Google Chat card (the JSON the channel takes), `{ kind, channel, name, subject, files }` for an email, an Excel file or PNG images (`files`: `[{ name, type, content }]`, `content` the bytes the Host wrote, the `.eml`, the `.xlsx`, the `.png`). Your function decides what to do: a dialog of its own, its destinations, a call to your server. It may return `{ ok, message }`, which the button shows for a few seconds (« ✓ Sent to #sales », « ✕ … »); nothing to show nothing. Called only right after a click of the viewer, at most once every 2 seconds and ten a minute. The library itself never sends. See [its checks](security-controls.md#send-an-output). |
| `outputs` | `true` (the default): a page with two outputs or more shows a tab bar, the dashboard then each [output](outputs.md) as it will be sent. `'always'`: the tab bar for one output too. `'preview'`: the tab bar for one output too, the messages first and open (a playground). `false`: the dashboard only. |
| `print` | `false` by default. `true`: `print()` of the handle can ask the frame for a copy of the dashboard and print it. See [Print a dashboard](#print) and [its checks](security-controls.md#print). |
| `autoHeight` | `false` by default: the iframe takes the height of `container`. `true`: the iframe takes the height of the dashboard, which its frame reports with a `SIZE` message, at most 5,000 px; a number of pixels is the highest height instead. For a page that grows with its content, a Streamlit app, an [MCP App](../guides/claude-chatgpt.md). See the [security model](security-controls.md#the-height-of-the-frame). |
| `onReady()` | The first render of the dashboard is done. |
| `onStateChange(state)` | The viewer changed a filter, the period or an option. |
| `onRuntimeError({ message, line, stack })` | A script of the dashboard failed. Text written by the dashboard: see the [security model](security-controls.md#what-your-application-must-do). |
| `onLog({ direction, message })` | Every message between the frame and the Host, for debugging. |
| `onEvent(event)` | What happens, to log it: the dashboard loaded, the first figure, each query answered or refused (with its duration), a runtime error, a download, a print. Plain objects with `type`, `time` and `dashboard`, never a data row. An error it throws never reaches the dashboard. See [Observability](evals.md#observability). |
| `dashboardId` | Copied into each event as `dashboard`. Change it with `configure` before `load`. |

An unknown option is refused, with the list of those that exist.

## The handle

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

## Events

``` js
embedDashboard(element, {
  html, resolveQuery,
  onReady: () => hideSpinner(),                       // the first render is done
  onStateChange: (state) => rememberForThisViewer(state),
  onRuntimeError: (error) => console.warn(error),     // a script of the dashboard failed
});
```

Keep what comes from a dashboard private to its viewer: its state and its errors are text chosen by its author. See the [security model](security-controls.md#what-your-application-must-do).

To log what happens (each query answered or refused, the time to the first figure, errors), give `onEvent`: see [Observability](evals.md#observability).

## The selection in the address

A frame cannot read or write the address of your page, and `<url-state>` does nothing in it (the validator warns, with `setup: 'sandbox'`). Two functions do it on your side, so a viewer can share a view as a link:

``` js
import { embedDashboard, readUrlState, writeUrlState } from 'https://unytics.io/bi-components/dist/bi-components-host.js';

embedDashboard(element, {
  html, resolveQuery,
  state: readUrlState(),          // ?f.region=North&from=2026-01-01&to=2026-03-31
  onStateChange: writeUrlState,   // rewrites the address in place: no reload, no history entry
});
```

`readUrlState` returns the filters, the period and the options written in the address; add your `variables` and `theme` to it. `writeUrlState` never writes those two: who is looking, and how, is not for a link. The address is written by anyone, like the dashboard: it only sets a selection, within limits, and its queries reach `resolveQuery` validated like the others. The format is the one of [`<url-state>`](../components.md#selection-in-the-address).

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
## Links

A frame cannot open a page: its sandbox has no `allow-popups`. A [`<data-table link="...">`](../components.md#data-table) therefore asks the Host, which opens the page in a new tab if the address starts with one of the prefixes you give. Without `links`, the tables write their values as text.

``` js
embedDashboard(element, {
  html, resolveQuery,
  links: ['https://shop.example.com/stores/', 'https://wiki.example.com/'],
  // or a function, called with each checked address: return true to open it
  // links: (url) => url.startsWith('https://shop.example.com/') && confirm(`Open ${url}?`),
});
```

A prefix is an address of a site: its scheme, host and port must match, and the path must be the one of the prefix or below it. End it with `/` to allow a folder. An address relative to the dashboard is read against your page. The Host opens at most one link per second, in a tab that knows neither your page nor the dashboard (`noopener,noreferrer`). What it refuses is reported to `onRuntimeError`. See the [security model](security-controls.md#links).

## Print

`Ctrl` + `P` on your page prints your page: the frame of the dashboard is cut at its height, and its scroll is lost. A dashboard cannot print itself either: its sandbox has no `allow-modals`. To print it, give the Host the `print` option and a button of your own:

``` js
const dashboard = embedDashboard(element, { html, resolveQuery, print: true });
printButton.onclick = () => dashboard.print();
```

`dashboard.print()` asks the frame for a copy of what it shows: each chart as a drawing, each table with every row it loaded, each filter as a line of text. The Host [cleans the copy](security-controls.md#print), puts it in a frame of its own with your `resources` and `css`, and opens the print dialog of the browser. The viewer prints it or saves it as a PDF.

- It returns a promise, resolved once the dialog was asked for, and rejected when the frame does not answer within 10 seconds, or when a print is already running.
- The copy has no script and loads nothing but your stylesheets: anything that is not a component, a text, a table, an image or a drawing is left out. A [custom chart](../guides/custom-charts.md) prints as an image.
- The classes `page-break`, `print-only` and `no-print` of [Print](../components.md#print) work in the copy too.

The option is off by default: without it the frame is never asked, and `print()` is refused.

## Engines in the Host

The frame never calls an engine itself, even one that runs in the browser. Your page does, in `resolveQuery`, after the checks of `embedDashboard`.

### `httpResolver(url, options)`: your endpoint { #httpresolver }

``` js
import { embedDashboard, httpResolver } from 'https://cdn.jsdelivr.net/npm/bi-components@1.16.0/dist/bi-components-host.js';

embedDashboard(element, { html, resolveQuery: httpResolver('/api/queries', { body: () => ({ profile }) }) });
```

One `POST` per query, in the protocol of [`<source-api>`](../components.md#source-api) with one query: `{ ...body, queries: { q: query } }`, answered `{ answers: { q: { rows, meta } | { error } } }`, which `answer_batch` of the Python package answers. Each component draws as soon as its own answer arrives: a fast score card never waits for a slow table. `body` and `headers` are objects, or functions called for each query; the cookies of the page go to its own origin. A refusal, an HTTP error or a missing answer is the error of that query, shown in its component.

### DuckDB-WASM: dashboards with `<source-table>`

A dashboard written for a page of its own reads its files with `<source-table>` (and `<source-view>`). In a frame, it cannot: no network. `createDuckDBEngine` runs DuckDB-WASM in your page instead, loads the tables each dashboard declares, and answers its frame:

``` js
import { embedDashboard, createDuckDBEngine } from 'bi-components';   // dist/bi-components-host.js

const engine = createDuckDBEngine();
engine.load(html, { base: artifactUrl });   // its files are relative to the dashboard
const dashboard = embedDashboard(container, { html, resolveQuery: engine.resolveQuery });
```

The same HTML gives the same figures as in a page of its own: the engine is the one of `<source-table>` (format, gzip, retries, time zones, named measures, messages), and the frame gets the dashboard without its `<source-table>` and `<source-view>`. Its queries reach only the tables of that dashboard, with their columns and safe SQL functions (`validateTableSpec`). Scripts of the dashboard still run in the frame, without network nor access to your page.

**One Host, many dashboards.** A gallery shows one dashboard after another without reloading the page: load the next one in the engine, then in the same frame. DuckDB-WASM starts once; a table another dashboard already loaded with the same file stays as it is; the same name with another file replaces it; the theme stays. [Open Data Analytics](https://opendata.unytics.io) is a gallery built this way.

``` js
async function show(entry) {                       // entry: { html, url } of a dashboard
  engine.load(entry.html, { base: entry.url });
  dashboard.load(entry.html);                      // the same iframe; answers to the previous dashboard are dropped
}
darkToggle.onchange = (event) => dashboard.setState({ theme: { mode: event.target.checked ? 'dark' : 'light' } });
```

`dashboard.destroy()` then a new `embedDashboard` works as well; the engine is the page's, not the frame's. Tables no dashboard uses are dropped, least recently used first, past 256 MB of files (`createDuckDBEngine({ maxBytes })`), or when you say so (`engine.retain(names)`). See the [direct SQL example](https://unytics.io/bi-components/examples/sandbox-direct-queries/).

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

### Cube

With Cube, the token of the viewer stays on your page:

``` js
import { createCubeEngine } from 'bi-components/cube';

const cube = createCubeEngine({ url: 'https://cube.example.com/cubejs-api/v1', token: tokenOfTheViewer });
const dashboard = embedDashboard(container, {
  html,
  resolveQuery: (spec) => cube.query(spec, { options: dashboard.state.options }),
});
```

The frame keeps `connect-src 'none'`. See [Cube: in a sandboxed frame](semantic-layers.md#in-a-sandboxed-frame).

## Conversation parts { #conversation-parts }

The parts of a conversation tied to the sealed frame, for a Host whose model calls the tools of an MCP server: the `visual` and `artifact` parts of [`bi_components.agent`](python.md#agent). Their look is `chat.css` (also published as `conversation.css`); the [chat kit](../guides/chat-kit.md) puts them in a thread.

### `mountVisual(element, part, options)`

A `visual` part (`{ html, title }`), frozen: `embedDashboard` with `autoHeight: true` and a `resolveQuery` that refuses every query (its figures are in its HTML). `options` are those of `embedDashboard`: `resources`, `lang`, `theme`, `css`... It returns the handle of `embedDashboard`.

### `mountArtifactPanel(element, settings)`

An `artifact` part, live, in a `<bi-artifact-panel>` (`element`, or a new one in it): Preview and Code, the title, the versions, Copy.

| Setting | |
|---|---|
| `artifact`, `versions` | The part shown, and every version of it, oldest first: the arrows go through them. |
| `resolveQuery(spec, { artifact })` | The queries of the dashboard. A query on a `<source-view>` of the artifact carries its SQL (`view`), read here in the HTML (the frame never gets it), for your server to check and run. |
| `options` | Those of `embedDashboard` for its frame (`resources`, `lang`, `state`, `outputs`...). |
| `state(artifact, current)` | The state each artifact opens with (`dateRange`, `variables`), from `current`, the state of the frame: the selection is reset at each artifact, theme and variables kept. |
| `views` | Views of yours after Code, `[{ id, label, render(element), copy() }]`: `render` fills a `<bi-code-view>`, `copy` gives the text Copy copies. |
| `labels` | The words: `preview`, `code`, `copy`, `empty`, `emptyText`, `codeText`, `version`, `of`... |
| `onVersion(artifact, index)`, `onView(id)`, `onCopy(text)` | Your hooks; without `onCopy`, Copy writes to the clipboard. |

The handle: `show(artifact, versions)`, `setView(id)`, `render()`, `destroy()`, and `artifact`, `versions`, `view`, `dashboard` (the handle of `embedDashboard`: `setState`, `state`), `element`, `header`, `actions` (add your buttons) and `body`.

## `restrictFilters(filters, allowed)`

Row-level security for `resolveQuery`: **intersects** what the frame asked with what the viewer may see, instead of overwriting it.

``` js
resolveQuery: (query) => callYourEngine({ ...query, filters: restrictFilters(query.filters, { store_code: ['M001', 'M002', 'M003'] }) })
```

- no filter asked on the dimension: the viewer's three stores;
- a click on `M001`: `M001` only, so cross-filtering keeps working on restricted dimensions;
- only values outside the viewer's scope (`M999`): the query is refused with an access error;
- a viewer whose allowed list is empty: refused as well. An empty list never means "no restriction".

## `validateTableSpec(query, tables)`

For queries with SQL expressions: throws unless the table and every column of every expression are in `tables`.

``` js
validateTableSpec(query, { sales: ['date', 'country', 'revenue'] });
```

## The files of a Host

A Host uses these files, in one folder, and loads only the first two itself:

| File | Runs | Compressed |
|---|---|---|
| `bi-components-host.js` | In your page: `embedDashboard`, `restrictFilters`, `validateTableSpec`, `createDuckDBEngine`, `mountVisual`, `mountArtifactPanel` | 85 kB |
| `bi-components-duckdb.js` | In your page, with the first `createDuckDBEngine()`: the engine of `<source-table>` (DuckDB-WASM itself comes from jsDelivr) | 24 kB |
| `bi-components.js` | In each frame: the components | 118 kB, downloaded once for every frame |
| `layout.css` | In each frame, unless `layout: false`: the page around the components | 3 kB, once |
| `echarts.js` | In a frame that draws a chart, or whose scripts use `echarts` | 369 kB, once |
| `ssf.js` | In a frame whose score cards have a spreadsheet format | 8 kB, once |

Each frame loads the `bi-components.js` and `layout.css` found next to `bi-components-host.js`, and may load `echarts.js` and `ssf.js` from the same folder: its policy names these files, and your application lists none of them. When your application serves them elsewhere, for instance with npm and a bundler, copy the folder and give the address of `bi-components.js` with the `components` option: see [Install and versions](../guides/install.md#a-host-with-npm).

