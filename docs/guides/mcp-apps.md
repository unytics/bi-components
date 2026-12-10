# MCP Apps: a dashboard in the conversation

Give an assistant one MCP server, and "how did the stores do in November?" is answered with figures the model read, and a chart of those figures in the conversation. Ask for a dashboard to explore, and you get one that filters and compares, on data the server checked for this user.

This works with clients of [MCP Apps](https://modelcontextprotocol.io/docs/extensions/apps), an extension of the Model Context Protocol: Claude, ChatGPT, VS Code GitHub Copilot, Goose and others. It is the [sandbox setup](sandbox.md), with the client as the page. The server is written in Python with [FastMCP](https://gofastmcp.com), on the modules of the [Python package](python.md); the browser keeps the JavaScript of the library (`showMcpDashboard`, `embedDashboard`).

## How it works

The server has four tools and one resource:

| | For | Does |
|---|---|---|
| `bi_components_reference()` | the model | Returns the [components reference](generative-ai.md#the-system-prompt) for the engine, the measures and dimensions, the tables a query may read, and the rules of the tools. |
| `query_data({ measures, by, time, period, filters, sort, limit } or { sql })` | the model | Runs a query of named measures, or one `SELECT` checked by `check_view` (`bi_components.views`). The model reads an extract: the columns, at most 20 rows, the totals, the number of rows, and the name of the result, `q_` and 8 hexadecimal digits (a hash of the query). The whole result stays on the server: 2,000 rows and 256 KB at most. |
| `show_dashboard({ html, title })` | the model | Checks the HTML with `validate_dashboard`. With errors, it answers `isError: true` and the errors as text, so the model writes again; nothing is shown. Otherwise it writes one entry of state per result the dashboard cites (`table="q_..."`) and answers a short summary for the model, and the HTML in `structuredContent`, for the interface only. |
| `run_queries({ queries })` | the dashboards, not the model (`visibility: ["model", "app"]`, read-only) | Answers the queries of a live dashboard: each checked (`validate_spec`, `check_view` for a view), then answered by the engine (`answer_batch`), with `meta.computed_at`, in `structuredContent: {answers}`, and a short text. 2,000 rows and 256 KB per answer, 1 MB per call. Visible to the model so that a [Claude artifact](#a-dashboard-in-a-claude-artifact) can call it; its description tells the model to call `query_data` instead. |
| `ui://bi-components/dashboard.html` | the client | The interface: a small page that loads `bi-components-host.js` from the server itself and calls `showMcpDashboard`. Its policy (`_meta.ui.csp.resourceDomains`, which the specification applies to scripts, stylesheets, images and fonts) names the origin of the server. |

### Two kinds of dashboards

**A visual of the conversation**: the model calls `query_data`, writes its answer from the extract, then draws the result with tags that cite it, `table="q_..."`, `by` and `measure` naming its columns. `show_dashboard` writes the rows of each result cited in the HTML it returns, and of those only:

```html
<bar-chart table="q_9250f54d" by="region" measure="revenue"></bar-chart>
<script type="application/json" data-bi-state="q_9250f54d">{"columns": [...], "rows": [...], "meta": {"computed_at": "..."}}</script>
```

A tag whose `table` names an entry of state in the page reads it (`src/state_results.js`): the rows are already aggregated, never aggregated again, and no query leaves. The client keeps the result of the tool with the conversation: reopened, the visual shows the same figures, the ones the model read. A tag that cites a result the page does not hold says "figures not kept"; it never asks the engine instead. Only the server writes these entries: one written by the model is removed.

These figures are frozen: nothing in them is clickable. A click on a bar, a legend or a row filters nothing and highlights nothing, and the filters of the page do not change them (hover and tooltips stay). `validate_dashboard` refuses a `<period-filter>`, `<value-filter>` or `<option-filter>` in a dashboard whose every component cites a result (`frozen-filter`); next to a live component, the filters are allowed and serve that one only. To filter and explore, make a live dashboard or an artifact.

**A live dashboard**, when the person asks for one: named measures and dimensions, without `table`. It has no state: its interface asks `run_queries`, and filters, periods and comparisons work. A `<source-view>` is allowed for what the measures cannot say; `embedDashboard` keeps it from the frame, and the interface sends its SQL with each query, which the server checks again at each run.

### The interface

`show_dashboard` names the resource in `_meta.ui.resourceUri`. When the model calls it, the client shows the resource in a sandboxed frame and sends it the result. Then:

```text
client (Claude, ChatGPT...)
 └─ interface: showMcpDashboard        speaks MCP Apps to the client: ui/initialize, tools/call run_queries,
     │                                  size-changed, update-model-context
     └─ frame of embedDashboard         sandbox="allow-scripts", no network
         └─ the dashboard               speaks to the interface only: QUERY_REQ, FILTER_SET, SIZE
```

- The interface shows `structuredContent.html` of the result, which the server checked. It never shows the arguments of the call (`ui/notifications/tool-input`), which the server did not check.
- The queries of one render leave in one call of `run_queries` (10 ms, 100 queries at most), and each gets its own answer or error. A visual of the conversation sends none.
- The frame takes the height of the dashboard, at most 5,000 px or the `maxHeight` of the client, and the interface tells the client its height.
- The theme and the language of the client (`hostContext.theme`, `locale`) are given to the dashboard, and a change of theme follows without a reload. Its colours and font (`styles.variables`) too, unless the server keeps the look of the library (`hostStyles: false`, as the example does: the dashboards look as in the playground, `layout.css` and Inter, light or dark).
- A tag that cites a result names its columns as they are, or with a label of its own: `measure="ca_2025 as CA 2025, evolution as Évolution"` reads the columns `ca_2025` and `evolution` and shows "CA 2025" and "Évolution"; `format` and `sort-by` name the label or the column. `by` names every text or date column of the result (`by="region, month"` for a result by region and month).
- One second after the viewer changes the selection, the interface tells the model what is on screen with `ui/update-model-context`: the filters and the period, then the first ten rows of each answer, 4,000 characters at most ([`describeView`](api.md#describeviewstate-answers-options)).

## Run the example

[`docs/examples/mcp-app/`](https://github.com/unytics/bi-components/tree/main/docs/examples/mcp-app) is the server: one file, `server.py`, with FastMCP, FastAPI and DuckDB, on fake sales that never change: twelve stores in four regions, one row per store and per day, from September to December 2025 and from September 2026 to 9 December 2026 (November 2026: 1,690,700 € and 24,940 tickets). Three named measures: `revenue`, `tickets`, `basket`. No key is needed to run it.

**Try it online.** The server runs at this address, over streamable HTTP, read-only, with no authentication:

```
https://unytics.io/bi-components/examples/mcp-app/mcp
```

Add it in Claude or ChatGPT as a custom connector ([Connect it](#connect-it)), or open it with `npx @modelcontextprotocol/inspector`. It is [not yet checked in a client](#what-was-tested).

One ASGI app serves the MCP endpoint and, under it, the files of the library the interface loads (`/mcp/static/bi-components-host.js`, and the `bi-components.js`, `layout.css` and `echarts.js` its frames load) and the font of the dashboards (`/mcp/static/fonts/inter.css` and the file of [Inter](https://rsms.me/inter/), under the SIL Open Font License, from the npm package `@fontsource-variable/inter`), with `Access-Control-Allow-Origin: *`, which a module imported from the frame of a client needs, and a font too:

``` python
mcp_app = mcp.http_app(path=MCP_PATH, stateless_http=True, json_response=True)
app = FastAPI(lifespan=mcp_app.lifespan)
app.mount(f"{MCP_PATH}/static", StaticFiles(directory=STATIC), name="static")
app.mount("/", mcp_app)
```

The parts that come from the package: `bi_components.mcp_app` (the page of the interface, its origins, the reference), `bi_components.state` (the entries of state), `validate_dashboard`, `validate_spec`, `check_view`, `answer_batch` and the engine of a [file of measures](measures-and-sql.md#a-file-of-measures) on DuckDB.

??? example "`server.py`: the MCP server"

    ```python title="server.py"
    --8<-- "docs/examples/mcp-app/server.py"
    ```

### Run it locally

From a clone of the repository, at its root:

```bash
npm ci && npm run build                               # dist/: the package carries it, the server serves it
pip install -r docs/examples/mcp-app/requirements.txt
uvicorn server:app --app-dir docs/examples/mcp-app --port 8080     # http://localhost:8080/mcp
pytest docs/examples/mcp-app                          # the tests of the server, with the client of FastMCP
```

| Variable | |
|---|---|
| `PUBLIC_URL` | The public address of the MCP endpoint, `http://localhost:8080/mcp` by default. The endpoint is served at its path, and the interface loads `PUBLIC_URL/static/bi-components-host.js`: the client lets it load from that origin only. Behind a tunnel, give the address of the tunnel. |
| `STATIC_DIR`, `DATA_DIR` | Where `dist/` and `sales.csv` are: those of the repository by default. |

### The online server

`Dockerfile`, built from the root of the repository, is the online server: Node.js builds `dist/`, then the image runs Python only. Cloud Run runs it (`.github/workflows/deploy-example-apps.yml`) with `PUBLIC_URL=https://unytics.io/bi-components/examples/mcp-app/mcp`, behind unytics.io, and one instance at most: the results of `query_data` are kept in memory.

```bash
docker build -f docs/examples/mcp-app/Dockerfile -t bi-components-mcp-app .
docker run --rm -p 8080:8080 -e PUBLIC_URL=http://localhost:8080/mcp bi-components-mcp-app
```

**A shortcut of the example.** The name of a result is the hash of its query, and the server keeps the query next to the result. When a result is no longer in memory (a restart, another instance), `show_dashboard` computes it again from its query: the data of the example never changes, so the figures are those the model read. On live data, a server refuses instead ("call query_data again"), or keeps the results in a shared store.

### Connect it

Claude and ChatGPT reach a server on the internet, over HTTPS: the online one, `https://unytics.io/bi-components/examples/mcp-app/mcp`, or yours. For a test of yours, expose the local server with a tunnel (`cloudflared tunnel --url http://localhost:8080`, or `ngrok http 8080`), start it with `PUBLIC_URL` set to the address of the tunnel followed by `/mcp`, and use that address.

- **Claude** (claude.ai or Claude Desktop): Settings, Connectors, Add custom connector, then the address. In a conversation, turn the connector on.
- **ChatGPT**: Settings, Apps, Advanced settings, turn developer mode on; then Create app, with the address and no authentication. In a conversation, choose the app.

Then ask: "How did each region do in November 2026? Show it in a chart." Then: "Make me a dashboard of revenue by store, with a period filter."

The [README of the example](https://github.com/unytics/bi-components/tree/main/docs/examples/mcp-app#check-a-client) lists the steps to check a client.

## A dashboard in a Claude artifact

A Claude artifact (a page of claude.ai) can call the MCP connectors of the person who looks at it, through a capability of the page: `await window.claude.use("mcp")`. The components of such a page ask the connector for their figures, with the connection and the rights of whoever opens it: the page holds no figure, and a colleague who opens a shared dashboard sees their own.

The page is the HTML of a live dashboard of `show_dashboard`, and one line that loads the library:

```html
<script src="https://cdn.jsdelivr.net/npm/bi-components@1/dist/bi-components.js" defer></script>
<period-filter default="90d"></period-filter>
<value-filter dimension="region"></value-filter>
<score-card measure="revenue"></score-card>
<bar-chart measure="revenue" by="region"></bar-chart>
```

No source tag: where `window.claude.use` exists and the page names no source (`<source-api>`, `<source-table>`, `<source-cube>`, `<source-supabase>`), `bi-components.js` installs the connector of Claude itself. It asks `mcp.listTools()` and sends the queries to the first connector whose tools include `run_queries` (the servers of the artifact itself, `kind: "artifact"`, are left out); there is no tag nor attribute to name another. When none has it, the components and a status bar at the top of the page say so ("None of your connectors answers run_queries..."), with "Retry". DuckDB-WASM is never installed in such a page. A `<source-view>` is no source: its view goes with each table-mode query on its name, as `view: { sql, date_column }` (the shape `run_queries` of the example server takes, checked again at each run by `views_engine`). `claude.use("mcp")` can take up to a minute to answer `null` in a viewer that never answers: past 90 s (30 s for `listTools()`), the page says where to open the dashboard rather than wait.

The same HTML works unchanged in the four places: `show_dashboard` (and the validators, in JavaScript and Python) accept the script line and a `<link rel="stylesheet" href=".../layout.css">`, and `embedDashboard` removes both before the dashboard goes into its frame, which has its own; any other script with an address is reported as before. In a page of its own (an artifact, a plain HTML page), `bi-components.js` adds `layout.css` and the font Inter from its own folder, unless the page links a `layout.css` itself: the dashboard looks as in the frame. The browser test `the same HTML` (`tests/e2e/run.mjs`) shows one fragment in `embedDashboard`, an MCP App, a page with a fake `window.claude` and a plain page.

The artifact declares the capability it uses, the connector by its name in Claude and the one tool the page calls:

```json
{ "mcp": { "servers": [{ "server": "Sales MCP", "tools": ["run_queries"] }] } }
```

`listTools()` only lists the connectors of this declaration that the viewer has: the first one with `run_queries` is the one declared. Its answer, as the runtime of claude.ai documents it: `{ servers: [{ server, kind, authStatus, tools: [{ name, description }] }] }`.

The tool is the `run_queries` of the example server, with the protocol of `<source-api>`: `{"queries": {id: QuerySpec}}` in, `structuredContent: {"answers": {id: {rows, meta} | {error}}}` out. An artifact is not an MCP App: it does not see a tool whose `visibility` is `["app"]`, which is why the example server shows `run_queries` to the model too, with a description that sends the model to `query_data`. `bi_components_reference` tells the model how to write such a page (`reference_text(..., artifact=True)`): named measures only, no date written in the page (a `<period-filter>` with a relative default), filters and clicks as in a live dashboard.

**How the figures arrive.** The queries of a render are one watch (`mcp.watchTool`), whose identity is its input: the queries of the batch, under ids that depend on the queries only. Claude keeps the answers (5 minutes fresh, then a day unused: fixed): a dashboard opened again shows the figures Claude kept at once, then asks again, and the components are drawn again when new figures arrive. A component that asks for a query a watch holds is answered from it, with no call: going back to a filter costs nothing. The watches no component shows any more are closed, and a page holds at most 48 (Claude allows 64 per view). `refresh()` of the dashboard forgets what Claude kept (`mcp.invalidate`).

**Errors.** Each code of the capability has its own text, in English and in French. A transient error (`server_unavailable`, `rate_limited`, `upstream_error`...) keeps the figures shown, and the status bar at the top of the page offers "Retry"; a refusal (`needs_reauth`, `server_not_connected`, `blocked_by_policy`, `approval_required`...) takes them away. A watch never asks the person for their approval: on `approval_required`, the status bar shows "Allow", which makes one call (`mcp.callTool`), the one that opens the request. Where `window.claude.use("mcp")` gives `null` (a copy of the page that cannot use connectors), each component says: "Open this dashboard in claude.ai, with the connector of its figures, to see them."

**When the figures were computed.** Each answer has `meta.computed_at` (the server) and `meta.stored_at` (when Claude kept it); the `status` of `window.dashboard`, also sent to the document as a `bic:claude-mcp` event, gives the latest of each (`computedAt`, `storedAt`).

## Security

The dashboard is written by a model: it is untrusted code, as in the [sandbox setup](security.md). Three things are particular to MCP Apps.

**The dashboard never runs in the interface.** The interface can call `ui/message` (write in the conversation as the user), `ui/open-link`, `ui/update-model-context` (tell the model something) and any tool the client lets it call. A script of the dashboard, in the frame of `embedDashboard`, has none of these: it only has the messages of the frame, every query passes `sanitizeSpec` in the interface and then the checks of your server. A dashboard written by the author of the server may run without the nested frame; a dashboard written by a model, never.

**The server is the guard.** The interface runs in the user's browser, inside the client. `run_queries` is for the dashboards, not the model, but anyone with the developer tools can call it: it checks every query, and the SQL of a view at each run (`check_view`: one `SELECT`, the allowed tables only, no table function), and applies the rights of the user of the session itself. The example has one profile, which sees every store; a real server takes the rights from the authentication of the session (OAuth, with a client such as Claude).

**Only the server writes the figures of the conversation.** The entries of state are written by `show_dashboard`, from results it computed; an entry written by the model is removed. A visual of the conversation never queries: its figures are those of the result, kept by the client with the conversation.

**What the model is told comes from the Host, and from the data.** `describeView` is built from the state the interface holds and the answers it received, never from text of the frame: a script of the dashboard cannot write in the context of the model. The values come from the database, so text stored in the data reaches the model, as in any tool result.

A script of the dashboard can still post a message to every window above it, the client included (`window.top.postMessage`). The specification asks the client to check that a message comes from the frame of the interface; the [tests](#what-was-tested) check that a client that does so ignores it.

## What was tested

The specification and the clients change often. Read on 8 December 2026:

- The specification [`2026-01-26/apps.mdx`](https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx), status "Stable (2026-01-26)", and the draft. The draft no longer requires two frames in a web client (one sandboxed frame with the policy in its HTTP headers is enough), lets a client read `_meta.ui` from `resources/list` too, and adds `ui/download-file`, `sampling/createMessage`, tools registered by the interface, `ui/notifications/request-teardown`, and `updateModelContext` and `message` among the capabilities of the client.
- `@modelcontextprotocol/ext-apps` 2.1.0 (27 October 2026), the SDK of the extension. The interface does not use it; its host side, `AppBridge`, was used to test the interface.
- [Open WebUI](https://github.com/open-webui/open-webui) 0.14.0 (7 December 2026), in its source (`src/lib/components/chat/Messages/MCPApp.svelte`): it renders MCP Apps, and opens a confirmation dialog for each `tools/call` of an app, so the user would confirm each render of a dashboard (`run_queries`). Not run with this server. For Open WebUI, the [Open WebUI example](../examples/open-webui.md) uses a tool server of OpenAPI instead, whose queries need no confirmation.
- OpenAI's page [MCP Apps in ChatGPT](https://developers.openai.com/apps-sdk/mcp-apps-in-chatgpt): ChatGPT implements the standard and recommends its names, nested frames are blocked by default (`frameDomains` allows origins), and `_meta.ui.domain` is required to publish an app.

What the library and the example are tested for:

| | How |
|---|---|
| The protocol of the interface: initialize, the result of the tool, batching, an error for one query only, timeouts, theme, the arguments of the model never shown | Unit tests against a fake client (`tests/mcp_app.test.mjs`) |
| The tools of the server: `_meta.ui` of each, the resource and its policy, `query_data` (extract, name, bounds, SQL refused by `check_view`), `show_dashboard` (entries of state for the results cited only, a wrong dashboard refused), `run_queries` (a view outside the allowed tables refused) | `pytest docs/examples/mcp-app` with the in-memory client of FastMCP; over HTTP against the image (`tests/example_apps.live.mjs`, in the CI and after each deploy) |
| A visual of the conversation drawn from its entries of state, with no call of `run_queries`; a result the page does not hold says "figures not kept" | Browser test (`tests/e2e/pages/mcp_app.html?scenario=state`), and unit tests (`tests/state_results.test.mjs`) |
| The interface in a client page with the policy of the specification (`frame-src 'none'`, `resourceDomains`): the nested frames load, a click filters, the height follows, the model is told, a `ui/message` of the dashboard reaches nothing | Browser test (`tests/e2e/pages/mcp_app.html`), in Chromium, Firefox and WebKit |
| The interface driven by the `AppBridge` of `@modelcontextprotocol/ext-apps` 2.1.0 | By hand, in Chromium |

**Not yet tested in Claude nor in ChatGPT.** What depends on the client:

1. **Frames in the frame of the client.** The dashboard is two sandboxed frames below the interface, written with `srcdoc`. Browsers do not apply `frame-src` to a `srcdoc` frame (the browser test runs with `frame-src 'none'`), so no `frameDomains` should be needed, but a client may block frames in another way, and ChatGPT says it blocks nested frames by default. A `srcdoc` frame has no origin to declare in `frameDomains`: if a client blocks it, the dashboard cannot be shown there as it is.
2. **`resourceDomains`.** The interface loads `bi-components-host.js` and the frames load `bi-components.js`, and `echarts.js` and `layout.css` next to it, and the font, from the server itself (`https://unytics.io` for the online one). A frame written with `srcdoc` inherits the policy of the interface, so this origin must be allowed by the client, for stylesheets and fonts too (`style-src`, `font-src`), as the specification says. The font is a file, not a `data:` address, which the policy of the specification does not allow for fonts.
3. **Calls of `run_queries`.** A client "MAY" ask the user before a call of the interface, or limit them. A live dashboard makes one call per render and one per click; a visual of the conversation, none.
4. **The length of the reference.** It is about 14,000 characters for an engine of named measures, 16,500 with everything, returned by a tool rather than written in a description.

The example's [README](https://github.com/unytics/bi-components/tree/main/docs/examples/mcp-app#check-a-client) lists the steps to check each of them in a client. This page will name the clients and their dates once they are checked.

## Not yet

- **Downloads and print** in a client. They will come with `ui/download-file`, once it is stable, as the `downloads` function of `embedDashboard`.
- **Buttons that ask the model a question** (`ui/message` from the dashboard).
- **Authentication and rights per user.** The example has no authentication: every session sees every store. FastMCP verifies OAuth tokens (`JWTVerifier`, `RemoteAuthProvider`), and a tool reads the claims of the token (`get_access_token()`), to give `restrict_filters` the rights of the person.
- **Results kept across instances**, and an artifact saved on request (`save_artifact`): see the plan of [the model reads the figures](https://github.com/unytics/bi-components/blob/main/docs/todo/model-reads-data.md).
