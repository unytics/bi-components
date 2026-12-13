---
budget: guide
---

# One dashboard, every output

The dashboard you wrote is also the weekly email, the card in Teams, the message in Slack and Google Chat, the Excel file and the chart for the slides. One document holds the content once; after it, one output tag per channel says what that channel gets. BI Components renders each one. It never sends anything: your server does, with its own secrets and schedule.

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/outputs.svg"
</figure>

## 1. Write the outputs

Give an `id` to what an output takes, then add the tags after the content:

```html
<period-filter default="last_month"></period-filter>
<bi-row id="kpis">
  <score-card measure="revenue" compare="previous"></score-card>
  <score-card measure="orders" compare="previous"></score-card>
</bi-row>
<bar-chart id="countries" measure="revenue" by="country"></bar-chart>
<section id="annex" for="xlsx">
  <data-table id="detail" by="country, category" measure="revenue, orders"></data-table>
</section>

<output-xlsx id="data" include="#countries, #detail" file-name="monthly-sales"></output-xlsx>
<output-email subject="Monthly sales · {period}" include="#kpis, #countries" attach="#data"></output-email>
<output-teams include="#kpis, #countries"></output-teams>
<output-slack include="#kpis, #countries"></output-slack>
```

- `include` selects what an output takes, with `#id`, a tag, `.class` or `[attribute]`. Without it, an output takes the whole page.
- `for="xlsx"` keeps an element for some outputs only: the detail table goes in the Excel file, not in the dashboard.
- The filters are frozen at their defaults: an output shows `last_month` as it is on the day of the render. `{period}` writes it in a subject.
- Each channel gets its own form: native charts in Teams and Slack, text bars in Google Chat, PNG images in the email, values in Excel. What a channel cannot draw is an error of the validator, with what to use instead.

| | Key figures | Charts | Tables |
|---|---|---|---|
| Email | table | images | 25 rows |
| Teams | columns | native | 10 rows |
| Slack | fields | native, experimental | 20 rows |
| Google Chat | text | text bars | 10 rows |
| Excel | sheet | values | every row |
| PNG | no | images | no |

A [`<bi-markdown>`](../components.md#text) goes into every message as text, its `<bi-value>` computed at the render; Excel takes the values only.

`max-rows` changes the number of rows. The [reference](../reference/outputs.md) has every attribute, component and limit.

## 2. See them in the page

A page with two outputs or more shows a tab bar: **Dashboard · Email · Teams · Slack · Chat · Excel · PNG**. Each tab renders its output from the answers of the page, the same way for every output: the preview first; under it, one line, « Approximate preview · November 2026 (default selection) »; one row of actions (Copy JSON, the official tool, the files: the `.eml`, the card JSON, the `.xlsx`, the `.png`); then a status line, « ✓ 6 checks · 3.0 KB of 28.0 KB ». What the channel refuses stays in view; its warnings (the experimental charts of Slack and Teams) and each check are in **Details**. The Excel tab draws the file as a spreadsheet: a grid per sheet, the sheet tabs at the bottom, the value of the cell you click. In a sandboxed dashboard (`embedDashboard`), the Host checks and saves them. The [playground](https://unytics.io/bi-components/examples/playground/?c=outputs-complete) shows each output: [the examples](../examples/outputs/README.md).

The Teams, Slack and Chat tabs draw an **approximate preview**: the message of a bot, « BI reports », as each tool lays it out, drawn by BI Components (no library of Microsoft, Slack or Google). Under it, **Copy JSON** copies what the official tool takes, and **Open the official tool** opens it: paste the JSON there to see the exact rendering. The real test remains the tool itself.

| Tab | Copy JSON copies | Official tool |
|---|---|---|
| Teams | the Adaptive Card | [Adaptive Cards Designer](https://adaptivecards.microsoft.com/designer) |
| Slack | `{ "blocks": [...] }` | [Block Kit Builder](https://app.slack.com/block-kit-builder), opened with the blocks already in |
| Chat | the `card` of `cardsV2` | [Card Builder](https://addons.gsuite.google.com/uikit/builder) |

The button says what it copied (« Copied: Slack JSON »): what you paste is that card, not one copied before. In a sandboxed dashboard (the playground, `embedDashboard`), the frame may not write the clipboard: the Host copies the JSON for your click, unless its [`clipboard`](../reference/embed-dashboard.md) option is `false`. When the Host cannot copy, the JSON is shown selected, under the name of its channel, for Ctrl+C. The frame opens no tool either: the Host opens it if its [`links`](../reference/embed-dashboard.md) allow the address, otherwise the address is shown. In the playground, **Send a test** posts the card to a webhook you paste ([Slack](outputs-slack.md#send-a-test-from-the-preview)).

The order of the tabs: in a published dashboard, **Dashboard** comes first and opens. In a preview, `<meta name="bi-components-outputs" content="preview">` (or `embedDashboard({ outputs: 'preview' })`, as the playground does), the messages (email, Teams, Slack, Chat) come first in the order of the page, then Dashboard, then the files (Excel, PNG); the first tab opens.

## 3. Render them on a server

A render has three steps: the **plan** (the queries of the outputs, with the filters at their defaults), the **answers** (your engine runs the queries, with the rights of whoever receives the output), the **render** (the files).

In Python, the package carries the renderer: no Node to install.

```python
from bi_components.outputs import render_with_engine

result = render_with_engine(html, engine, ["email", "teams"], rights={"country": ["France"]})
message = result.email.to_mime(sender="reports@example.com", to=["team@example.com"])
post_to_teams(result.teams.payload)          # your workflow URL, your secret
```

In Node, `npx bi-components render plan page.html` writes the plan; your server answers it, then `npx bi-components render page.html --answers answers.json --out out/` writes the files and `report.json`.

## 4. Send them

Sending is the job of your server:

- **Email**: the `.eml`, or a message for SMTP or Microsoft Graph ([Email](outputs-email.md)).
- **Teams**: a workflow that posts a card in a channel ([Teams](outputs-teams.md)).
- **Slack**: an app with a bot token, `chat.postMessage` ([Slack](outputs-slack.md)).
- **Google Chat**: the webhook of a space ([Google Chat](outputs-google-chat.md)).

Run a delivery with an identity scoped to its recipients: an output shows what its queries returned. Texts of the data are escaped for each channel, links are checked, an attachment holds aggregates and never a formula ([Security](security.md#outputs-what-a-delivery-sends)).
