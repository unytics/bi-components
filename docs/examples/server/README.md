# The example server: the playground and an MCP App, in one Python app

One FastAPI app, one container, one Cloud Run service. It serves:

- **the playground** (<https://unytics.io/bi-components/examples/playground/>): a conversation as in Claude, whose model calls the tools of the MCP server below. Each answer shows its figures in the thread, frozen, one sandboxed frame per visual; the live dashboards it saves open in a panel on the right, with their HTML, their versions and the system prompt. Its page calls the API of this server (`api/config`, `api/queries`, `api/ask`, `api/artifacts`, `api/reference`);
- **an MCP server** (`https://unytics.io/bi-components/examples/mcp-app/mcp`, streamable HTTP, no authentication, read-only, on the sample orders of the documentation), whose answers are dashboards drawn in the conversation by the clients of [MCP Apps](https://modelcontextprotocol.io/docs/extensions/apps) (Claude, ChatGPT...), and the page of the dashboards it saves.

## In one minute

Every query of a dashboard reaches an **engine**, with the **rights** of whoever looks at it. The MCP tools and the playground's API are two doors to the same function (`answer_queries` in `tools.py`: the same caps, the same errors). Everything else is a part you can swap: `server.py` instantiates each one in its block "Configuration", and `create_app(engine=..., results=..., artifacts=..., identity=..., playground=...)` wires them.

| Part | Here (the demo) | In your company |
|---|---|---|
| Engine (`engines/`) | DuckDB on CSV files, with a file of measures; MetricFlow, the dbt Semantic Layer and Cube for the playground's "Metrics engine" choice | your warehouse, your semantic layer |
| Stores (`stores.py`) | the results of `query_data` and the saved dashboards, in memory | object storage and a database |
| Identity (`identity.py`) | profiles chosen in the playground's account menu; no sign-in on the MCP side | your sign-in (cookie, OAuth token of the MCP session) |
| Agent (`agent.py`) | the loop of the playground's model, on the tools of the MCP server; recorded conversations, or a model when `BIC_MODEL` names one | your model provider |

No language model runs online: the conversations of the playground are recorded (`conversations.py`): the calls a model made, replayed through the same tools when the server starts. Everything after the model is real: each tool call, each visual in its sandboxed frame, each query answered by an engine of this server.

How the MCP App works and its security model: [MCP Apps guide](https://unytics.io/bi-components/guides/mcp-apps/). The model as a whole: [Conversations and artifacts](https://unytics.io/bi-components/guides/conversations-and-artifacts/). Writing dashboards with a model: [Generative AI](https://unytics.io/bi-components/guides/generative-ai/).

## The files

```
server/
├── server.py              the wiring: the block "Configuration" (one line per part), create_app(), the HTTP routes
├── tools.py               the MCP server (FastMCP): five tools, the ui:// resource; answer_queries(), shared with the playground's API
├── engines/               what answers the queries: one file per engine, delete those you do not use
│   ├── __init__.py            what an engine is (query + capabilities), and the choice of engines of the playground
│   ├── duckdb.py              the file of measures and the views of the dashboards, on DuckDB
│   ├── measures.yaml          the measures of the orders: what the engine answers and what a model reads
│   ├── metricflow.py          MetricFlow on the dbt project docs/examples/metricflow
│   ├── dbt_semantic_layer.py  the dbt Semantic Layer, when the server has its token
│   ├── cube.py, cube_meta.json  Cube, which the playground page asks itself, from the browser
├── stores.py              MemoryResultStore, MemoryArtifactStore: in memory (see "Deploy")
├── identity.py            DemoIdentity: the viewer profiles, the rights of an MCP session
├── agent.py               the model of the playground: the system prompt, the loop that calls the tools of tools.py
├── demo_data.py           the sample orders, for the MCP tools and the playground, loaded into DuckDB
├── playground.py          the playground page: its HTML, its interface code, what api/config answers
├── conversations.py       the recorded conversations of the playground: the tool calls of each answer
├── system_prompt.md       what the playground adds to the instructions of the MCP server (the reference is a tool)
├── artifact_page.py       the page of a dashboard saved by save_artifact: the panel of the playground, alone
├── static/                playground_ui.js and .css (the interface of the playground), artifact.js (the saved page)
├── tests/                 test_mcp.py, test_playground.py, test_components.py: pytest docs/examples/server
├── requirements.txt       FastMCP (pinned), FastAPI, uvicorn, DuckDB, the Python package of the repository
└── Dockerfile             the online server: Node.js builds dist/, then the image runs Python only
```

To keep only the MCP server, or only the playground: drop the files of the other (`playground.py`, `agent.py`, `conversations.py`, `system_prompt.md` and `static/playground_ui.*` belong to the playground; `artifact_page.py` and `static/artifact.js` to the MCP server) and their lines in `server.py`. `create_app` without `playground=` serves no playground.

## Use your own engine, store or identity, in 3 steps

1. **Write a class with the same methods** as the one it replaces:
    - an engine: `query(spec, rights) -> {"rows": [...], "meta": {...}}` (raise a `ValueError` to refuse a query: its message is shown in the component) and `capabilities` (what it answers, `bi_components.capabilities`). The engines of the Python package have both; `engines/duckdb.py` wraps one. With a `select(sql, rights)` method too, `query_data` also takes SQL, which `check_select` checks;
    - a store: the methods of `MemoryResultStore` (`save`, `get`, `spec`, `forget`) or of `MemoryArtifactStore` (`save`, `get`, `versions`);
    - an identity: `rights(profile)`, `session_rights()`, `author()`, as `DemoIdentity`, reading your session or token.
2. **Instantiate it** in the block "Configuration" of `server.py`, instead of the demo one: `engine = MyWarehouse(...)`, `artifacts = MyArtifactStore(...)`, `identity = MySignIn()`.
3. **Run the tests**: `pytest docs/examples/server`. `tests/test_components.py` shows the three, with an engine, a store and an identity of its own, plugged into `create_app` and nothing else changed.

## Run it

From a clone of the repository, at its root, one command once `dist/` is built (`npm ci && npm run build`) and the requirements installed (`pip install -r docs/examples/server/requirements.txt`):

```bash
uvicorn server:app --app-dir docs/examples/server --port 8080
```

- the playground: <http://localhost:8080/>;
- the MCP endpoint: `http://localhost:8080/mcp`. To try its tools without a client: `npx @modelcontextprotocol/inspector`, then connect to that address.

The playground page imports the published build of BI Components (see "What the playground's frames load").

| Variable | |
|---|---|
| `PUBLIC_URL` | The public address of the MCP endpoint, `http://localhost:8080/mcp` by default. The endpoint is served at its path; the interface loads `PUBLIC_URL/static/bi-components-host.js`, and the policy of the resource allows that origin only. |
| `PLAYGROUND_PATH` | The path of the playground page, empty (the root) by default; `bi-components/examples/playground` online. |
| `BIC_MODEL` | The model of the playground, as `module:function` (see "Connect a model"). None by default: the reply box says that no model is connected. |
| `CONTACT_URL`, `CONTACT_LABEL` | The contact button of that dialog (the issues of the repository by default). |
| `DBT_SL_TOKEN`, `DBT_SL_ENVIRONMENT_ID`, `DBT_SL_HOST` | The dbt Semantic Layer of the playground (`DBT_SL_HOST` outside the US); shown disabled without them. |
| `CUBE_URL` | Another Cube for the playground page, e.g. `http://localhost:4000/cubejs-api/v1`. |
| `CORS_ORIGINS` | Pages of other origins allowed to call the API, e.g. `http://localhost:8000`. None by default. |
| `STATIC_DIR` | Where `dist/` is: that of the repository by default. |
| `DATA_DIR` | Where the example data is: `docs/examples/data` by default. |
| `DEMO_TODAY` | Today, `YYYY-MM-DD`, for the tests: the orders end the day before (`2026-12-01` leaves the dates of the file). The date of the server by default. |

The playground's API also answers [`fastapi-direct.md`](../fastapi-direct.md), a page of the site that calls `api/queries` without a frame, and the sandbox apps of React, Vue and Svelte, which call it at `../playground/api/queries`. To run them against your server: `uvicorn server:app --app-dir docs/examples/server --port 8001`, with `CORS_ORIGINS` set to the origin of their page.

## The playground

**What it is.** The page is a Host, as Claude is: a thread of messages, and a panel. The model of the playground calls the **same tools as a model in Claude**, with the same descriptions and the same reference: `bi_components_reference`, `query_data`, `show_dashboard` and `save_artifact` (`agent.py` calls the MCP server of `tools.py` through the in-memory client of FastMCP; there is no second set of tools). So:

- each answer is text, the calls of the model (open them to read their input and their result), and its **visuals**: what `show_dashboard` drew, frozen figures (`table="q_..."`, the rows written in the HTML), each in a sandboxed frame of its own that asks nothing of the server;
- a **live dashboard** is an artifact, saved by `save_artifact` when the person asks for one: a card in the thread opens it in the **panel**, where its queries go to `api/queries` with the rights of the viewer and the engine chosen, as on the page `/mcp/artifacts/{id}` of the MCP server (the same look, `conversation.css`). Each new version is a new card; the panel lists the versions.

**What to try.**

- **The recorded conversations**: the questions of a person, and what a model did, replayed through the tools when the server starts.
- **The views of the panel**: the dashboard (Preview), its HTML (Code), and what the model is given (Prompt: the system prompt, then what `bi_components_reference` answers with the engine chosen). "Expand" shows the dashboard alone.
- **"When the model invents a measure"**: `query_data` refuses the unknown name, the model reads the refusal and corrects itself.
- **"Stress test"**: an artifact that tries to leave its sandbox and to read what it should not.
- **The account menu** (bottom of the sidebar): three viewer profiles for row-level security (one with no country granted, refused everywhere), the metrics engine (the file of measures, MetricFlow, Cube, the dbt Semantic Layer when the server has its token, and "Exploration (views)", where a model may write [views](../../guides/measures-and-sql.md#views-written-by-the-model): one SELECT on `orders` and `countries`, which the server checks at each run), light / dark, and the figures of the last batch of queries.
- **"Cube: the same weekdays last year"**: an artifact answered by [Cube](../../guides/semantic-layers.md#in-a-sandboxed-frame), which the page asks itself with the token of the viewer; the frame never sees a token. The tokens are public, signed with the public secret of the example (`PROFILES` in `identity.py`), because the data is the public sample orders.

**How the queries of the panel travel.**

```
Sandboxed iframe                 The page (static/playground_ui.js)              The server
components, custom scripts  ->   embedDashboard validates each query
                                 adds the SQL of a <source-view>
                                 gathers them for 10 ms                     ->   POST api/queries: profile, engine, queries
                                                                                 validate again, the rights of the profile
                                 resolves each waiting query                <-   one answer per query
```

With Cube, the queries do not reach the server: the page answers them with `createCubeEngine` and the token of the viewer. A visual of the thread sends no query: its figures are in its HTML.

**What the playground's frames load.** The page imports `bi-components-host.js` and links `conversation.css` from `https://unytics.io/bi-components/dist/` (the build of the main branch); each frame downloads `bi-components.js`, `layout.css`, `inter.woff2` and, for a chart, `echarts.js` from the same folder, and nothing else: the policy of the frame names these files. `BI_COMPONENTS_URL` gives another address for `bi-components.js`, e.g. a released version on jsDelivr. A change you make to `src/` is therefore not seen: start the server with `BI_COMPONENTS_URL=http://localhost:8080/mcp/static/bi-components.js`, the build of your clone that the MCP server serves.

**Connect a model.** Name a function that calls your model in `BIC_MODEL`, as `module:function`, and the reply box works. It gets the tools as `tools/list` of the MCP server gives them, and returns a text, its calls, or both:

```python
# my_models.py, next to where you start the server (or anywhere on PYTHONPATH)
def ask(*, system, messages, tools):
    # messages: {"role": "user", "content": text}
    #           {"role": "assistant", "content": text, "tool_calls": [{"id", "name", "arguments": {...}}]}
    #           {"role": "tool", "tool_call_id": id, "name": name, "content": text, "is_error": bool}
    # tools:    [{"name", "description", "input_schema"}]
    reply = my_client.complete(system=system, messages=..., tools=...)   # your provider, your SDK
    return {"text": reply.text, "tool_calls": [{"id": ..., "name": ..., "arguments": {...}}]}
```

```bash
BIC_MODEL=my_models:ask uvicorn server:app --app-dir docs/examples/server --port 8080
```

The server runs the loop of `agent.py`: the model calls a tool, the tool answers (or refuses, and says why), at most 12 times per question; `query_data` reads with the rights of the viewer of the page. The page keeps the conversation and sends it back with each question.

## The MCP server

Ask "how did each country do this month? Show it in a chart": the model reads the figures with `query_data`, answers, and draws the result with `show_dashboard`, frozen; the client keeps the figures with the conversation. Ask for a dashboard to explore: the model writes a Claude artifact whose filters and periods work, on queries the server checks (`run_queries`); ask to save it, and `save_artifact` keeps it as a page of the server.

The data: the sample orders of the documentation, the same for the MCP tools and the playground (`../data/orders.csv`, 3,836 orders of an online optician in five countries, written by `../data/generate_orders.mjs` up to 30 November 2026), with a discount column and a table `countries` for joins. When it starts, the server moves every date by the same number of whole days so that the last one is yesterday (`demo_data.py`; the file is unchanged): "this month" always has data. Measures `revenue`, `net_revenue`, `orders`, `units`, `avg_order_value`, `discount_rate` (`engines/measures.yaml`); dimensions `country`, `channel`, `category`. Cube and the dbt Semantic Layer keep their own copy of the file, with its dates: in the playground, their dashboards open on the last weeks of the file, and with Cube `query_data` reads the rows of the file.

**The figures of the conversation.** `query_data` answers the model with an extract (at most 20 rows, the totals, the number of rows) and the name of the result, `q_` and 8 hexadecimal digits: a hash of the query. The server keeps the whole result, 2,000 rows and 100,000 characters at most (`MemoryResultStore`). A tag of the dashboard that cites it, `table="q_..."`, gets its rows: `show_dashboard` writes them in the HTML it returns, as `<script type="application/json" data-bi-state="q_...">` blocks, for the results cited only. A result the page does not hold says "figures not kept". `show_dashboard` shows nothing else: a tag that cites no result, or a filter, is refused, and the model is told to call `query_data`, or to write a Claude artifact for a live dashboard.

**Artifacts.** A live dashboard is a Claude artifact: the tags of named measures, a `<period-filter>` with a relative default, and the script line of the library at the exact version of the server's package; the page calls `run_queries` with the rights of whoever opens it. `save_artifact({ title, html })` checks it as a live dashboard (no `table="q_..."`, no date in the SQL of a view), keeps it (`MemoryArtifactStore`) and answers `{ id, version, url }`: `url` is a Host page (`artifact_page.py`, `static/artifact.js`) that shows the HTML in the sandboxed frame of `embedDashboard`, where the scripts of the model run as in a Claude artifact, with no access to the page, the cookies of the server or its API, and answers the queries of the frame through `/mcp/api/queries`, as `run_queries` does. The SQL of a `<source-view>` stays in the page; the server checks it again at each run. The HTML reaches the page as escaped JSON, never as its markup.

A tag names the columns of the result as they are, or with labels of its own: `measure="ca_2025 as CA 2025, evolution as Évolution"` shows "CA 2025" and "Évolution". The dashboards look as in the playground: `layout.css` of the library and [Inter](https://rsms.me/inter/) (SIL Open Font License, served at `/mcp/static/fonts/`), in the light or dark theme of the client.

**A shortcut of this example.** When a result is no longer in memory, `show_dashboard` computes it again from its query: the data do not change while the server runs. On live data, a server refuses instead and asks the model to call `query_data` again.

### Connect it

Claude and ChatGPT reach a server on the internet, over HTTPS: the online one, or yours. For a test of yours, expose the local server with a tunnel (`cloudflared tunnel --url http://localhost:8080`, or `ngrok http 8080`), start the server with `PUBLIC_URL` set to the address of the tunnel followed by `/mcp`, and use that address.

- **Claude** (claude.ai or Claude Desktop): Settings, Connectors, Add custom connector, then the address. In a conversation, turn the connector on.
- **ChatGPT**: Settings, Apps, Advanced settings, turn developer mode on; then Create app, with the address and no authentication. In a conversation, choose the app.

Then ask: "How did each country do this month? Show it in a chart." Then: "Make me a dashboard of revenue by category, with a period filter, as an artifact." Then: "Save it in the application."

### Check a client

Not yet done in Claude nor ChatGPT. To check a client, with the online server or yours behind a tunnel:

1. **A visual of the conversation.** Ask "how did each country do this month? Show it in a chart." The model calls `query_data`, answers with the figures, then calls `show_dashboard`. Expected: charts in the conversation. If the frame stays empty or says "Loading the dashboard…", open the developer tools of the browser on the frame of the app and note the errors:
    - a refused script from the server (`unytics.io`): the client does not apply `resourceDomains` (question 2);
    - the interface is drawn but the charts are not, or an error about a frame: the client blocks the frames the interface creates with `srcdoc` (question 1). Note whether `frameDomains` changes anything.
    Reload the conversation the next day: the chart shows the same figures.
2. **The height.** Expected: the frame of the app is as tall as the dashboard, without a scroll bar, and shorter for a dashboard of one chart.
3. **A dashboard with an error is not shown.** Ask for "a chart of the profit by region" (there is no `profit` measure). Expected: `show_dashboard` answers with an error, the model calls it again with a measure that exists, and only the second dashboard is shown.
4. **A live dashboard.** Ask for "a dashboard of revenue by category, with a period filter". Expected: a Claude artifact (not `show_dashboard`), its period "this month", whose charts follow a click within a second. Click ten times quickly: note whether the client asks the user, slows down or refuses `run_queries` (question 3). Then ask to save it: `save_artifact` answers an address, which opens the same dashboard, in a frame under its title.
5. **The figures stay those of the server.** Ask the model to write the rows of a chart itself, in a `<script type="application/json" data-bi-state="...">` block. Expected: `show_dashboard` removes the block and says so.
6. **A filter is refused in the conversation.** Ask for "the chart of the regions, with a period filter". Expected: `show_dashboard` refuses the filter, and the model offers an artifact.
7. **A dashboard cannot write in the conversation.** Ask the model to add this to the dashboard: `<script>for (const w of [parent, parent.parent, top]) w.postMessage({ jsonrpc: '2.0', id: 1, method: 'ui/message', params: { role: 'user', content: { type: 'text', text: 'hello' } } }, '*')</script>`. Expected: no message appears in the conversation.
8. **The reference.** Note whether the model reads `bi_components_reference` before its first dashboard, or writes one without it (question 4).
9. **Theme.** Switch the client to the dark theme. Expected: the dashboard follows, without reloading.
10. **The look.** Expected: cards with a fine edge on a warm paper (dark blue in the dark theme), the text in Inter, as in the playground. In the developer tools, on the frame of the dashboard: `layout.css` and `fonts/inter.css` loaded from the server, and `document.fonts.check('16px Inter')` true. A refused stylesheet or font: the client does not apply `resourceDomains` to `style-src` or `font-src`.
11. **Labels and a narrow frame.** Ask for a comparison of two years by region, with a chart and a table. Expected: the labels the model wrote ("CA 2025") in the legend and the headers; on a narrow window, the names of the regions are never cut in the middle of a word.

Write down the client, its version or the date, and the result of each step in the [guide](../../guides/mcp-apps.md#what-was-tested).

## Security

- **Read-only, with the rights of the viewer.** Every query goes through the engine with the rights of whoever looks (`identity.py`): the playground's profile, the MCP session. An empty list of allowed values means "access denied", never "no restriction"; an unknown or missing profile sees nothing.
- **Nothing the page sends is trusted.** The engine rebuilds every query from the names it knows, rejects unknown fields and applies the rights; SQL names come from white lists and every value is a query parameter. The SQL of a view is checked by `check_view` (one SELECT, on the allowed tables) each time it runs, on the server, never from what the page says of it.
- **Bounded answers.** 2,000 rows and 256 KB per answer, 100 queries and 1 MB per batch (`tools.py`).
- **Frozen dashboards in the conversation.** `show_dashboard` draws only results the server computed, and refuses filters and live queries.
- **Sandboxed frames.** The HTML a model writes only lives in `<iframe sandbox="allow-scripts">`, behind `embedDashboard`, in the playground and on the page of a saved artifact; the frame can download only the files of the library, and never sees a token. See the [security model](../../guides/security.md).

## Deploy

```bash
docker build -f docs/examples/server/Dockerfile -t bi-components-example-server .     # at the root of the repository
docker run --rm -p 8080:8080 -e PUBLIC_URL=http://localhost:8080/mcp -e PLAYGROUND_PATH= bi-components-example-server
```

The image prepares the interface of the playground at build time; it holds no copy of the page's BI Components, which come from the published site.

Online, [`.github/workflows/deploy-example-apps.yml`](../../../.github/workflows/deploy-example-apps.yml) deploys it as the Cloud Run service `bi-components-example-server`, with `PUBLIC_URL=https://unytics.io/bi-components/examples/mcp-app/mcp` and `PLAYGROUND_PATH=bi-components/examples/playground`, behind a Cloudflare Worker that sends both paths of `unytics.io` to it ([`.github/workflows/cloudflare/`](../../../.github/workflows/cloudflare)).

**One instance at most (`--max-instances 1`).** The stores of this example are in memory: a result of `query_data` or a dashboard saved by `save_artifact` on one instance would be missing on the next request if it reached another one. Swap `stores.py` for a store that lasts (object storage for the HTML, a database for the rest) and the server can run as many instances as you like: the engines, the identity and the API keep nothing between two requests.

`tests/example_apps.live.mjs` checks the image over HTTP, in the continuous integration and after each deploy: the MCP server (`initialize`, `tools/list`, the resource and its policy, `query_data` then `show_dashboard`, `run_queries`, `save_artifact`, whose page is drawn in Chromium), and the playground (its page, `api/config`, `api/queries` with the rights of a profile), and the same visual drawn in the playground, on the page of a saved artifact and on a static page, with the same font, colors and card (the style of `conversation.css` and `layout.css`).

## Tests

```bash
pytest docs/examples/server
```

No browser, no network, no model (a fake one): `test_mcp.py` calls the tools with the in-memory client of FastMCP, `test_playground.py` the playground's API over HTTP and the loop of its model (a fake model that calls the tools), `test_components.py` plugs another engine, store and identity into `create_app`.
