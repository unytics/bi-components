# Measures explorer · 1 · A

One tag, `<measures-explorer>`, explores every measure of a file of measures by every dimension: leaderboards, a detail over time, a period. DuckDB-WASM answers in the browser. No server, no build.

[Open live](https://unytics.io/bi-components/examples/measures-explorer/). [Source](https://github.com/unytics/bi-components/tree/main/docs/examples/measures-explorer) · [All examples](https://unytics.io/bi-components/examples/)

## What it is for

Name your measures once, in a file, and get an explorer for free. The same file serves the other examples. The guide: [Measures and SQL](https://unytics.io/bi-components/guides/measures-and-sql/).

## How it works

![The static setup: the page holds the components, DuckDB-WASM answers in the browser](https://unytics.io/bi-components/assets/diagrams/static.svg)

1. `<source-table>` loads `../data/orders.csv` and `../data/measures.json` into DuckDB-WASM.
2. `<measures-explorer>` reads the measures and the dimensions, and asks for each by name.
3. The view lives in the address: share it.

## Run it locally

From the root of the repository:

```bash
npm ci && npm run build && npm run serve      # http://localhost:8000/docs/examples/measures-explorer/
```

## Key files

| File | Role |
|---|---|
| `index.html` | The page: `<source-table>` and `<measures-explorer>` |
| `../data/measures.json` | The measures: their names, their SQL, their format |

## Swap a piece

- **Your server**: replace `<source-table>` by `<source-api>`; the explorer asks the same names.
