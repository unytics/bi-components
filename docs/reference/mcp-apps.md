# MCP Apps: a dashboard in the conversation

The guide: [Claude and ChatGPT](../guides/claude-chatgpt.md). This page holds the detail.

Give an assistant one MCP server, and "how did each country do in November?" is answered with figures the model read, and a chart of those figures in the conversation. Ask for a dashboard to explore, and you get a Claude artifact that filters and compares, on data the server checks for whoever opens it; ask to save it, and it becomes a page of your application.

This works with clients of [MCP Apps](https://modelcontextprotocol.io/docs/extensions/apps), an extension of the Model Context Protocol: Claude, ChatGPT, VS Code GitHub Copilot, Goose and others. It is the sealed frame of [A model in your app](../guides/model-in-your-app.md), with the client as the page. The server is written in Python with [FastMCP](https://gofastmcp.com), on the modules of the [Python package](../guides/in-your-app.md); the browser keeps the JavaScript of the library (`showMcpDashboard`, `embedDashboard`).

For the model as a whole, frozen figures in the conversation, live dashboards in artifacts, and who answers the queries in each place, read [Conversations and artifacts](conversations-and-artifacts.md) first.

## How it works

The server has five tools, one resource, and two routes of its own:

| | For | Does |
|---|---|---|
| `bi_components_reference()` | the model | Returns the [components reference](generative-ai.md#the-system-prompt) for the engine, the measures and dimensions, the tables a query may read, and the rules of the tools. |
| `query_data({ measures, by, time, period, filters, sort, limit } or { sql })` | the model | Runs a query of named measures, or one `SELECT` checked by `check_view` (`bi_components.views`). The model reads an extract: the columns, at most 20 rows, the totals, the number of rows, and the name of the result, `q_` and 8 hexadecimal digits (a hash of the query). The whole result stays on the server: 2,000 rows and 100,000 characters at most. |
| `show_dashboard({ html, title })` | the model | Frozen figures only. Checks the HTML with `validate_dashboard(..., frozen_only=True)`: every component cites a result of `query_data` (`table="q_..."`), and no filter. With errors, it answers `isError: true` and the errors as text, so the model writes again; nothing is shown. Otherwise it writes one entry of state per result the dashboard cites and answers a short summary for the model, and in `structuredContent`, for the interface only, the HTML and `version`, the version of the library that checked it. The whole result is at most 120,000 characters (see [Size](#size-and-version-of-a-result)). |
| `run_queries({ queries })` | Claude artifacts, not the model (read-only) | Answers the queries of a live dashboard: each checked (`validate_spec`, `check_view` for a view), then answered by the engine (`answer_batch`), with `meta.computed_at`, in `structuredContent: {answers}`, and a short text. 2,000 rows and 256 KB per answer, 1 MB per call. Visible to the model so that a [Claude artifact](#a-live-dashboard-in-a-claude-artifact) can call it; its description tells the model to call `query_data` instead. |
| `save_artifact({ title, html, artifact })` | the model, only when the person asks (`visibility: ["model"]`, not read-only) | Saves the HTML of a Claude artifact in the application: see [Save an artifact](#save-an-artifact-in-the-application). |
| `ui://bi-components/dashboard.html` | the client | The interface: a small page that loads `bi-components-host.js` from the server itself and calls `showMcpDashboard`. Its policy (`_meta.ui.csp.resourceDomains`, which the specification applies to scripts, stylesheets, images and fonts) names the origin of the server, and jsDelivr for the [version of a result](#size-and-version-of-a-result). |
| `PUBLIC_URL/artifacts/{id}`, `PUBLIC_URL/api/queries` | a browser | The page of a saved artifact, a Host that shows it in the sandboxed frame of `embedDashboard`, and the queries of the frame, with the protocol of `<source-api>`: the same function as `run_queries`. |

### Frozen figures in the conversation, live dashboards in artifacts

**A visual of the conversation**: the model calls `query_data`, writes its answer from the extract, then draws the result with tags that cite it, `table="q_..."`, `by` and `measure` naming its columns. `show_dashboard` writes the rows of each result cited in the HTML it returns, and of those only:

```html
<bar-chart table="q_9250f54d" by="country" measure="revenue"></bar-chart>
<script type="application/json" data-bi-state="q_9250f54d">{"columns": [...], "rows": [...], "meta": {"computed_at": "..."}}</script>
```

A tag whose `table` names an entry of state in the page reads it (`src/state_results.js`): the rows are already aggregated, never aggregated again, and no query leaves. The client keeps the result of the tool with the conversation: reopened, the visual shows the same figures, the ones the model read. A tag that cites a result the page does not hold says "figures not kept"; it never asks the engine instead. Only the server writes these entries: one written by the model is removed.

These figures are frozen: nothing in them is clickable. A click on a bar, a legend or a row filters nothing and highlights nothing (hover and tooltips stay). `show_dashboard` shows nothing else: a component that cites no result (`not-frozen`) and a `<period-filter>`, `<value-filter>` or `<option-filter>` (`frozen-filter`) are refused, with an error that tells the model to call `query_data`, or to write a Claude artifact for a live dashboard. The interface sends no query and calls no tool: a tag that cites no result says so.

**A live dashboard**, when the person asks for one, is a [Claude artifact](#a-live-dashboard-in-a-claude-artifact): named measures and dimensions, without `table="q_..."`, and filters, periods and comparisons work. Its page asks `run_queries` with the rights of whoever opens it. A `<source-view>` is allowed for what the measures cannot say; the page sends its SQL with each query, which the server checks again at each run.

### Size and version of a result

**Size.** Claude never shows a widget whose tool result is more than about 150,000 characters ([MCP Apps troubleshooting](https://claude.com/docs/connectors/building/mcp-apps/troubleshooting.md)). `show_dashboard` refuses a result (its text and `structuredContent`, as JSON) of more than 120,000 characters, and asks the model to cite fewer results, or more aggregated ones. So that one result always fits, a result of `query_data` is at most 100,000 characters (and 2,000 rows).

**Version.** A client keeps the results of the tools with the conversation, and shows them again by reading the `ui://` resource of today, with today's library. The API of the library changes: an old visual could break. So `show_dashboard` writes in `structuredContent.version` the version of the library that checked it (that of the package, the same source as the line of an artifact), and the interface shows it with that version: `bi-components.js`, and `layout.css`, `echarts.js` and `ssf.js` next to it, from `https://cdn.jsdelivr.net/npm/bi-components@{version}/dist/`. A result with no version, or the version of the server (`mcp_app_page(..., version=...)`), uses the files of the server, so a server built before a release works. When jsDelivr cannot give that version (not published, unreachable), the interface uses the files of the server too: a preload of the file says so first, and no other request is made. The policy of the resource allows `https://cdn.jsdelivr.net` (`resource_domains(..., versions=True)`).

### The interface

`show_dashboard` names the resource in `_meta.ui.resourceUri`. When the model calls it, the client shows the resource in a sandboxed frame and sends it the result. Then:

```text
client (Claude, ChatGPT...)
 └─ interface: showMcpDashboard        speaks MCP Apps to the client: ui/initialize, size-changed
     └─ frame of embedDashboard         sandbox="allow-scripts", no network
         └─ the dashboard               speaks to the interface only: SIZE
```

- The interface shows `structuredContent.html` of the result, which the server checked. It never shows the arguments of the call (`ui/notifications/tool-input`), which the server did not check.
- The frame takes the height of the dashboard, at most 5,000 px or the `maxHeight` of the client, and the interface tells the client its height.
- The theme and the language of the client (`hostContext.theme`, `locale`) are given to the dashboard, and a change of theme follows without a reload. Its colours and font (`styles.variables`) too, unless the server keeps the look of the library (`hostStyles: false`, as the example does: the dashboards look as in the playground, `layout.css` and Inter, light or dark).
- A tag that cites a result names its columns as they are, or with a label of its own: `measure="ca_2025 as CA 2025, evolution as Évolution"` reads the columns `ca_2025` and `evolution` and shows "CA 2025" and "Évolution"; `format` and `sort-by` name the label or the column. `by` names every text or date column of the result (`by="country, month"` for a result by country and month).

## Run the example

[`docs/examples/server/`](https://github.com/unytics/bi-components/tree/main/docs/examples/server) is the server, with FastMCP, FastAPI and DuckDB; the same app serves the [playground](https://unytics.io/bi-components/examples/playground/). The MCP part is `tools.py` (the five tools and the resource), wired in `server.py`, where the engine, the stores and the identity are each one line to change. It runs on the sample orders of the documentation, the same data as the playground: 3,836 orders in five countries, with a table `countries` for joins. The file (`docs/examples/data/orders.csv`) ends on 30 November 2026; when it starts, the server moves every date by the same number of whole days so that the last one is yesterday (`demo_data.py`): a relative period, `this_month` or `30d`, always has data. Named measures: `revenue`, `net_revenue`, `orders`, `units`, `avg_order_value`, `discount_rate`, on `country`, `channel` and `category`. No key is needed to run it.

**Try it online.** The server runs at this address, over streamable HTTP, read-only, with no authentication:

```
https://unytics.io/bi-components/examples/mcp-app/mcp
```

Add it in Claude or ChatGPT as a custom connector ([Connect it](#connect-it)), or open it with `npx @modelcontextprotocol/inspector`. It is [not yet checked in a client](#what-was-tested).

One ASGI app serves the MCP endpoint and, under it, the files of the library the interface loads (`/mcp/static/bi-components-host.js`, and the `bi-components.js`, `layout.css`, `echarts.js` and `inter.woff2` its frames load: `embedDashboard` gives every frame the font of `layout.css`, [Inter](https://rsms.me/inter/), under the SIL Open Font License), with `Access-Control-Allow-Origin: *`, which a module imported from the frame of a client needs, and a font too:

``` python
mcp_app = mcp.http_app(path=mcp_path, stateless_http=True, json_response=True)
app = FastAPI(lifespan=mcp_app.lifespan)
app.mount(f"{mcp_path}/static", StaticFiles(directory=STATIC), name="static")
app.mount("/", mcp_app)
```

The parts that come from the package: `bi_components.mcp_app` (the page of the interface, its origins, the reference), `bi_components.state` (the entries of state), `validate_dashboard`, `validate_spec`, `check_view`, `answer_batch` and the engine of a [file of measures](../guides/measures-and-sql.md#a-file-of-measures) on DuckDB.

??? example "`tools.py`: the MCP server"

    ```python title="tools.py"
    --8<-- "docs/examples/server/tools.py"
    ```

??? example "`server.py`: the wiring, and the HTTP app"

    ```python title="server.py"
    --8<-- "docs/examples/server/server.py"
    ```

### Run it locally

From a clone of the repository, at its root:

```bash
npm ci && npm run build                               # dist/: the package carries it, the server serves it
pip install -r docs/examples/server/requirements.txt
uvicorn server:app --app-dir docs/examples/server --port 8080     # http://localhost:8080/mcp (and the playground at /)
pytest docs/examples/server                           # the tests of the server, with the client of FastMCP
```

| Variable | |
|---|---|
| `PUBLIC_URL` | The public address of the MCP endpoint, `http://localhost:8080/mcp` by default. The endpoint is served at its path, and the interface loads `PUBLIC_URL/static/bi-components-host.js`: the client lets it load from that origin only. Behind a tunnel, give the address of the tunnel. |
| `STATIC_DIR`, `DATA_DIR` | Where `dist/` and `orders.csv` are: those of the repository by default. |

### The online server

`Dockerfile`, built from the root of the repository, is the online server: Node.js builds `dist/`, then the image runs Python only. Cloud Run runs it (`.github/workflows/deploy-example-apps.yml`) with `PUBLIC_URL=https://unytics.io/bi-components/examples/mcp-app/mcp`, behind unytics.io, and one instance at most: the results of `query_data` and the saved dashboards are kept in memory (`stores.py`; a store that lasts lifts the limit).

```bash
docker build -f docs/examples/server/Dockerfile -t bi-components-example-server .
docker run --rm -p 8080:8080 -e PUBLIC_URL=http://localhost:8080/mcp -e PLAYGROUND_PATH= bi-components-example-server
```

**A shortcut of the example.** The name of a result is the hash of its query, and the server keeps the query next to the result. When a result is no longer in memory, `show_dashboard` computes it again from its query: the data of the example do not change while the server runs, so the figures are those the model read. On live data, a server refuses instead ("call query_data again"), or keeps the results in a shared store.

### Connect it

Claude and ChatGPT reach a server on the internet, over HTTPS: the online one, `https://unytics.io/bi-components/examples/mcp-app/mcp`, or yours. For a test of yours, expose the local server with a tunnel (`cloudflared tunnel --url http://localhost:8080`, or `ngrok http 8080`), start it with `PUBLIC_URL` set to the address of the tunnel followed by `/mcp`, and use that address.

- **Claude** (claude.ai or Claude Desktop): Settings, Connectors, Add custom connector, then the address. In a conversation, turn the connector on.
- **ChatGPT**: Settings, Apps, Advanced settings, turn developer mode on; then Create app, with the address and no authentication. In a conversation, choose the app.

Then ask: "How did each country do this month? Show it in a chart." Then: "Make me a dashboard of revenue by category, with a period filter, as an artifact." Then: "Save it in the application."

[CONTRIBUTING](https://github.com/unytics/bi-components/blob/main/CONTRIBUTING.md#check-an-mcp-client) lists the steps to check a client.

## A live dashboard in a Claude artifact

The smallest page, its capability and how to ask Claude for one: [the example](../examples/claude-artifact.md).

A Claude artifact (a page of claude.ai) can call the MCP connectors of the person who looks at it, through a capability of the page: `await window.claude.use("mcp")`. The components of such a page ask the connector for their figures, with the connection and the rights of whoever opens it: the page holds no figure, and a colleague who opens a shared dashboard sees their own.

The page is the tags of a live dashboard, and one line that loads the library at the exact version of the server's package (`artifact_script()`), so that an artifact never changes under its author when the library does:

```html
<script src="https://cdn.jsdelivr.net/npm/bi-components@1.14.0/dist/bi-components.js" defer></script>
<period-filter default="this_month"></period-filter>
<value-filter dimension="country"></value-filter>
<score-card measure="revenue"></score-card>
<bar-chart measure="revenue" by="category"></bar-chart>
```

No source tag: where `window.claude.use` exists and the page names no source (`<source-api>`, `<source-table>`, `<source-cube>`, `<source-supabase>`), `bi-components.js` installs the connector of Claude itself. It asks `mcp.listTools()` and sends the queries to the first connector whose tools include `run_queries` (the servers of the artifact itself, `kind: "artifact"`, are left out); there is no tag nor attribute to name another. When none has it, the components and a status bar at the top of the page say so ("None of your connectors answers run_queries..."), with "Retry". DuckDB-WASM is never installed in such a page. A `<source-view>` is no source: its view goes with each table-mode query on its name, as `view: { sql, date_column }` (the shape `run_queries` of the example server takes, checked again at each run by `views_engine`). `claude.use("mcp")` can take up to a minute to answer `null` in a viewer that never answers: past 90 s (30 s for `listTools()`), the page says where to open the dashboard rather than wait.

The same HTML works unchanged in a frame of `embedDashboard`, a Claude artifact, a page saved by `save_artifact` and a plain page: the validators, in JavaScript and Python, accept the script line and a `<link rel="stylesheet" href=".../layout.css">`, and `embedDashboard` removes both before the dashboard goes into its frame, which has its own; any other script with an address is reported as before. In a page of its own (an artifact, a plain HTML page), `bi-components.js` adds `layout.css` and the font Inter from its own folder, unless the page links a `layout.css` itself: the dashboard looks as in the frame. The browser test `the same HTML` (`tests/e2e/run.mjs`) shows one fragment in `embedDashboard`, a page with a fake `window.claude` and a plain page.

The artifact declares the capability it uses, the connector by its name in Claude and the one tool the page calls:

```json
{ "mcp": { "servers": [{ "server": "Sales MCP", "tools": ["run_queries"] }] } }
```

`listTools()` only lists the connectors of this declaration that the viewer has: the first one with `run_queries` is the one declared. Its answer, as the runtime of claude.ai documents it: `{ servers: [{ server, kind, authStatus, tools: [{ name, description }] }] }`.

The tool is the `run_queries` of the example server, with the protocol of `<source-api>`: `{"queries": {id: QuerySpec}}` in, `structuredContent: {"answers": {id: {rows, meta} | {error}}}` out. An artifact is not an MCP App: it does not see a tool whose `visibility` is `["app"]`, which is why the example server shows `run_queries` to the model too, with a description that sends the model to `query_data`. `bi_components_reference` tells the model how to write such a page (`reference_text(..., artifact=True, save_tool="save_artifact")`): named measures first, no `table="q_..."`, a `<source-view>` with no date in its SQL, and a `<period-filter>` whose default is the relative period of the question (`default="this_month"` for "this month"; `this_year`, `30d`, `90d`, `365d`), two dates (`default="2026-11-01, 2026-11-30"`) only when the question names a fixed period.

**Which connector, and when it is gone.** The page uses the first connector whose tools include `run_queries`; `listTools()` only lists the connectors the artifact declares, so it is the declared one. When the person removes the connector from Claude, no visual of the server renders any more, frozen (the interface of `show_dashboard` is served by the connector) or live: an accepted limit.

### Save an artifact in the application

When the person asks to save the artifact, the model calls `save_artifact({ title, html })` with the same HTML as the Claude artifact, or `save_artifact({ title, html, artifact })` to save a new version of an artifact saved before. Its description says to call it only then; there is no tool that shows an artifact in the conversation, and no "Explorer" button.

- **Checked as a live dashboard**: `validate_dashboard` (named measures, a `<source-view>` checked by `check_view` as at each run, filters allowed), and `artifact_problems` of `bi_components.mcp_app`: no `table="q_..."` (an artifact has no state), no date written in the SQL of a view. Entries of state written in the HTML are removed. With errors, nothing is saved and the model reads them.
- **Kept** with its title, its version (1, then one more each time the same `artifact` is saved), `created_at`, and its author: the identity of the token of the session (`get_access_token()`), none in the example, which has no authentication. The example keeps them in memory (`MemoryArtifactStore` of `stores.py`, lost at a restart, hence one instance at most): a real server keeps them in its database, with a class of the same methods, `save`, `get` and `versions`, given to `create_app`.
- **Answered** with `structuredContent: { id, version, url }`, `url` being `PUBLIC_URL/artifacts/{id}`.
- **Served** at that address (`?version=n` for an earlier one) by a Host page, as every page that shows HTML written by a model: its title, its version, the time of its figures, and `artifact.js` of the example, which loads `bi-components-host.js` of the server and shows the HTML with `embedDashboard`, in a sandboxed frame (`sandbox="allow-scripts"`, no network). The scripts of the model run there, as in a Claude artifact, with no access to the origin of the server, its cookies or its API. `embedDashboard` leaves out the script line (jsDelivr) and the `layout.css` line, since the frame has both from the server, and keeps the `<source-view>` on the side of the Host: the page adds the SQL of a view to each query on its name (`view: { sql, date_column }`), and sends the queries of the frame to `PUBLIC_URL/api/queries`, answered by the same function, engine and rights as `run_queries` (`check_view` again at each run), with the session of whoever opens the page. The HTML reaches the page as data, JSON in a `<script type="application/json">` in which `<`, `>` and `&` are escaped, never as its markup.

**How the figures arrive.** The queries of a render are one watch (`mcp.watchTool`), whose identity is its input: the queries of the batch, under ids that depend on the queries only. Claude keeps the answers (5 minutes fresh, then a day unused: fixed): a dashboard opened again shows the figures Claude kept at once, then asks again, and the components are drawn again when new figures arrive. A component that asks for a query a watch holds is answered from it, with no call: going back to a filter costs nothing. The watches no component shows any more are closed, and a page holds at most 48 (Claude allows 64 per view). `refresh()` of the dashboard forgets what Claude kept (`mcp.invalidate`).

**Errors.** Each code of the capability has its own text, in English and in French. A transient error (`server_unavailable`, `rate_limited`, `upstream_error`...) keeps the figures shown, and the status bar at the top of the page offers "Retry"; a refusal (`needs_reauth`, `server_not_connected`, `blocked_by_policy`, `approval_required`...) takes them away. A watch never asks the person for their approval: on `approval_required`, the status bar shows "Allow", which makes one call (`mcp.callTool`), the one that opens the request. Where `window.claude.use("mcp")` gives `null` (a copy of the page that cannot use connectors), each component says: "Open this dashboard in claude.ai, with the connector of its figures, to see them."

**When the figures were computed.** Each answer has `meta.computed_at` (the server) and `meta.stored_at` (when Claude kept it); the `status` of `window.dashboard`, also sent to the document as a `bic:claude-mcp` event, gives the latest of each (`computedAt`, `storedAt`).

## Security

The dashboard is written by a model: it is untrusted code, as in the [sandbox setup](../guides/security.md). Four things are particular to MCP Apps.

**The dashboard never runs in the interface.** The interface can call `ui/message` (write in the conversation as the user), `ui/open-link`, `ui/update-model-context` (tell the model something) and any tool the client lets it call. A script of the dashboard, in the frame of `embedDashboard`, has none of these: it only has the messages of the frame, every query passes `sanitizeSpec` in the interface and then the checks of your server. A dashboard written by the author of the server may run without the nested frame; a dashboard written by a model, never.

**The server is the guard.** `run_queries` and `/api/queries` are for the artifacts, not the model, but anyone with the developer tools can call them: the server checks every query, and the SQL of a view at each run (`check_view`: one `SELECT`, the allowed tables only, no table function), and applies the rights of the user of the session itself. The example has one profile, which sees every country; a real server takes the rights from the authentication of the session (OAuth, with a client such as Claude).

**Only the server writes the figures of the conversation.** The entries of state are written by `show_dashboard`, from results it computed; an entry written by the model is removed. A visual of the conversation never queries and calls no tool: its figures are those of the result, kept by the client with the conversation.

**A saved artifact runs its scripts in a sandboxed frame only.** Its page holds no markup of the model, and runs the scripts of the server; the frame of `embedDashboard` has an opaque origin and its own policy (no network: `connect-src 'none'`), so a script of the artifact reaches neither the page, nor the cookies of the server, nor `/api/queries`: its queries go through the Host. The policy of the page is `script-src 'self' 'unsafe-inline'` and `connect-src 'self'`, and `'unsafe-inline'` is for the frame: a frame given inline (`srcdoc`) inherits the policy of its parent, and the scripts of the dashboard are inline. The page itself has no inline script: the HTML of the artifact is in it as JSON, in a data block.

A script of the dashboard can still post a message to every window above it, the client included (`window.top.postMessage`). The specification asks the client to check that a message comes from the frame of the interface; the [tests](#what-was-tested) check that a client that does so ignores it.

## What was tested

The specification and the clients change often. Read on 8 December 2026:

- The specification [`2026-01-26/apps.mdx`](https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx), status "Stable (2026-01-26)", and the draft. The draft no longer requires two frames in a web client (one sandboxed frame with the policy in its HTTP headers is enough), lets a client read `_meta.ui` from `resources/list` too, and adds `ui/download-file`, `sampling/createMessage`, tools registered by the interface, `ui/notifications/request-teardown`, and `updateModelContext` and `message` among the capabilities of the client.
- `@modelcontextprotocol/ext-apps` 2.1.0 (27 October 2026), the SDK of the extension. The interface does not use it; its host side, `AppBridge`, was used to test the interface.
- [Open WebUI](https://github.com/open-webui/open-webui) 0.14.0 (7 December 2026), in its source (`src/lib/components/chat/Messages/MCPApp.svelte`): it renders MCP Apps, and opens a confirmation dialog for each `tools/call` of an app, so the user would confirm each render of a dashboard (`run_queries`). Not run with this server. For Open WebUI, the [Open WebUI example](../examples/code/open-webui.md) uses a tool server of OpenAPI instead, whose queries need no confirmation.
- OpenAI's page [MCP Apps in ChatGPT](https://developers.openai.com/apps-sdk/mcp-apps-in-chatgpt): ChatGPT implements the standard and recommends its names, nested frames are blocked by default (`frameDomains` allows origins), and `_meta.ui.domain` is required to publish an app.

What the library and the example are tested for:

| | How |
|---|---|
| The protocol of the interface: initialize, the result of the tool, no tool called, theme, the arguments of the model never shown | Unit tests against a fake client (`tests/mcp_app.test.mjs`) |
| The tools of the server: `_meta.ui` of each, the resource and its policy, `query_data` (extract, name, bounds, SQL refused by `check_view`), `show_dashboard` (entries of state for the results cited only, a live dashboard and filters refused), `run_queries` (a view outside the allowed tables refused), `save_artifact` (versions, a `q_` or a date in a view refused), the page of a saved artifact (a Host, its HTML as escaped JSON, the scripts of the model allowed) and `/api/queries` on a view, the data moved to end yesterday | `pytest docs/examples/server` with the in-memory client of FastMCP; over HTTP against the image, the page of a saved artifact drawn in Chromium, in its sandboxed frame, where a script of the artifact runs and cannot reach the page (`tests/example_apps.live.mjs`, in the CI and after each deploy) |
| A visual of the conversation drawn from its entries of state, with no call of a tool; a result the page does not hold says "figures not kept"; a tag that cites none says so | Browser test (`tests/e2e/pages/mcp_app.html`), and unit tests (`tests/state_results.test.mjs`) |
| The interface in a client page with the policy of the specification (`frame-src 'none'`, `resourceDomains`): the nested frames load, the height follows, a `ui/message` of the dashboard reaches nothing | Browser test (`tests/e2e/pages/mcp_app.html`), in Chromium, Firefox and WebKit |
| The interface driven by the `AppBridge` of `@modelcontextprotocol/ext-apps` 2.1.0 | By hand, in Chromium |

**Not yet tested in Claude nor in ChatGPT.** What depends on the client:

1. **Frames in the frame of the client.** The dashboard is two sandboxed frames below the interface, written with `srcdoc`. Browsers do not apply `frame-src` to a `srcdoc` frame (the browser test runs with `frame-src 'none'`), so no `frameDomains` should be needed, but a client may block frames in another way, and ChatGPT says it blocks nested frames by default. A `srcdoc` frame has no origin to declare in `frameDomains`: if a client blocks it, the dashboard cannot be shown there as it is.
2. **`resourceDomains`.** The interface loads `bi-components-host.js` and the frames load `bi-components.js`, and `echarts.js`, `layout.css` and `inter.woff2` next to it, from the server itself (`https://unytics.io` for the online one). A frame written with `srcdoc` inherits the policy of the interface, so this origin must be allowed by the client, for stylesheets and fonts too (`style-src`, `font-src`), as the specification says. The font is a file, not a `data:` address, which the policy of the specification does not allow for fonts.
3. **Calls of `run_queries`.** A Claude artifact makes one call per render and one per click; a visual of the conversation, none.
4. **The length of the reference.** It is about 14,000 characters for an engine of named measures, 16,500 with everything, returned by a tool rather than written in a description.

[CONTRIBUTING](https://github.com/unytics/bi-components/blob/main/CONTRIBUTING.md#check-an-mcp-client) lists the steps to check each of them in a client. This page will name the clients and their dates once they are checked.

## Not yet

- **Downloads and print** in a client. They will come with `ui/download-file`, once it is stable, as the `downloads` function of `embedDashboard`.
- **Buttons that ask the model a question** (`ui/message` from the dashboard).
- **Authentication and rights per user** (OAuth for third-party clients: postponed). The example has no authentication: every session sees every country, and a saved artifact has no author. FastMCP verifies OAuth tokens (`JWTVerifier`, `RemoteAuthProvider`), and a tool reads the claims of the token (`get_access_token()`), to give `restrict_filters` the rights of the person.
- **Results and artifacts kept across instances**: the example keeps them in memory. The figures of the conversation stay in the entries of state of each result, with no store on the server: see [Conversations and artifacts](conversations-and-artifacts.md).
