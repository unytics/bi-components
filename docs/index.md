---
hide:
  - navigation
  - toc
budget: home
---

<div class="hero" markdown>
<div markdown>
<span class="hero__eyebrow">Open source · one script, no build</span>

# <span class="hero__keep">Dashboards as code.</span> <span class="hero__keep">Any client <em>writes</em> them,</span> <span class="hero__keep">any engine <em>answers</em> them.</span>

A dashboard is a few HTML tags. Claude, your developers or your app write them; your engine answers each query, with your definitions and the rights of the person looking. The same document is also the email, the Teams card, the Slack message and the Excel file.

<div class="hero__actions" markdown>
[Try the live demo](https://unytics.io/bi-components/examples/playground/chat/outputs-complete){ .md-button .md-button--primary }
[Get started](guides/index.md){ .md-button }
</div>

In Claude? [Add one connector](guides/claude-chatgpt.md). On public data: [Open Data Analytics](https://opendata.unytics.io).
</div>
<a class="hero__shot" href="https://unytics.io/bi-components/examples/playground/" title="Open the playground"><img src="assets/playground.png" alt="The playground: a conversation on the left, the dashboard it produced on the right"></a>
</div>

## A tag asks, your engine answers

The dashboard holds names, never SQL or data: `revenue`, `country`, `compare="year"`. What they mean, which database runs the query and what this viewer may see: that stays in your engine.

=== "Result"

    <source-table
      name="orders"
      url="examples/data/orders.csv"
      date-column="date"
      measures-file="examples/data/measures.json">
    </source-table>

    <div class="grid cards kpis" markdown>

    -   <score-card measure="revenue" compare="year"></score-card>

    -   <score-card measure="orders" compare="year"></score-card>

    -   <score-card measure="avg_order_value" compare="year"></score-card>

    </div>

    <div class="grid" markdown>

    <bar-chart measure="revenue" by="country" sort-by="revenue" height="300px"></bar-chart>

    <line-chart measure="revenue" time="month" breakdown-by="channel" height="300px"></line-chart>

    </div>

=== "HTML"

    ``` html
    <score-card measure="revenue" compare="year"></score-card>
    <score-card measure="orders" compare="year"></score-card>
    <score-card measure="avg_order_value" compare="year"></score-card>

    <bar-chart measure="revenue" by="country" sort-by="revenue"></bar-chart>
    <line-chart measure="revenue" time="month" breakdown-by="channel"></line-chart>

    <source-api url="/api/queries"></source-api>   <!-- your engine -->
    <script src="https://unytics.io/bi-components/dist/bi-components.js" defer></script>
    ```

=== "What your engine receives"

    ``` json
    {
      "contract": 2,
      "mode": "semantic",
      "measures": ["revenue"],
      "dimensions": ["country"],
      "filters": { "channel": "Web" },
      "date_range": ["2026-01-01", "2026-11-30"],
      "period_comparison_method": "yoy",
      "sort_by": "revenue"
    }
    ```

    Names and values, never a query: your engine writes the SQL and answers `{ "contract": 2, "columns": [...], "rows": [...], "meta": {...} }`. See [Your server](guides/your-server.md).

=== "On this page"

    This page has no server: the tags are answered in the browser, from a CSV file and a [file of measures](guides/measures-and-sql.md).

    ``` html
    <source-table name="orders" url="orders.csv" date-column="date"
                  measures-file="measures.json"></source-table>
    ```

    ``` json
    { "contract": 2,
      "measures": [
        { "name": "revenue", "sql": "sum(revenue)", "label": "Revenue", "format": "eur" },
        { "name": "orders", "sql": "count(*)", "label": "Orders", "format": "int" },
        { "name": "avg_order_value", "sql": "{revenue} / nullif({orders}, 0)", "format": "eur" }
      ],
      "dimensions": [{ "name": "country" }, { "name": "channel" }] }
    ```

Click a bar: the rest of the page is filtered.

## Any client writes, any engine answers

<div class="hourglass">
  <div class="hourglass__row"><span>Claude</span><span>ChatGPT</span><span>Your developers</span><span>Your app</span></div>
  <div class="hourglass__arrow">write</div>
  <div class="hourglass__waist">The tags: <code>&lt;bar-chart measure="revenue" by="country"&gt;</code></div>
  <div class="hourglass__arrow">answered by</div>
  <div class="hourglass__row hourglass__row--yours"><span>Supabase</span><span>Cube</span><span>dbt Semantic Layer, MetricFlow</span><span>DuckDB in the browser</span><span>Your server, any SQL database</span></div>
</div>

- **Written** by Claude through an [MCP server](reference/mcp-server.md), by your developers in [React, Vue, Svelte or Streamlit](reference/frameworks.md), or by a model in your app, in a [sealed frame](guides/model-in-your-app.md).
- **Answered by your engine** through [one endpoint](guides/your-server.md): your definitions, your backends. No engine yet? A [file of measures](guides/measures-and-sql.md), as above.
- **Kept, then opened elsewhere**: written in Claude, saved by your server, opened in your app. [Open Data Analytics](https://opendata.unytics.io) does it in public.

*Tested in Claude; ChatGPT not yet tested.*

## One document, every output

Write the dashboard once, then one output tag per channel. Your server renders them, in Node or in Python, and sends them with its own scheduler and secrets: rendering never touches the network.

<div class="outputs-demo" markdown>
<div markdown>

``` html
<period-filter default="last_month"></period-filter>
<score-card id="revenue" measure="revenue" compare="previous"></score-card>
<bar-chart id="countries" measure="revenue" by="country"></bar-chart>
<data-table id="detail" by="country, category" measure="revenue" for="xlsx"></data-table>

<output-xlsx id="data" include="#countries, #detail"></output-xlsx>
<output-email subject="Monthly sales · {period}" include="#revenue, #countries" attach="#data"></output-email>
<output-teams include="#revenue, #countries"></output-teams>
<output-slack include="#revenue, #countries"></output-slack>
<output-google-chat include="#revenue, #countries"></output-google-chat>
```

- **Native in each channel**: charts in Teams and Slack, images in the email, every row in Excel.
- **Checked before it is sent**: per channel, the validator says what passes and what is refused.
- **Each recipient's rights**: your engine answers a delivery like any other query.

</div>
<div class="outputs-demo__shots">
<a class="outputs-demo__shot" href="https://unytics.io/bi-components/examples/playground/chat/outputs-complete" title="Open the Dashboard tab, live"><span class="outputs-demo__frame"><img src="assets/examples/outputs-dashboard.jpg#only-light" alt="The dashboard: key figures and revenue by country" loading="lazy"><img src="assets/examples/outputs-dashboard-dark.jpg#only-dark" alt="The dashboard: key figures and revenue by country" loading="lazy"></span><span>Dashboard</span></a>
<a class="outputs-demo__shot" href="https://unytics.io/bi-components/examples/playground/chat/outputs-email" title="Open the Email tab, live"><span class="outputs-demo__frame"><img src="assets/examples/outputs-email.jpg#only-light" alt="The email: key figures and a chart image" loading="lazy"><img src="assets/examples/outputs-email-dark.jpg#only-dark" alt="The email: key figures and a chart image" loading="lazy"></span><span>Email</span></a>
<a class="outputs-demo__shot" href="https://unytics.io/bi-components/examples/playground/chat/outputs-teams" title="Open the Teams tab, live"><span class="outputs-demo__frame"><img src="assets/examples/outputs-teams.jpg#only-light" alt="The Teams card: three key figures and revenue by country" loading="lazy"><img src="assets/examples/outputs-teams-dark.jpg#only-dark" alt="The Teams card: three key figures and revenue by country" loading="lazy"></span><span>Teams</span></a>
<a class="outputs-demo__shot" href="https://unytics.io/bi-components/examples/playground/chat/outputs-slack" title="Open the Slack tab, live"><span class="outputs-demo__frame"><img src="assets/examples/outputs-slack.jpg#only-light" alt="The Slack message: key figures and a chart" loading="lazy"><img src="assets/examples/outputs-slack-dark.jpg#only-dark" alt="The Slack message: key figures and a chart" loading="lazy"></span><span>Slack</span></a>
<a class="outputs-demo__shot" href="https://unytics.io/bi-components/examples/playground/chat/outputs-google-chat" title="Open the Google Chat tab, live"><span class="outputs-demo__frame"><img src="assets/examples/outputs-google-chat.jpg#only-light" alt="The Google Chat card: key figures and text bars" loading="lazy"><img src="assets/examples/outputs-google-chat-dark.jpg#only-dark" alt="The Google Chat card: key figures and text bars" loading="lazy"></span><span>Google Chat</span></a>
<a class="outputs-demo__shot" href="https://unytics.io/bi-components/examples/playground/chat/outputs-xlsx" title="Open the Excel tab, live"><span class="outputs-demo__frame"><img src="assets/examples/outputs-xlsx.jpg#only-light" alt="The Excel file, drawn as a spreadsheet" loading="lazy"><img src="assets/examples/outputs-xlsx-dark.jpg#only-dark" alt="The Excel file, drawn as a spreadsheet" loading="lazy"></span><span>Excel</span></a>
</div>
</div>

[Guide](guides/outputs.md) · [Every output, live](https://unytics.io/bi-components/examples/playground/chat/outputs-complete) · [Reference](reference/outputs.md)
{ .home-links }

*The Teams, Slack and Google Chat previews are approximate: the exact rendering is in each official tool. No scheduler or PDF yet.*
{ .home-note }

## Safe by construction

- **What a model writes runs sealed**, in a frame or the sandbox of Claude: no network, no cookies, no tokens. It can only ask for figures.
- **No generated SQL runs unless you opt in**: your server receives names and values and writes the query.
- **Your engine is the boundary**, with the rights of the person looking.
- **Outputs carry no secret**: rendering is offline; your server holds the webhook, the token and the recipients. Texts are escaped; Excel files hold values, never formulas.

[Security model](guides/security.md){ .md-button }

## Pick your path

<div class="grid cards" markdown>

-   **Data teams**

    *Your measures, everywhere people read them*: email, Teams, Slack, Excel.

    [Every output](guides/outputs.md) · [Your server](guides/your-server.md) · [Cube, dbt, MetricFlow](guides/semantic-layers.md)

-   **App developers**

    *Dashboards in your product*: one script, answered by your API, themed like your app.

    [Your page or app](guides/page-or-app.md) · [React, Vue, Svelte](reference/frameworks.md) · [Components](reference/components.md) · [Your own components](guides/own-components.md)

-   **AI builders**

    *Let a model write the dashboard*: a short vocabulary, a validator, a sealed frame.

    [Claude](guides/claude-chatgpt.md) · [A model in your app](guides/model-in-your-app.md) · [Generative AI](guides/generative-ai.md)

</div>

[All examples](examples/README.md) · [When to use something else](compare/index.md)

## Open source

MIT licensed, on [GitHub](https://github.com/unytics/bi-components), made by [Unytics](https://unytics.io). Built on [Apache ECharts](https://echarts.apache.org/), [DuckDB-WASM](https://duckdb.org/docs/api/wasm/overview) and standard [Web Components](https://developer.mozilla.org/en-US/docs/Web/API/Web_Components). The library and the Python package ([`pip install bi-components`](reference/python/index.md)) share one validator.

<script type="module" src="src/bi-components.js"></script>
