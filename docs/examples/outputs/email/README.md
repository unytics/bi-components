# Monthly sales by email

An email of tables, as mail clients draw them: the key figures, two charts as PNG images, the detail table, and two files attached.

[Open live](https://unytics.io/bi-components/examples/outputs/email/) · [Open in the playground](https://unytics.io/bi-components/examples/playground/?c=outputs-email) · [Source](https://github.com/unytics/bi-components/tree/main/docs/examples/outputs/email) · [Every output](https://unytics.io/bi-components/examples/outputs/) · [Guide](https://unytics.io/bi-components/guides/outputs/)

## How it works

`<output-email>` takes `#kpis, #charts, #categories` and attaches `#data` (an `<output-xlsx>`) and `#chart` (an `<output-png>`). The charts are images inside the email (`cid:`), drawn by ECharts at twice the pixels. The `.eml` opens in Outlook, Apple Mail or Thunderbird.

The page is a dashboard on the sample orders, answered by DuckDB-WASM in the browser; the output tags come after its content. The tab of each output renders it from the answers of the page, with the code of `bi-components render`. Nothing is sent.

## Render it on a server

From the root of the repository:

```bash
npx bi-components render plan docs/examples/outputs/email/index.html --today 2026-12-01 > plan.json
# run the queries of plan.json with your engine, write answers.json
npx bi-components render docs/examples/outputs/email/index.html --answers answers.json --out out/
```

In Python, with no Node: `python docs/examples/outputs/render.py email` plans, answers with DuckDB and renders ([`render.py`](https://github.com/unytics/bi-components/tree/main/docs/examples/outputs/render.py)).

## Key files

| File | Role |
|---|---|
| `index.html` | The page: the dashboard between its two markers, then its output tags |
| `../render.py` | The server side, in Python |
