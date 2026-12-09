# MCP Apps: a dashboard in the conversation

Give an assistant one MCP server, and "show me revenue by country this quarter" answers with a live dashboard in the conversation: charts that filter each other, on data the server checked for this user. After a click, the model can say what is selected.

This works with clients of [MCP Apps](https://modelcontextprotocol.io/docs/extensions/apps), an extension of the Model Context Protocol: Claude, ChatGPT, VS Code GitHub Copilot, Goose and others. It is the [sandbox setup](sandbox.md), with the client as the page.

## How it works

The server has three tools and one resource:

| | For | Does |
|---|---|---|
| `bi_components_reference()` | the model | Returns the [components reference](generative-ai.md#the-system-prompt), the tables and their columns, and the rules of the frame. |
| `show_dashboard({ html, title })` | the model | Checks the HTML with [`validateDashboard`](api.md#validatedashboardhtml-options). With errors, it answers `isError: true` and the errors as text, so the model writes again; nothing is shown. Otherwise it answers "Dashboard shown: 4 components" for the model, and the HTML in `structuredContent`, for the interface only. |
| `run_queries({ queries })` | the interface only (`visibility: ["app"]`) | Answers the queries of the dashboard: the checks of the [sandbox](security.md#what-the-browser-checks-a-first-line), the tables and columns, then the rights of the user. |
| `ui://bi-components/dashboard.html` | the client | The interface: a small page that loads `bi-components-host.js` and calls `showMcpDashboard`. |

`show_dashboard` names the resource in `_meta.ui.resourceUri`. When the model calls it, the client shows the resource in a sandboxed frame and sends it the result. Then:

```text
client (Claude, ChatGPT...)
 └─ interface: showMcpDashboard        speaks MCP Apps to the client: ui/initialize, tools/call run_queries,
     │                                  size-changed, update-model-context
     └─ frame of embedDashboard         sandbox="allow-scripts", no network
         └─ the dashboard               speaks to the interface only: QUERY_REQ, FILTER_SET, SIZE
```

- The interface shows `structuredContent.html` of the result, which the server checked. It never shows the arguments of the call (`ui/notifications/tool-input`), which the server did not check.
- The queries of one render leave in one call of `run_queries` (10 ms, 100 queries at most), and each gets its own answer or error.
- The frame takes the height of the dashboard, at most 5,000 px or the `maxHeight` of the client, and the interface tells the client its height.
- The theme, the language and the colors of the client (`hostContext.theme`, `locale`, `styles.variables`) are given to the dashboard, and a change of theme follows without a reload.
- One second after the viewer changes the selection, the interface tells the model what is on screen with `ui/update-model-context`: the filters and the period, then the first ten rows of each answer, 4,000 characters at most ([`describeView`](api.md#describeviewstate-answers-options)).

## In one command: `npx bi-components mcp`

The package has the server: the three tools and the resource, on any engine that follows the [contract](query-engine.md#the-contract).

```bash
npx bi-components mcp --engine https://example.com/api/queries --header "Authorization: Bearer $TOKEN"
```

It speaks over the standard input and output, as a local client starts it. In Claude Desktop, `claude_desktop_config.json`:

``` json
{ "mcpServers": { "dashboards": { "command": "npx", "args": ["bi-components", "mcp", "--engine", "https://example.com/api/queries"] } } }
```

- **The engine.** Each render sends one `POST` of `{ queries }`, as [`<source-api>`](backend.md) does, with the headers you give. At start, the server asks `{ "mode": "capabilities" }` once: the names, tables and comparisons of the engine go into `bi_components_reference`, whose reference of the tags leaves out what the engine refuses (`table` and `where` for an engine of named measures), and `show_dashboard` refuses a dashboard the engine would refuse. An engine that does not answer it still works; the model is then not told its names.
- **No engine yet?** `--csv orders.csv` queries a file with DuckDB in the process, with SQL expressions on its columns. Add `--measures measures.json` (a [file of measures](measures-and-sql.md#a-file-of-measures), in JSON) for named measures instead. DuckDB is not a dependency of the package: `npx -p bi-components -p @duckdb/node-api bi-components mcp --csv orders.csv --measures measures.json`.
- **Over HTTP**, for a client on the internet: `--port 3001` serves `http://127.0.0.1:3001/mcp`, without sessions (each `POST` is answered as JSON). Put it behind HTTPS, or a tunnel for a test, as for the example below. A request from a page of another origin is refused.
- `--script` gives the address of `bi-components-host.js` the interface loads (jsDelivr, the version of the package, by default) and `--domain` the origin of your app. `npx bi-components mcp --help` lists the options.

Who sees what is the job of the engine: the server forwards the queries with the headers it was given, after the checks of the sandbox. For rights per user, put the server in front of an engine that knows the user, or write your own server with the example below.

## Run the example

[`docs/examples/mcp-app/`](https://github.com/unytics/bi-components/tree/main/docs/examples/mcp-app) is a server in Node, with the official TypeScript SDK and DuckDB, on the orders of the other examples. Ask "show me revenue by country and by channel": the model writes a dashboard, the server checks it, and the client shows it. A click on a bar filters the other charts, and the model is told what is selected. No key is needed to run the server. It shows how to write your own server, with rights per user; without them, `npx bi-components mcp` (above) is the same server in one command.

**Try it online.** The server runs at this address, over streamable HTTP, read-only, on the public sample orders:

```
https://unytics.io/bi-components/examples/mcp-app/mcp
```

Add it in Claude or ChatGPT as a custom connector, with no authentication ([Connect it](#connect-it)), or open it with `npx @modelcontextprotocol/inspector`. Every session sees France, Germany, Italy and Spain only (`RIGHTS` in `server.mjs`): `run_queries` adds this restriction to every query. A real server takes the rights from the authentication of the session. It is [not yet checked in a client](#what-was-tested).

The parts that come from the library:

``` js
import { validateDashboard, mcpAppResource } from 'bi-components';
import { sanitizeSpec, restrictFilters } from 'bi-components/src/connectors/host-bridge.js';
import { compileSQL, validateTableSpec } from 'bi-components/src/connectors/sql_compiler.js';

// resources/read of ui://bi-components/dashboard.html
mcpAppResource({
  uri: 'ui://bi-components/dashboard.html',
  script: 'https://cdn.jsdelivr.net/npm/bi-components@1.10.0/dist/bi-components-host.js',  // pin a version
  resources: ['https://example.com/brand/bi-components-theme.css'],                      // what every dashboard gets, after layout.css
});
// -> { uri, mimeType: 'text/html;profile=mcp-app', text, _meta: { ui: { csp: { resourceDomains: ['https://cdn.jsdelivr.net', 'https://example.com'] } } } }
```

`run_queries` runs, for each query: `sanitizeSpec`, `validateTableSpec` against your tables, `restrictFilters` with the rights of the user of the MCP session, then `compileSQL`. A query outside the tables or the rights is refused, whatever the dashboard sends.

??? example "`tools.mjs`: the three tools and the resource"

    Without the SDK and without a database: those of `npx bi-components mcp`, with queries in table mode and the rights of the user. The tests of the repository call them.

    ```js title="tools.mjs"
    --8<-- "docs/examples/mcp-app/tools.mjs"
    ```

??? example "`server.mjs`: the MCP server"

    DuckDB on `orders.csv`, the resource of the interface, the three tools, over HTTP.

    ```js title="server.mjs"
    --8<-- "docs/examples/mcp-app/server.mjs"
    ```

### Run it locally

From a clone of the repository (the server imports the checks of `src/`):

```bash
cd docs/examples/mcp-app
npm install
npm start          # MCP server on http://localhost:3001/mcp
```

| Variable | |
|---|---|
| `PORT` | `3001` by default. |
| `BI_COMPONENTS_HOST` | The address of `bi-components-host.js` the interface loads, and its frames the `bi-components.js` next to it. jsDelivr, with a pinned version, by default. |
| `APP_DOMAIN` | The origin of your app, given as `_meta.ui.domain`. ChatGPT asks for it to publish an app. |
| `MCP_PATH` | The path of the endpoint: `/mcp` by default. The online server uses `/bi-components/examples/mcp-app/mcp`. |

To try the tools without a client: `npx @modelcontextprotocol/inspector`, then connect to `http://localhost:3001/mcp`.

### Connect it

Claude and ChatGPT reach a server on the internet, over HTTPS: the online one, `https://unytics.io/bi-components/examples/mcp-app/mcp`, or yours. For a test of yours, expose the local server with a tunnel (`cloudflared tunnel --url http://localhost:3001`, or `ngrok http 3001`) and use the address it gives, followed by `/mcp`.

- **Claude** (claude.ai or Claude Desktop): Settings, Connectors, Add custom connector, then the address. In a conversation, turn the connector on.
- **ChatGPT**: Settings, Apps, Advanced settings, turn developer mode on; then Create app, with the address and no authentication. In a conversation, choose the app.

Then ask: "Read the BI Components reference, then show me revenue by country and by channel for the last quarter."

The [README of the example](https://github.com/unytics/bi-components/tree/main/docs/examples/mcp-app#check-a-client) lists the steps to check a client: the dashboard, its height, a dashboard refused, the queries, the rights, what the model is told, a dashboard that tries to write in the conversation, the theme.

## Security

The dashboard is written by a model: it is untrusted code, as in the [sandbox setup](security.md). Three things are particular to MCP Apps.

**The dashboard never runs in the interface.** The interface can call `ui/message` (write in the conversation as the user), `ui/open-link`, `ui/update-model-context` (tell the model something) and any tool the client lets it call. A script of the dashboard, in the frame of `embedDashboard`, has none of these: it only has the messages of the frame, every query passes `sanitizeSpec` in the interface and then the checks of your server. A dashboard written by the author of the server may run without the nested frame; a dashboard written by a model, never.

**The server is the guard.** The interface runs in the user's browser, inside the client. `run_queries` is hidden from the model, but anyone with the developer tools can call it: it checks every query and applies the rights of the user of the session itself.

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
| The tools of the example: validation, rights, tables, bounds | Unit tests (`tests/mcp_example.test.mjs`), and the SDK client against the running server |
| The interface in a client page with the policy of the specification (`frame-src 'none'`, `resourceDomains`): the nested frames load, a click filters, the height follows, the model is told, a `ui/message` of the dashboard reaches nothing | Browser test (`tests/e2e/pages/mcp_app.html`), in Chromium, Firefox and WebKit |
| The interface driven by the `AppBridge` of `@modelcontextprotocol/ext-apps` 2.1.0 | By hand, in Chromium |
| `bi-components mcp`: initialize, the tools and the resource over stdio and HTTP, an engine of its own (capabilities, batches, headers), a CSV file with and without a file of measures | Unit tests that start the command (`tests/mcp_server.test.mjs`) |

**Not yet tested in Claude nor in ChatGPT**, neither the example nor `bi-components mcp`. What depends on the client:

1. **Frames in the frame of the client.** The dashboard is two sandboxed frames below the interface, written with `srcdoc`. Browsers do not apply `frame-src` to a `srcdoc` frame (the browser test runs with `frame-src 'none'`), so no `frameDomains` should be needed, but a client may block frames in another way, and ChatGPT says it blocks nested frames by default. A `srcdoc` frame has no origin to declare in `frameDomains`: if a client blocks it, the dashboard cannot be shown there as it is.
2. **`resourceDomains`.** The interface loads `bi-components-host.js` and the frames load `bi-components.js`, and `echarts.js` and `ssf.js` next to it, from `https://cdn.jsdelivr.net`. A frame written with `srcdoc` inherits the policy of the interface, so this origin must be allowed by the client.
3. **Calls of `run_queries`.** A client "MAY" ask the user before a call of the interface, or limit them. A dashboard makes one call per render and one per click.
4. **The length of the reference.** It is about 14,000 characters for an engine of named measures, 16,500 with everything, returned by a tool rather than written in a description.

The example's [README](https://github.com/unytics/bi-components/tree/main/docs/examples/mcp-app#check-a-client) lists the steps to check each of them in a client. This page will name the clients and their dates once they are checked.

## Not yet

- **Downloads and print** in a client. They will come with `ui/download-file`, once it is stable, as the `downloads` function of `embedDashboard`.
- **Buttons that ask the model a question** (`ui/message` from the dashboard).
- **Rights per user in `bi-components mcp`.** The command has no authentication of its own: the rights are those of the engine, for the headers it was given. The example shows rights per session.
