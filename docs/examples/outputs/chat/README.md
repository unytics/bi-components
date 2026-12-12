# Monthly sales in Google Chat

A Google Chat card (cardsV2), text only: the key figures, the charts as text bars, a tab group as collapsible sections.

[Open live](https://unytics.io/bi-components/examples/outputs/chat/) · [Open in the playground](https://unytics.io/bi-components/examples/playground/?c=outputs-chat) · [Source](https://github.com/unytics/bi-components/tree/main/docs/examples/outputs/chat) · [Every output](https://unytics.io/bi-components/examples/outputs/) · [Guide](https://unytics.io/bi-components/guides/outputs/)

## How it works

`<output-chat>` writes `chat.json`, the body a webhook of a space takes. Google Chat draws no chart and takes no image here: a bar chart becomes ten text bars at most. [Google Chat](https://unytics.io/bi-components/guides/outputs-google-chat/) says how to post it.

The page is a dashboard on the sample orders, answered by DuckDB-WASM in the browser; the output tags come after its content. The tab of each output renders it from the answers of the page, with the code of `bi-components render`. Nothing is sent.

## Render it on a server

From the root of the repository:

```bash
npx bi-components render plan docs/examples/outputs/chat/index.html --today 2026-12-01 > plan.json
# run the queries of plan.json with your engine, write answers.json
npx bi-components render docs/examples/outputs/chat/index.html --answers answers.json --out out/
```

In Python, with no Node: `python docs/examples/outputs/render.py chat` plans, answers with DuckDB and renders ([`render.py`](https://github.com/unytics/bi-components/tree/main/docs/examples/outputs/render.py)).

## Key files

| File | Role |
|---|---|
| `index.html` | The page: the dashboard between its two markers, then its output tags |
| `../render.py` | The server side, in Python |
