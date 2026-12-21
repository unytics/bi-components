# Monthly sales in Google Chat

A Google Chat card (cardsV2), text only: the key figures, the charts as text bars, a tab group as collapsible sections.

[Open live](https://unytics.io/bi-components/examples/playground/chat/outputs-google-chat) · [Server side: render.py](https://github.com/unytics/bi-components/blob/main/docs/examples/outputs/render.py) · [The dashboard](https://github.com/unytics/bi-components/blob/main/docs/examples/server/record.py) · [Every output](https://unytics.io/bi-components/examples/outputs/) · [Guide](https://unytics.io/bi-components/guides/outputs/)

## How it works

`<output-google-chat>` writes `google_chat.json`, the body a webhook of a space takes. Google Chat draws no chart and takes no image here: a bar chart becomes ten text bars at most. [Google Chat](https://unytics.io/bi-components/guides/outputs-google-chat/) says how to post it.

The dashboard is a recorded conversation of the [playground](https://unytics.io/bi-components/examples/code/server/), `outputs-google-chat`: the example server answers its queries on the sample orders, and the panel shows a tab per output, rendered from those answers with the code of `bi-components render`. Its **Code** tab shows the tags (`OUTPUTS_GOOGLE_CHAT` in `record.py`, recorded in `data/`). Nothing is sent.

## Render it on a server

From the root of the repository, in Python, with no Node: `render.py` plans the queries of the dashboard, answers them with DuckDB and renders the files.

```bash
pip install bi-components duckdb
python docs/examples/outputs/render.py google-chat --today 2026-12-01   # out/google-chat/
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
| [`record.py`](https://github.com/unytics/bi-components/blob/main/docs/examples/server/record.py) | The dashboard, `OUTPUTS_GOOGLE_CHAT`, as the playground saves it |
| [`server/`](https://unytics.io/bi-components/examples/code/server/) | The example server of the playground: its Host shows the tabs of the outputs |
