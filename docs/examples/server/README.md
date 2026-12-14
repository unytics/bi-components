# Playground · 2 · B: the example server

One FastAPI app, one container, one Cloud Run service. It serves the **playground**, a conversation as in Claude whose model calls the tools of an MCP server, and that **MCP server** itself (`https://unytics.io/bi-components/examples/mcp-app/mcp`, streamable HTTP, read-only, no authentication), whose answers are dashboards drawn in the conversation by the clients of MCP Apps.

[Open the playground](https://unytics.io/bi-components/examples/playground/). [Source](https://github.com/unytics/bi-components/tree/main/docs/examples/server) · [All examples](https://unytics.io/bi-components/examples/)

## What it is for

A model that answers with figures and dashboards, with every query checked by your server and the rights of whoever looks. How to connect Claude or ChatGPT: [Claude and ChatGPT](https://unytics.io/bi-components/guides/claude-chatgpt/). How the MCP App works and its security model: [MCP server](https://unytics.io/bi-components/reference/mcp-server/). The live dashboards Claude writes: [Claude artifacts](https://unytics.io/bi-components/reference/claude-artifacts/).

## How it works

![The playground: a model calls the tools of an MCP server; frozen figures in the thread, live dashboards in a panel, every query answered by the server with the rights of the viewer](https://unytics.io/bi-components/assets/diagrams/playground.svg)

1. The model of the playground calls the **same tools as a model in Claude**: `bi_components_reference`, `query_data`, `show_dashboard`, `save_artifact`. `agent.py` calls the MCP server of `tools.py` through the in-memory client of FastMCP. No model runs online: the server reads recorded conversations.
2. A **visual** of the thread holds frozen figures (`table="q_..."`), in a sandboxed frame that asks nothing. A **live dashboard** is an artifact, opened in the panel: `embedDashboard` checks each query and sends it alone to `POST api/queries`, with the profile and the engine.
3. The MCP tools and the API are two doors to one function, `answer_queries` of the package: the same caps (2,000 rows and 256 KB per answer, 100 queries per batch), the same errors. Every query is rebuilt from known names and read with the rights of the viewer; an empty list of allowed values means "access denied".

## Run it locally

From the root of the repository:

```bash
npm ci && npm run build
pip install -r docs/examples/server/requirements.txt
uvicorn server:app --app-dir docs/examples/server --port 8080
```

The playground is at <http://localhost:8080/>, the MCP endpoint at `http://localhost:8080/mcp` (try it with `npx @modelcontextprotocol/inspector`). Every page loads the library from this server: the copy the Python package carries, at its version (`static_dir()`). The server also answers the sandbox apps of React, Vue and Svelte, and the FastAPI example, at `api/queries` (`CORS_ORIGINS` for another origin).

<details><summary>Environment variables</summary>

| Variable | |
|---|---|
| `PUBLIC_URL` | The public address of the MCP endpoint, `http://localhost:8080/mcp` by default. The endpoint is served at its path; the interface loads `PUBLIC_URL/static/bi-components-host.js`, and the policy of the resource allows that origin only. |
| `PLAYGROUND_PATH` | The path of the playground page, empty (the root) by default; `bi-components/examples/playground` online. |
| `BIC_MODEL` | The model of the playground, as `module:function`. None by default: the reply box says that no model is connected. |
| `CONTACT_URL`, `CONTACT_LABEL` | The contact button of that dialog (the issues of the repository by default). |
| `DBT_SL_TOKEN`, `DBT_SL_ENVIRONMENT_ID`, `DBT_SL_HOST` | The dbt Semantic Layer of the playground (`DBT_SL_HOST` outside the US); shown disabled without them. |
| `CUBE_URL` | Another Cube for the playground page, e.g. `http://localhost:4000/cubejs-api/v1`. |
| `CORS_ORIGINS` | Pages of other origins allowed to call the API, e.g. `http://localhost:8000`. None by default. |
| `DATA_DIR` | Where the example data is: `docs/examples/data` by default. |
| `STORE_DIR` | The folder of the stores (temporary), where the recordings are copied at start. |
| `BIC_DESTINATIONS` | Where **Send…** and the schedules may send, by name: `{"sales": {"kind": "slack", "url": "https://hooks.slack.com/services/…"}}`. The page gets the names only. None by default. |
| `SCHEDULE_TOKEN` | The shared token of `POST api/run-schedules` (header `X-Schedule-Token`), for a scheduler such as Cloud Scheduler. Unset: the route refuses. |

</details>

## Key files

| File | Role |
|---|---|
| `server.py` | The wiring: the block "Configuration", one line per part; `create_app()`; the routes |
| `tools.py` | The MCP server: `create_mcp_server` of `bi_components.mcp`, wired |
| `engines/` | One file per engine: DuckDB on `measures.yaml`, MetricFlow, the dbt Semantic Layer, Cube |
| `stores.py` | Dashboards, conversations |
| `identity.py` | The viewer profiles, the rights of an MCP session |
| `agent.py`, `system_prompt.md` | The model and its prompt; the loop is `run_turn` of `bi_components.agent` |
| `record.py`, `data/` | The recordings, and the files it writes |
| `playground.py`, `static/playground_ui.*` | The page of the playground: the chat kit, with its sidebar and menu |
| `artifact_page.py`, `static/artifact.js` | The page of a dashboard saved by `save_artifact` |
| `sending.py` | **Send…** and **Schedule** of the playground: the library renders, this server sends (`api/send`, `api/run-schedules`) |
| `demo_data.py` | The sample orders, generated from 2025-01-01 to yesterday |
| `tests/` | `pytest docs/examples/server`: no browser, no network |
| `Dockerfile` | The online server, deployed by `deploy-example-apps.yml` |

To keep only the MCP server, drop `playground.py`, `agent.py`, `record.py`, `data/`, `system_prompt.md`, `static/playground_ui.*` and their lines in `server.py`.

## Send and schedule

BI Components renders and never sends: the page passes `send` to `embedDashboard`. **Send…** in a tab of the outputs gives the page the card as rendered; its dialog picks a destination of the server (`BIC_DESTINATIONS`) or takes a webhook address (the public demo), and `POST api/send` posts it (`sending.py`: `hooks.slack.com`, `*.logic.azure.com`, `chat.googleapis.com` only, a timeout of 10 s, the address never logged nor stored). Emails and files would need an email destination: none here.

**Schedule**, in the header of the panel, keeps `{frequency, destination, profile, engine}` in the metadata of the artifact (`update_metadata`). A scheduler calls the server:

```bash
curl -X POST -H "X-Schedule-Token: $SCHEDULE_TOKEN" https://<server>/api/run-schedules
```

It renders each artifact that is due with `render_with_engine` (with the rights of the viewer who scheduled it; the renderer needs Node.js or a platform wheel of the package), posts its card to the destination, and writes `last_run` and `last_status` back. This example creates no scheduler.

## The data and the recordings

`demo_data.py` generates the orders up to yesterday; past days never change. `record.py` writes the recordings (`data/`) with the real tools, each frozen figure on a closed period, checked by `tests/test_recorded.py` on today's data. Cube keeps `orders.csv`.

## Swap a piece

Write a class with the same methods, instantiate it in the block "Configuration" of `server.py`, and run the tests: `tests/test_components.py` plugs its own three into `create_app`.

| Piece | File | Methods to write |
|---|---|---|
| Engine | `engines/` | `query(spec, rights) -> {"rows", "meta"}` (a `ValueError` refuses), `capabilities`; `select(sql, rights)` to take SQL too |
| Stores | `stores.py` | subclasses of `ResultStore` (`save`, `get`, `spec`), `ArtifactStore`, `ConversationStore` |
| Identity | `identity.py` | `rights(profile)`, `session_rights()`, `author()`, from your session or token |
| Model | `BIC_MODEL=module:function` | `ask(*, system, messages, tools) -> {"text", "tool_calls"}` |

The stores are in the instance, so the online service runs **one instance at most**. With stores that last (object storage, a database), it can run as many as you like.
