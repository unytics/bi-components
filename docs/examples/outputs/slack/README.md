# Monthly sales in Slack

Block Kit blocks for a Slack app (a bot): the key figures as fields, two native charts and a table block, with no image.

[Open live](https://unytics.io/bi-components/examples/outputs/slack/) · [Open in the playground](https://unytics.io/bi-components/examples/playground/?c=outputs-slack) · [Source](https://github.com/unytics/bi-components/tree/main/docs/examples/outputs/slack) · [Every output](https://unytics.io/bi-components/examples/outputs/) · [Guide](https://unytics.io/bi-components/guides/outputs/)

## How it works

`<output-slack>` writes `slack.json`, the blocks and the text of the notification, for `chat.postMessage`. Slack draws the charts (`data_visualization`, experimental) and the table (`table` block). [Slack](https://unytics.io/bi-components/guides/outputs-slack/) gives the manifest of the app.

The page is a dashboard on the sample orders, answered by DuckDB-WASM in the browser; the output tags come after its content. The tab of each output renders it from the answers of the page, with the code of `bi-components render`. Nothing is sent.

## Render it on a server

From the root of the repository:

```bash
npx bi-components render plan docs/examples/outputs/slack/index.html --today 2026-12-01 > plan.json
# run the queries of plan.json with your engine, write answers.json
npx bi-components render docs/examples/outputs/slack/index.html --answers answers.json --out out/
```

In Python, with no Node: `python docs/examples/outputs/render.py slack` plans, answers with DuckDB and renders ([`render.py`](https://github.com/unytics/bi-components/tree/main/docs/examples/outputs/render.py)).

## Key files

| File | Role |
|---|---|
| `index.html` | The page: the dashboard between its two markers, then its output tags |
| `../render.py` | The server side, in Python |
