# A chart as a PNG image

One PNG file per chart, drawn by ECharts at twice the pixels: for a slide, a wiki or a message.

[Open live](https://unytics.io/bi-components/examples/outputs/png/) · [Open in the playground](https://unytics.io/bi-components/examples/playground/?c=outputs-png) · [Source](https://github.com/unytics/bi-components/tree/main/docs/examples/outputs/png) · [Every output](https://unytics.io/bi-components/examples/outputs/) · [Guide](https://unytics.io/bi-components/guides/outputs/)

## How it works

`<output-png include="#countries">` writes `countries.png`, 1200 pixels wide, and its alternative text. Add a chart to `include`: one more file.

The page is a dashboard on the sample orders, answered by DuckDB-WASM in the browser; the output tags come after its content. The tab of each output renders it from the answers of the page, with the code of `bi-components render`. Nothing is sent.

## Render it on a server

From the root of the repository:

```bash
npx bi-components render plan docs/examples/outputs/png/index.html --today 2026-12-01 > plan.json
# run the queries of plan.json with your engine, write answers.json
npx bi-components render docs/examples/outputs/png/index.html --answers answers.json --out out/
```

In Python, with no Node: `python docs/examples/outputs/render.py png` plans, answers with DuckDB and renders ([`render.py`](https://github.com/unytics/bi-components/tree/main/docs/examples/outputs/render.py)).

## Key files

| File | Role |
|---|---|
| `index.html` | The page: the dashboard between its two markers, then its output tags |
| `../render.py` | The server side, in Python |
