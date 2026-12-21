# Slack: post an output with a webhook or a bot

`<output-slack>` writes `slack.json`: `{ text, blocks }`, a message in Block Kit. The key figures are fields, the charts are drawn by Slack (`data_visualization`), the tables are `table` blocks. No image: nothing to upload, nothing to host. Your server posts it, with a webhook or a bot.

!!! warning "Charts are experimental"
    The `data_visualization` blocks follow the documentation of Slack; their rendering in the desktop and mobile apps is not verified yet. Each chart has a text fallback in `text`, the notification. The validator says so on each `<output-slack>` with a chart (`output-experimental`).

## Two ways to deliver it

The message is the same; only the way it travels changes. `bi_components.channels` has both ([reference](../reference/python/outputs.md#channels)).

| | Webhook | Bot |
|---|---|---|
| Where | The one channel it was made for | Any channel the bot was invited to, and threads |
| Setup | A few clicks | An app to install, a token |
| Files (PNG, Excel) | No | Uploaded with the message |
| Best for | One report to one channel | Many channels, files, a company-wide setup |

## The quick way: a webhook

1. At [api.slack.com/apps](https://api.slack.com/apps), **Create New App**, **From scratch**, a name, your workspace.
2. **Incoming Webhooks**, turn it on, **Add New Webhook to Workspace**, choose the channel, **Allow**.
3. Copy the URL (`https://hooks.slack.com/services/…`) into the secrets of your server (an environment variable, a secret manager). Whoever has it posts in the channel: never in a page, a repository or a prompt.

```python
import os
from bi_components import Artifact
from bi_components.channels import SlackWebhook

result = Artifact(html=html).render(engine, outputs="slack", rights=rights_of_the_channel)
print(SlackWebhook(os.environ["SLACK_WEBHOOK_URL"]).send(result.slack))   # SendResult(ok=True, message='Sent to Slack')
```

`rights_of_the_channel` is what everyone in the channel may see: a channel is an audience, as a viewer is.

## A bot

**1. Create the app.** At [api.slack.com/apps](https://api.slack.com/apps), **Create New App**, **From a manifest**, choose the workspace, paste:

```yaml
display_information:
  name: Sales reports
features:
  bot_user:
    display_name: Sales reports
oauth_config:
  scopes:
    bot:
      - chat:write          # post in the channels the bot was invited to
      - files:write         # upload PNG images and Excel files
```

**2. Install it.** **Install to Workspace**, and accept (a workspace admin may have to approve). Copy the **Bot User OAuth Token** (`xoxb-…`) into the secrets of your server.

**3. Invite it.** In each channel: `/invite @Sales reports`. The id of a channel (`C0123…`) is at the bottom of its details (its name, then **About**).

**4. Send.**

```python
import os
from bi_components import Artifact
from bi_components.channels import Delivery, SlackBot

bot = lambda: SlackBot(os.environ["SLACK_BOT_TOKEN"], "C0123456789", name="sales")
result = Artifact(html=html).render(engine, rights=rights_of_the_channel)       # one render
for done in result.send([Delivery("slack", bot()), Delivery("png", bot())]):     # then the card and the images
    print(done.output, done.ok, done.message)
```

## Test it, and what goes wrong

Send once by hand from your server, then schedule it. The message of `SendResult` is Slack's own words, without the token or the URL:

- `not_in_channel`: invite the bot in the channel. `channel_not_found`: the id of the channel, not its name.
- `invalid_auth`, `token_revoked`: the token was copied wrong or the app was reinstalled; copy it again.
- `missing_scope`: add the scope to the manifest, then **Reinstall to Workspace**.
- `no_service` or `invalid_token` from a webhook: it was removed; make another.

## What Slack gets

- `text`: the notification and the fallback, with the title, the period and the key figures.
- A `header`, the selection as `context` (period, filters, "Data at"), the key figures as `fields` (10 per section).
- Two charts per message at most; the others become tables. 20 points per chart (the last 20 of a time series), 12 series or slices, labels of 20 characters. Bars are vertical; a doughnut is a pie.
- Tables: 20 rows by default (`max-rows`), and at most 100 rows, 20 columns and 10,000 characters across the tables of a message.
- Every text of the data is escaped (`&`, `<`, `>`), so a value never becomes a mention or a link. A link is a button, when it is an `https` address.

Check a message in the [Block Kit Builder](https://app.slack.com/block-kit-builder): the Slack tab of a page draws an approximate preview of the message; its **Code** view copies the blocks (or the whole message): paste them in the Builder for the exact rendering. The [reference](../reference/outputs.md#limits) lists every limit, with its source.

## Send it from your server

Rendering never touches the network; `bi_components.channels` is an optional sending brick, stateless, with no scheduling. Your server renders with [`Artifact.render`](../reference/python/outputs.md#outputs) and posts the `payload` of the card, on a schedule of its own or on demand. In the [playground](https://unytics.io/bi-components/examples/playground/chat/outputs-slack), **Schedule** in the header of the panel does it on its server; **Send now** runs the same render and send at once, to a destination of the server or an incoming webhook you paste (at [api.slack.com/apps](https://api.slack.com/apps), **Incoming Webhooks**, **Add New Webhook**), used for that send only.
