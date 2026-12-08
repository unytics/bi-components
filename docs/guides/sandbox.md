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

`resolveQuery` usually forwards the query to your server. It can also call a semantic layer, or a database running in your page as in the [direct queries example](../examples/sandbox-direct-queries/host.html). The fields of a query and of an answer are the same as in setup 2: see [Your metrics engine](query-engine.md).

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

**Named measures** give one definition of each figure, and nothing but names crosses the frame: they are what a model handles best.

**SQL expressions** let a dashboard explore a table freely. Before `resolveQuery`, the Host has checked each expression: one expression, no statement or sub-query, no comment, no function outside a list of safe ones. `validateTableSpec` adds which tables and columns exist. These checks give a quick error in the browser; they are not the security boundary. Your server checks every query itself, as for any request: `compileSQL` (or `compile_sql` in Python) does both checks and writes the SQL. See [What your engine must check](security.md#what-your-engine-must-check).

**Named queries** keep a whole query on your side, for a custom chart that needs rows of a shape no component asks for.

Refuse a mode you do not want: throw an `Error` with a message saying so.

### Views written by the model

Some questions the measures cannot answer: a top N within each group, a moving average, a share within a group, a join with another table. With an engine that takes **views**, a model may write one `<source-view>`: one SELECT on the tables you allow, which its components read with `table="its name"`. It is opt-in, and the view never reaches the frame:

1. Your server reads the answer of the model, checks its views and signs them: `ViewRegistry` in Python. The validator reports a view it would refuse, with a code (`view-not-select`, `view-table`, `view-function`...), so the model corrects it in the loop.
2. `embedDashboard` leaves the views out of the frame, and the token goes to the page, which sends it back with the queries of that dashboard.
3. A query with `table="top_categories"` runs on your server as `with top_categories as (<the checked view>) <the query>`, with the rights of the viewer applied to each table the view reads.

``` python
from bi_components import Conversation, load_measures
from bi_components.views import ViewRegistry, duckdb_describe, views_engine

tables = {"orders": ["date", "country", "category", "revenue"], "countries": ["country", "region"]}
registry = ViewRegistry(tables, secret=os.environ["BIC_VIEWS_SECRET"], dialect="duckdb", describe=duckdb_describe(connection))
engine = views_engine(load_measures("measures.yaml").duckdb(connection), connection, registry)

answer = Conversation(model, measures=measures, views=registry).ask("Which two categories sell best in each country?")
# answer["views"]: the token of its views. embedDashboard leaves the <source-view> of answer["html"] out of the frame
engine.query(query, row_level_filters, views=answer["views"])
```

The engine declares `views` in its capabilities (`{dialect, tables, max_views}`): the reference of the components given to a model then lists `<source-view>`, and the validator accepts it in the sandbox. Without it, `<source-view>` stays `not-allowed-in-sandbox`.

The answers of a view are marked `meta.certified: false`, and its components show an "Exploratory" badge (the `badge` part, see [Customization](customization.md#parts)): a view is a quick answer, not a measure your team checked. When a view keeps being useful, make it a measure.

Today the views run in DuckDB. Running them on a warehouse (BigQuery, Snowflake), and materializing them there, is planned: the checks are written for any dialect sqlglot reads, the execution is not yet. The security model is in [Views written by the model](security.md#views-written-by-the-model). The [playground](https://unytics.io/bi-components/examples/playground/) has an "Exploration (views)" engine to try it.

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

To log what happens (each query answered or refused, the time to the first figure, errors), give `onEvent`: see [Observability](observability.md).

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

A frame starts with the components, and with `layout.css`, from the same folder as `bi-components.js`: it lays out the page around them. The tags of a dashboard stand in reading order, consecutive score cards and filters share a row, and each chart and table gets a card. The model writes no CSS and no class but `bic-row`. See [Layout](layout.md).

``` js
embedDashboard(element, {
  html, resolveQuery,
  resources: ['/brand/bi-components-theme.css'],   // stylesheets and scripts every dashboard gets
  css: ':root { --bic-primary: #4f46e5; }',        // your own rules, after the stylesheets
  theme: 'dark',
  lang: 'en',
});
```

| Option | |
|---|---|
| `layout` | `true` by default: the frame loads `layout.css`. `false` for a Host that lays out dashboards with its own stylesheet, given in `resources`. |
| `resources` | A list of addresses: stylesheets (`.css`) and classic scripts (`.js`). The frame may download these files and no other. They must be served with `Access-Control-Allow-Origin`, as jsDelivr and GitHub Pages do. |
| `css` | Rules written in each frame, with no request: your colors, the spacing of the page. |
| `theme` | `'light'` or `'dark'` at start. Later: `dashboard.setState({ theme: { mode } })`. |
| `lang` | The language of the frame, used for labels, numbers and dates. |
| `title` | The title of the iframe, read by screen readers. |

The rule behind every option: **the Host decides, the dashboard never does.** The list of files is in your code, and the policy of the frame is fixed before the first line of the dashboard is read. A dashboard cannot import a library by its address: one you want every dashboard to have goes in `resources`.

### Your look, in three levels

1. **Set variables**: the [theme file](customization.md#the-theme-file) in `resources`, or a few in `css`. The components, the charts and `layout.css` follow.
2. **Override rules of `layout.css`**: its rules have no specificity and sit in the cascade layer `bic`, so any rule of yours wins. For instance `css: ':where(body) { max-width: 1200px; margin: auto; }'`.
3. **Leave it out**: `layout: false`, and your own stylesheet in `resources`. Describe its classes in the prompt.

### A CSS framework for generated dashboards

A framework the model already knows is an option too: it writes class names only. A Host can give its frames [daisyUI](https://daisyui.com/) and the [Tailwind browser runtime](https://tailwindcss.com/docs/installation/play-cdn), with `layout: false`:

``` js
embedDashboard(element, {
  html, resolveQuery, layout: false,
  resources: [
    'https://cdn.jsdelivr.net/npm/daisyui@5.8.3/daisyui.css',
    'https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4.3.5/dist/index.global.js',
  ],
  css: ':root { --bic-bg: var(--color-base-100); --bic-fg: var(--color-base-content); --bic-border: var(--color-base-300); --bic-primary: var(--color-primary); }',
});
```

- Both are a single file with no dependency, and work in the sandbox as they are.
- Map the daisyUI colours to the `--bic-*` variables once, as above: see [Colors](customization.md#colors).
- The prompt then names the framework and a few patterns (a card, a grid), and tells the model to never write CSS: see [the system prompt](generative-ai.md#the-system-prompt). It costs more characters than the one line on `layout.css`, and the Tailwind runtime is a script that compiles classes in each frame.

## An engine in the browser: DuckDB-WASM, Cube

The frame never calls an engine itself, even one that runs in the browser. Your page does, in `resolveQuery`, after the checks of `embedDashboard`. With Cube, the token of the viewer stays on your page:

``` js
import { createCubeEngine } from 'bi-components/cube';

const cube = createCubeEngine({ url: 'https://cube.example.com/cubejs-api/v1', token: tokenOfTheViewer });
const dashboard = embedDashboard(container, {
  html,
  resolveQuery: (spec) => cube.query(spec, { options: dashboard.state.options }),
});
```

The frame keeps `connect-src 'none'`. See [Cube: in a sandboxed frame](cube.md#in-a-sandboxed-frame), and [`docs/examples/sandbox-direct-queries`](https://github.com/unytics/bi-components/tree/main/docs/examples/sandbox-direct-queries) for DuckDB-WASM.

## What a dashboard can and cannot do

| It can | It cannot |
|---|---|
| Ask for what your engine allows, within the viewer's rights | Send a SQL statement, or get a measure, table or column your engine refuses |
| Display anything inside its frame, including custom charts | Read your page, its cookies, storage or tokens |
| Set filters and options | See more rows than its viewer is allowed to |
| Run scripts with ECharts and the same data access as the components | Send data to another server |

What the sandbox guarantees, the attacks it was tested against, and what remains your application's job: [Security model](security.md).

## The files

A Host uses five files, in one folder, and loads only the first itself:

| File | Runs | Compressed |
|---|---|---|
| `bi-components-host.js` | In your page: `embedDashboard`, `restrictFilters`, `validateTableSpec` | 39 kB |
| `bi-components.js` | In each frame: the components | 68 kB, downloaded once for every frame |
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
- [A Host with a semantic layer](../examples/sandbox-semantic-layer/host.html): a static page with a live view of the messages between the frame and the Host.
- [A Host with direct queries](../examples/sandbox-direct-queries/host.html): SQL expressions from the frame, checked then run by the Host.
- [In a Streamlit app](https://unytics.io/bi-components/examples/streamlit-basic/): a sandboxed dashboard among native widgets.
- [A chat on the Vercel AI SDK](../examples/ai-sdk.md) and [a chat on CopilotKit](../examples/copilotkit.md): a dashboard as the result of a tool, in a React app.
- [An MCP App](../examples/mcp-app.md): a dashboard in the conversation of Claude or ChatGPT.
