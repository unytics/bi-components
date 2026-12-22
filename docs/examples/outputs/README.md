# One dashboard, every output

One HTML document holds a dashboard and, after it, one output tag per channel: an email, a Microsoft Teams card, a Slack message, a Google Chat card, an Excel file, PNG images. Each example below is a conversation of the playground: its panel shows the dashboard and a tab per output, with what each would send. On a server, `bi-components render` writes the same files. Rendering never touches the network: your server sends, with its own secrets (`bi_components.channels` is an optional, stateless brick for it, with no scheduling).

![One document, its plan, your engine, the render, six outputs](../../assets/diagrams/outputs.svg)

| Example | What it shows | |
|---|---|---|
| [Every output](https://unytics.io/bi-components/examples/playground/chat/outputs-complete) | The six outputs from one dashboard, with the tab bar | [Code](../code/outputs-complete.md) |
| [Email](https://unytics.io/bi-components/examples/playground/chat/outputs-email) | Tables, two charts as images, the Excel file and a chart attached | [Code](../code/outputs-email.md) |
| [Teams](https://unytics.io/bi-components/examples/playground/chat/outputs-teams) | An Adaptive Card with native charts, a tab group as buttons | [Code](../code/outputs-teams.md) |
| [Slack](https://unytics.io/bi-components/examples/playground/chat/outputs-slack) | Key figures, two native charts, a table | [Code](../code/outputs-slack.md) |
| [Google Chat](https://unytics.io/bi-components/examples/playground/chat/outputs-google-chat) | Key figures, text bars, collapsible sections | [Code](../code/outputs-google-chat.md) |
| [Excel](https://unytics.io/bi-components/examples/playground/chat/outputs-xlsx) | A sheet per component, a detail for the file only | [Code](../code/outputs-xlsx.md) |
| [PNG](https://unytics.io/bi-components/examples/playground/chat/outputs-png) | One chart as an image | [Code](../code/outputs-png.md) |
| [Commentary](https://unytics.io/bi-components/examples/playground/chat/outputs-commentary) | A `<bi-markdown>` text with its `<bi-value>` figures, in the email, Teams, Slack and Google Chat | [Text](../../reference/components.md#text) |
| [Why did revenue move?](https://unytics.io/bi-components/examples/playground/chat/outputs-script) | A script that splits a change into its causes, asks the next question, and writes the conclusion and the subject of the email | [Script](../../guides/outputs.md#dashboard-script) |

## How it works

1. Each dashboard is a recorded conversation of the [playground](../code/server.md): the example server answers its queries on the sample orders.
2. Its output tags draw nothing in the dashboard. The panel shows a tab per output, rendered from the answers of the dashboard for the default selection: the filters at their defaults, the period frozen (`last_month`).
3. Each tab shows the output first, what the channel simplifies or refuses, the size against the limit of the channel, and the files to download. The Host of the playground saves the files the sandboxed dashboard renders.

## On a server

`render.py` is the server side in Python: it plans the queries of the dashboard of a conversation, answers them with DuckDB on the orders, renders and writes the files. The Python package carries the renderer: no Node.

```bash
pip install bi-components duckdb
python docs/examples/outputs/render.py complete      # out/complete/: email.eml, teams.json, slack.json...
python docs/examples/outputs/render.py commentary    # out/commentary/: the text and its figures in each message
```

In Node: `npx bi-components render plan page.html`, run the queries, then `npx bi-components render page.html --answers answers.json`. The [guide](../../guides/outputs.md) says what a delivery does around it, and the [reference](../../reference/outputs.md) lists every attribute and limit.

## Run them locally

The playground runs on your machine: [the example server](../code/server.md).
