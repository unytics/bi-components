# Teams: post an output with a workflow

`<output-teams>` writes two files: `teams.json`, an Adaptive Card 1.5, and `teams.message.json`, the message that carries it, as a Teams workflow takes it. Teams draws the charts itself (`Chart.VerticalBar`, `Chart.HorizontalBar`, `Chart.Line`, `Chart.Pie`...): no image to host. A tab group becomes buttons that show one section at a time.

!!! warning "Charts on mobile are experimental"
    The charts of Adaptive Cards are drawn by Teams on the desktop and the web. Their rendering in the iOS and Android apps is not verified yet: each chart carries a text fallback. The validator says so on each `<output-teams>` with a chart (`output-experimental`).

## 1. Create the workflow

The Office 365 connectors of Teams (incoming webhooks) are retired: a channel takes a card through the **Workflows** app.

1. In the channel: **...**, **Workflows**, the template **Send webhook alerts to a channel** (or **Post to a channel when a webhook request is received**).
2. Name it, choose the team and the channel, **Add workflow**.
3. Copy the URL it gives into the secrets of your server. Whoever has it posts in the channel: never in a page, a repository or a prompt.

The workflow posts as its owner, through the Flow bot. An organization may restrict who creates workflows: ask your Teams admin.

## 2. Post the card

```python
import json, os, urllib.request
from bi_components.outputs import render_with_engine

result = render_with_engine(html, engine, "teams", rights=rights_of_the_channel)
request = urllib.request.Request(os.environ["TEAMS_WORKFLOW_URL"], data=json.dumps(result.teams.payload).encode(),
                                 headers={"Content-Type": "application/json"})
urllib.request.urlopen(request)   # 202 Accepted: the workflow runs, then posts
```

`result.teams.payload` is `teams.message.json`: `{ "type": "message", "attachments": [{ "contentType": "application/vnd.microsoft.card.adaptive", "content": card }] }`. A bot of your own (Bot Framework) sends `result.teams.card` as the same attachment.

## What Teams gets

- The title, the selection (period, filters, "Data at"), the key figures in columns, their change coloured by `good`.
- Native charts, with a text fallback each; a table (AC 1.5 `Table`) of 10 rows by default (`max-rows`), 6 columns at most.
- A card of 28 KB at most: the render refuses a larger one. Six components read well on a phone; the validator warns above.
- Texts of the data are escaped for the Markdown of Teams; a link is an `Action.OpenUrl` button when it is an `https` address.

Check a card in the [Adaptive Cards Designer](https://adaptivecards.microsoft.com/designer) (the host app: Teams): the Teams tab of a page draws an approximate preview of the message, its **Code** view copies the card (or, under **Message**, `teams.message.json`), and **Open in Adaptive Cards Designer** opens the Designer. Paste the card there for the exact rendering. The [reference](../reference/outputs.md#limits) lists every limit.

## Send from the preview

BI Components renders and never sends. A Host that passes [`send`](../reference/embed-dashboard.md) to `embedDashboard` shows **Send…** next to Preview | Code: a click gives the Host the message as rendered, and the Host sends it its own way, to a destination it configured or one the viewer chooses. In the [playground](https://unytics.io/bi-components/examples/playground/?c=outputs-teams), a dialog takes a destination of the server, or the URL of a workflow (the playground's server takes the addresses of Azure Logic Apps, `https://prod-….logic.azure.com/workflows/…`, only), and the server posts the card; the address goes to the server for that send only. To send on a schedule, render on your server with [`render_with_engine`](../reference/python.md) and post the `payload` of the card.
