# An MCP App, in Claude or ChatGPT

<span class="setup__tag">3 · Sandbox</span>

[Source on GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/mcp-app) · [Guide](../guides/mcp-apps.md)

An MCP server whose answers are dashboards, drawn in the conversation by clients of [MCP Apps](https://modelcontextprotocol.io/docs/extensions/apps). Ask "show me revenue by country and by channel": the model writes a dashboard, the server checks it, and the client shows it. A click on a bar filters the other charts, and the model is told what is selected.

It is a server in Node, with the official TypeScript SDK and DuckDB, on the orders of the other examples. It needs a client on the other side, Claude or ChatGPT. No key is needed to run the server.

**Try it online.** The server runs at this address, over streamable HTTP, read-only, on the public sample orders:

```
https://unytics.io/bi-components/examples/mcp-app/mcp
```

Add it in Claude or ChatGPT as a custom connector, with no authentication ([Connect it](#connect-it)), or open it with `npx @modelcontextprotocol/inspector`. Every session sees France, Germany, Italy and Spain only.

**Not yet checked in a client.** The interface is tested against the specification, its SDK and a browser page that plays the client, with the policy the specification asks for. This page will show a dashboard in Claude or ChatGPT once a client is checked: see [What was tested](../guides/mcp-apps.md#what-was-tested).

Without rights per user, `npx bi-components mcp` is the same server in one command, on your engine or a CSV file: see [In one command](../guides/mcp-apps.md#in-one-command-npx-bi-components-mcp). This example shows how to write your own.

Open WebUI renders MCP Apps too, but asks the user to confirm each call of a tool by the interface, so each render of a dashboard: for Open WebUI, see [A dashboard in Open WebUI](open-webui.md).

## The tools

| Tool | Called by | |
|---|---|---|
| `bi_components_reference` | The model | The tags and attributes of BI Components, the tables and columns it may query, and the rules of the frame. |
| `show_dashboard` | The model | Checks the HTML the model wrote. A dashboard with errors goes back to the model; one that passed is shown by the interface, in the conversation. |
| `run_queries` | The interface only | Answers the queries of the dashboard, with DuckDB, within the rights of the user. |

The user of every session sees France, Germany, Italy and Spain only (`RIGHTS` in `server.mjs`): `run_queries` adds this restriction to every query. A real server takes the rights from the authentication of the session.

## The code

The three tools and the resource, without the SDK and without a database: those of `npx bi-components mcp`, with queries in table mode and the rights of the user. The tests of the repository call them.

```js title="tools.mjs"
--8<-- "docs/examples/mcp-app/tools.mjs"
```

The MCP server: DuckDB on `orders.csv`, the resource of the interface, the three tools, over HTTP.

```js title="server.mjs"
--8<-- "docs/examples/mcp-app/server.mjs"
```

## Run it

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

## Connect it

Claude and ChatGPT reach a server on the internet, over HTTPS: the online one, `https://unytics.io/bi-components/examples/mcp-app/mcp`, or yours. For a test of yours, expose the local server with a tunnel (`cloudflared tunnel --url http://localhost:3001`, or `ngrok http 3001`) and use the address it gives, followed by `/mcp`.

- **Claude** (claude.ai or Claude Desktop): Settings, Connectors, Add custom connector, then the address. In a conversation, turn the connector on.
- **ChatGPT**: Settings, Apps, Advanced settings, turn developer mode on; then Create app, with the address and no authentication. In a conversation, choose the app.

Then ask: "Read the BI Components reference, then show me revenue by country and by channel for the last quarter."

The [README of the example](https://github.com/unytics/bi-components/tree/main/docs/examples/mcp-app#check-a-client) lists the steps to check a client: the dashboard, its height, a dashboard refused, the queries, the rights, what the model is told, a dashboard that tries to write in the conversation, the theme.
