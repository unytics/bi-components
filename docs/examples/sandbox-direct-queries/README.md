# Direct SQL · sandbox

A dashboard written by a model with SQL expressions instead of names of measures, in a sealed frame. The page, the Host, checks each expression against the columns of the table, then runs it in its own DuckDB-WASM. The SQL it ran is shown under the controls.

[Open live](https://unytics.io/bi-components/examples/sandbox-direct-queries/). [Source](https://github.com/unytics/bi-components/tree/main/docs/examples/sandbox-direct-queries) · [All examples](https://unytics.io/bi-components/examples/)

## What it is for

When the model must write its own expressions, on a table you expose whole: the Host only lets through the columns it knows. The guide: [A model in your app](https://unytics.io/bi-components/guides/model-in-your-app/). One Host can serve many dashboards: see [Open Data Analytics](https://opendata.unytics.io), a gallery built this way.

## How it works

![The sandbox setup: the dashboard runs in a frame without network, the Host checks each query and answers it](https://unytics.io/bi-components/assets/diagrams/sandbox.svg)

1. `<source-table>` loads the orders into the DuckDB-WASM of the page; `createDuckDBEngine` wraps it.
2. `embedDashboard` puts the dashboard in a frame with no network. Each query arrives as a message.
3. The engine checks each expression, then runs it. One component is refused on purpose: its message says why.

## Run it locally

From the root of the repository:

```bash
npm ci && npm run build && npm run serve      # http://localhost:8000/docs/examples/sandbox-direct-queries/
```

## Key files

| File | Role |
|---|---|
| `index.html` | The Host, its `createDuckDBEngine`, the dashboard and the log of SQL |
| `../data/orders.csv` | The sample orders, shared by the examples |

## Swap a piece

- **Named measures**: [Named measures · sandbox](https://unytics.io/bi-components/examples/code/sandbox-semantic-layer/), where the model cannot write SQL.
