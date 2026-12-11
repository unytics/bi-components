# A live dashboard in a Claude artifact

[Source of the server on GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/server) · [Guide](../guides/conversations-and-artifacts.md)

A Claude artifact is a page of claude.ai. With the MCP server of the [MCP App example](../guides/mcp-apps.md#run-the-example) as a connector, its components ask that connector for their figures each time the page is opened, with the connection and the rights of whoever opens it. The page holds no figure: a colleague who opens a shared dashboard sees their own, and its filters and periods work.

## The page

The tags of a live dashboard, on the named measures of the server (`revenue`, `orders`, `avg_order_value`...; dimensions `country`, `channel`, `category`), and one script line at an exact version of the library. No source tag: in Claude, `bi-components.js` finds `window.claude` and sends the queries to `run_queries`.

```html
<script src="https://cdn.jsdelivr.net/npm/bi-components@1.14.0/dist/bi-components.js" defer></script>

<h1>Sales</h1>
<period-filter default="this_month"></period-filter>
<value-filter dimension="country"></value-filter>
<bi-row>
  <score-card measure="revenue"></score-card>
  <score-card measure="orders"></score-card>
  <score-card measure="avg_order_value"></score-card>
</bi-row>
<bar-chart measure="revenue" by="category"></bar-chart>
<line-chart measure="revenue" time="day"></line-chart>
```

The period follows the calendar: `this_month` is always the current month, and the data of the example end yesterday. Two dates (`default="2026-11-01, 2026-11-30"`) give a fixed period.

## The capability

The artifact declares the connector it calls, by its name in Claude, and the one tool the page uses:

```json
{"mcp":{"servers":[{"server":"Sales MCP","tools":["run_queries"]}]}}
```

`Sales MCP` stands for the name you gave the connector in Claude. Claude may ask the viewer to allow it (the page then shows "Allow"); `listTools()` only lists the declared connectors they have, and the first that has `run_queries` answers. A viewer without a connector of that name sees "None of your connectors answers run_queries...".

## Ask Claude for one

1. Add the server as a custom connector in Claude (Settings, Connectors, Add custom connector): `https://unytics.io/bi-components/examples/mcp-app/mcp`, or your own. Turn it on in the conversation.
2. Ask: "Make me a dashboard of revenue by category, with a period filter, as an artifact."
3. Claude reads `bi_components_reference`, which tells it how to write such a page: named measures first, the script line at the version of the server's package, the capability, a `<period-filter>` whose default is the relative period of the question. It writes the artifact; the page calls `run_queries`, not the model.
4. To keep it outside Claude, ask: "Save it in the application." The model calls `save_artifact` with the same HTML, and gives the address of the page the server serves, `/artifacts/{id}`, whose queries go to `/api/queries` with the rights of whoever opens it.

The artifact is not the frozen chart of the conversation: for "how did each country do this month?", the model reads the figures with `query_data` and draws them with `show_dashboard`, with no filter. See [Conversations and artifacts](../guides/conversations-and-artifacts.md).

## Limits

- The script line needs that version of `bi-components` on npm, which jsDelivr serves.
- The page uses the first declared connector that has `run_queries`; removing the connector shows no figure.
- More in [MCP Apps, A live dashboard in a Claude artifact](../guides/mcp-apps.md#a-live-dashboard-in-a-claude-artifact).
