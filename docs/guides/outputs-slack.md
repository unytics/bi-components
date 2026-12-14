# Slack: post an output with a bot

`<output-slack>` writes `slack.json`: `{ text, blocks }`, a message in Block Kit. The key figures are fields, the charts are drawn by Slack (`data_visualization`), the tables are `table` blocks. No image: nothing to upload, nothing to host. Your server posts it with the token of a Slack app, its bot.

!!! warning "Charts are experimental"
    The `data_visualization` blocks follow the documentation of Slack; their rendering in the desktop and mobile apps is not verified yet. Each chart has a text fallback in `text`, the notification. The validator says so on each `<output-slack>` with a chart (`output-experimental`).

## 1. Create the app

At [api.slack.com/apps](https://api.slack.com/apps), **Create New App**, **From a manifest**, choose the workspace, paste:

```yaml
display_information:
  name: Sales reports
  description: Posts the dashboards of BI Components
features:
  bot_user:
    display_name: Sales reports
    always_online: false
oauth_config:
  scopes:
    bot:
      - chat:write          # post in the channels the bot was invited to
settings:
  org_deploy_enabled: false
  socket_mode_enabled: false
  token_rotation_enabled: false
```

Add `chat:write.public` only if the bot must post in public channels it was not invited to.

## 2. Install it

1. **Install to Workspace**, and accept. A workspace admin may have to approve the app.
2. Copy the **Bot User OAuth Token** (`xoxb-...`) into the secrets of your server. Never in a page, a repository or a prompt.
3. In the channel: `/invite @Sales reports`.

## 3. Post the message

```python
import json, os, urllib.request
from bi_components.outputs import render_with_engine

result = render_with_engine(html, engine, "slack", rights=rights_of_the_channel)
body = {**result.slack.payload, "channel": "C0123456789"}   # the id of the channel
request = urllib.request.Request("https://slack.com/api/chat.postMessage", data=json.dumps(body).encode(),
    headers={"Authorization": f"Bearer {os.environ['SLACK_BOT_TOKEN']}", "Content-Type": "application/json; charset=utf-8"})
answer = json.load(urllib.request.urlopen(request))
assert answer["ok"], answer.get("error")
```

From Node, post `slack.json` the same way, with the `channel` added. `rights_of_the_channel` is what everyone in the channel may see: a channel is an audience, as a viewer is.

## What Slack gets

- `text`: the notification and the fallback, with the title, the period and the key figures.
- A `header`, the selection as `context` (period, filters, "Data at"), the key figures as `fields` (10 per section).
- Two charts per message at most; the others become tables. 20 points per chart (the last 20 of a time series), 12 series or slices, labels of 20 characters. Bars are vertical; a doughnut is a pie.
- Tables: 20 rows by default (`max-rows`), and at most 100 rows, 20 columns and 10,000 characters across the tables of a message.
- Every text of the data is escaped (`&`, `<`, `>`), so a value never becomes a mention or a link. A link is a button, when it is an `https` address.

Check a message in the [Block Kit Builder](https://app.slack.com/block-kit-builder): the Slack tab of a page draws an approximate preview of the message; its **Code** view copies the blocks (or the whole message), and **Open in Block Kit Builder** opens the Builder with them already in (in the fragment of its address, as the links of Slack's documentation do). The [reference](../reference/outputs.md#limits) lists every limit, with its source.

## Send from the preview

BI Components renders and never sends. A Host that passes [`send`](../reference/embed-dashboard.md) to `embedDashboard` shows **Send…** next to Preview | Code: a click gives the Host the message as rendered, and the Host sends it its own way, to a destination it configured or one the viewer chooses. In the [playground](https://unytics.io/bi-components/examples/playground/?c=outputs-slack), a dialog takes a destination of the server, or an incoming webhook (at [api.slack.com/apps](https://api.slack.com/apps), **Incoming Webhooks**, **Add New Webhook**), and the server posts the card; the address goes to the server for that send only. To send on a schedule, render on your server with [`render_with_engine`](../reference/python.md) and post the `payload` of the card.
