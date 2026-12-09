---
hide:
  - navigation
  - toc
---

<div class="hero" markdown>
<div markdown>
<span class="hero__eyebrow">Open source · no build step</span>

# <span class="hero__keep">Dashboards on</span> <span class="hero__keep"><em>your</em> metrics engine</span>

**BI Components** are HTML tags (`<score-card>`, `<bar-chart>`, `<data-table>`) that your apps, your developers and your LLM write. Each tag asks a question; **your engine answers it**, with your definitions, your backends and the rights of the person looking. Nothing to migrate, no accounts to create, no metrics to define twice.

<div class="hero__actions" markdown>
[Open the playground](https://unytics.io/bi-components/examples/playground/){ .md-button .md-button--primary }
[Get started](guides/index.md){ .md-button }
</div>
</div>
<a class="hero__shot" href="https://unytics.io/bi-components/examples/playground/" title="Open the playground"><img src="assets/playground.png" alt="The playground: a conversation on the left, the dashboard it produced on the right"></a>
</div>

<br>

## A tag asks, your engine answers

The dashboard holds names, never SQL or data: `revenue`, `country`, `compare="year"`. What `revenue` means, how a comparable period is computed, which database runs the query, and what this viewer may see: that stays in your engine.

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
      "mode": "semantic",
      "metrics": ["revenue"],
      "dimensions": ["country"],
      "filters": { "channel": "Web" },
      "date_range": ["2026-01-01", "2026-11-30"],
      "period_comparison_method": "yoy",
      "sort_by": "revenue"
    }
    ```

    Names and values, never a query. Your engine writes the SQL, on the backend it chooses, and answers `{ "rows": [...], "meta": {...} }`. See [Your metrics engine](guides/query-engine.md).

=== "On this page"

    This page has no server: the same tags are answered in the browser, from a CSV file and a [file of measures](guides/measures-and-sql.md) next to it.

    ``` html
    <source-table name="orders" url="orders.csv" date-column="date"
                  measures-file="measures.json"></source-table>
    ```

    ``` json
    { "version": 1,
      "measures": [
        { "name": "revenue", "sql": "sum(revenue)", "label": "Revenue", "format": "eur" },
        { "name": "orders", "sql": "count(*)", "label": "Orders", "format": "int" },
        { "name": "avg_order_value", "sql": "{revenue} / nullif({orders}, 0)", "format": "eur" }
      ],
      "dimensions": [{ "name": "country" }, { "name": "channel" }] }
    ```

Click a bar: the rest of the page is filtered. `Ctrl` / `Cmd` + click selects several.

<br>

## Three things in one library

<div class="grid cards" markdown>

-   **Bring your own engine**

    Your definitions, your calendars and comparable periods, your backends: Snowflake, DuckDB, both. One endpoint to write, one [documented contract](guides/query-engine.md). Or, when you have no engine yet, a [file of measures](guides/measures-and-sql.md).

-   **Made for LLMs**

    A short vocabulary a model writes well, a [validator](guides/generative-ai.md#check-before-you-show) whose errors go back to the model, and no data in what it writes: names of measures by default, SQL expressions only where your server allows them, never a whole query.

-   **In the apps you already have**

    Streamlit, React, Vue, a plain page, your documentation, or [Claude and ChatGPT through MCP Apps](guides/mcp-apps.md): the same tags everywhere, one script, no build.

</div>

<br>

## How it fits

<div class="flow">
  <div class="flow__box flow__box--yours"><strong>Who writes</strong>Your developers, your users, or an LLM</div>
  <div class="flow__arrow">a few tags</div>
  <div class="flow__box"><strong>Where it shows</strong>Streamlit, your apps, a page, Claude or ChatGPT</div>
  <div class="flow__arrow">names and values: "revenue by country, vs last year"</div>
  <div class="flow__box flow__box--yours"><strong>Your engine</strong>Your definitions, your rights, your choice of backend</div>
  <div class="flow__arrow">your SQL</div>
  <div class="flow__box"><strong>Your data</strong>Snowflake, DuckDB, Postgres, files…</div>
</div>

| Who writes the dashboard | It runs | Guide |
|---|---|---|
| Your developers, in your app | In your page, queries sent to your API | [Your backend](guides/backend.md) |
| An LLM, or your users | In an isolated frame of your page: the generated code cannot read your app or reach the network | [Sandbox](guides/sandbox.md) · [Generative AI](guides/generative-ai.md) |
| An LLM, in an assistant | In Claude or ChatGPT, on the same engine | [MCP Apps](guides/mcp-apps.md) |

<br>

## In production

A large retail network uses BI Components to add a conversational interface to an existing Streamlit app, used by **thousands of people in stores and at headquarters**. They have no account on the warehouse. Their questions are answered by the company's own metrics engine, with its own comparable periods, which runs some queries on Snowflake and others on DuckDB. The same tags are then offered to the teams that build the other business apps.

No BI tool, data agent or assistant fitted: each one brings its own engine, its own accounts or its own interface.

<br>

## Why not build it yourself?

With a coding agent, a few chart components, an endpoint and a prompt take a few weeks. Then come the parts that take the months:

<div class="grid cards" markdown>

-   **What a business dashboard needs**

    Clicks that filter every other component, comparisons with the period before, pivots whose totals come from the engine, cell rules and sparklines, periods such as "last quarter", downloads to CSV and Excel, print, the selection in the address.

-   **What an LLM needs**

    A vocabulary small enough to write right, a [reference](guides/generative-ai.md#the-system-prompt) that fits in a prompt, a validator with errors written for the model, and a frame where what it writes cannot read your app or send data out.

-   **What ten apps need**

    Versions, a changelog, a [contract](guides/query-engine.md) between the tags and the engine that does not move, tests in three browsers, and one library to update instead of ten copies.

</div>

[BI Components vs building it yourself](compare/build-it-yourself.md){ .md-button }

<br>

## Security, where it belongs

- **Generated code runs isolated in the browser.** A dashboard written by a model runs in a sandboxed frame with no network: it cannot read your app, its cookies or its tokens, and cannot send data out.
- **No generated query runs on your server, unless you opt in.** Your server receives names, values and, if you allow them, single SQL expressions. It writes the query itself. Views a model writes are opt-in, read-only and checked by your server: their SQL never goes through the frame.
- **Your engine decides.** It checks every query and answers with the rights of the person looking. The browser checks a query first, to give the model a quick error; that is a convenience, not the boundary.

[Security model](guides/security.md){ .md-button }

<br>

## No engine yet? Point the tags at a file

A CSV or Parquet file and a [file of measures](guides/measures-and-sql.md) are enough: DuckDB runs in the browser, the dashboard above works this way, and the same tags move to your engine later without a change. The tags also go in your documentation: this site is written with MkDocs, and its pages hold live dashboards. See [Charts in your docs](guides/static-page.md#charts-in-your-docs).

``` html
<source-table name="orders" url="orders.parquet" date-column="date" measures-file="measures.json"></source-table>
<bar-chart measure="revenue" by="country"></bar-chart>
<script src="https://unytics.io/bi-components/dist/bi-components.js" defer></script>
```

<br>

## Where to go next

<div class="grid cards" markdown>

-   **[Get started](guides/index.md)**

    Where the tags run and who answers them, side by side, and a first dashboard in five minutes.

-   **[Components](components.md)**

    Every tag and its attributes, with live examples.

-   **[When to use something else](compare/index.md)**

    BI tools, data agents, assistants: what each one is for, and how BI Components works with them.

</div>

<br>

## Open source

BI Components is MIT licensed, on [GitHub](https://github.com/unytics/bi-components), and made by [Unytics](https://unytics.io). It is built on [Apache ECharts](https://echarts.apache.org/), [DuckDB-WASM](https://duckdb.org/docs/api/wasm/overview) and standard [Web Components](https://developer.mozilla.org/en-US/docs/Web/API/Web_Components).

<script type="module" src="src/bi-components.js"></script>
