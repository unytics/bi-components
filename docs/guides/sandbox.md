# Sandbox

<span class="setup__tag setup__tag--accent">Setup 3 of 3</span>

Someone else writes the dashboard: a language model, or one of your users. Its HTML and JavaScript are untrusted code, so they run in an isolated frame that can reach neither your page nor the network. The frame can only *ask* your page for data, and your application answers with the rights of the person looking at it.

<div class="flow">
  <div class="flow__box flow__box--untrusted"><strong>Sandboxed frame</strong>The dashboard, written by a model or a user. No network, no access to your page</div>
  <div class="flow__arrow">asks: "revenue by country"</div>
  <div class="flow__box flow__box--yours"><strong>Your page (the Host)</strong><code>embedDashboard</code> validates each query, then calls your <code>resolveQuery</code></div>
  <div class="flow__arrow">your call</div>
  <div class="flow__box flow__box--yours"><strong>Your API</strong>Checks again, applies the viewer's rights, answers</div>
</div>

**Choose it when** you do not write the dashboard yourself: generative BI, a "chat with your data", dashboards your customers build, save and share.

**Choose another setup when** you write every dashboard yourself: tags in your own page are simpler, with [your backend](backend.md) or a [static page](static-page.md).

## 1. Embed a dashboard

``` html
<div id="dashboard" style="height: 600px"></div>

<script type="module">
  import { embedDashboard } from 'https://unytics.io/bi-components/dist/bi-components-host.js';

  const dashboard = embedDashboard(document.getElementById('dashboard'), {
    html: dashboardHtml,                           // the untrusted part: a string
    resolveQuery: (query) => fetch('/api/query', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(query),
    }).then((response) => response.json()),        // { rows, meta }
  });
</script>
```

`dashboardHtml` is a fragment of HTML made of the same tags as in the other setups, for instance what a model answered:

``` html
<h1>Sales overview</h1>
<period-filter presets="30d,90d,365d,ytd"></period-filter>
<score-card measure="revenue" compare="year"></score-card>
<bar-chart measure="revenue" by="country"></bar-chart>
```

`embedDashboard` creates an `<iframe sandbox="allow-scripts">` in the element you give, which sets its size, writes the dashboard in it, and answers its queries. Your page is called the **Host**.

What you never do: insert that HTML in your own page. It only ever lives in the frame.

## 2. Answer the queries

Every query of the dashboard reaches `resolveQuery`, once validated. It is a description of a chart, never a SQL statement:

``` json
{
  "mode": "semantic",
  "metrics": ["revenue"],
  "dimensions": ["country"],
  "filters": { "channel": "Web" },
  "date_range": ["2026-09-01", "2026-11-29"]
}
```

Return `{ rows, meta }`, or a promise of it. Throw an `Error` for what you refuse: its message is shown in the component that asked, which is also the text to give back to a model.

``` js
resolveQuery: async (query) => {
  const response = await fetch('/api/query', { method: 'POST', body: JSON.stringify(query) });
  if (!response.ok) {
    throw new Error((await response.json()).detail);   // "Unknown metrics: profit_margin"
  }
  return response.json();
},
```

`resolveQuery` usually forwards the query to your server. It can also call a semantic layer, or a database running in your page as in the [direct SQL example](../examples/sandbox-direct-queries/index.html). The fields of a query and of an answer are the same as in setup 2: see [Your metrics engine](query-engine.md).

Before your function is called, `embedDashboard` has already checked the query: a message from its own frame only, lists of plain names, plain values in filters, a bounded `limit`, unknown fields dropped. What it cannot know is **which names exist and who may read them**: that is for your server to say.

## 3. Apply the viewer's rights

A dashboard runs with the rights of the person **looking** at it, not of its author. Apply them to every query.

In `resolveQuery`, `restrictFilters` narrows what was asked to what the viewer is allowed:

``` js
import { embedDashboard, restrictFilters } from 'https://unytics.io/bi-components/dist/bi-components-host.js';

resolveQuery: (query) => callYourEngine({
  ...query,
  filters: restrictFilters(query.filters, { country: user.countries }),   // ['France', 'Spain']
}),
```

- No filter asked on `country`: the viewer's countries.
- A click on France: France only, so cross-filtering still works on a restricted dimension.
- Only countries outside the viewer's scope: the query is refused.
- A viewer allowed nothing (an empty list): refused as well. An empty list never means "no restriction".

**Then check again on your server.** The Host runs in the viewer's browser: these rules stop a dashboard, not a viewer who opens the developer tools. Your endpoint applies the rights of the session to what it receives, as any API does.

## 4. Named measures, SQL expressions, named queries

A dashboard asks for data in three ways, and `query.mode` tells you which. `resolveQuery` can accept all three, as one endpoint of [your backend](backend.md#3-sql-expressions-and-named-queries) does:

| `query.mode` | The dashboard wrote | Your part |
|---|---|---|
| `'semantic'` | `measure="revenue" by="country"`: names of your dictionary | Refuse the names you do not know; compute each measure your way |
| `'table'` | `table="orders" measure="sum(revenue)"`: SQL expressions on a table | Say which tables and columns exist |
| `'named'` | `dashboard.query('region_profile')` in a script: a query by its name | Hold its definition; refuse unknown names |

``` js
import { embedDashboard, validateTableSpec } from 'https://unytics.io/bi-components/dist/bi-components-host.js';

resolveQuery: (query) => {
  if (query.mode === 'table') {
    validateTableSpec(query, { orders: ['date', 'country', 'channel', 'revenue'] });   // throws for anything else
  }
  return callYourEndpoint(query);   // which checks again, whatever the mode
},
```

Before `resolveQuery`, the Host has checked each SQL expression (one expression, no statement, no function outside a safe list), and `validateTableSpec` adds which tables and columns exist. That gives a quick error in the browser; your server checks every query again, with `compileSQL` (or `compile_sql` in Python): see [Measures and SQL](measures-and-sql.md#on-your-api) and [what your engine must check](security.md#what-your-engine-must-check). Refuse a mode you do not want: throw an `Error` that says so.

### Views written by the model

Some questions the measures cannot answer: a top N within each group, a moving average, a share within a group, a join with another table. With an engine that takes **views**, a model may write one `<source-view>`: one SELECT on the tables you allow, which its components read with `table="its name"`. It is opt-in, and the view never reaches the frame:

1. Your server reads the answer of the model, checks its views and signs them: `ViewRegistry` in Python. The validator reports a view it would refuse, with a code (`view-not-select`, `view-table`, `view-function`...), so the model corrects it in the loop.
2. `embedDashboard` leaves the views out of the frame, and the token goes to the page, which sends it back with the queries of that dashboard.
3. A query with `table="top_categories"` runs on your server as `with top_categories as (<the checked view>) <the query>`, with the rights of the viewer applied to each table the view reads.

``` python
from bi_components import load_measures, validate_dashboard
from bi_components.views import ViewRegistry, duckdb_describe, extract_views, views_engine

tables = {"orders": ["date", "country", "category", "revenue"], "countries": ["country", "region"]}
registry = ViewRegistry(tables, secret=os.environ["BIC_VIEWS_SECRET"], dialect="duckdb", describe=duckdb_describe(connection))
engine = views_engine(load_measures("measures.yaml").duckdb(connection), connection, registry)

checked = validate_dashboard(html, setup="sandbox", capabilities=engine.capabilities, views=registry)   # its problems go back to the model
_, views = extract_views(html)
token = registry.register(views)   # the token of its views. embedDashboard leaves the <source-view> of html out of the frame
engine.query(query, row_level_filters, views=token)
```

The engine declares `views` in its capabilities (`{dialect, tables, max_views}`): the reference of the components given to a model then lists `<source-view>`, and the validator accepts it in the sandbox. Without it, `<source-view>` stays `not-allowed-in-sandbox`.

The answers of a view carry `meta.certified: false`, and its components show an "Exploratory" badge (the `badge` [part](customization.md#parts)): a quick answer, not a measure your team checked. When a view keeps being useful, make it a measure.

Today the views run in DuckDB; running and materializing them on a warehouse (BigQuery, Snowflake) is planned. The rules: [Views written by the model](security.md#views-written-by-the-model). To try it: the "Exploration (views)" engine of the [playground](https://unytics.io/bi-components/examples/playground/).

## 5. Drive the dashboard

`embedDashboard` returns a handle. Nothing here reloads the frame, except `load`.

``` js
dashboard.setState({ theme: { mode: 'dark' } });                 // theme, filters, period, variables
dashboard.setState({ dateRange: ['2026-01-01', '2026-06-30'] });
dashboard.load(anotherHtml);                                     // another dashboard in the same place
dashboard.state;                                                 // what the viewer selected
dashboard.destroy();                                             // removes the frame
```

And it tells you what happens in the frame:

``` js
embedDashboard(element, {
  html, resolveQuery,
  onReady: () => hideSpinner(),                       // the first render is done
  onStateChange: (state) => rememberForThisViewer(state),
  onRuntimeError: (error) => console.warn(error),     // a script of the dashboard failed
});
```

Keep what comes from a dashboard private to its viewer: its state and its errors are text chosen by its author. See the [security model](security.md#what-your-application-must-do).

To log what happens (each query answered or refused, the time to the first figure, errors), give `onEvent`: see [Observability](evals.md#observability).

### The selection in the address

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

### Links

A frame cannot open a page: its sandbox has no `allow-popups`. A [`<data-table link="...">`](../components.md#data-table) therefore asks the Host, which opens the page in a new tab if the address starts with one of the prefixes you give. Without `links`, the tables write their values as text.

``` js
embedDashboard(element, {
  html, resolveQuery,
  links: ['https://shop.example.com/stores/', 'https://wiki.example.com/'],
  // or a function, called with each checked address: return true to open it
  // links: (url) => url.startsWith('https://shop.example.com/') && confirm(`Open ${url}?`),
});
```

A prefix is an address of a site: its scheme, host and port must match, and the path must be the one of the prefix or below it. End it with `/` to allow a folder. An address relative to the dashboard is read against your page. The Host opens at most one link per second, in a tab that knows neither your page nor the dashboard (`noopener,noreferrer`). What it refuses is reported to `onRuntimeError`. See the [security model](security.md#links).

### Print a dashboard

`Ctrl` + `P` on your page prints your page: the frame of the dashboard is cut at its height, and its scroll is lost. A dashboard cannot print itself either: its sandbox has no `allow-modals`. To print it, give the Host the `print` option and a button of your own:

``` js
const dashboard = embedDashboard(element, { html, resolveQuery, print: true });
printButton.onclick = () => dashboard.print();
```

`dashboard.print()` asks the frame for a copy of what it shows: each chart as a drawing, each table with every row it loaded, each filter as a line of text. The Host [cleans the copy](security.md#print), puts it in a frame of its own with your `resources` and `css`, and opens the print dialog of the browser. The viewer prints it or saves it as a PDF.

- It returns a promise, resolved once the dialog was asked for, and rejected when the frame does not answer within 10 seconds, or when a print is already running.
- The copy has no script and loads nothing but your stylesheets: anything that is not a component, a text, a table, an image or a drawing is left out. A [custom chart](custom-charts.md) prints as an image.
- The classes `page-break`, `print-only` and `no-print` of [Print](../components.md#print) work in the copy too.

The option is off by default: without it the frame is never asked, and `print()` is refused.

## 6. Give dashboards a look

The Host decides the look, the dashboard never does. Each frame gets `layout.css`, which lays out the tags in reading order (the model writes no CSS and no class: `<bi-row>` puts charts side by side), then your theme file and stylesheets (`resources`), your rules (`css`), `theme` and `lang`. Leave `layout.css` out with `layout: false`, or give the frames a CSS framework the model knows. Every option, with examples: [Theme, layout, formats, language: in a sandboxed frame](customization.md#in-a-sandboxed-frame).
{ #a-css-framework-for-generated-dashboards }

## An engine in the browser: DuckDB-WASM, Cube

The frame never calls an engine itself, even one that runs in the browser. Your page does, in `resolveQuery`, after the checks of `embedDashboard`.

### DuckDB-WASM: dashboards with `<source-table>`

A dashboard written for a page of its own reads its files with `<source-table>` (and `<source-view>`). In a frame, it cannot: no network. `createDuckDBEngine` runs DuckDB-WASM in your page instead, loads the tables each dashboard declares, and answers its frame:

``` js
import { embedDashboard, createDuckDBEngine } from 'bi-components';   // dist/bi-components-host.js

const engine = createDuckDBEngine();
engine.load(html, { base: artifactUrl });   // its files are relative to the dashboard
const dashboard = embedDashboard(container, { html, resolveQuery: engine.resolveQuery });
```

The same HTML gives the same figures as in a page of its own: the engine is the one of `<source-table>` (format, gzip, retries, time zones, named measures, messages), and the frame gets the dashboard without its `<source-table>` and `<source-view>`. Its queries reach only the tables of that dashboard, with their columns and safe SQL functions (`validateTableSpec`). Scripts of the dashboard still run in the frame, without network nor access to your page.

**One Host, many dashboards.** A gallery shows one dashboard after another without reloading the page: load the next one in the engine, then in the same frame. DuckDB-WASM starts once; a table another dashboard already loaded with the same file stays as it is; the same name with another file replaces it; the theme stays.

``` js
async function show(entry) {                       // entry: { html, url } of a dashboard
  engine.load(entry.html, { base: entry.url });
  dashboard.load(entry.html);                      // the same iframe; answers to the previous dashboard are dropped
}
darkToggle.onchange = (event) => dashboard.setState({ theme: { mode: event.target.checked ? 'dark' : 'light' } });
```

`dashboard.destroy()` then a new `embedDashboard` works as well; the engine is the page's, not the frame's. Tables no dashboard uses are dropped, least recently used first, past 256 MB of files (`createDuckDBEngine({ maxBytes })`), or when you say so (`engine.retain(names)`). See [`createDuckDBEngine`](api.md#createduckdbenginesettings) and the [direct SQL example](../examples/sandbox-direct-queries/index.html).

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

## What a dashboard can and cannot do

It can ask for what your engine allows, show anything in its frame and run scripts with ECharts. It cannot read your page, send data to another server, or see more rows than its viewer may. What the sandbox guarantees, the attacks it was tested against, and what remains your application's job: [Security model](security.md).

## The files

A Host uses these files, in one folder, and loads only the first two itself:

| File | Runs | Compressed |
|---|---|---|
| `bi-components-host.js` | In your page: `embedDashboard`, `restrictFilters`, `validateTableSpec`, `createDuckDBEngine` | 60 kB |
| `bi-components-duckdb.js` | In your page, with the first `createDuckDBEngine()`: the engine of `<source-table>` (DuckDB-WASM itself comes from jsDelivr) | 24 kB |
| `bi-components.js` | In each frame: the components | 118 kB, downloaded once for every frame |
| `layout.css` | In each frame, unless `layout: false`: the page around the components | 3 kB, once |
| `echarts.js` | In a frame that draws a chart, or whose scripts use `echarts` | 369 kB, once |
| `ssf.js` | In a frame whose score cards have a spreadsheet format | 8 kB, once |

Each frame loads the `bi-components.js` and `layout.css` found next to `bi-components-host.js`, and may load `echarts.js` and `ssf.js` from the same folder: its policy names these files, and your application lists none of them. When your application serves them elsewhere, for instance with npm and a bundler, copy the folder and give the address of `bi-components.js` with the `components` option: see [Install and versions](install.md#a-host-with-npm).

## Go further

- [Generative AI](generative-ai.md): the system prompt and the loop that make a model write the HTML.
- [Your metrics engine](query-engine.md): what your server receives and returns.
- [JavaScript API](api.md#embeddashboard): every option of `embedDashboard`, and the messages between the frame and the Host.
- [Python, FastAPI, Streamlit](python.md): the same setup behind a Python server.

Examples of this setup:

- [Playground](https://unytics.io/bi-components/examples/playground/): a chat product, with dashboards laid out by `layout.css`, viewer profiles, and a hostile dashboard being stopped.
- [A model-written dashboard, on named measures](../examples/sandbox-semantic-layer/index.html): a static page with a live view of the messages between the frame and the Host.
- [A model-written dashboard, with direct SQL](../examples/sandbox-direct-queries/index.html): a dashboard with `<source-table>`, its SQL expressions checked then run by DuckDB-WASM in the Host (`createDuckDBEngine`).
- [In a Streamlit app](https://unytics.io/bi-components/examples/streamlit/): a conversation with the tools of an MCP server, each visual in a frame of its own, and a sandboxed dashboard among native widgets.
- [A chat on the Vercel AI SDK](../examples/ai-sdk.md): a dashboard as the result of a tool, in a React app.
- [An MCP App](mcp-apps.md#run-the-example): a dashboard in the conversation of Claude or ChatGPT.
