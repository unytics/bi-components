# Sales dashboard · sandbox

The sales dashboard, as if a model had written it: it runs in a sealed frame with no network. The page, the Host, checks each query, then its own DuckDB-WASM answers. The frame never sees the file, only the rows of its queries.

It runs on your machine; the site runs the static version: [open it live](https://unytics.io/bi-components/examples/sales-dashboard/). Source: [static](https://github.com/unytics/bi-components/tree/main/docs/examples/sales-dashboard) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/sales-dashboard-sandbox) · [All examples](https://unytics.io/bi-components/examples/)

## What it is for

A dashboard you do not trust, answered in the browser: no server, and the frame cannot leak the data. The guide: [A model in your app](https://unytics.io/bi-components/guides/model-in-your-app/).

## How it works

![The sandbox setup: the dashboard runs in a frame without network, the Host checks each query and answers it](https://unytics.io/bi-components/assets/diagrams/sandbox.svg)

1. `embedDashboard` puts `dashboard.html` in a sandboxed frame. It is the marked part of the static page, copied: the same dashboard.
2. Each query of the frame reaches the page as a message; `validateTableSpec` checks it against the columns of the table.
3. `resolveQuery` runs it in the DuckDB-WASM of the page. `readUrlState` and `writeUrlState` keep the selection in the address.

## Run it locally

From the root of the repository:

```bash
npm ci && npm run build && npm run serve      # http://localhost:8000/docs/examples/sales-dashboard-sandbox/
```

## Key files

| File | Role |
|---|---|
| `index.html` | The Host: `<source-table>`, `embedDashboard`, `resolveQuery` |
| `dashboard.html` | The dashboard of the frame, the same as the static page |
