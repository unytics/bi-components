# Monthly sales in Microsoft Teams

An Adaptive Card 1.5 with native charts: three key figures, then a tab group drawn as buttons that show one section at a time.

[Open live](https://unytics.io/bi-components/examples/outputs/teams/) · [Open in the playground](https://unytics.io/bi-components/examples/playground/?c=outputs-teams) · [Source](https://github.com/unytics/bi-components/tree/main/docs/examples/outputs/teams) · [Every output](https://unytics.io/bi-components/examples/outputs/) · [Guide](https://unytics.io/bi-components/guides/outputs/)

## How it works

`<output-teams>` writes `teams.json` (the card) and `teams.message.json` (the message a Teams workflow posts). Teams draws the charts itself (`Chart.HorizontalBar`, `Chart.Pie`); on its mobile apps they are experimental, each with a text fallback. [Teams](https://unytics.io/bi-components/guides/outputs-teams/) says how to post it.

The page is a dashboard on the sample orders, answered by DuckDB-WASM in the browser; the output tags come after its content. The tab of each output renders it from the answers of the page, with the code of `bi-components render`. Nothing is sent.

## Render it on a server

From the root of the repository:

```bash
npx bi-components render plan docs/examples/outputs/teams/index.html --today 2026-12-01 > plan.json
# run the queries of plan.json with your engine, write answers.json
npx bi-components render docs/examples/outputs/teams/index.html --answers answers.json --out out/
```

In Python, with no Node: `python docs/examples/outputs/render.py teams` plans, answers with DuckDB and renders ([`render.py`](https://github.com/unytics/bi-components/tree/main/docs/examples/outputs/render.py)).

## Key files

| File | Role |
|---|---|
| `index.html` | The page: the dashboard between its two markers, then its output tags |
| `../render.py` | The server side, in Python |
