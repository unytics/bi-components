---
budget: guide
---

# Claude and ChatGPT

<span class="setup__tag setup__tag--accent">Who writes the tags? 3 · A model, in Claude or ChatGPT</span>

Your users ask Claude or ChatGPT, and the model writes the tags. You write no page: you give the client one MCP server. The client's sandbox isolates the code the model writes, which can only ask your server for figures, with the rights of whoever looks.

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/mcp.svg"
</figure>

**Choose it when** your users already work in Claude or ChatGPT. For a model that writes in a page of yours, your own chat or generative BI, see [A model in your app](model-in-your-app.md) and [Generative AI](generative-ai.md).

--8<-- "docs/examples/_cards/mcp-app.md"

## 1. Connect a client

The online server, `https://unytics.io/bi-components/examples/mcp-app/mcp`, is read-only, on the sample orders. To run the example server, or yours, put it behind HTTPS (a tunnel for a test) and tell it its public address:

``` bash
pip install -r docs/examples/server/requirements.txt
PUBLIC_URL=https://your-tunnel.example/mcp uvicorn server:app --app-dir docs/examples/server --port 8080
```

Your own server is one call of the Python package, `create_mcp_server(engine, caller=...)` of `bi_components.mcp` (`pip install "bi-components[mcp]"`), on your engine: `caller(request)` gives the `Caller` of each tool call (the rights of the person, their stores), `tools` lists the tools of the package and yours (`HostTool`), `run_queries` (for the Claude artifacts) is always there and `save_artifact` with `artifact_url`, and `instructions` what the model must know of your data: [An MCP server](../reference/python/conversation.md#mcp).

Then add the address in the client:

- **Claude**: Settings, Connectors, Add custom connector. Turn it on in the conversation.
- **ChatGPT**: Settings, Apps, Advanced settings, developer mode, then Create app, with no authentication.

Tested in Claude on 11 December 2026, through the connector of [Open Data Analytics](https://opendata.unytics.io), a server built on the same package: Claude wrote a live artifact, then saved it with `save_artifact`, and the dashboard is now [a public page](https://opendata.unytics.io/artifacts/paris-prix-m2-petits-grands-2025/). Not yet tested in ChatGPT. The browser tests also run the visual of the thread in a stand-in client: [What was tested](../reference/mcp-server.md#what-was-tested).

## 2. Frozen figures in the thread

Ask "How did each country do this month? Show it in a chart." The model reads the figures with `query_data`, writes its answer from them, then draws them with `show_dashboard`. The server writes the rows it computed into the HTML it returns, and the client keeps that result with the conversation:

``` html
<bar-chart table="q_9250f54d" by="country" measure="revenue"></bar-chart>
```

Reopened tomorrow, the chart shows the figures the model read. It asks for nothing, and has no filter.

## 3. Live dashboards: a Claude artifact

Ask "Make it a dashboard I can explore, as an artifact." Claude writes a page of its own: the tags on named measures, and one script line at the version of the server's package.

``` html
<script src="https://cdn.jsdelivr.net/npm/bi-components@1.24.0/dist/bi-components.js" defer></script>
<period-filter default="this_month"></period-filter>
<value-filter dimension="country"></value-filter>
<bi-row>
  <score-card measure="revenue"></score-card>
  <score-card measure="orders"></score-card>
</bi-row>
<bar-chart measure="revenue" by="category"></bar-chart>
```

No source tag: in Claude, `bi-components.js` finds `window.claude` and sends each query to `run_queries`, through the connector of whoever opens the page. A colleague who opens a shared dashboard sees their own rows. The artifact declares that connector, by its name in Claude, and the one tool it calls: `{"mcp":{"servers":[{"server":"Sales MCP","tools":["run_queries"]}]}}`.

In an artifact, your server answers every query: `<source-table>` does not load there, since Claude's page cannot download DuckDB-WASM, and the page calls no engine directly.

"Save it in the application" calls `save_artifact`: the same HTML becomes a page of your app, `/artifacts/{id}`, in a sandboxed frame, whose queries go to `/api/queries` of the same server.

## Who checks what

| Check | The client | Your MCP server |
|---|---|---|
| The model's code reaches no network, page nor cookies | its sandbox | |
| A visual of the thread shows results of `query_data` only | | yes |
| Each query is rebuilt from names it knows | | yes |
| The rights | | of the MCP session, or of the viewer |
| Answers capped: 2,000 rows, 256 KB | | yes |

## Go further

| To | See |
|---|---|
| The tools, the resource and their limits | [How it works](../reference/mcp-server.md#how-it-works) |
| The artifact: capability, errors, saved pages | [Claude artifacts](../reference/claude-artifacts.md) |
| What depends on the client, and what is tested | [What was tested](../reference/mcp-server.md#what-was-tested) |
| The same tools in your own chat: the playground | [A conversational app](chat-kit.md) |
| Run the example server, swap its engine or its model | [Playground · 2 · B](../examples/code/server.md) |
| Saved dashboards, published as a gallery | [Open Data Analytics](https://opendata.unytics.io) |
