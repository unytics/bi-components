# Playground · 2 · B: the example server

One FastAPI app, one container, one Cloud Run service. It serves the **playground**, a conversation as in Claude whose model calls the tools of an MCP server, and that **MCP server** itself (`https://unytics.io/bi-components/examples/mcp-app/mcp`, streamable HTTP, read-only, no authentication), whose answers are dashboards drawn in the conversation by the clients of MCP Apps.

[Open the playground](https://unytics.io/bi-components/examples/playground/). [Source](https://github.com/unytics/bi-components/tree/main/docs/examples/server) · [All examples](https://unytics.io/bi-components/examples/)

## What it is for

A model that answers with figures and dashboards, with every query checked by your server and the rights of whoever looks. How to connect Claude or ChatGPT: [Claude and ChatGPT](https://unytics.io/bi-components/guides/claude-chatgpt/). How the MCP App works and its security model: [MCP server](https://unytics.io/bi-components/reference/mcp-server/). The live dashboards Claude writes: [Claude artifacts](https://unytics.io/bi-components/reference/claude-artifacts/).

## How it works

![The playground: a model calls the tools of an MCP server; frozen figures in the thread, live dashboards in a panel, every query answered by the server with the rights of the viewer](https://unytics.io/bi-components/assets/diagrams/playground.svg)

1. The model of the playground calls the **same tools as a model in Claude**: `bi_components_reference`, `query_data`, `show_dashboard`, `save_artifact`. `agent.py` calls the MCP server of `tools.py` through the in-memory client of FastMCP. No model runs online: the conversations are recorded (`conversations.py`) and replayed through the same tools when the server starts.
2. A **visual** of the thread holds frozen figures (`table="q_..."`), in a sandboxed frame that asks nothing. A **live dashboard** is an artifact, opened in the panel: `embedDashboard` checks each query, gathers them for 10 ms, and sends them to `POST api/queries` with the profile and the engine.
3. The MCP tools and the API are two doors to one function, `answer_queries` in `tools.py`: the same caps (2,000 rows and 256 KB per answer, 100 queries per batch), the same errors. Every query is rebuilt from known names and read with the rights of the viewer; an empty list of allowed values means "access denied".

## Run it locally

From the root of the repository:

```bash
npm ci && npm run build
pip install -r docs/examples/server/requirements.txt
uvicorn server:app --app-dir docs/examples/server --port 8080
```

The playground is at <http://localhost:8080/>, the MCP endpoint at `http://localhost:8080/mcp` (try it with `npx @modelcontextprotocol/inspector`). The page imports the published build of the library. The server also answers the sandbox apps of React, Vue and Svelte, and the FastAPI example, at `api/queries` (`CORS_ORIGINS` for another origin).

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
| `ORIGIN_AUTH` | A secret that only the proxy in front of the server knows and sends in the header `X-Origin-Auth`: every other request is refused (403), `/health` excepted (`origin_auth.py`). None by default: nothing is checked. On unytics.io, the Cloudflare Worker sends it, so that the address of Cloud Run serves nothing. |
| `STATIC_DIR` | Where `dist/` is: that of the repository by default. |
| `DATA_DIR` | Where the example data is: `docs/examples/data` by default. |
| `DEMO_TODAY` | Today, `YYYY-MM-DD`, for the tests: the orders end the day before (`2026-12-01` leaves the dates of the file). The date of the server by default. |

</details>

## Key files

| File | Role |
|---|---|
| `server.py` | The wiring: the block "Configuration", one line per part; `create_app()`; the routes |
| `tools.py` | The MCP server: five tools, the `ui://` resource, `answer_queries()` |
| `engines/` | One file per engine: DuckDB on `measures.yaml`, MetricFlow, the dbt Semantic Layer, Cube |
| `stores.py` | The results of `query_data` and the saved dashboards, in memory |
| `identity.py` | The viewer profiles, the rights of an MCP session |
| `agent.py`, `system_prompt.md`, `conversations.py` | The loop of the model (at most 12 calls per question), its prompt, the recordings |
| `playground.py`, `static/playground_ui.*` | The page of the playground and its interface |
| `artifact_page.py`, `static/artifact.js` | The page of a dashboard saved by `save_artifact` |
| `demo_data.py` | The sample orders, their dates moved so that the last one is yesterday |
| `origin_auth.py` | Optional: answer only the proxy in front of the server (`ORIGIN_AUTH`) |
| `tests/` | `pytest docs/examples/server`: no browser, no network, a fake model |
| `Dockerfile` | The online server, deployed by `deploy-example-apps.yml` |

To keep only the MCP server, drop `playground.py`, `agent.py`, `conversations.py`, `system_prompt.md`, `static/playground_ui.*` and their lines in `server.py`.

## Swap a piece

Write a class with the same methods, instantiate it in the block "Configuration" of `server.py`, and run the tests: `tests/test_components.py` plugs its own three into `create_app`.

| Piece | File | Methods to write |
|---|---|---|
| Engine | `engines/` | `query(spec, rights) -> {"rows", "meta"}` (a `ValueError` refuses), `capabilities`; `select(sql, rights)` to take SQL too |
| Stores | `stores.py` | `save`, `get`, `spec`, `forget` (results); `save`, `get`, `versions` (dashboards) |
| Identity | `identity.py` | `rights(profile)`, `session_rights()`, `author()`, from your session or token |
| Model | `BIC_MODEL=module:function` | `ask(*, system, messages, tools) -> {"text", "tool_calls"}` |

The stores are in memory, so the online service runs **one instance at most**. With stores that last (object storage, a database), it can run as many as you like: nothing else keeps state between two requests.
