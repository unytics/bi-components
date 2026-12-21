# Teams: post an output with a workflow or a bot

`<output-teams>` writes two files: `teams.json`, an Adaptive Card 1.5, and `teams.message.json`, the message that carries it, as a Teams workflow takes it. Teams draws the charts itself (`Chart.VerticalBar`, `Chart.HorizontalBar`, `Chart.Line`, `Chart.Pie`...): no image to host. A tab group becomes buttons that show one section at a time.

!!! warning "Charts on mobile are experimental"
    The charts of Adaptive Cards are drawn by Teams on the desktop and the web. Their rendering in the iOS and Android apps is not verified yet: each chart carries a text fallback. The validator says so on each `<output-teams>` with a chart (`output-experimental`).

## Two ways to deliver it

The card is the same; only the way it travels changes. `bi_components.channels` has both ([reference](../reference/python/outputs.md#channels)).

| | Workflow (webhook) | Bot |
|---|---|---|
| Where | The one channel of the workflow | Any team, channel or chat the bot was added to |
| Setup | A few clicks in Teams | An app registration in Azure, a Teams app to install |
| Posts as | The owner of the workflow, through the Flow bot | Your bot, with its name and icon |
| Best for | One report to one channel | Many channels, a company-wide setup |

## The quick way: a workflow

The Office 365 connectors of Teams (incoming webhooks) are retired: a channel takes a card through the **Workflows** app.

1. In the channel: **...**, **Workflows**, the template **Send webhook alerts to a channel** (or **Post to a channel when a webhook request is received**).
2. Name it, choose the team and the channel, **Add workflow**.
3. Copy the URL it gives (on `….environment.api.powerplatform.com` or `….logic.azure.com`) into the secrets of your server. Whoever has it posts in the channel: never in a page, a repository or a prompt.

```python
import os
from bi_components import Artifact
from bi_components.channels import TeamsWebhook

result = Artifact(html=html).render(engine, outputs="teams", rights=rights_of_the_channel)
print(TeamsWebhook(os.environ["TEAMS_WORKFLOW_URL"]).send(result.teams))   # Accepted by Teams: the workflow runs, then posts
```

An organization may restrict who creates workflows: ask your Teams admin.

## A bot

**1. Register the bot.** In the Azure portal, **Create a resource**, **Azure Bot**: a name, **Type of App: Single Tenant**, **Create new Microsoft App ID**. When it is created, note the **Microsoft App ID** and the **App Tenant ID** (its **Configuration**), then **Manage Password**, **New client secret**, and copy its value into the secrets of your server.

**2. Turn on Teams.** In the Azure Bot, **Channels**, **Microsoft Teams**, **Apply**.

**3. Install it in Teams.** A Teams app is a zip of `manifest.json` and two icons: in the [Developer Portal](https://dev.teams.microsoft.com/apps), **New app**, **App features**, **Bot**, the App ID of step 1, the scope **Team**; then **Publish**, **Publish to your org** (a Teams admin approves it in the admin center). In the team: **Apps**, add it.

**4. Find the channel.** In the channel, **...**, **Get link to channel**: the link holds its id, `19%3a…%40thread.tacv2`, which reads `19:…@thread.tacv2`. Or let the bot read it: Teams sends the bot an activity when it is added, and `TeamsBot.conversation_of(activity)` gives its `conversation_id` and `service_url` (check the token of that request first, as any bot endpoint does).

**5. Send.**

```python
import os
from bi_components.channels import TeamsBot

bot = TeamsBot(os.environ["TEAMS_APP_ID"], os.environ["TEAMS_APP_SECRET"], os.environ["TEAMS_TENANT_ID"],
               "19:…@thread.tacv2", service_url="https://smba.trafficmanager.net/teams/", name="sales")
print(bot.send(result.teams))   # a token from login.microsoftonline.com, then the card in the channel
```

## Test it, and what goes wrong

Send once by hand from your server, then schedule it. The message of `SendResult` is Microsoft's own words, without the secret or the URL:

- `AADSTS700016` (application not found), `AADSTS7000215` (invalid secret): the App ID, the tenant or the secret; a secret expires, make another.
- « Teams refused the bot: is it installed in this team or chat? »: add the app to the team (step 3).
- `BadRequest` from a workflow: its template expects an Adaptive Card; use the template of step 1.

## What Teams gets

- The title, the selection (period, filters, "Data at"), the key figures in columns, their change coloured by `good`.
- Native charts, with a text fallback each:
    - **Colours.** The series take the colours of the theme, in order (teal, grey, amber...). A card takes no CSS colour, only the names Teams allows, so each is the closest name: `categoricalTeal`, `divergingGray`, `categoricalMarigold`, `divergingRed`, `categoricalPurple`, `categoricalGreen`, `categoricalBlue`, `categoricalRed`, `categoricalLime`, `divergingMaroon`. A `--bic-palette` of your own does not reach the card.
    - **Bars of several series.** They are vertical bars on one scale, stacked or side by side, even for a `horizontal` chart: the stacked horizontal bars of Teams are always shares of their row, so their lengths could not be compared. Only `stacked="percent"` keeps them. One series of horizontal bars stays a horizontal bar chart, on one scale.
    - **Numbers.** Teams writes them bare: values past 100 come without cents, and the title of the value axis gives the unit (`Revenue (€)`).
    - **Long series.** Under an axis of categories, Teams writes one label per point and hides them all when they do not fit. Past 12 points, a series by day gives its days as ISO dates (`2025-06-02`): Teams draws a time axis with a few dates of its own, and every point is kept.
- A table (AC 1.5 `Table`) of 10 rows by default (`max-rows`), 6 columns at most.
- A card of 28 KB at most: the render refuses a larger one. Six components read well on a phone; the validator warns above.
- Texts of the data are escaped for the Markdown of Teams; a link is an `Action.OpenUrl` button when it is an `https` address.

Check a card in the [Adaptive Cards Designer](https://adaptivecards.microsoft.com/designer) (the host app: Teams): the Teams tab of a page draws an approximate preview of the message, its **Code** view copies the card (or, under **Message**, `teams.message.json`). Paste the card in the Designer for the exact rendering. The [reference](../reference/outputs.md#limits) lists every limit.

## Send it from your server

Rendering never touches the network; `bi_components.channels` is an optional sending brick, stateless, with no scheduling. Your server renders with [`Artifact.render`](../reference/python/outputs.md#outputs) and posts the `payload` of the card, on a schedule of its own or on demand. In the [playground](https://unytics.io/bi-components/examples/playground/chat/outputs-teams), **Schedule** in the header of the panel does it on its server; **Send now** runs the same render and send at once, to a destination of the server or the URL of a workflow you paste (step 1; the playground's server takes the addresses of Azure Logic Apps, `https://prod-….logic.azure.com/workflows/…`, only), used for that send only.
