---
budget: get-started
---

# Get started

A dashboard is a few HTML tags. Each tag asks for its figures, and an engine answers. Two questions, each on its own, pick your setup.

## Who writes the tags?

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/who-writes.svg"
</figure>

| Answer | Read |
|---|---|
| 1 · You | [Static page](static-page.md), [Your backend](backend.md) |
| 2 · A model or your users, in your app | [Sandbox](sandbox.md) |
| 3 · A model, in Claude or ChatGPT | [Claude and ChatGPT](claude-chatgpt.md) |

## Who answers the queries?

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/who-answers.svg"
</figure>

| Answer | Read |
|---|---|
| A · The browser, on a file | [Static page](static-page.md) |
| B · Your server, in front of a SQL warehouse or a semantic layer | [Your backend](backend.md), [Your metrics engine](query-engine.md) |
| C · A hosted engine: Supabase, Cube | [Connect Cube, MetricFlow, dbt, Supabase](connect.md) |

In Claude, your MCP server answers every query: the page can neither load DuckDB-WASM nor call an engine.

## See it working

| Who writes · answers | A · A file | B · Your server | C · Hosted |
|---|---|---|---|
| 1 · You | [Sales dashboard](../examples/code/sales-dashboard.md) | [FastAPI](../examples/fastapi-direct.md), [Cube](../examples/code/cube.md) | [Supabase](../examples/code/supabase.md), [Cube](../examples/cube.md) |
| 2 · A model in your app | [Open Data Analytics](https://opendata.unytics.io) | [Playground](../examples/code/server.md) | [Supabase](../examples/code/supabase-sandbox.md), [Cube](../examples/code/cube-sandbox.md) |
| 3 · Claude, ChatGPT | | [MCP App](../reference/mcp-apps.md#run-the-example), [Claude artifact](../examples/claude-artifact.md) | |

## Try it in one minute

You write the page, the browser answers from a file. Save this as `dashboard.html` and open it in a browser:

``` html
<source-table name="orders" url="https://unytics.io/bi-components/examples/data/orders.csv" date-column="date"></source-table>
<score-card table="orders" measure="sum(revenue)" format="eur"></score-card>
<bar-chart table="orders" measure="sum(revenue)" by="country"></bar-chart>
<script src="https://unytics.io/bi-components/dist/bi-components.js" defer></script>
```

The same tags work with every answer: only the source tag changes, and Claude needs none.

## Next

- Every tag, live: [Components](../components.md)
- Every example, with how it works and how it is built: [Examples](../examples/README.md)
