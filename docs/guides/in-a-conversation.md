---
budget: guide
---

# In a conversation

Give an assistant one MCP server, and "how did each country do in November?" is answered with figures the model read, drawn in the conversation. Ask for a dashboard to explore, and you get a live one, on data your server checks for whoever opens it. The same server works in Claude, ChatGPT and any client of [MCP Apps](https://modelcontextprotocol.io/docs/extensions/apps), and the playground shows it in your own page.

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/playground.svg"
</figure>

**Choose it when** your users already work in an assistant, or you build a chat whose answers carry figures. For a dashboard a model writes in your app, without a conversation, the [Generative AI](generative-ai.md) guide is enough.

--8<-- "docs/examples/_cards/playground.md"

## 1. Frozen figures in the thread

The model reads the figures with `query_data`, writes its answer from them, then draws them with `show_dashboard`. The server writes the rows it computed into the HTML it returns (`table="q_..."`), and the client keeps that result with the conversation: reopened tomorrow, the chart shows the figures the model read. Nothing in it asks the engine again, and nothing in it is a filter.

``` html
<bar-chart table="q_9250f54d" by="country" measure="revenue"></bar-chart>
```

## 2. Live dashboards apart

When the person asks for a dashboard to explore, the model writes named measures and filters, without `q_` results: a Claude artifact, or an artifact of your page. Its queries go to your server (`run_queries`, or your API) with the rights of whoever opens it, so one dashboard shows each viewer their own rows. `save_artifact` keeps it as a page of your application.

## 3. Connect a client

Run the example server, or yours, over HTTPS (a tunnel for a test), then add its address:

- **Claude**: Settings, Connectors, Add custom connector.
- **ChatGPT**: Settings, Apps, developer mode, then Create app, with no authentication.

The online server is `https://unytics.io/bi-components/examples/mcp-app/mcp`, read-only, on the sample orders. Ask "How did each country do this month? Show it in a chart", then "Make it a dashboard I can explore". Not yet checked in Claude nor ChatGPT: the steps to check a client are in [CONTRIBUTING](https://github.com/unytics/bi-components/blob/main/CONTRIBUTING.md#check-an-mcp-client).

## What keeps it safe

The HTML a model writes never runs in the interface of the client: it runs one frame below, in the sandbox of `embedDashboard`, with no network, and cannot write in the conversation. Every query is rebuilt on the server from names it knows, and read with the rights of the MCP session or of the viewer. Answers are capped: 2,000 rows and 256 KB. Detail: [Security](../reference/mcp-apps.md#security).

## Go further

| To | See |
|---|---|
| The tools, the resource and their limits | [How it works](../reference/mcp-apps.md#how-it-works) |
| A live dashboard in a Claude artifact | [Claude artifact](../reference/mcp-apps.md#a-live-dashboard-in-a-claude-artifact) |
| The playground: who loads what, who runs the queries | [Conversations and artifacts](../reference/conversations-and-artifacts.md) |
| Run the example server, swap its engine or its model | [Playground · sandbox](../examples/code/server.md) |
| What was tested, and what is not yet | [What was tested](../reference/mcp-apps.md#what-was-tested) |
| Saved dashboards, published as a gallery | [Open Data Analytics](https://opendata.unytics.io): each one an HTML file kept in Git, shown in a sandboxed frame |
