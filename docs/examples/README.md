# Examples

Working pages, each with its source in the repository. Most show the same dashboard on the same data: 3,836 sample orders of a shop that sells glasses in stores and on the web (`data/orders.csv`), and one [file of measures](../guides/measures-and-sql.md#a-file-of-measures) (`data/measures.json`: `revenue`, `orders`, `avg_order_value`...). So a dashboard gives the same figures whatever engine answers it.

Each example answers three questions: where the dashboard renders, who writes it (you: static; a model: sandbox), and who answers its queries. Changing one answer changes one piece of code: [Assemble yours](assemble.md) shows each piece.

## Where to start

| You want to | Open |
|---|---|
| See a chat whose answers are dashboards, with the rights of the viewer | the [playground](https://unytics.io/bi-components/examples/playground/) |
| Put a dashboard in a page you write, on a file | the [sales dashboard](sales-dashboard/index.html) |
| Show a dashboard a model wrote, in your app | [a model-written dashboard, on named measures](sandbox-semantic-layer/index.html) or [with direct SQL](sandbox-direct-queries/index.html) |
| Answer the queries with your own server | [FastAPI, your backend](fastapi-direct.md) |
| Answer with Cube, or with Supabase and no server | [Cube](cube.md), [Supabase from the browser](supabase/index.html) |
| Use the components in a React, Vue or Svelte app | [a React app](react-app.md), [a Vue app](vue-app.md), [a Svelte app](svelte-app.md) |
| Show dashboards in a chat | [the AI SDK](ai-sdk.md), [Open WebUI](open-webui.md), [Claude or ChatGPT](../guides/mcp-apps.md#run-the-example), [a Claude artifact](claude-artifact.md) |

## Start

| Example | What it shows | Source |
|---|---|---|
| [Playground](https://unytics.io/bi-components/examples/playground/) | Recorded conversations on the left, the dashboards they produced on the right, with their HTML and the system prompt. No model; everything after it is real: the sandboxed frame, queries answered on the server by a file of measures, [MetricFlow](../guides/semantic-layers.md#metricflow), the [dbt Semantic Layer](../guides/semantic-layers.md#dbt-semantic-layer), views written by the model, or [Cube](../guides/semantic-layers.md#cube), row-level security for the viewer, and a hostile dashboard being stopped. Served by FastAPI; the same playground runs on Streamlit on your machine ([`servers/streamlit`](https://github.com/unytics/bi-components/tree/main/docs/examples/playground/servers/streamlit)). | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/playground) |
| [Sales dashboard](sales-dashboard/index.html) | The reference page: one HTML file on a CSV file, in DuckDB-WASM. Score cards, bar, line and pie charts, a table, period and dimension filters, a light and dark switch, cross-filtering. The sandbox source shows the same `dashboard.html` in a frame. | [static](https://github.com/unytics/bi-components/tree/main/docs/examples/sales-dashboard) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/sales-dashboard-sandbox) |
| [Metrics explorer](metrics-explorer/index.html) | One `<metrics-explorer>` tag on the same file, with named measures: key figures, a leaderboard per dimension, a measure over time. The view lives in the address. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/metrics-explorer) |

## By engine

| Example | Engine | What it shows | Source |
|---|---|---|---|
| [Data from any API](conference-proposals.md) | DuckDB-WASM | Two JSON APIs read by the page: nested JSON made flat by a SQL view, and rows fetched by a script. No certified measures and no rights per viewer: for public or demo data. | [GitHub](https://github.com/unytics/bi-components/blob/main/docs/examples/conference-proposals.md) |
| [A model-written dashboard, on named measures](sandbox-semantic-layer/index.html) | A measures engine, simulated in the page | The smallest Host to read: a static page, no server. Generated dashboards, custom ECharts charts and a hostile page, user profiles with row-level security, and a live view of the messages between the frame and the Host. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/sandbox-semantic-layer) |
| [A model-written dashboard, with direct SQL](sandbox-direct-queries/index.html) | DuckDB-WASM, in the Host | No measure defined beforehand: SQL expressions on the columns of the table. The Host checks each query (`validateTableSpec`), compiles it, runs it and shows the SQL it ran. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/sandbox-direct-queries) |
| [FastAPI, your backend](fastapi-direct.md) | The FastAPI server of the playground | Named measures, all the queries of a render in one request, three viewer profiles whose rights the server applies. | [static](https://github.com/unytics/bi-components/blob/main/docs/examples/fastapi-direct.md) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/fastapi-sandbox) |
| [Cube](cube.md) | Cube | Queried by the page with `<source-cube>`, two viewers, each a token. The page also describes Cube through your backend, to run on your machine. | [static](https://github.com/unytics/bi-components/blob/main/docs/examples/cube.md) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/cube-sandbox) |
| [Supabase from the browser](supabase/index.html) | Supabase | Two demo accounts on a live project: switch accounts and the numbers change, because row-level security reads the store from the JWT. Named measures only (`bi.bi_query`), no server of ours. [Guide](../guides/supabase.md) | [static](https://github.com/unytics/bi-components/tree/main/docs/examples/supabase) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/supabase-sandbox) |

## By front

| Example | What it shows | Source |
|---|---|---|
| [A React app](react-app.md) ([open it](https://unytics.io/bi-components/examples/react-sandbox/)) | React 19 and `bi-components/react`. Static: the components on DuckDB-WASM. Sandbox, online: `SandboxedDashboard`, every query sent to the FastAPI server, a menu of viewers. | [static](https://github.com/unytics/bi-components/tree/main/docs/examples/react-static) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/react-sandbox) |
| [A Vue app](vue-app.md) ([open it](https://unytics.io/bi-components/examples/vue-static/)) | The same in Vue 3 and `bi-components/vue`. The static app is online. | [static](https://github.com/unytics/bi-components/tree/main/docs/examples/vue-static) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/vue-sandbox) |
| [A Svelte app](svelte-app.md) ([open it](https://unytics.io/bi-components/examples/svelte-static/)) | The same in Svelte 5 and SvelteKit: the tags as they are, with no wrapper. The static app is online. | [static](https://github.com/unytics/bi-components/tree/main/docs/examples/svelte-static) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/svelte-sandbox) |
| [Metrics documentation in Docusaurus](docusaurus-site.md) ([open it](https://unytics.io/bi-components/examples/docusaurus/)) | MDX pages that say what each metric means, and show it, in the light and dark mode of the site. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/docusaurus) |
| [In a Streamlit app](https://unytics.io/bi-components/examples/streamlit-basic/) | A sandboxed dashboard among native widgets, its queries answered in Python by DuckDB, with row-level security. Start here for Streamlit. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/streamlit-basic) |

## In a chat

| Example | What it shows | Source |
|---|---|---|
| [A chat on the Vercel AI SDK](ai-sdk.md) | A Next.js app: the tool `showDashboard` checks the dashboard in its [JSON form](../guides/generative-ai.md#json-instead-of-html), the page draws it with `embedDashboard`. [Try it online](https://unytics.io/bi-components/examples/ai-sdk/live) with recorded answers, or run it with the key of a model provider. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/ai-sdk) |
| [A dashboard in Open WebUI](open-webui.md) | The open-source chat, with any model: a tool server checks the dashboard with the Python validator and shows it; a refused one goes back to the model. Run with Docker; checked in Open WebUI 0.14.0 with a recorded model. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/open-webui) |
| [An MCP App](../guides/mcp-apps.md#run-the-example) | An MCP server in Python (FastMCP) whose answers are dashboards in the conversation of Claude or ChatGPT. Online at `https://unytics.io/bi-components/examples/mcp-app/mcp`. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/mcp-app) |
| [A live dashboard in a Claude artifact](claude-artifact.md) | The page Claude writes when asked for a dashboard to explore: the tags of named measures and one script line. Its components call `run_queries` of the MCP server above, with the rights of whoever opens it; `save_artifact` keeps it as a page of the server. [Guide](../guides/conversations-and-artifacts.md) | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/mcp-app) |
| [Conversations in A2UI, json-render, Markdoc](generative-ui/README.md) | One recorded conversation in three formats: the agent places components next to the others of its interface, or writes them in its text. A reply refused by the validator and corrected, a filter sent back to the agent. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/generative-ui) |
| [A conversation that keeps its figures, and artifacts that replay](conversation-artifacts/index.html) (prototype) | A static page, the server simulated in it. One sandboxed frame for the whole thread, whose charts read the results kept in the document, with no query; one frame for the artifact panel, which replays its queries (the SQL of a view checked again by the server at each run), shows the time of its figures and refreshes them. A button plays a conversation step by step: answers with text, charts and tables in the thread, and a dashboard only when the person asks for one, written by the agent with the named measures of the engine and a period filter (no date in its SQL), then a second version with one `<source-view>` the server checks when it is saved and again at each run. Save and reopen the conversation: the same figures, no query. A Code view in each frame, in the look of the playground. A live view of the messages between the two frames and the Host. | [GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/conversation-artifacts) |

## Engines and data, used by the examples

| Folder | What it is | Used by |
|---|---|---|
| [`data`](https://github.com/unytics/bi-components/tree/main/docs/examples/data) | The sample orders (`orders.csv`, written by `generate_orders.mjs`) and their file of measures. | Every example, the tests and the [evaluations](../guides/evals.md) |
| [`metricflow`](https://github.com/unytics/bi-components/tree/main/docs/examples/metricflow) | A dbt project on the orders, with the same measures. | The playground |
| [`cube`](https://github.com/unytics/bi-components/tree/main/docs/examples/cube) | A Cube server on the orders, with the same measures. | [Cube](cube.md), the playground |

## Run them locally

The pages of plain HTML need the build of the library, then any static server at the root of the repository:

```bash
npm ci && npm run build
python3 -m http.server 8000
```

Then open <http://localhost:8000/docs/examples/sales-dashboard/>, or any other folder of plain HTML: `sales-dashboard-sandbox`, `sandbox-semantic-layer`, `sandbox-direct-queries`, `conversation-artifacts`, `cube-sandbox` (on the Cube of the site), `supabase-sandbox` (on the project of its `config.js`). The conversations in A2UI, json-render and Markdoc also need `npm run build:examples`. The pages load ECharts and DuckDB-WASM from jsDelivr; the sandboxed frames load only `dist/bi-components.js`.

The Markdown examples are pages of the site, served by `mkdocs serve`. The FastAPI one needs the playground's server on another port:

```bash
pip install -r docs/examples/playground/servers/fastapi/requirements.txt
CORS_ORIGINS=http://127.0.0.1:8000 uvicorn main:app --app-dir docs/examples/playground/servers/fastapi --port 8001
```

Then open <http://127.0.0.1:8000/bi-components/examples/fastapi-direct/?api=http://127.0.0.1:8001/api/queries>, or its sandbox source, <http://127.0.0.1:8000/docs/examples/fastapi-sandbox/?api=http://127.0.0.1:8001/api/queries> (with `python3 -m http.server 8000`).

The React, Vue and Svelte apps run with `npm run dev`: see [A React app](react-app.md#run-it-locally). The playground, the Streamlit example, the Cube server, the MCP server and the chats are applications: see their pages ([Cube](cube.md#run-it), [MCP App](../guides/mcp-apps.md#run-it-locally), [AI SDK](ai-sdk.md), [Open WebUI](open-webui.md)) or their READMEs.
