# One dashboard, every output

The dashboard of the guide with the six outputs: an email with two attachments, a Teams card, a Slack message, a Google Chat card, an Excel file and a PNG image. A tab bar shows each one.

[Open live](https://unytics.io/bi-components/examples/playground/?c=outputs-complete) · [Server side: render.py](https://github.com/unytics/bi-components/blob/main/docs/examples/outputs/render.py) · [The dashboard](https://github.com/unytics/bi-components/blob/main/docs/examples/server/conversations.py) · [Every output](https://unytics.io/bi-components/examples/outputs/) · [Guide](https://unytics.io/bi-components/guides/outputs/)

## How it works

Six output tags after the content. The detail table has `for="xlsx"`: in the Excel file, not in the dashboard. The email attaches the Excel file and the image by their ids (`attach="#data, #chart"`).

The dashboard is a recorded conversation of the [playground](https://unytics.io/bi-components/examples/code/server/), `outputs-complete`: the example server answers its queries on the sample orders, and the panel shows a tab per output, rendered from those answers with the code of `bi-components render`. Its **Code** tab shows the tags (`OUTPUTS_COMPLETE` in `conversations.py`). Nothing is sent.

## Render it on a server

From the root of the repository, in Python, with no Node: `render.py` plans the queries of the dashboard, answers them with DuckDB and renders the files.

```bash
pip install bi-components duckdb
python docs/examples/outputs/render.py complete --today 2026-12-01   # out/complete/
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
| [`conversations.py`](https://github.com/unytics/bi-components/blob/main/docs/examples/server/conversations.py) | The dashboard, `OUTPUTS_COMPLETE`, as the playground saves it |
| [`server/`](https://unytics.io/bi-components/examples/code/server/) | The example server of the playground: its Host shows the tabs of the outputs |
