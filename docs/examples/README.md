# Examples

Working pages for each of the three [setups](../guides/index.md). Every example is in the repository: open it, then read its source.

## Start with the playground

<div class="grid cards" markdown>

-   <span class="setup__tag setup__tag--accent">3 · Sandbox</span>

    **[Playground](https://unytics.io/bi-components/examples/playground/)**

    What generative BI looks like with BI Components: recorded conversations on the left, the dashboards they produced on the right, with the HTML and the system prompt behind them.

    It is not connected to a model; everything after the model is real: the sandboxed frame, queries answered on the server by a file of measures or by [MetricFlow](../guides/metricflow.md) (a choice of the account menu), row-level security for the viewer, and a hostile dashboard being stopped.

    [Open the playground](https://unytics.io/bi-components/examples/playground/){ .md-button .md-button--primary }

    [Source](https://github.com/unytics/bi-components/tree/main/docs/examples/playground) · [Guide](../guides/generative-ai.md)

</div>

## 1 · Static page

You write the dashboard, the browser queries a file with DuckDB-WASM. No backend: `<source-table>` loads the data and every component uses `table="..."`. [Guide](../guides/static-page.md)

| Example | What it shows | Source |
|---|---|---|
| [Sales dashboard](sales-dashboard/index.html) | A local CSV file. Score cards, bar, line and pie charts, a table with several measures, period and dimension filters, a light and dark switch, cross-filtering with click and `Ctrl` / `Cmd` + click. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/sales-dashboard) |
| [GitHub stars](github-stars.md) | Data fetched from an API by a script, then pushed into a source table. | [GitHub](https://github.com/unytics/bi-components/blob/main/docs/examples/github-stars.md) |
| [Conference proposals](conference-proposals.md) | A nested JSON answer made flat by a SQL view, and a grid of charts to explore it. | [GitHub](https://github.com/unytics/bi-components/blob/main/docs/examples/conference-proposals.md) |
| [Cube from the browser](cube.md) | Named measures answered by [Cube](../guides/cube.md#from-the-browser), queried by the page itself with `<source-cube>`. Two viewer profiles, each a token: Cube applies its countries. Public tokens, on public sample data. | [GitHub](https://github.com/unytics/bi-components/blob/main/docs/examples/cube.md) |

## 2 · Your backend

You write the dashboard, your server answers. No frame and no DuckDB-WASM: `<source-api url="...">` sends the queries of the page to one endpoint, one `POST` per render. [Guide](../guides/backend.md)

| Example | What it shows | Source |
|---|---|---|
| [A dashboard on a FastAPI backend](fastapi-direct.md) | A Markdown page of this site. Named measures (no `table` attribute), answered by the FastAPI server of the playground, used as it is. Score cards with a comparison, charts, a table, filters, and three viewer profiles whose row-level security is applied by the server. All the queries of a render travel in one request. The server answers named measures only; an endpoint can also accept SQL expressions and named queries ([guide](../guides/backend.md#3-sql-expressions-and-named-queries)). | [GitHub](https://github.com/unytics/bi-components/blob/main/docs/examples/fastapi-direct.md) |

## 3 · Sandbox

Someone else writes the dashboard: a model, another user. It lives in `<iframe sandbox="allow-scripts">` with no network access, and the application around it (the Host) answers its queries. [Guide](../guides/sandbox.md)

| Example | What it shows | Source |
|---|---|---|
| [Playground](https://unytics.io/bi-components/examples/playground/) | The chat product above, served by FastAPI: a static page and two endpoints. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/playground/servers/fastapi) |
| [Playground, on Streamlit](https://unytics.io/bi-components/examples/playground-streamlit/) | The same playground served by Streamlit: the same interface as one full-page component, the same engine and the same answers. For teams already building with Streamlit. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/playground/servers/streamlit) |
| [A Host with a semantic layer](sandbox-semantic-layer/host.html) | A Host in a static page, with named measures. Generated dashboards including custom ECharts charts and a hostile page, a light and dark switch without reload, user profiles with row-level security, and a live view of the messages between the frame and the Host. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/sandbox-semantic-layer) |
| [A Host with direct queries](sandbox-direct-queries/host.html) | SQL expressions from the frame. The Host validates each query (`validateTableSpec`: the columns of `orders` only), compiles it to SQL, runs it in its own DuckDB-WASM and shows the SQL it ran. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/sandbox-direct-queries) |
| [In a Streamlit app](https://unytics.io/bi-components/examples/streamlit-basic/) | A sandboxed dashboard as one element of an ordinary Streamlit page, among native widgets: a select box for the viewer, a toggle for the theme, tabs. Queries are answered in Python by DuckDB, with row-level security. Start here to add dashboards to a Streamlit app. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/streamlit-basic) |
| An MCP App, in Claude or ChatGPT | An MCP server in Node whose answers are dashboards drawn in the conversation: a tool checks the dashboard the model wrote, another answers its queries with DuckDB and the rights of the user, and the model is told what the viewer selected. Not yet checked in a client. [Guide](../guides/mcp-apps.md) | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/mcp-app) |
| A chat on the Vercel AI SDK | A Next.js app: the tool `showDashboard` takes the dashboard in its [JSON form](../guides/generative-ai.md#json-instead-of-html), checks it, and the page draws each dashboard the model wrote with `embedDashboard`. Queries go to a route of the app, answered by the file of measures of the examples on DuckDB. Needs a key of a model provider. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/ai-sdk) |
| A chat on CopilotKit | The same with CopilotKit: `show_dashboard` is a frontend tool whose handler checks the HTML the model wrote and whose render draws it. Needs a key of a model provider. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/copilotkit) |
| An A2UI surface | A recorded message of an agent with the [A2UI catalog](../guides/generative-ui-catalogs.md) of BI Components, drawn by the Lit renderer of A2UI next to a `Text` of the basic catalog, answered by DuckDB-WASM. A filter sends an A2UI action to the agent; a second message, with an unknown measure, is refused by the validator. No key. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/a2ui) |
| A json-render spec | The same with the [json-render catalog](../guides/generative-ui-catalogs.md): a recorded spec, the React registry, an action of the catalog that tells the agent what the viewer selected. No key. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/json-render) |
| A Markdoc page | A page written in [Markdoc](../guides/generative-ui-catalogs.md#markdoc) with the tags of BI Components, checked with `validateMarkdoc` and rendered by Markdoc to the elements of the library, answered by DuckDB-WASM. A second page is refused, each problem with its line. No key. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/markdoc) |

The two playgrounds are interchangeable servers for one interface: an application needs only one. See [Python, FastAPI, Streamlit](../guides/python.md).

Files of the semantic layer example:

- `host.html`, `host.js`: the Host (controls, `embedDashboard`, security rules).
- `presets.js`: the dashboards given to the frame.
- `mock_semantic_backend.js`: a JavaScript simulation of a measures engine on fake data: 50 optical stores over 24 months. It keeps the example a static page. A real engine runs on a server: [MetricFlow](../guides/metricflow.md), the semantic layer of dbt, or a [file of measures](../guides/measures.md); the playground runs on both.

## Generative UI: A2UI, json-render and Markdoc

An agent places the components of BI Components next to the other components of its interface, with the [catalogs](../guides/generative-ui-catalogs.md) for A2UI and json-render, or writes them as tags in a text, with the [Markdoc tags](../guides/generative-ui-catalogs.md#markdoc). The agent names measures; the engine of the page answers. No model and no key: the conversations are recorded. The three pages have the same questions, to compare them.

| Example | What it shows | Source |
|---|---|---|
| [A conversation in A2UI](generative-ui/a2ui.html) | Five turns drawn by the Lit renderer of A2UI, the components of BI Components next to `Card`, `Column`, `Row`, `Text` and `Button` of the basic catalog: key figures with a comparison, bar, line, area, doughnut, scatter, histogram, a table, a period filter and a value filter. Under each answer, the A2UI messages the agent sent. A reply with an unknown measure is refused by the validator, and the problem goes back to the agent with the id of its component. A filter sends an A2UI action to the agent, shown in the transcript, then its recorded answer is drawn. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/generative-ui) |
| [A conversation in json-render](generative-ui/json-render.html) | The same conversation as json-render specs, drawn by its React renderer, next to components of the application (`Card`, `Stack`, `Text`, `Button`). The filter sends an action of the catalog. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/generative-ui) |
| [A conversation in Markdoc](generative-ui/markdoc.html) | The same questions, answered in Markdoc: sentences, with the tags of BI Components where a figure, a chart, a table or a filter is needed, and figures inside the sentences (`{% inline-value %}`). Each answer is checked with `validateMarkdoc` and rendered to HTML by Markdoc. Under each answer, the Markdoc text the agent sent. The refused reply comes back to the agent with its line in the text. A button is a tag of the application (`{% ask-agent %}`), next to the tags of BI Components. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/generative-ui) |

## Run them locally

Build the two files the sandboxed examples load, then serve the repository root with any static server:

```bash
npm ci && npm run build
```

```bash
python3 -m http.server 8000
```

The conversations in A2UI, json-render and Markdoc are bundled with their packages: run `npm run build:examples` too.

Then open <http://localhost:8000/docs/examples/sales-dashboard/>, <http://localhost:8000/docs/examples/sandbox-semantic-layer/host.html> or <http://localhost:8000/docs/examples/sandbox-direct-queries/host.html>.

The Markdown examples are pages of the documentation site, served by `mkdocs serve` at the root of the repository (port 8000). The FastAPI one also needs the playground's server on another port, allowing that origin:

```bash
npm ci && npm run build && pip install -r docs/examples/playground/servers/fastapi/requirements.txt
```

```bash
CORS_ORIGINS=http://127.0.0.1:8000 uvicorn main:app --app-dir docs/examples/playground/servers/fastapi --port 8001
```

Then open <http://127.0.0.1:8000/bi-components/examples/fastapi-direct/?api=http://127.0.0.1:8001/api/queries>. On unytics.io the page and the server share one address, so neither is needed there.

The playground and the Streamlit example are Python applications: see their READMEs.

`data/orders.csv` is generated by `node docs/examples/data/generate_orders.mjs`. The pages load ECharts and DuckDB-WASM from the jsDelivr CDN, so the browser needs internet access. The sandboxed frames themselves can only download `dist/bi-components.js`, next to the `dist/bi-components-host.js` their Host imports.
