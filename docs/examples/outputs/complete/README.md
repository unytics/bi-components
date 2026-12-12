# One dashboard, every output

The dashboard of the guide with the six outputs: an email with two attachments, a Teams card, a Slack message, a Google Chat card, an Excel file and a PNG image. A tab bar shows each one.

[Open live](https://unytics.io/bi-components/examples/outputs/complete/) · [Open in the playground](https://unytics.io/bi-components/examples/playground/?c=outputs-complete) · [Source](https://github.com/unytics/bi-components/tree/main/docs/examples/outputs/complete) · [Every output](https://unytics.io/bi-components/examples/outputs/) · [Guide](https://unytics.io/bi-components/guides/outputs/)

## How it works

Six output tags after the content. The detail table has `for="xlsx"`: in the Excel file, not in the dashboard. The email attaches the Excel file and the image by their ids (`attach="#data, #chart"`).

The page is a dashboard on the sample orders, answered by DuckDB-WASM in the browser; the output tags come after its content. The tab of each output renders it from the answers of the page, with the code of `bi-components render`. Nothing is sent.

## Render it on a server

From the root of the repository:

```bash
npx bi-components render plan docs/examples/outputs/complete/index.html --today 2026-12-01 > plan.json
# run the queries of plan.json with your engine, write answers.json
npx bi-components render docs/examples/outputs/complete/index.html --answers answers.json --out out/
```

In Python, with no Node: `python docs/examples/outputs/render.py complete` plans, answers with DuckDB and renders ([`render.py`](https://github.com/unytics/bi-components/tree/main/docs/examples/outputs/render.py)).

## Key files

| File | Role |
|---|---|
| `index.html` | The page: the dashboard between its two markers, then its output tags |
| `../render.py` | The server side, in Python |
