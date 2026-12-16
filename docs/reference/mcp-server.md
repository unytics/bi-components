# MCP server

The guide: [Claude and ChatGPT](../guides/claude-chatgpt.md). This page holds the detail of the server; [Claude artifacts](claude-artifacts.md), the detail of the live dashboards.

Give an assistant one MCP server, and "how did each country do in November?" is answered with figures the model read, and a chart of those figures in the conversation. Ask for a dashboard to explore, and you get a [Claude artifact](claude-artifacts.md) that filters and compares, on data the server checks for whoever opens it; ask to save it, and it becomes a page of your application.

This works with clients of [MCP Apps](https://modelcontextprotocol.io/docs/extensions/apps), an extension of the Model Context Protocol: Claude, ChatGPT, VS Code GitHub Copilot, Goose and others. It is the sealed frame of [A model in your app](../guides/model-in-your-app.md), with the client as the page. The server is written in Python with [FastMCP](https://gofastmcp.com): the [Python package](python/conversation.md#mcp) has it, `create_mcp_server(engine, ...)` of `bi_components.mcp`, and the tools of your application go next to them; the browser keeps the JavaScript of the library (`showMcpDashboard`, `embedDashboard`). A dashboard is the same HTML wherever it is shown; what changes is who loads the library and who answers the queries: [Who loads what](components.md#who-loads-what-who-runs-the-queries).

## How it works

The server has five tools, one resource, and two routes of its own. The limits below are the defaults of `ToolLimits`, an option of `create_mcp_server`:

| | For | Does |
|---|---|---|
| `bi_components_reference()` | the model | Returns the [components reference](generative-ai.md#the-system-prompt) for the engine, the measures and dimensions, the tables a query may read, and the rules of the tools. |
| `query_data({ measures, by, time, period, filters, sort, limit } or { sql })` | the model | Runs a query of named measures, or one `SELECT` checked as a view (`ViewRegistry.check_sql` of `bi_components.views`). The model reads an extract: the columns, at most 20 rows, the totals, the number of rows, and the name of the result, `q_` and 8 hexadecimal digits (a hash of the query). The whole result stays on the server: 2,000 rows and 100,000 characters at most. |
| `show_dashboard({ html, title })` | the model | Frozen figures only. Checks the HTML with `Artifact(html=html).validate(engine, frozen_only=True)`: every component cites a result of `query_data` (`table="q_..."`), and no filter. With errors, it answers `isError: true` and the errors as text, so the model writes again; nothing is shown. Otherwise it writes one entry of state per result the dashboard cites and answers a short summary for the model, and in `structuredContent`, for the interface only, the HTML and `version`, the version of the library that checked it. The whole result is at most 120,000 characters (see [Size](#size-and-version-of-a-result)). |
| `run_queries({ queries })` | Claude artifacts, not the model (read-only) | Answers the queries of a live dashboard: each checked (`sanitize_spec`, and the SQL of a view), then answered by the engine (`engine.answer`), with `meta.computed_at`, in `structuredContent: {answers}`, and a short text. 2,000 rows and 256 KB per answer, 1 MB per call. Visible to the model so that a [Claude artifact](claude-artifacts.md) can call it; its description tells the model to call `query_data` instead. |
| `save_artifact({ title, html, artifact })` | the model, only when the person asks (`visibility: ["model"]`, not read-only) | Saves the HTML of a Claude artifact in the application: see [Save an artifact](claude-artifacts.md#save-it-in-your-application). |
| `ui://bi-components/dashboard.html` | the client | The interface: a small page that loads `bi-components-host.js` from the server itself and calls `showMcpDashboard`. Its policy (`_meta.ui.csp.resourceDomains`, which the specification applies to scripts, stylesheets, images and fonts) names the origin of the server, and jsDelivr for the [version of a result](#size-and-version-of-a-result). |
| `PUBLIC_URL/artifacts/{id}`, `PUBLIC_URL/api/queries` | a browser | The page of a saved artifact, a Host that shows it in the sandboxed frame of `embedDashboard`, and the queries of the frame, with the protocol of `<source-api>`: the same function as `run_queries`. |


## Frozen figures in the conversation

1. **The model reads.** It calls `query_data` and gets an extract and the name of the result, `q_` and 8 hexadecimal digits. The server ran the query with the rights of the person who converses, and keeps the whole result.
2. **The model answers** from the extract, in its text.
3. **The model draws** with `show_dashboard`: tags that cite the result, `by` and `measure` naming its columns. The server checks the HTML and writes the rows of each result it cites, and of those only:

```html
<bar-chart table="q_9250f54d" by="country" measure="revenue"></bar-chart>
<script type="application/json" data-bi-state="q_9250f54d">{"columns": [...], "rows": [...], "meta": {"computed_at": "..."}}</script>
```

A tag whose `table` names an entry of state in the page reads it (`src/state_results.js`): the rows are already aggregated, never aggregated again, and no query leaves. The client keeps the result of the tool with the conversation: reopened, the visual shows the same figures, the ones the model read. A tag that cites a result the page does not hold says "figures not kept"; it never asks the engine instead. Only the server writes these entries: one written by the model is removed.

These figures are frozen: nothing in them is clickable. A click on a bar, a legend or a row filters nothing and highlights nothing (hover and tooltips stay). `show_dashboard` shows nothing else: a component that cites no result (`not-frozen`) and a `<period-filter>`, `<value-filter>` or `<option-filter>` (`frozen-filter`) are refused, with an error that tells the model to call `query_data`, or to write a Claude artifact for a live dashboard. The interface sends no query and calls no tool: a tag that cites no result says so.

**Kept by the client.** Claude or ChatGPT keeps the result of the tool with the conversation, and draws it again with the `ui://` resource, which it reads from the server each time. The interface comes from the connector: when the person removes the connector, the visuals of the server are no longer shown; when they add it again, they come back.

**Outputs.** A dashboard can carry [output tags](outputs.md) (`<output-email>`, `<output-teams>`...). The errors of an output (a component a channel refuses, an `include` that matches nothing) come back to the model as every other error, from `show_dashboard` and `save_artifact`. `save_artifact` also answers, after the address, what each channel simplifies (`Outputs:` then one line each), so that the model can tell the person or choose another component. The server renders and sends nothing: a scheduler of yours renders a saved page with `artifact.render(engine)` and sends it.

A live dashboard, when the person asks for one, is a [Claude artifact](claude-artifacts.md): named measures, filters, periods and comparisons, asked of `run_queries` with the rights of whoever opens it.

### Size and version of a result

**Size.** Claude never shows a widget whose tool result is more than about 150,000 characters ([MCP Apps troubleshooting](https://claude.com/docs/connectors/building/mcp-apps/troubleshooting.md)). `show_dashboard` refuses a result (its text and `structuredContent`, as JSON) of more than 120,000 characters, and asks the model to cite fewer results, or more aggregated ones. So that one result always fits, a result of `query_data` is at most 100,000 characters (and 2,000 rows).

**Version.** A client keeps the results of the tools with the conversation, and shows them again by reading the `ui://` resource of today, with today's library. The API of the library changes: an old visual could break. So `show_dashboard` writes in `structuredContent.version` the version of the library that checked it (that of the package, the same source as the line of an artifact), and the interface shows it with that version: `bi-components.js`, and `layout.css`, `echarts.js` and `ssf.js` next to it, from `https://cdn.jsdelivr.net/npm/bi-components@{version}/dist/`. A result with no version, or the version of the server, uses the files of the server, so a server built before a release works. When jsDelivr cannot give that version (not published, unreachable), the interface uses the files of the server too: a preload of the file says so first, and no other request is made. The policy of the resource allows `https://cdn.jsdelivr.net` for that (`_meta.ui.csp.resourceDomains`).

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

## In your own chat

The [playground](https://unytics.io/bi-components/examples/playground/) is this model in a page of your own, the Host. Its model calls the same tools as a model in Claude, `bi_components_reference`, `query_data`, `show_dashboard` and `save_artifact`, from the same MCP server (`Agent` of [`bi_components.agent`](python/conversation.md#agent) calls it through the in-memory client of FastMCP): there is no second set of tools to keep in step.

- **The thread** holds the messages. Each visual of `show_dashboard` is a sandboxed frame of its own (`embedDashboard`), under the text of its answer, with its frozen figures: it sends no query, and its `resolveQuery` refuses any.
- **The panel** shows the artifacts `save_artifact` keeps: a card in the thread opens a version. Its frame asks the Host, which sends the queries to `/api/queries`, with the rights of the viewer, as the page `/artifacts/{id}`.
- **One look.** The playground, the page `/artifacts/{id}` and your own Host link `chat.css` (the thread, the visual cards, the panel; `mountVisual` and `mountArtifactPanel` of the [host library](embed-dashboard.md#conversation-parts) draw them), and `embedDashboard` gives every frame `layout.css` and Inter: a visual looks the same in Claude, in the playground, on the page of an artifact and on a static page.

**In Streamlit**, the [Streamlit example](https://github.com/unytics/bi-components/tree/main/docs/examples/streamlit) is the same model in a Python app: it imports the tools and the loop of the example server, shows each visual with `visual` (a frame of its own, frozen) and each saved dashboard with `dashboard` (live, in a panel beside the thread), with the look of the playground. See [Python, FastAPI, Streamlit](python/streamlit.md#visual).

Another chat can follow the same model: one frame per visual, its figures written in it, and the live dashboards apart. The [Open WebUI example](../examples/code/open-webui.md) already shows one frame per dashboard, but a live one, whose queries its page asks the server with a signed token.

## Run the example

[`docs/examples/server/`](https://github.com/unytics/bi-components/tree/main/docs/examples/server) is the server, with FastMCP, FastAPI and DuckDB; the same app serves the [playground](https://unytics.io/bi-components/examples/playground/). The MCP part is `create_mcp_server` of the package, wired by `tools.py` on the engine, the stores and the identity of `server.py`, where the engine, the stores and the identity are each one line to change. It runs on sample orders, the same data as the playground: about 2,400 orders a year in five countries, with a table `countries` for joins, and the columns of the sample orders of the documentation (`docs/examples/data/orders.csv`). When it starts, the server generates them from 2025-01-01 to yesterday (`demo_data.py`): a relative period, `this_month` or `30d`, always has data, and the rows of a past day never change. Named measures: `revenue`, `net_revenue`, `orders`, `units`, `avg_order_value`, `discount_rate`, on `country`, `channel` and `category`. No key is needed to run it.

**Try it online.** The server runs at this address, over streamable HTTP, read-only, with no authentication:

```
https://unytics.io/bi-components/examples/mcp-app/mcp
```

Add it in Claude or ChatGPT as a custom connector ([Connect it](#connect-it)), or open it with `npx @modelcontextprotocol/inspector`. [What was tested](#what-was-tested): in Claude, through a server built on the same package; not yet tested in ChatGPT.

One ASGI app serves the MCP endpoint and, under it, the files of the library the interface loads (`/mcp/static/bi-components-host.js`, and the `bi-components.js`, `layout.css`, `echarts.js` and `inter.woff2` its frames load: `embedDashboard` gives every frame the font of `layout.css`, [Inter](https://rsms.me/inter/), under the SIL Open Font License), with `Access-Control-Allow-Origin: *`, which a module imported from the frame of a client needs, and a font too:

``` python
# From server.py: mcp is the server of tools.py, mcp_path "/mcp", STATIC the folder static_dir() of the package
mcp_app = mcp.http_app(path=mcp_path, stateless_http=True, json_response=True)
app = FastAPI(lifespan=mcp_app.lifespan)
app.mount(f"{mcp_path}/static", StaticFiles(directory=STATIC), name="static")
app.mount("/", mcp_app)
```

The parts that come from the package: `bi_components.mcp` (the tools, the resource, their limits: [An MCP server](python/conversation.md#mcp)), on `bi_components._mcp_app` (the page of the interface, its origins, the reference), `bi_components._state` (the entries of state), `Artifact.validate`, `Engine.answer`, `MemoryResultStore`, and the engine of a [file of measures](../guides/measures-and-sql.md#a-file-of-measures) on DuckDB.

The two files below are those of the repository, included as they are, and run by the tests of the example server (`docs/examples/server/tests`).

??? example "`tools.py`: the MCP server, wired"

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
| `DATA_DIR` | Where `orders.csv` is: that of the repository by default. The library comes from the Python package (`static_dir()`). |

### The online server

`Dockerfile`, built from the root of the repository, is the online server: Node.js builds `dist/`, then the image runs Python only. Cloud Run runs it (`.github/workflows/deploy-example-apps.yml`) with `PUBLIC_URL=https://unytics.io/bi-components/examples/mcp-app/mcp`, behind unytics.io, and one instance at most: the results of `query_data` are kept in memory and the saved dashboards in a folder of the instance (`stores.py`; a store that lasts lifts the limit).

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

## Security

The dashboard is written by a model: it is untrusted code, as in [the security model](../guides/security.md).

- **Read-only.** `query_data`, `show_dashboard` and `run_queries` are marked read-only; `save_artifact` writes, and its description tells the model to call it only when the person asks.
- **Size caps.** A result of `query_data`: 2,000 rows and 100,000 characters. A result of `show_dashboard`: 120,000 characters. An answer of `run_queries`: 2,000 rows and 256 KB, 1 MB per call. The HTML of a dashboard or an artifact: 200,000 characters.

**The dashboard never runs in the interface.** The interface can call `ui/message` (write in the conversation as the user), `ui/open-link`, `ui/update-model-context` (tell the model something) and any tool the client lets it call. A script of the dashboard, in the frame of `embedDashboard`, has none of these: it only has the messages of the frame, every query passes `sanitizeSpec` in the interface and then the checks of your server. A dashboard written by the author of the server may run without the nested frame; a dashboard written by a model, never.

**The server is the guard.** `run_queries` and `/api/queries` are for the artifacts, not the model, but anyone with the developer tools can call them: the server checks every query, and the SQL of a view at each run (`ViewRegistry`: one `SELECT`, the allowed tables only, no table function), and applies the rights of the user of the session itself. The example has one profile, which sees every country; a real server takes the rights from the authentication of the session (OAuth, with a client such as Claude).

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
| The tools of the server: `_meta.ui` of each, the resource and its policy, `query_data` (extract, name, bounds, SQL refused as a view), `show_dashboard` (entries of state for the results cited only, a live dashboard and filters refused), `run_queries` (a view outside the allowed tables refused), `save_artifact` (versions, a `q_` or a date in a view refused), the page of a saved artifact (a Host, its HTML as escaped JSON, the scripts of the model allowed) and `/api/queries` on a view, the data moved to end yesterday | `pytest docs/examples/server` with the in-memory client of FastMCP; over HTTP against the image, the page of a saved artifact drawn in Chromium, in its sandboxed frame, where a script of the artifact runs and cannot reach the page (`tests/example_apps.live.mjs`, in the CI and after each deploy) |
| A visual of the conversation drawn from its entries of state, with no call of a tool; a result the page does not hold says "figures not kept"; a tag that cites none says so | Browser test (`tests/e2e/pages/mcp_app.html`), and unit tests (`tests/state_results.test.mjs`) |
| The interface in a client page with the policy of the specification (`frame-src 'none'`, `resourceDomains`): the nested frames load, the height follows, a `ui/message` of the dashboard reaches nothing | Browser test (`tests/e2e/pages/mcp_app.html`), in Chromium, Firefox and WebKit |
| The interface driven by the `AppBridge` of `@modelcontextprotocol/ext-apps` 2.1.0 | By hand, in Chromium |

**Tested in Claude** (claude.ai), on 11 December 2026, with the connector of [Open Data Analytics](https://opendata.unytics.io), a server built on the Python package of this library: its `bi_components_reference`, `run_queries` and `save_artifact`, and its own `query` tool in place of `query_data`. Claude read the reference, queried the data, and wrote a live artifact, whose `bi-components.js` found the connector and asked `run_queries` for its figures; `save_artifact` then proposed the dashboard to the gallery ([pull request #23](https://github.com/unytics/open-data-analytics/pull/23), merged, now [a public page](https://opendata.unytics.io/artifacts/paris-prix-m2-petits-grands-2025/)). That connector has no `show_dashboard`, so the visual of the thread was not part of it.

**Not yet tested in ChatGPT.** What depends on the client:

1. **Frames in the frame of the client.** The dashboard is two sandboxed frames below the interface, written with `srcdoc`. Browsers do not apply `frame-src` to a `srcdoc` frame (the browser test runs with `frame-src 'none'`), so no `frameDomains` should be needed, but a client may block frames in another way, and ChatGPT says it blocks nested frames by default. A `srcdoc` frame has no origin to declare in `frameDomains`: if a client blocks it, the dashboard cannot be shown there as it is.
2. **`resourceDomains`.** The interface loads `bi-components-host.js` and the frames load `bi-components.js`, and `echarts.js`, `layout.css` and `inter.woff2` next to it, from the server itself (`https://unytics.io` for the online one). A frame written with `srcdoc` inherits the policy of the interface, so this origin must be allowed by the client, for stylesheets and fonts too (`style-src`, `font-src`), as the specification says. The font is a file, not a `data:` address, which the policy of the specification does not allow for fonts.
3. **Calls of `run_queries`.** A Claude artifact makes one call per render and one per click; a visual of the conversation, none.
4. **The length of the reference.** It is about 18,000 characters for an engine of named measures, 21,000 with everything, of which 2,600 for the [output tags](outputs.md) (`outputs=False` leaves them out), returned by a tool rather than written in a description.

[CONTRIBUTING](https://github.com/unytics/bi-components/blob/main/CONTRIBUTING.md#check-an-mcp-client) lists the steps to check each of them in a client. This page will name the clients and their dates once they are checked.

## Not yet

- **Downloads and print** in a client. They will come with `ui/download-file`, once it is stable, as the `downloads` function of `embedDashboard`.
- **Buttons that ask the model a question** (`ui/message` from the dashboard).
- **Authentication and rights per user** (OAuth for third-party clients: postponed). The example has no authentication: every session sees every country, and a saved artifact has no author. FastMCP verifies OAuth tokens (`JWTVerifier`, `RemoteAuthProvider`), and a tool reads the claims of the token (`get_access_token()`), to give `restrict_filters` the rights of the person.
- **Results and artifacts kept across instances**: the example keeps them in memory. The figures of the conversation stay in the entries of state of each result, with no store on the server: see [Frozen figures](#frozen-figures-in-the-conversation).
