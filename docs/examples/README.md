# Examples

Working pages, each with its source in the repository. Most use the same data: 3,836 sample orders of a shop that sells glasses in stores and on the web (`data/orders.csv`), and one [file of measures](../guides/measures.md) (`data/measures.json`: `revenue`, `orders`, `avg_order_value`, `web_share`...). So a dashboard gives the same figures in every example, whatever engine answers it.

The examples follow the three [setups](../guides/index.md): who writes the dashboard, and who answers its queries.

## Where to start

| You want to | Open |
|---|---|
| See what generative BI looks like: a chat, the dashboards a model wrote, the rights of the viewer | the [playground](#playground) |
| Put a dashboard in a page you write, on a file | the [sales dashboard](sales-dashboard/index.html) |
| Use the components in a React, Vue or SvelteKit app, and show dashboards written by someone else | the [React app](react-app.md), the [Vue app](vue-app.md) or the [SvelteKit app](svelte-app.md) |
| Show live figures in the pages of a documentation site | [metrics documentation in Docusaurus](docusaurus-site.md) |
| Answer the queries with your own server | the [dashboard on a FastAPI backend](fastapi-direct.md) |
| Show a dashboard a model wrote, in your app | a [Host with a semantic layer](sandbox-semantic-layer/host.html), then the [playground](#playground) |
| Let an agent place charts among the other components of its interface (A2UI, json-render) or in its text (Markdoc) | the [generative UI conversations](generative-ui/README.md) |
| Add dashboards to a Streamlit app | [in a Streamlit app](https://unytics.io/bi-components/examples/streamlit-basic/) |
| Add dashboards to a chat built on the Vercel AI SDK or CopilotKit | the [chat on the AI SDK](ai-sdk.md): [try it online](https://unytics.io/bi-components/examples/ai-sdk/live) with recorded answers, or run it with the key of a model provider. On CopilotKit, the same tool [in ten lines](../guides/generative-ai.md#json-instead-of-html) |
| Show dashboards in Claude or ChatGPT | [an MCP App](mcp-app.md): add `https://unytics.io/bi-components/examples/mcp-app/mcp` to your client, or run the server yourself |
| Answer with dashboards in Open WebUI, the open-source chat interface | [in Open WebUI](open-webui.md) |
| Show each user only their rows, with Supabase and no server | [Supabase from the browser](supabase/index.html): two accounts, row-level security by the JWT |
| Answer the queries with Cube | [Cube](cube.md): from the browser, or through your backend |

## Playground

<div class="grid cards" markdown>

-   <span class="setup__tag setup__tag--accent">3 · Sandbox</span>

    **[Playground](https://unytics.io/bi-components/examples/playground/)**

    What generative BI looks like with BI Components: recorded conversations on the left, the dashboards they produced on the right, with the HTML and the system prompt behind them.

    It is not connected to a model; everything after the model is real: the sandboxed frame, queries answered on the server by a file of measures, by [MetricFlow](../guides/metricflow.md), by the [dbt Semantic Layer](../guides/dbt-semantic-layer.md) or by the measures with views written by the model (*Exploration (views)*), or by [Cube](../guides/cube.md) from the page (a choice of the account menu), row-level security for the viewer, and a hostile dashboard being stopped.

    [Open the playground](https://unytics.io/bi-components/examples/playground/){ .md-button .md-button--primary }

    [Source](https://github.com/unytics/bi-components/tree/main/docs/examples/playground) · [Guide](../guides/generative-ai.md)

</div>

## 1 · Static page

You write the dashboard, the browser answers: `<source-table>` loads a file into DuckDB-WASM, in the page. No backend. [Guide](../guides/static-page.md)

| Example | What it shows | Source |
|---|---|---|
| [Sales dashboard](sales-dashboard/index.html) | The reference page: one HTML file on a CSV file. Score cards, bar, line and pie charts, a table with several measures, period and dimension filters, a light and dark switch, cross-filtering with click and `Ctrl` / `Cmd` + click. The sandbox source shows the same dashboard in a frame, its queries run by DuckDB-WASM in the Host. | [static](https://github.com/unytics/bi-components/tree/main/docs/examples/sales-dashboard) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/sales-dashboard-sandbox) |
| [Metrics explorer](metrics-explorer/index.html) | One `<metrics-explorer>` tag on the same file, with named measures: key figures with their change, a leaderboard per dimension, the table of a dimension, a measure over time. Click to include, Ctrl + click to keep one value, exclude from a pill. The view lives in the address. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/metrics-explorer) |
| [Data from any API](conference-proposals.md) | Two JSON APIs read by the page, no engine: conference proposals, nested JSON made flat by a SQL view and explored in a grid of charts; and GitHub stars, rows fetched by a script then given to a source table. No certified measures and no rights per viewer: for public or demo data. | [GitHub](https://github.com/unytics/bi-components/blob/main/docs/examples/conference-proposals.md) |
| [Metrics documentation in Docusaurus](docusaurus-site.md) ([open it](https://unytics.io/bi-components/examples/docusaurus/)) | A Docusaurus site whose MDX pages say what each metric of the shop means, and show it: score cards, a line chart compared with the year before, breakdowns, a table, filters for each page, and the light and dark mode of the site. `bi-components/react` in the browser only, on DuckDB-WASM and the file of measures, whose definitions the pages print. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/docusaurus) |
| [Cube, from the browser](cube.md#from-the-browser) | Named measures answered by [Cube](../guides/cube.md#from-the-browser), queried by the page itself with `<source-cube>`. Two viewer profiles, each a token: Cube applies its countries. Public tokens, on public sample data. The sandbox source shows the dashboard in a frame, and its Host asks Cube with the token of the viewer. | [static](https://github.com/unytics/bi-components/blob/main/docs/examples/cube.md) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/cube-sandbox) |
| [Supabase from the browser](supabase/index.html) | Two demo accounts, Store North and Store South, and one dashboard answered by a live Supabase project from the browser: switch accounts and the numbers change, because Postgres row-level security reads the store from the JWT. Named measures only (`bi.bi_query`), no server of ours. `sample.sql` starts a project of yours. The sandbox source shows the same dashboard in a frame with no network: its Host signs in, and calls `bi.bi_query` with the JWT of the user. [Guide](../guides/supabase.md) | [static](https://github.com/unytics/bi-components/tree/main/docs/examples/supabase) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/supabase-sandbox) |

## 2 · Your backend

You write the dashboard, your server answers. No frame and no DuckDB-WASM: `<source-api url="...">` sends the queries of the page to one endpoint, one `POST` per render. [Guide](../guides/backend.md)

| Example | What it shows | Source |
|---|---|---|
| [A dashboard on a FastAPI backend](fastapi-direct.md) | A Markdown page of this site. Named measures (no `table` attribute), answered by the FastAPI server of the playground, used as it is. Score cards with a comparison, charts, a table, filters, and three viewer profiles whose row-level security is applied by the server. All the queries of a render travel in one request. The server answers named measures only; an endpoint can also accept SQL expressions and named queries ([guide](../guides/backend.md#3-sql-expressions-and-named-queries)). The sandbox source shows a dashboard in a frame, and its Host sends the queries to the same server. | [static](https://github.com/unytics/bi-components/blob/main/docs/examples/fastapi-direct.md) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/fastapi-sandbox) |
| [Cube, through your backend](cube.md#through-your-backend) | The same dashboard, answered by a self-hosted Cube: the FastAPI server turns each query into a query of Cube's REST API, with the rights of the viewer. An application: run Cube and FastAPI on your machine. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/cube) |

## 3 · Sandbox

Someone else writes the dashboard: a model, another user. It lives in `<iframe sandbox="allow-scripts">` with no network access, and the application around it (the Host) answers its queries. [Guide](../guides/sandbox.md)

| Example | What it shows | Source |
|---|---|---|
| [Playground](https://unytics.io/bi-components/examples/playground/) | The chat product above, served by FastAPI: a static page and two endpoints. The same playground can be served by Streamlit, as one full-page component, on your machine ([`servers/streamlit`](https://github.com/unytics/bi-components/tree/main/docs/examples/playground/servers/streamlit)); an application needs only one of the two servers: see [Python, FastAPI, Streamlit](../guides/python.md). | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/playground/servers/fastapi) |
| [A Host with a semantic layer](sandbox-semantic-layer/host.html) | The smallest Host to read: a static page, no server. Generated dashboards including custom ECharts charts and a hostile page, a light and dark switch without reload, user profiles with row-level security, and a live view of the messages between the frame and the Host. Named measures, answered by a JavaScript simulation of a measures engine (see below). | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/sandbox-semantic-layer) |
| [A Host with direct queries](sandbox-direct-queries/host.html) | SQL expressions from the frame. The Host validates each query (`validateTableSpec`: the columns of `orders` only), compiles it to SQL, runs it in its own DuckDB-WASM and shows the SQL it ran. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/sandbox-direct-queries) |
| [In a Streamlit app](https://unytics.io/bi-components/examples/streamlit-basic/) | A sandboxed dashboard as one element of an ordinary Streamlit page, among native widgets: a select box for the viewer, a toggle for the theme, tabs. Queries are answered in Python by DuckDB, with row-level security. Start here to add dashboards to a Streamlit app. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/streamlit-basic) |
| [An MCP App, in Claude or ChatGPT](mcp-app.md) | An MCP server in Node whose answers are dashboards drawn in the conversation: a tool checks the dashboard the model wrote, another answers its queries with DuckDB and the rights of the user, and the model is told what the viewer selected. Online at `https://unytics.io/bi-components/examples/mcp-app/mcp`, for your client. Not yet checked in a client. [Guide](../guides/mcp-apps.md) | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/mcp-app) |
| [A chat on the Vercel AI SDK](ai-sdk.md) | A Next.js app: the tool `showDashboard` takes the dashboard in its [JSON form](../guides/generative-ai.md#json-instead-of-html), checks it, and the page draws each dashboard the model wrote with `embedDashboard`. Queries go to a route of the app, answered by the file of measures of the examples on DuckDB. [Try it online](https://unytics.io/bi-components/examples/ai-sdk/live) with recorded answers, or run it with the key of a model provider. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/ai-sdk) |
| [In Open WebUI](open-webui.md) | The open-source chat interface, with any model: a tool server checks the dashboard the model wrote with the Python validator and shows it in the conversation; a refused one goes back to the model. Its queries are answered by the file of measures, with the rights of the user. Run locally with Docker; checked in Open WebUI 0.14.0 with a recorded model. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/open-webui) |

Files of the semantic layer example:

- `host.html`, `host.js`: the Host (controls, `embedDashboard`, security rules).
- `presets.js`: the dashboards given to the frame.
- `mock_semantic_backend.js`: a JavaScript simulation of a measures engine on fake data: 50 optical stores over 24 months. It keeps the example a static page. A real engine runs on a server: [MetricFlow](../guides/metricflow.md), the semantic layer of dbt, or a [file of measures](../guides/measures.md), as in the playground.

## React, Vue and Svelte apps

Three frameworks, two apps each, built with Vite: the components in the app, on a static source, and a sandboxed dashboard whose queries a FastAPI server answers with the rights of the viewer. The site runs one of the two: the sandbox in React, the static app in Vue and Svelte. The same dashboard in the three frameworks. [Guide](../guides/frameworks.md)

| Example | What it shows | Source |
|---|---|---|
| [A React app](react-app.md) ([open it](https://unytics.io/bi-components/examples/react-sandbox/)) | React 19 and `bi-components/react`. **Static**: filters, score cards with a comparison, charts and a table on DuckDB-WASM and the file of measures; a measure chosen in the app, the selection read back by the app. **Sandbox**, online: `SandboxedDashboard`, every query sent to the FastAPI server of the playground, and a menu of viewers whose rights the server applies. | [static](https://github.com/unytics/bi-components/tree/main/docs/examples/react-static) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/react-sandbox) |
| [A Vue app](vue-app.md) ([open it](https://unytics.io/bi-components/examples/vue-static/)) | The same in Vue 3, with `<script setup>` and `bi-components/vue`. The static app is online. | [static](https://github.com/unytics/bi-components/tree/main/docs/examples/vue-static) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/vue-sandbox) |
| [A SvelteKit app](svelte-app.md) ([open it](https://unytics.io/bi-components/examples/svelte-static/)) | The same in Svelte 5 and SvelteKit, prerendered with `adapter-static`: the tags written as they are, with no wrapper, the library loaded in `onMount`. The sandbox is `embedDashboard` in an attachment. The static app is online. | [static](https://github.com/unytics/bi-components/tree/main/docs/examples/svelte-static) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/svelte-sandbox) |

## Generative UI: A2UI, json-render and Markdoc

The agent does not write a whole dashboard: it places the components of BI Components next to the other components of its interface, with the [catalogs](../guides/generative-ui-catalogs.md) for A2UI and json-render, or writes them as tags in its text, with the [Markdoc tags](../guides/generative-ui-catalogs.md#markdoc). The agent names measures; the engine of the page answers.

One recorded conversation, written in each format: the same questions, to compare them. No model and no key. Each page shows what the agent sent, a reply refused by the validator and corrected, and a filter that tells the agent what the viewer selected. [What each turn shows, the files, and how to run them](generative-ui/README.md).

| Example | The agent writes | Drawn by |
|---|---|---|
| [A conversation in A2UI](generative-ui/a2ui.html) | A2UI 1.0 messages, the components of BI Components next to `Card`, `Column`, `Row`, `Text` and `Button` of the basic catalog | the Lit renderer of A2UI |
| [A conversation in json-render](generative-ui/json-render.html) | json-render specs, next to components of the application (`Card`, `Stack`, `Text`, `Button`) | the React renderer of json-render |
| [A conversation in Markdoc](generative-ui/markdoc.html) | Sentences, with the tags of BI Components where a figure, a chart, a table or a filter is needed, and figures inside the sentences (`{% inline-value %}`) | Markdoc, to HTML |

## Engines and data, used by the examples

These folders are not pages. The examples above run on them.

| Folder | What it is | Used by |
|---|---|---|
| [`data`](https://github.com/unytics/bi-components/tree/main/docs/examples/data) | The sample orders (`orders.csv`, written by `generate_orders.mjs`) and their file of measures (`measures.json`). | Every example, the tests and the [evaluations](../guides/evals.md) |
| [`metricflow`](https://github.com/unytics/bi-components/tree/main/docs/examples/metricflow) | A dbt project on the orders, with the same measures, for [MetricFlow](../guides/metricflow.md). | The playground, as a second engine |
| [`cube`](https://github.com/unytics/bi-components/tree/main/docs/examples/cube) | A Cube server on the orders, with the same measures, and two pages to run with it: a dashboard answered through FastAPI, and one whose tokens are signed for each viewer by a server. [Guide](../guides/cube.md) | [Cube](cube.md), the playground |

## Run them locally

Build the two files the sandboxed examples load, then serve the repository root with any static server:

```bash
npm ci && npm run build
```

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000/docs/examples/sales-dashboard/> (its sandbox source: <http://localhost:8000/docs/examples/sales-dashboard-sandbox/>), <http://localhost:8000/docs/examples/sandbox-semantic-layer/host.html> or <http://localhost:8000/docs/examples/sandbox-direct-queries/host.html>. The sandbox sources of Cube and Supabase run the same way: <http://localhost:8000/docs/examples/cube-sandbox/> asks the Cube of the site, and <http://localhost:8000/docs/examples/supabase-sandbox/> the project written in its `config.js`.

The conversations in A2UI, json-render and Markdoc are bundled with their packages: run `npm run build:examples` too, then open <http://localhost:8000/docs/examples/generative-ui/a2ui.html>.

The Markdown examples are pages of the documentation site, served by `mkdocs serve` at the root of the repository (port 8000). The FastAPI one also needs the playground's server on another port, allowing that origin:

```bash
npm ci && npm run build && pip install -r docs/examples/playground/servers/fastapi/requirements.txt
```

```bash
CORS_ORIGINS=http://127.0.0.1:8000 uvicorn main:app --app-dir docs/examples/playground/servers/fastapi --port 8001
```

Then open <http://127.0.0.1:8000/bi-components/examples/fastapi-direct/?api=http://127.0.0.1:8001/api/queries>. On unytics.io the page and the server share one address, so neither is needed there. Its sandbox source is plain HTML, served by `python3 -m http.server 8000` at the root of the repository: <http://127.0.0.1:8000/docs/examples/fastapi-sandbox/?api=http://127.0.0.1:8001/api/queries>.

The React, Vue and SvelteKit apps run with `npm run dev` and the FastAPI server of the playground: see [A React app](react-app.md#run-it-locally).

The playground, the Streamlit example, the Cube server, the MCP App and the chat on the AI SDK are applications: see their pages ([Cube](cube.md#run-it), [MCP App](mcp-app.md), [AI SDK](ai-sdk.md)) or their READMEs.

The pages load ECharts and DuckDB-WASM from the jsDelivr CDN, so the browser needs internet access. The sandboxed frames themselves can only download `dist/bi-components.js`, next to the `dist/bi-components-host.js` their Host imports.
