# Sales dashboard · 1 · A

One HTML page: a CSV file loaded into DuckDB-WASM, and components that each ask for their figures with a SQL expression on the table. No server, no build.

[Open live](https://unytics.io/bi-components/examples/sales-dashboard/). Source: [static](https://github.com/unytics/bi-components/tree/main/docs/examples/sales-dashboard) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/sales-dashboard-sandbox) · [All examples](https://unytics.io/bi-components/examples/)

## What it is for

The shortest way to a dashboard: a page you can copy, with a script tag and a file. Everything a viewer sees is in the file their browser downloaded. The guides: [Your page or app](https://unytics.io/bi-components/guides/page-or-app/), [On a file](https://unytics.io/bi-components/guides/on-a-file/).

## How it works

![The static setup: the page holds the components, DuckDB-WASM answers in the browser](https://unytics.io/bi-components/assets/diagrams/static.svg)

1. `<source-table>` loads `../data/orders.csv` into DuckDB-WASM, in the browser.
2. Each component names its table and a SQL expression (`measure="sum(revenue)"`); the library writes the query. `<source-view>` adds a view written in SQL.
3. A click on a bar filters every component; the selection is in the address.

## Run it locally

From the root of the repository:

```bash
npm ci && npm run build && npm run serve      # http://localhost:8000/docs/examples/sales-dashboard/
```

## Key files

| File | Role |
|---|---|
| `index.html` | The page: the script tag, `<source-table>`, the dashboard between its two markers |
| `../data/orders.csv` | The sample orders, shared by the examples |

## Swap a piece

- **Named measures** instead of SQL: [Measures explorer](https://unytics.io/bi-components/examples/code/measures-explorer/), on `measures.json`.
- **Sandbox**: [`sales-dashboard-sandbox`](https://unytics.io/bi-components/examples/code/sales-dashboard-sandbox/) shows the same dashboard in a frame with no network.
