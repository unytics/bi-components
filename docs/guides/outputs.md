---
budget: guide
---

# One dashboard, every output

The dashboard you wrote is also the weekly email, the card in Teams, the message in Slack and Google Chat, the Excel file and the chart for the slides. One document holds the content once; after it, one output tag per channel says what that channel gets. BI Components renders each one, and rendering never touches the network. Your server sends, with its own secrets and schedule; `bi_components.channels` is an optional sending brick for it, stateless, with no scheduling.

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

What each channel does with each component, and its limits: [the table of the reference](../reference/outputs.md#what-each-channel-does-with-each-component), checked by the tests.

A [`<bi-markdown>`](../reference/components.md#text) goes into every message as text, its `<bi-value>` computed at the render; Excel takes the values only.

`max-rows` changes the number of rows. The [reference](../reference/outputs.md) has every attribute, component and limit.

## 2. Write what depends on the figures { #dashboard-script }

A `<script type="dashboard">` asks what it wants and writes the page, in the dashboard and in every output. Here, the three countries that lose the most, each with its chart:

```html
<h1 id="head">Sales by country</h1>
<period-filter default="90d"></period-filter>
<div id="charts"></div>
<script type="dashboard">
  const { rows, columns } = await dashboard.query({ measures: ['revenue'], dimensions: ['country'], period_comparison_method: 'yoy' });
  const before = columns.find((column) => column.role === 'previous').name;
  const change = (row) => row.revenue - row[before];
  const worst = rows.filter((row) => change(row) < 0).sort((a, b) => change(a) - change(b)).slice(0, 3);
  document.getElementById('charts').innerHTML = worst.map((row) => `
    <h2>${dashboard.escape(row.country)}: ${dashboard.format(change(row), 'eur')} in a year</h2>
    <line-chart measure="revenue" time="month" param-only-country="${dashboard.escape(row.country)}"></line-chart>`).join('');
  if (worst.length) document.getElementById('head').textContent = `${worst[0].country} loses the most`;
</script>
<output-email></output-email>
```

- **Write each value of the data in HTML with `dashboard.escape`.**
- `param-only-country` is a parameter [your engine declares](../reference/outputs.md#dashboard-script-value). The rest: [the reference](../reference/outputs.md#dashboard-script).

### Draw what the script computed { #static-data }

A chart asks its own figures. To draw figures the script computed, write their rows in a [`<static-data>`](../reference/components.md#static-data), and name it in `table`:

```html
<h2>Basket by country</h2>
<static-data name="baskets"></static-data>
<bar-chart table="baskets" by="country" measure="basket" format="eur"></bar-chart>
<script type="dashboard">
  const { rows } = await dashboard.query({ measures: ['revenue', 'orders'], dimensions: ['country'] });
  const baskets = rows.map((row) => ({ country: row.country, basket: row.revenue / row.orders }));
  document.querySelector('static-data').textContent = JSON.stringify(baskets);
</script>
```

The outputs run no other script.

## 3. See them in the page

A page with two outputs or more shows a tab bar: **Dashboard · Email · Teams · Slack · Chat · Excel · PNG**. Each tab renders its output from the answers of the page, the same way for every output: the preview first; under it, one line, « Approximate preview · November 2026 (default selection) »; one row of actions (the official tool; the files: `.eml`, `.xlsx`, `.png`); then a status line, « ✓ 6 checks · 3.0 KB of 28.0 KB ». What the channel refuses stays in view; its warnings (the experimental charts of Slack and Teams) and each check are in **Details**. The Excel tab draws the file as a spreadsheet: a grid per sheet, the sheet tabs at the bottom, the value of the cell you click. In a sandboxed dashboard (`embedDashboard`), the Host checks and saves them. The [playground](https://unytics.io/bi-components/examples/playground/chat/outputs-complete) shows each output: [the examples](../examples/outputs/README.md).

The Teams, Slack and Chat tabs open on **Preview**: an approximate mock-up of the message of a bot, « BI reports », drawn by BI Components (no library of Microsoft, Slack or Google). **Code** shows its JSON, with **Copy**: what the official tool takes, or the whole **Message** a webhook takes. Paste it in the tool for the exact rendering.

| Tab | Code (first form) | Official tool |
|---|---|---|
| Teams | the Adaptive Card | [Adaptive Cards Designer](https://adaptivecards.microsoft.com/designer) |
| Slack | `{ "blocks": [...] }` | [Block Kit Builder](https://app.slack.com/block-kit-builder) |
| Chat | the `card` of `cardsV2` | [Card Builder](https://addons.gsuite.google.com/uikit/builder) |

In a sandboxed dashboard (the playground, `embedDashboard`), the Host copies for your click unless its [`clipboard`](../reference/embed-dashboard.md) is `false`; otherwise the JSON is selected, for Ctrl+C. The tabs never send: in the playground, **Send** and its **Schedules** render on the server and post each output ([Slack](outputs-slack.md#send-it-from-your-server)).

The order of the tabs: in a published dashboard, **Dashboard** comes first and opens. In a preview, `<meta name="bi-components-outputs" content="preview">` (or `embedDashboard({ outputs: 'preview' })`, as the playground does), the messages (email, Teams, Slack, Chat) come first in the order of the page, then Dashboard, then the files (Excel, PNG); the first tab opens.

## 4. Render them on a server

A render has three steps: the **plan** (the queries of the outputs, with the filters at their defaults), the **answers** (your engine runs the queries, with the rights of whoever receives the output), the **render** (the files).

In Python, the package carries the renderer: no Node to install.

```python
from bi_components import Artifact

result = Artifact(html=html).render(engine, outputs=["email", "teams"], rights={"country": ["France"]})
message = result.email.to_mime(sender="reports@example.com", to=["team@example.com"])
post_to_teams(result.teams.payload)          # your workflow URL, your secret
```

In Node, `npx bi-components render plan page.html` writes the plan; your server answers it (again while `complete` is false, when the page has a dashboard script), then `npx bi-components render page.html --answers answers.json --out out/` writes the files and `report.json`.

## 5. Send them

Sending is the job of your server:

- **Email**: the `.eml`, or a message for SMTP or Microsoft Graph ([Email](outputs-email.md)).
- **Teams**: a workflow that posts a card in a channel ([Teams](outputs-teams.md)).
- **Slack**: an app with a bot token, `chat.postMessage` ([Slack](outputs-slack.md)).
- **Google Chat**: the webhook of a space ([Google Chat](outputs-google-chat.md)).

Run a delivery with an identity scoped to its recipients: an output shows what its queries returned. Texts of the data are escaped for each channel, links are checked, an attachment holds aggregates and never a formula ([Security](security.md#outputs-what-a-delivery-sends)).
