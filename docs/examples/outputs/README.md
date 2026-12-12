# One dashboard, every output

One HTML document holds a dashboard and, after it, one output tag per channel: an email, a Microsoft Teams card, a Slack message, a Google Chat card, an Excel file, PNG images. Each example below is a page of the site, answered in your browser: its tabs show what each output would send. On a server, `bi-components render` writes the same files. BI Components renders them and never sends them: your server does, with its own secrets.

![One document, its plan, your engine, the render, six outputs](../../assets/diagrams/outputs.svg)

| Example | What it shows | |
|---|---|---|
| [Every output](https://unytics.io/bi-components/examples/outputs/complete/) | The six outputs from one dashboard, with the tab bar | [Code](../code/outputs-complete.md) · [Playground](https://unytics.io/bi-components/examples/playground/?c=outputs-complete) |
| [Email](https://unytics.io/bi-components/examples/outputs/email/) | Tables, two charts as images, the Excel file and a chart attached | [Code](../code/outputs-email.md) · [Playground](https://unytics.io/bi-components/examples/playground/?c=outputs-email) |
| [Teams](https://unytics.io/bi-components/examples/outputs/teams/) | An Adaptive Card with native charts, a tab group as buttons | [Code](../code/outputs-teams.md) · [Playground](https://unytics.io/bi-components/examples/playground/?c=outputs-teams) |
| [Slack](https://unytics.io/bi-components/examples/outputs/slack/) | Key figures, two native charts, a table | [Code](../code/outputs-slack.md) · [Playground](https://unytics.io/bi-components/examples/playground/?c=outputs-slack) |
| [Google Chat](https://unytics.io/bi-components/examples/outputs/chat/) | Key figures, text bars, collapsible sections | [Code](../code/outputs-chat.md) · [Playground](https://unytics.io/bi-components/examples/playground/?c=outputs-chat) |
| [Excel](https://unytics.io/bi-components/examples/outputs/xlsx/) | A sheet per component, a detail for the file only | [Code](../code/outputs-xlsx.md) · [Playground](https://unytics.io/bi-components/examples/playground/?c=outputs-xlsx) |
| [PNG](https://unytics.io/bi-components/examples/outputs/png/) | One chart as an image | [Code](../code/outputs-png.md) · [Playground](https://unytics.io/bi-components/examples/playground/?c=outputs-png) |

## How it works

1. Each page loads the sample orders in DuckDB-WASM, with the file of measures of the examples, and draws the dashboard.
2. Its output tags draw nothing in the dashboard. Their tabs render each output from the answers of the page, for the default selection: the filters at their defaults, the period frozen (`last_month`).
3. Each tab shows the result, what the channel simplifies or refuses, the size against the limit of the channel, and the files to download.

The playground holds the same dashboards in recorded conversations: the panel shows the same tabs, and the Host of the page saves the files the sandboxed dashboard renders.

## On a server

`render.py` is the server side in Python: it plans the queries of a page, answers them with DuckDB on the orders, renders and writes the files. The Python package carries the renderer: no Node.

```bash
pip install bi-components duckdb
python docs/examples/outputs/render.py complete      # out/complete/: email.eml, teams.json, slack.json...
```

In Node: `npx bi-components render plan page.html`, run the queries, then `npx bi-components render page.html --answers answers.json`. The [guide](../../guides/outputs.md) says what a delivery does around it, and the [reference](../../reference/outputs.md) lists every attribute and limit.

## Run them locally

From the root of the repository:

```bash
npm ci && npm run build && python3 -m http.server 8000   # http://localhost:8000/docs/examples/outputs/complete/
```
