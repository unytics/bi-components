# Monthly sales by email

An email of tables, as mail clients draw them: the key figures, two charts as PNG images, the detail table, and two files attached.

[Open live](https://unytics.io/bi-components/examples/playground/?c=outputs-email) · [Server side: render.py](https://github.com/unytics/bi-components/blob/main/docs/examples/outputs/render.py) · [The dashboard](https://github.com/unytics/bi-components/blob/main/docs/examples/server/conversations.py) · [Every output](https://unytics.io/bi-components/examples/outputs/) · [Guide](https://unytics.io/bi-components/guides/outputs/)

## How it works

`<output-email>` takes `#kpis, #charts, #categories` and attaches `#data` (an `<output-xlsx>`) and `#chart` (an `<output-png>`). The charts are images inside the email (`cid:`), drawn by ECharts at twice the pixels. The `.eml` opens in Outlook, Apple Mail or Thunderbird.

The dashboard is a recorded conversation of the [playground](https://unytics.io/bi-components/examples/code/server/), `outputs-email`: the example server answers its queries on the sample orders, and the panel shows a tab per output, rendered from those answers with the code of `bi-components render`. Its **Code** tab shows the tags (`OUTPUTS_EMAIL` in `conversations.py`). Nothing is sent.

## Render it on a server

From the root of the repository, in Python, with no Node: `render.py` plans the queries of the dashboard, answers them with DuckDB and renders the files.

```bash
pip install bi-components duckdb
python docs/examples/outputs/render.py email --today 2026-12-01   # out/email/
```

In Node, with the dashboard saved as `page.html` (the **Code** tab of the playground):

```bash
npx bi-components render plan page.html --today 2026-12-01 > plan.json
# run the queries of plan.json with your engine, write answers.json
npx bi-components render page.html --answers answers.json --out out/
```

## Key files

| File | Role |
|---|---|
| [`render.py`](https://github.com/unytics/bi-components/blob/main/docs/examples/outputs/render.py) | The server side, in Python: plan, answer with DuckDB, render, write |
| [`conversations.py`](https://github.com/unytics/bi-components/blob/main/docs/examples/server/conversations.py) | The dashboard, `OUTPUTS_EMAIL`, as the playground saves it |
| [`server/`](https://unytics.io/bi-components/examples/code/server/) | The example server of the playground: its Host shows the tabs of the outputs |
