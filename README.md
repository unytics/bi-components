<p align="center">
  <img src="https://raw.githubusercontent.com/unytics/bi-components/main/docs/assets/bi_components_logo.svg" alt="BI Components logo" width="120">
</p>

<h1 align="center">BI Components</h1>

<p align="center">
  <em>Dashboards on your metrics engine.</em>
</p>

<p align="center">
  <a href="https://unytics.io/bi-components/examples/playground/"><b>Playground</b></a> ·
  <a href="https://unytics.io/bi-components/">Documentation</a> ·
  <a href="https://unytics.io/bi-components/examples/">Examples</a>
</p>

---

**BI Components** are HTML tags for dashboards (`<score-card>`, `<bar-chart>`, `<data-table>`…) that your apps, your developers and your LLM write. Each tag asks a question with names (`measure="revenue" by="country" compare="year"`); **your engine answers it**, with your definitions, your comparable periods, your backends and the rights of the person looking. Nothing to migrate, no accounts to create, no metrics to define twice.

It is not a BI tool and does not compete with one. It is the layer that puts dashboards **inside the apps you already have**: Streamlit, an internal portal, a business app, your documentation, or Claude and ChatGPT through MCP Apps.

- **Bring your own engine.** One endpoint, one [documented contract](https://unytics.io/bi-components/guides/query-engine/). Named measures by default, SQL expressions where your engine allows them. No engine yet? A [file of measures](https://unytics.io/bi-components/guides/measures-and-sql/) next to a CSV or Parquet file, answered in the browser.
- **Made for LLMs.** A short vocabulary a model writes well, a validator whose errors go back to the model, and a sandbox where what it writes cannot read your app or reach the network.
- **Security where it belongs.** Generated code runs isolated in the browser; no generated query runs on your server, which only receives names, values and, if you allow them, single expressions; your engine checks every query and applies the viewer's rights. The checks in the browser are a first line, not the boundary.

In production, a large retail network uses it to add a conversational interface to a Streamlit app used by thousands of people in stores and at headquarters, answered by the company's own metrics engine on Snowflake and DuckDB.

<p align="center">
  <a href="https://unytics.io/bi-components/examples/playground/">
    <img src="https://raw.githubusercontent.com/unytics/bi-components/main/docs/assets/playground.png" alt="The playground: a conversation on the left, the dashboard it produced on the right" width="900">
  </a>
</p>

<br>

## Three ways to use it

| | Who writes the dashboard | Queries are answered by | You add |
|---|---|---|---|
| [**1 · Static page**](https://unytics.io/bi-components/guides/static-page/) | You | DuckDB-WASM in the browser, on CSV / Parquet / JSON files: public, or served to each viewer with their own rows | `<source-table>` |
| [**2 · Your backend**](https://unytics.io/bi-components/guides/backend/) | You | Your server, one `POST` per render | `<source-api>` and one endpoint |
| [**3 · Sandbox**](https://unytics.io/bi-components/guides/sandbox/) | A model, or your users | Your server, through your page, with the viewer's rights | `embedDashboard()` and `resolveQuery` |

The tags are the same in the three. → [Get started: compare the setups and pick yours](https://unytics.io/bi-components/guides/)

### 1 · Static page

``` html
<source-table name="orders" url="https://unytics.io/bi-components/examples/data/orders.csv" date-column="date"
              measures-file="https://unytics.io/bi-components/examples/data/measures.json"></source-table>

<score-card measure="revenue" compare="year"></score-card>
<bar-chart measure="revenue" by="country"></bar-chart>
<bar-chart table="orders" measure="sum(quantity)" by="channel"></bar-chart>

<script src="https://unytics.io/bi-components/dist/bi-components.js" defer></script>
```

Save it as an `.html` file and open it: a click on a bar filters the rest of the page. No code to write, no server. The same tags as with a backend, answered in the browser from a [file of measures](https://unytics.io/bi-components/guides/measures-and-sql/); `table="orders"` asks with SQL expressions instead. The file can be served like any page of your application: behind its login, or written for each viewer with their own rows. → [Static page guide](https://unytics.io/bi-components/guides/static-page/)

### 2 · Your backend

``` html
<source-api url="/api/queries"></source-api>

<score-card measure="revenue" compare="year"></score-card>
<bar-chart measure="revenue" by="country"></bar-chart>

<script src="https://unytics.io/bi-components/dist/bi-components.js" defer></script>
```

When the data stays on your server: the components send their queries to your API, which applies the rights of the signed-in user. They ask with measures your server knows, with SQL expressions it checks, or for queries it holds by their names: your endpoint accepts the kinds it wants. → [Backend guide](https://unytics.io/bi-components/guides/backend/), with a complete small server

### 3 · Sandbox

``` js
import { embedDashboard } from 'https://unytics.io/bi-components/dist/bi-components-host.js';

embedDashboard(document.getElementById('dashboard'), {
  html: dashboardHtml,                                          // written by a model or a user: untrusted
  resolveQuery: (query) => fetch('/api/query', { method: 'POST', body: JSON.stringify(query) }).then((r) => r.json()),  // { rows, meta }
});
```

The dashboard runs in `<iframe sandbox="allow-scripts">`, which can only download `bi-components.js` and the libraries next to it (once for all the dashboards of the page). Its queries are checked in the page first (plain names and values, SQL expressions without statements or unsafe functions), a quick error for the model. They are then answered by your `resolveQuery`: your engine, on the server, refuses what it does not know and applies the viewer's rights. That is the boundary. → [Sandbox guide](https://unytics.io/bi-components/guides/sandbox/)

### Where to get the files

| | |
|---|---|
| Latest, from the site | `https://unytics.io/bi-components/dist/bi-components.js` and `.../bi-components-host.js` |
| A fixed version, from jsDelivr | `https://cdn.jsdelivr.net/npm/bi-components@1.10.0/dist/bi-components.js` and `.../bi-components-host.js` |
| An application built with npm | `npm install bi-components`, then `import 'bi-components/components'` (a page of your own) or `import { embedDashboard } from 'bi-components'` (a Host, [which serves `bi-components.js` to its frames](https://unytics.io/bi-components/guides/install/#a-host-with-npm)) |
| React, Vue, Svelte | `import { BarChart } from 'bi-components/react'` (or `/vue`), with types, or [the tags in any component](https://unytics.io/bi-components/guides/frameworks/) |
| Many apps on one engine | [One endpoint, one theme file, a pinned version per app](https://unytics.io/bi-components/guides/platform/) |
| Python: FastAPI or Streamlit | [Examples and patterns](https://unytics.io/bi-components/guides/python/) |

Without any build, the ES modules of [`src/`](https://github.com/unytics/bi-components/tree/main/src) also work in a page as they are: see [Install and versions](https://unytics.io/bi-components/guides/install/#without-the-built-file). Versions and changes: [changelog](https://github.com/unytics/bi-components/blob/main/CHANGELOG.md).

<br>

## From a question to a dashboard

> *"Give me an overview of our sales: revenue, orders and average order value, with the monthly trend compared with last year."*

A model that was given the [system prompt](https://github.com/unytics/bi-components/blob/main/docs/examples/playground/core/system_prompt.md) (one screen: the tags, and the names of your measures) answers with this:

``` html
<h1>Sales overview</h1>
<div class="toolbar">
  <period-filter presets="all,30d,90d,365d,ytd"></period-filter>
  <value-filter dimension="channel" type="segmented" label="Channel"></value-filter>
</div>
<div class="grid cards">
  <score-card measure="revenue" compare="year"></score-card>
  <score-card measure="orders" compare="year"></score-card>
  <score-card measure="avg_order_value" compare="year"></score-card>
</div>
<div class="card wide">
  <h2>Revenue per month</h2>
  <line-chart measure="revenue" time="month" compare="year"></line-chart>
</div>
<div class="card wide">
  <h2>By country</h2>
  <data-table by="country" measure="revenue,orders,avg_order_value" sort-by="revenue"></data-table>
</div>
```

Here the model only uses the **names** of your measures (a semantic layer). It can also write SQL expressions on tables you expose (`table="orders" measure="sum(revenue)"`). Either way, your application shows that HTML with `embedDashboard`, and your engine checks every query before answering it.

Before showing it, `validateDashboard(html)` finds what a browser would ignore without a word (a missing attribute, a tag not closed, an attribute or a custom element the components do not know), with messages to give back to the model. Also as a command:

``` bash
npx bi-components validate dashboard.html --setup sandbox
```

A tool takes JSON: the same tags have a JSON form (`{ "tag": "bar-chart", "measure": "revenue", "by": "country" }`) with its JSON Schema, for the Vercel AI SDK or CopilotKit; and catalogs of components for A2UI and json-render (`bi-components/a2ui`, `bi-components/json-render`), where the agent names measures and your engine answers: see a live conversation [in A2UI](https://unytics.io/bi-components/examples/generative-ui/a2ui.html) and [in json-render](https://unytics.io/bi-components/examples/generative-ui/json-render.html). And in Claude or ChatGPT, one command serves dashboards on your engine through MCP Apps:

``` bash
npx bi-components mcp --engine https://example.com/api/queries
```

<br>

## Why it fits generative AI

- **A grammar a model gets right.** 27 declarative tags and a handful of attributes. No code to get wrong.
- **A sandbox for what it writes.** Generated HTML and JavaScript cannot read your application, its cookies or its tokens, and cannot send data out.
- **A semantic layer, or SQL expressions.** Give the model the names of your measures, or let it write SQL expressions on tables you expose. Your engine refuses what it does not allow; the browser catches most mistakes first, with an error ready to be fed back to the model.
- **The viewer's rights, always.** Every query is answered by your application, for the person looking at the dashboard, whoever wrote it.
- **Custom charts when needed.** Scripts in the dashboard use ECharts and the same data access as the components, in the same sandbox.

The [playground](https://unytics.io/bi-components/examples/playground/) shows the whole loop on recorded conversations (it is not connected to a model): the chat, the dashboards, the HTML behind them, the system prompt, and a hostile dashboard being stopped. To plug it on a model and on your data: [Generative AI guide](https://unytics.io/bi-components/guides/generative-ai/).

<br>

## Documentation

- [Get started](https://unytics.io/bi-components/guides/): the three setups side by side
  - [1 · Static page](https://unytics.io/bi-components/guides/static-page/): your first dashboard, on a data file
  - [2 · Your backend](https://unytics.io/bi-components/guides/backend/): `<source-api>` and the endpoint that answers it
  - [3 · Sandbox](https://unytics.io/bi-components/guides/sandbox/): `embedDashboard`, the viewer's rights, the look of generated dashboards
- [Generative AI](https://unytics.io/bi-components/guides/generative-ai/): the system prompt, the loop, what a generated dashboard can and cannot do
- [Components](https://unytics.io/bi-components/components/): every tag and its attributes, with live examples
- [Examples](https://unytics.io/bi-components/examples/): working pages for each setup
- [Your metrics engine](https://unytics.io/bi-components/guides/query-engine/) and [measures and SQL](https://unytics.io/bi-components/guides/measures-and-sql/)
- [When to use something else](https://unytics.io/bi-components/compare/): BI tools, data agents, assistants, building it yourself
- Reference: [security model](https://unytics.io/bi-components/guides/security/), [JavaScript API](https://unytics.io/bi-components/guides/api/)

<br>

## Run it locally

```bash
npm ci && npm run build          # writes dist/: bi-components.js, bi-components-host.js, echarts.js, ssf.js
python3 -m http.server 8000
```

- <http://localhost:8000/docs/examples/sales-dashboard/>: static page, DuckDB-WASM in the browser
- <http://localhost:8000/docs/examples/sandbox-semantic-layer/>: a model-written dashboard on named measures, in a frame, and its Host, with a hostile dashboard to try
- <http://localhost:8000/docs/examples/sandbox-direct-queries/>: a model-written dashboard with direct SQL, DuckDB-WASM in the Host
- <http://localhost:8000/docs/examples/generative-ui/a2ui.html>, `json-render.html` and `markdoc.html`: recorded conversations in A2UI, json-render and Markdoc, after `npm run build:examples`

The React, Vue and Svelte apps of the examples run with Vite: see [A React app](https://unytics.io/bi-components/examples/react-app/#run-it-locally) or [A Svelte app](https://unytics.io/bi-components/examples/svelte-app/#run-it-locally). The playground runs on FastAPI or Streamlit: see [its README](https://github.com/unytics/bi-components/tree/main/docs/examples/playground). The documentation pages, including the dashboard answered by FastAPI, are served by `mkdocs serve`: see [the examples](https://github.com/unytics/bi-components/tree/main/docs/examples#run-them-locally).

Tests:

```bash
npm test                                                   # unit tests, no dependency needed
npm run test:e2e                                           # browser tests (needs Playwright; BROWSER=firefox or webkit)
ONLY="url-state" npm run test:e2e                          # only the browser tests whose name contains this text
python3 -m unittest docs/examples/playground/test_playground.py
```

<br>

## How it is built

No framework: standard [Web Components](https://developer.mozilla.org/en-US/docs/Web/API/Web_Components) written as plain ES modules, [Apache ECharts](https://echarts.apache.org/) for the charts and [DuckDB-WASM](https://duckdb.org/docs/api/wasm/overview) to query files in the browser. `npm run build` bundles the components into `dist/bi-components.js`, which loads ECharts (`dist/echarts.js`) when the first chart renders, and `embedDashboard` into `dist/bi-components-host.js`; DuckDB-WASM is downloaded from jsDelivr only by pages that query a table.

Inspiration: [Evidence](https://evidence.dev/), [Rill Data](https://www.rilldata.com/), [Mosaic](https://idl.uw.edu/mosaic/), [Lightdash](http://lightdash.com/).

<br>

## Contribute

BI Components is open source (MIT License), made by [Unytics](https://unytics.io), and contributions are welcome.

- Add a ⭐ on the [repository](https://github.com/unytics/bi-components) to show your support
- [Raise an issue](https://github.com/unytics/bi-components/issues/new/choose) or open a pull request: see [CONTRIBUTING.md](https://github.com/unytics/bi-components/blob/main/CONTRIBUTING.md)
- Found a way out of the sandbox? See [SECURITY.md](https://github.com/unytics/bi-components/blob/main/SECURITY.md)
- [Join the Slack](https://join.slack.com/t/unytics/shared_invite/zt-1gbv491mu-cs03EJbQ1fsHdQMcFN7E1Q)

Next: evaluations with real models and real questions, and the contract checked on real accounts (dbt Cloud, an MCP Apps client) before 2.0.0.
