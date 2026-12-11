---
budget: get-started
---

# Get started

A dashboard is a few HTML tags. Each tag asks for its figures, and an engine answers. Two questions pick your setup:

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/setups.svg"
</figure>

| Setup | Who writes the dashboard | Who runs the queries | See it working |
|---|---|---|---|
| [1 · Static page](static-page.md) | You | The browser, on a file | [Sales dashboard](https://unytics.io/bi-components/examples/sales-dashboard/) |
| [2 · Your backend](backend.md) | You | A server of yours | [FastAPI](../examples/fastapi-direct.md) |
| [3 · Sandbox](sandbox.md) | A model, or your users | A server of yours | [Playground](https://unytics.io/bi-components/examples/playground/) |

A server of yours is your backend, such as FastAPI, or an MCP server: either one checks each query and applies the rights of the viewer.

## Try it in one minute

Save this as `dashboard.html` and open it in a browser:

``` html
<source-table name="orders" url="https://unytics.io/bi-components/examples/data/orders.csv" date-column="date"></source-table>
<score-card table="orders" measure="sum(revenue)" format="eur"></score-card>
<bar-chart table="orders" measure="sum(revenue)" by="country"></bar-chart>
<script src="https://unytics.io/bi-components/dist/bi-components.js" defer></script>
```

The same tags work in all three setups: only who runs the queries changes.

## Next

- Every tag, live: [Components](../components.md)
- Every example, with how it works and how it is built: [Examples](../examples/README.md)
