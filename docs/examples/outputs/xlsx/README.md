# Monthly sales as an Excel file

An Excel file with a sheet per component and an About sheet; the detailed table is for the Excel file only.

[Open live](https://unytics.io/bi-components/examples/outputs/xlsx/) · [Open in the playground](https://unytics.io/bi-components/examples/playground/?c=outputs-xlsx) · [Source](https://github.com/unytics/bi-components/tree/main/docs/examples/outputs/xlsx) · [Every output](https://unytics.io/bi-components/examples/outputs/) · [Guide](https://unytics.io/bi-components/guides/outputs/)

## How it works

`<output-xlsx>` takes the key figures, the chart and the detail table. The section of the table has `for="xlsx"`: the dashboard does not show it. The file holds values and number formats, never a formula.

The page is a dashboard on the sample orders, answered by DuckDB-WASM in the browser; the output tags come after its content. The tab of each output renders it from the answers of the page, with the code of `bi-components render`. Nothing is sent.

## Render it on a server

From the root of the repository:

```bash
npx bi-components render plan docs/examples/outputs/xlsx/index.html --today 2026-12-01 > plan.json
# run the queries of plan.json with your engine, write answers.json
npx bi-components render docs/examples/outputs/xlsx/index.html --answers answers.json --out out/
```

In Python, with no Node: `python docs/examples/outputs/render.py xlsx` plans, answers with DuckDB and renders ([`render.py`](https://github.com/unytics/bi-components/tree/main/docs/examples/outputs/render.py)).

## Key files

| File | Role |
|---|---|
| `index.html` | The page: the dashboard between its two markers, then its output tags |
| `../render.py` | The server side, in Python |
