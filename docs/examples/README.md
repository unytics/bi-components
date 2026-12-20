# Examples

Working examples, each with its source. Most show the same dashboard on the same data: 3,836 orders of a shop that sells glasses (`data/orders.csv`) and one [file of measures](../guides/measures-and-sql.md#a-file-of-measures) (`data/measures.json`). So a dashboard gives the same figures whatever engine answers it, and from one example to the next only one piece changes: [Assemble yours](assemble.md) shows each piece.

Each card answers the two questions of [Get started](../guides/index.md), who writes the tags and who answers the queries, with a code followed by the guide of each answer.

## Start

<div class="ex-cards" markdown>

--8<-- "docs/examples/_cards/playground.md"

--8<-- "docs/examples/_cards/sales-dashboard.md"

--8<-- "docs/examples/_cards/measures-explorer.md"

--8<-- "docs/examples/_cards/custom-components.md"

--8<-- "docs/examples/_cards/custom-bundle.md"

</div>

## In a conversation

<div class="ex-cards" markdown>

--8<-- "docs/examples/_cards/mcp-app.md"

--8<-- "docs/examples/_cards/claude-artifact.md"

--8<-- "docs/examples/_cards/ai-sdk.md"

--8<-- "docs/examples/_cards/open-webui.md"

--8<-- "docs/examples/_cards/generative-ui.md"

</div>

## One dashboard, every output

The same document gives a dashboard, an email, a Teams card, a Slack message, a Google Chat card, an Excel file and PNG images: [the examples of the outputs](outputs/README.md).

<div class="ex-cards" markdown>

--8<-- "docs/examples/_cards/outputs-complete.md"

--8<-- "docs/examples/_cards/outputs-email.md"

--8<-- "docs/examples/_cards/outputs-teams.md"

--8<-- "docs/examples/_cards/outputs-slack.md"

--8<-- "docs/examples/_cards/outputs-google-chat.md"

--8<-- "docs/examples/_cards/outputs-xlsx.md"

--8<-- "docs/examples/_cards/outputs-png.md"

</div>

## A complete app

<div class="ex-cards" markdown>

--8<-- "docs/examples/_cards/open-data-analytics.md"

</div>

## By engine

<div class="ex-cards" markdown>

--8<-- "docs/examples/_cards/fastapi.md"

--8<-- "docs/examples/_cards/cube.md"

--8<-- "docs/examples/_cards/supabase.md"

--8<-- "docs/examples/_cards/sandbox-semantic-layer.md"

--8<-- "docs/examples/_cards/sandbox-direct-queries.md"

--8<-- "docs/examples/_cards/conference-proposals.md"

</div>

## By front

<div class="ex-cards" markdown>

--8<-- "docs/examples/_cards/react.md"

--8<-- "docs/examples/_cards/vue.md"

--8<-- "docs/examples/_cards/svelte.md"

--8<-- "docs/examples/_cards/docusaurus.md"

--8<-- "docs/examples/_cards/streamlit.md"

</div>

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

Then open <http://localhost:8000/docs/examples/sales-dashboard/>, or any other folder of plain HTML: `sales-dashboard-sandbox`, `sandbox-semantic-layer`, `sandbox-direct-queries`, `cube-sandbox` (on the Cube of the site), `supabase-sandbox` (on the project of its `config.js`). The conversations in A2UI, json-render and Markdoc also need `npm run build:examples`. The pages load ECharts and DuckDB-WASM from jsDelivr; the sandboxed frames load only `dist/bi-components.js`.

The Markdown examples are pages of the site, served by `mkdocs serve`. The FastAPI one needs the example server on another port:

```bash
pip install -r docs/examples/server/requirements.txt
CORS_ORIGINS=http://127.0.0.1:8000 uvicorn server:app --app-dir docs/examples/server --port 8001
```

Then open <http://127.0.0.1:8000/bi-components/examples/fastapi-direct/?api=http://127.0.0.1:8001/api/queries>, or its sandbox source, <http://127.0.0.1:8000/docs/examples/fastapi-sandbox/?api=http://127.0.0.1:8001/api/queries> (with `python3 -m http.server 8000`).

The React, Vue and Svelte apps run with `npm run dev`: see [A React app](code/react-static.md#run-it-locally). The playground, the Streamlit example, the Cube server, the MCP server and the chats are applications: see their pages ([Cube](code/cube.md#run-it-locally), [MCP App](../reference/mcp-server.md#run-it-locally), [AI SDK](code/ai-sdk.md), [Open WebUI](code/open-webui.md)) or their READMEs.
