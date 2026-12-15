# Playground · 2 · B: the example server

One FastAPI app, one container, one Cloud Run service. It serves the **playground**, a conversation as in Claude whose model calls the tools of an MCP server, and that **MCP server** itself (`https://unytics.io/bi-components/examples/mcp-app/mcp`, streamable HTTP, read-only, no authentication), whose answers are dashboards drawn in the conversation by the clients of MCP Apps.

[Open the playground](https://unytics.io/bi-components/examples/playground/). [Source](https://github.com/unytics/bi-components/tree/main/docs/examples/server) · [All examples](https://unytics.io/bi-components/examples/)

## What it is for

A model that answers with figures and dashboards, every query checked by your server with the rights of whoever looks. See [Claude and ChatGPT](https://unytics.io/bi-components/guides/claude-chatgpt/), [MCP server](https://unytics.io/bi-components/reference/mcp-server/) and [Claude artifacts](https://unytics.io/bi-components/reference/claude-artifacts/).

## How it works

![The playground: a model calls the tools of an MCP server; frozen figures in the thread, live dashboards in a panel, every query answered by the server with the rights of the viewer](https://unytics.io/bi-components/assets/diagrams/playground.svg)

1. The model of the playground calls the **same tools as a model in Claude**: `bi_components_reference`, `query_data`, `show_dashboard`, `save_artifact`. `agent.py` calls the MCP server of `tools.py` through the in-memory client of FastMCP. No model runs online: the server reads recorded conversations.
2. A **visual** of the thread holds frozen figures (`table="q_..."`), in a sandboxed frame that asks nothing. A **live dashboard** is an artifact, opened in the panel: `embedDashboard` checks each query and sends it alone to `POST api/queries`, with the profile and the engine.
3. The MCP tools and the API are two doors to one function, `answer_queries` of the package: the same caps, the same errors. Every query is rebuilt from known names and read with the rights of the viewer.
4. The demo is open. Asking the model, **Send now** and **Schedule** need an account (Firebase Auth: an email link, Google, Microsoft): the server checks the ID token, and a user sends only to themselves, their address or their own webhooks, within the quotas of `settings.yaml`.

## Run it locally

From the root of the repository:

```bash
npm ci && npm run build
pip install -r docs/examples/server/requirements.txt
uvicorn server:app --app-dir docs/examples/server --port 8080
```

The playground is at <http://localhost:8080/>, the MCP endpoint at `http://localhost:8080/mcp` (try it with `npx @modelcontextprotocol/inspector`). Every page loads the library from this server: the copy the Python package carries (`static_dir()`). The sandbox apps call its `api/queries`.

<details><summary>Environment variables</summary>

| Variable | |
|---|---|
| `PUBLIC_URL` | The public address of the MCP endpoint, `http://localhost:8080/mcp` by default; the policy of the resource allows its origin only. |
| `PLAYGROUND_PATH` | The path of the playground page, empty (the root) by default; `bi-components/examples/playground` online. |
| `BIC_MODEL` | The model of the playground, as `module:function`. None by default: the reply box says that no model is connected. |
| `CONTACT_URL`, `CONTACT_LABEL` | The contact button of that dialog. |
| `DBT_SL_TOKEN`, `DBT_SL_ENVIRONMENT_ID`, `DBT_SL_HOST` | The dbt Semantic Layer of the playground (`DBT_SL_HOST` outside the US); shown disabled without them. |
| `CUBE_URL` | Another Cube for the playground page, e.g. `http://localhost:4000/cubejs-api/v1`. |
| `CORS_ORIGINS` | Other origins allowed to call the API, e.g. `http://localhost:8000`. |
| `DATA_DIR` | The example data. |
| `STORE_DIR` | The folder of the stores, where the recordings are copied at start. |
| `DATASTORE_PROJECT`, `DATASTORE_DATABASE` | What the signed-in users keep, and the quotas and logs, in that database of Firestore in Datastore mode (`cloud_store.py`; `(default)` when the database is unset) instead of `STORE_DIR`: it outlives the instance. |
| `BIC_ADMINS` | The addresses that see the Admin view, comma-separated, over `admins` of `settings.yaml`. |
| `BIC_QUESTIONS_PER_DAY`, `BIC_SENDS_PER_DAY`, `BIC_DAILY_SPEND_USD` | The quotas, over those of `settings.yaml`. |
| `FIREBASE_PROVIDERS` | The ways to sign in the page offers: `email,google,microsoft` by default. |
| `FIREBASE_PROJECT_ID`, `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN` | Sign-in (`auth.py`); off when unset. The auth domain is the host of the page, its `/__/auth/` proxied to Firebase. |
| `SENDGRID_API_KEY`, `SENDGRID_FROM` | The email of « My email ». |
| `BIC_DESTINATIONS_KEY` | The Fernet key of the users' webhooks. |
| `SCHEDULE_TOKEN` | The token of `api/run-schedules`. |

</details>

## Key files

| File | Role |
|---|---|
| `server.py` | The wiring: the block "Configuration", one line per part; `create_app()`; the routes |
| `tools.py` | The MCP server: `create_mcp_server` of `bi_components.mcp`, wired |
| `engines/` | One file per engine: DuckDB on `measures.yaml`, MetricFlow, the dbt Semantic Layer, Cube |
| `stores.py` | Dashboards, conversations |
| `cloud_store.py` | The users' data, quotas and logs in Firestore in Datastore mode, when `DATASTORE_PROJECT` is set |
| `identity.py`, `settings.yaml` | The viewer profiles, the admins, the quotas |
| `auth.py`, `accounts.py`, `account_api.py`, `usage.py` | Sign-in, each user's folder, `api/me`, the quotas and logs |
| `agent.py`, `system_prompt.md` | The model and its prompt; the loop is `run_turn` of `bi_components.agent` |
| `record.py`, `data/` | The recordings, and the files it writes |
| `playground.py`, `static/playground_ui.*` | The page of the playground: the chat kit, with its sidebar and menu |
| `artifact_page.py`, `static/artifact.js` | The page of a dashboard saved by `save_artifact` |
| `sending.py` | **Schedule** and **Send now**, with `bi_components.channels` |
| `demo_data.py` | The sample orders, generated from 2025-01-01 to yesterday |
| `tests/` | `pytest docs/examples/server`: no browser, no network |
| `Dockerfile` | The online server, deployed by `deploy-example-apps.yml` |

To keep only the MCP server, drop `playground.py`, `agent.py`, `record.py`, `data/`, `system_prompt.md`, `static/playground_ui.*` and their lines in `server.py`.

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

The stores are in the instance, so the online service runs **one instance at most**. With lasting stores (object storage, a database), it can run more.
