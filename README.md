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

It is not a BI tool. It puts dashboards **inside the apps you already have**: Streamlit, an internal portal, a business app, your documentation, or Claude and ChatGPT through MCP Apps.

- **Bring your own engine.** One endpoint, one [documented contract](https://unytics.io/bi-components/guides/your-server/). Named measures, or [direct SQL](https://unytics.io/bi-components/guides/measures-and-sql/) on the tables you expose. No engine yet? A file of measures next to a CSV or Parquet file, answered in the browser.
- **Made for LLMs.** 27 tags a model writes well, a validator whose errors go back to the model, and a sandbox where what it writes cannot read your app or reach the network.
- **Security where it belongs.** Your engine checks every query and applies the viewer's rights. The checks in the browser are a first line, not the boundary: [security model](https://unytics.io/bi-components/guides/security/).

In production, a large retail network uses it to add a conversational interface to a Streamlit app used by thousands of people in stores and at headquarters, answered by the company's own metrics engine on Snowflake and DuckDB.

<p align="center">
  <a href="https://unytics.io/bi-components/examples/playground/">
    <img src="https://raw.githubusercontent.com/unytics/bi-components/main/docs/assets/playground.png" alt="The playground: a conversation on the left, the dashboard it produced on the right" width="900">
  </a>
</p>

<br>

## In 30 seconds

Save this as an `.html` file and open it:

``` html
<source-table name="orders" url="https://unytics.io/bi-components/examples/data/orders.csv" date-column="date"
              measures-file="https://unytics.io/bi-components/examples/data/measures.json"></source-table>

<score-card measure="revenue" compare="year"></score-card>
<bar-chart measure="revenue" by="country"></bar-chart>
<bar-chart table="orders" measure="sum(quantity)" by="channel"></bar-chart>

<script src="https://unytics.io/bi-components/dist/bi-components.js" defer></script>
```

A click on a bar filters the rest of the page. No server: DuckDB-WASM answers in the browser, from a file of measures; `table="orders"` asks with SQL instead. On your data, the same tags are answered by your engine, in one of three setups:

| | Who writes the dashboard | Queries are answered by | You add |
|---|---|---|---|
| [**1 · Static page**](https://unytics.io/bi-components/guides/page-or-app/) | You | DuckDB-WASM in the browser, on CSV / Parquet / JSON files | `<source-table>` |
| [**2 · Your backend**](https://unytics.io/bi-components/guides/your-server/) | You | Your server, one `POST` per render | `<source-api url="/api/queries">` and one endpoint |
| [**3 · Sandbox**](https://unytics.io/bi-components/guides/model-in-your-app/) | A model, or your users | Your server, through your page, with the viewer's rights | `embedDashboard(element, { html, resolveQuery })` |

For a model: `npx bi-components validate dashboard.html --setup sandbox` checks what it wrote, and [an MCP server in Python](https://unytics.io/bi-components/guides/claude-chatgpt/) shows them in Claude or ChatGPT: frozen figures in the conversation, live dashboards in artifacts ([Conversations and artifacts](https://unytics.io/bi-components/guides/claude-chatgpt/)). See [Generative AI](https://unytics.io/bi-components/guides/generative-ai/).

## Install

``` html
<script src="https://cdn.jsdelivr.net/npm/bi-components@1.14.0/dist/bi-components.js" defer></script>
```

Or `npm install bi-components`, with wrappers for React and Vue (`bi-components/react`, `bi-components/vue`), and `pip install bi-components` for FastAPI and Streamlit. Files, weights and versions: [Install and versions](https://unytics.io/bi-components/guides/install/). Changes: [changelog](https://github.com/unytics/bi-components/blob/main/CHANGELOG.md).

## Links

- [Playground](https://unytics.io/bi-components/examples/playground/): recorded conversations, the dashboards they produce, and a hostile dashboard being stopped
- [Get started](https://unytics.io/bi-components/guides/): who writes the tags, who answers the queries, and an example for each pair
- [Components](https://unytics.io/bi-components/components/): every tag and its attributes, with live examples
- [Examples](https://unytics.io/bi-components/examples/): working pages, by engine and by front
- [Open Data Analytics](https://opendata.unytics.io): a gallery of dashboards on public data, built with BI Components ([source](https://github.com/unytics/open-data-analytics))
- [When to use something else](https://unytics.io/bi-components/compare/): BI tools, data agents, assistants, building it yourself

<br>

## Run it locally

```bash
npm ci && npm run build          # writes dist/: bi-components.js, bi-components-host.js, echarts.js, ssf.js
python3 -m http.server 8000      # then open http://localhost:8000/docs/examples/sales-dashboard/
npm test                         # unit tests
npm run test:e2e                 # browser tests (Playwright; BROWSER=firefox or webkit, ONLY="part of a name")
```

How to run each example: [the examples](https://github.com/unytics/bi-components/tree/main/docs/examples). No framework: standard Web Components in plain ES modules, [Apache ECharts](https://echarts.apache.org/) for the charts and [DuckDB-WASM](https://duckdb.org/docs/api/wasm/overview) to query files in the browser.

<br>

## Contribute

BI Components is open source (MIT License), made by [Unytics](https://unytics.io), and contributions are welcome.

- Add a ⭐ on the [repository](https://github.com/unytics/bi-components) to show your support
- [Raise an issue](https://github.com/unytics/bi-components/issues/new/choose) or open a pull request: see [CONTRIBUTING.md](https://github.com/unytics/bi-components/blob/main/CONTRIBUTING.md)
- Found a way out of the sandbox? See [SECURITY.md](https://github.com/unytics/bi-components/blob/main/SECURITY.md)
- [Join the Slack](https://join.slack.com/t/unytics/shared_invite/zt-1gbv491mu-cs03EJbQ1fsHdQMcFN7E1Q)

Next: evaluations with real models and real questions, and the contract checked on real accounts (dbt Cloud, an MCP Apps client) before 2.0.0.
