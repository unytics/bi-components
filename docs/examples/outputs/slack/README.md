# Monthly sales in Slack

Block Kit blocks for a Slack app (a bot): the key figures as fields, two native charts and a table block, with no image.

[Open live](https://unytics.io/bi-components/examples/playground/?c=outputs-slack) · [Server side: render.py](https://github.com/unytics/bi-components/blob/main/docs/examples/outputs/render.py) · [The dashboard](https://github.com/unytics/bi-components/blob/main/docs/examples/server/conversations.py) · [Every output](https://unytics.io/bi-components/examples/outputs/) · [Guide](https://unytics.io/bi-components/guides/outputs/)

## How it works

`<output-slack>` writes `slack.json`, the blocks and the text of the notification, for `chat.postMessage`. Slack draws the charts (`data_visualization`, experimental) and the table (`table` block). [Slack](https://unytics.io/bi-components/guides/outputs-slack/) gives the manifest of the app.

The dashboard is a recorded conversation of the [playground](https://unytics.io/bi-components/examples/code/server/), `outputs-slack`: the example server answers its queries on the sample orders, and the panel shows a tab per output, rendered from those answers with the code of `bi-components render`. Its **Code** tab shows the tags (`OUTPUTS_SLACK` in `conversations.py`). Nothing is sent.

## Render it on a server

From the root of the repository, in Python, with no Node: `render.py` plans the queries of the dashboard, answers them with DuckDB and renders the files.

```bash
pip install bi-components duckdb
python docs/examples/outputs/render.py slack --today 2026-12-01   # out/slack/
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
| [`conversations.py`](https://github.com/unytics/bi-components/blob/main/docs/examples/server/conversations.py) | The dashboard, `OUTPUTS_SLACK`, as the playground saves it |
| [`server/`](https://unytics.io/bi-components/examples/code/server/) | The example server of the playground: its Host shows the tabs of the outputs |
