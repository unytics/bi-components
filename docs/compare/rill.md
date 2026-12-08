# BI Components vs Rill

[Rill](https://www.rilldata.com) is a BI tool built on a semantic layer. You describe your measures and dimensions in YAML files (a "metrics view"), and Rill gives you dashboards on top of them: an "explore" dashboard it lays out for you, and "canvas" dashboards you arrange yourself. It calls this BI as code. Its source is open (Apache 2.0), and its query engine is DuckDB or ClickHouse, or an engine you already run.

BI Components and Rill share an idea: a dashboard names measures and dimensions, and something else knows what they mean. They do not deliver the same thing:

- **Rill is a platform.** It loads your data, stores it in a fast engine, defines the measures, draws the dashboards, and serves them to people who sign in to Rill Cloud. It also sends reports and alerts, answers questions in a chat, and lets other AI tools query it.
- **BI Components is a library.** It gives you HTML tags to put in a page **of your own application**. Your application keeps its data, its sign-in and its rules, and the dashboard can be written by someone you do not trust: a model, or one of your customers.

<div class="compare" markdown>

| | Choose Rill | Choose BI Components |
|---|---|---|
| You are building | Fast dashboards for your company, on large event data | Dashboards inside your own product or site |
| Who writes dashboards | Your data team, in YAML or in Rill's editor, with a coding agent | Your developers, your users, or a model answering a user |
| Who reads them | People who sign in to Rill Cloud, or your users through an iframe | The users of your application, already signed in to it |
| Who answers the queries | Rill's runtime, on its OLAP engine | Your backend, or the browser (DuckDB-WASM) |
| You want | A finished tool: data, measures, dashboards, alerts, AI chat | Building blocks, with as little to adopt as possible |

</div>

This page was written in December 2026, from the source of Rill (the main branch of 7 December 2026, after release 0.92.2), its documentation and its website. Rill publishes a new version about once a month: check [its documentation](https://docs.rilldata.com) for what changed since.

## The same dashboard, twice

Revenue for the last twelve months, compared with the year before, and revenue by country, with a filter on the channel.

=== "Rill"

    ``` yaml
    # metrics/orders.yaml
    version: 1
    type: metrics_view
    model: orders
    timeseries: date
    dimensions:
      - column: country
      - column: channel
    measures:
      - name: revenue
        expression: SUM(revenue)
        format_preset: currency_eur
    ```

    ``` yaml
    # dashboards/sales.yaml
    type: canvas
    display_name: Sales
    filters:
      enable: true
      pinned: [channel]
    time_ranges:
      - range: P12M
        comparison_offsets: [rill-PY]
    defaults:
      time_range: P12M
      comparison_mode: time
    rows:
      - items:
          - kpi_grid:
              metrics_view: orders
              measures: [revenue]
      - items:
          - bar_chart:
              metrics_view: orders
              x: { field: country, type: nominal, sort: -y }
              y: { field: revenue, type: quantitative }
    ```

    Two files of a Rill project, next to the model `orders`. `rill start` shows them on your machine; `rill deploy` publishes them on Rill Cloud.

=== "BI Components"

    ``` html
    <source-api url="/api/queries"></source-api>

    <period-filter default="365d"></period-filter>
    <value-filter dimension="channel"></value-filter>

    <score-card measure="revenue" compare="year"></score-card>
    <bar-chart measure="revenue" by="country"></bar-chart>

    <script src="https://unytics.io/bi-components/dist/bi-components.js" defer></script>
    ```

    A piece of any HTML page. Your endpoint `/api/queries` answers, with the dictionary of measures it already has. A click on a bar filters the page.

In both, the dashboard holds names, not SQL. In Rill, the meaning of `revenue` is a file of the project, read by Rill. In BI Components, it is wherever your server keeps it.

## What each one does

<div class="compare" markdown>

| | Rill | BI Components |
|---|---|---|
| A dashboard is | A YAML file: an explore (one metrics view, laid out by Rill) or a canvas (rows of widgets) | HTML, with [custom elements](../components.md) |
| Measures | Metrics views in YAML: SQL expressions, derived measures, window functions, quantiles, per-user security | Any [semantic layer](../guides/sandbox.md#4-named-measures-sql-expressions-named-queries) your server has, or SQL expressions on a table |
| Charts | Bar, line, area, stacked, 100 % stacked, donut, funnel, heatmap, combo, scatter, maps. 32 more types and raw Vega-Lite in "custom viz" | Bar, line, area, pie, doughnut; several measures, bars and lines together, a second axis, 100 % stacks, target lines. Others with [your own ECharts code](../guides/custom-charts.md) |
| Tables | Leaderboards, tables, pivots with dimensions in columns, conditional formats | One table: several dimensions and measures, totals, search, pages, bars, shades and variations in cells |
| Key figures | KPI grid: value, previous value, change, change in %, sparkline | Score card: value, change versus a period, sparkline, progress to a target |
| Filters | A filter bar for dimensions and measures, include or exclude, text search, pinned and required filters, "viewer controls" per widget | Period, select, buttons, toggle. Every component follows every filter |
| Periods | A time syntax (`P12M`, `rill-PY`, "as of" the latest data), time grains down to minutes, time zones | Days back, month to date, year to date; `yoy`, `mom`, `prev_period` |
| Click to filter | A row of a table, a pivot or a leaderboard; a brush on the time chart of an explore | Every chart and table |
| Data | 20+ sources loaded into DuckDB or ClickHouse, or live on ClickHouse, Druid, Pinot, StarRocks, MotherDuck, Snowflake, BigQuery, Databricks | Files in the browser (CSV, Parquet, JSON), or whatever your backend can query |
| Export | CSV, Excel, Parquet; a canvas as PDF or Excel; a widget as PNG; scheduled e-mail reports; alerts | A [download button](../components.md#download): CSV, and PNG for charts |
| Sign-in and rights | Rill Cloud accounts and groups; `row_filter`, `include` and `exclude` on each metrics view | Those of your application |
| Show it in your product | An `<iframe>` from Rill Cloud: your backend asks Rill's API for an address per viewer | Tags in your page, or a [sandboxed frame](../guides/sandbox.md) your page creates |
| AI | A chat in Rill Cloud, an MCP server for Claude or ChatGPT, agent instructions for Claude Code or Cursor | Dashboards written by a model in your own chat: [Generative AI](../guides/generative-ai.md) |
| To run it | `rill start` on your machine; Rill Cloud to share | A `<script>` tag. No server of its own |
| Price | Starter $20 and Growth $30 per seat a month, plus compute; embedding from Growth ($500 a month for 100 active viewers) | Free |

</div>

## When to use which

**Your company needs fast dashboards on a lot of event data.** Use Rill. It was built for this: hundreds of millions of rows, sub-second answers, a dashboard that appears as soon as the metrics view exists. It loads the data, keeps it in an engine made for aggregates, and can route queries to pre-aggregated rollups. BI Components does none of this: it sends queries, and something else must be fast.

**You want one place where measures are defined, for dashboards, APIs and AI.** Use Rill. Its metrics views are the semantic layer: the same `revenue` answers in dashboards, in custom APIs, in the chat and in Claude through MCP, with the same security policies. BI Components only uses the dictionary your server has; it does not provide one.

**You want charts inside your product, for your customers.** Use BI Components, unless you already run Rill. The tags go in your pages, with your styles, and each query goes to your API with the session of your user. Rill does this with an iframe: your backend holds a Rill service token, asks Rill's API for an address for each viewer, and passes the attributes Rill's policies need. Your users' rights then live in two places, and embedding starts with the Growth plan.

**Your users ask questions in a chat, and a model answers with a dashboard.** Use BI Components if the chat is yours: the answer is HTML your application shows in a sandbox, where it can only ask for what [your server allows this user to see](../guides/security.md). Use Rill if you want its chat, or Claude and ChatGPT, to answer questions on Rill's metrics: the model there picks a chart and Rill draws it.

**You have a CSV or Parquet file and no server.** Use BI Components: a [static page](../guides/static-page.md) queries the file in the browser. Rill Developer reads the file on your machine too, but showing the dashboard to someone else takes Rill Cloud.

**You need pivots, maps, a funnel, scheduled reports and alerts next week.** Use Rill. See [what Rill has that BI Components does not](#what-rill-has-that-bi-components-does-not).

**You already have an application in React, Vue, Streamlit or plain HTML.** Use BI Components: the tags work [where HTML works](../guides/frameworks.md). Rill's widgets only exist inside Rill.

The two can also work together. Rill's custom APIs and its Metrics SQL answer with JSON, on measures named in a metrics view, with its security policies applied: a backend can answer the queries of BI Components with them.

## Technical choices

### YAML files or HTML tags

Both use text, so that a dashboard can be reviewed, versioned, and written by a model. They chose different texts.

**Rill wrote a schema.** A project is a folder of YAML and SQL files: connectors, models, metrics views, dashboards, alerts, APIs. Rill parses them all, builds a graph of resources, and reports errors per file.

- A project is checked as a whole: a canvas that names a metrics view that does not exist, or pins a filter on a field it does not have, is an error before anyone opens it. `rill validate` does it on the command line, for CI or for an agent.
- A dashboard is configuration, not code. A Markdown widget has its HTML sanitized; a custom chart is a Vega-Lite specification, not a script.
- Rill has a visual editor that writes the same YAML, and agent skills (`rill init`) that teach a coding agent the format.
- The price is that the files mean something only to Rill. Displaying a canvas takes Rill's runtime and its web application.

**BI Components used the language of the browser.** `<bar-chart>` is a custom element: the browser parses it and runs it, as it does for `<video>`.

- There is nothing to build and nothing to adopt. The same tag works in a static file, a React component, a Markdown site, a Streamlit app.
- Layout and text are HTML and CSS, which models write well and which need no documentation.
- A dashboard may contain scripts. This is useful (a [custom chart](../guides/custom-charts.md) is twenty lines), and it is why a dashboard written by someone else must run in a [sandbox](../guides/sandbox.md).
- A dashboard is checked by [`validateDashboard`](../guides/api.md#validatedashboardhtml-options), against your dictionary, but only if you call it. A browser shows a page with a wrong attribute anyway.

### Who knows the measures, and who checks the rights

In both, the dashboard asks for `revenue` by `country`, and something turns it into SQL.

<div class="compare" markdown>

| | Rill | BI Components |
|---|---|---|
| The definitions live in | Metrics view files, in the Rill project | Your server, in whatever form it has |
| SQL is written by | Rill's runtime, for its engine | Your server, or `compileSQL` (DuckDB SQL) |
| The viewer is known by | A Rill account, or the attributes your backend put in an iframe address | The session of your application |
| Rows a viewer may see | `row_filter`, a SQL condition added to every query | Your server; [`restrictFilters`](../guides/api.md#restrictfiltersfilters-allowed) helps in a sandbox |
| Measures a viewer may see | `include` and `exclude`; a canvas hides the widgets that use a hidden field | Your server refuses the name |
| The same rules apply to | Dashboards, custom APIs, AI chat, MCP | Every query of every component, since they all reach your server |

</div>

Rill's choice makes it the place where rights are decided: one policy serves the dashboards, the APIs and the agents. It is the right place when Rill is where your data lives. BI Components assumes the opposite: your application already decides who sees what, and the dashboard must not need a second copy of those rules.

### Embedding

Rill's embedding is an iframe of Rill Cloud. Your backend calls `POST https://api.rilldata.com/v1/orgs/<org>/projects/<project>/iframe` with a service token, the dashboard, and either the viewer's e-mail or a list of attributes. The answer is an address valid 24 hours by default. The page then talks to the frame with `postMessage`: read and set the state (filters, period), the theme, open the AI pane, go to another dashboard. Since 0.92, viewers of an embed can also save bookmarks, schedule reports, set alerts and build their own canvases, each behind a flag.

BI Components has two ways in. With `<source-api>`, the tags are in your page, and there is no frame at all. With [`embedDashboard`](../guides/sandbox.md), there is a frame, but your page creates it, writes the dashboard in it, and answers each of its queries: the frame has no network, and no service outside your application is involved.

Both are safe for the viewer. They differ in who holds the data: in Rill, Rill Cloud does; in BI Components, your backend does, and the frame only gets the answers to the queries you accept.

### AI

Rill uses AI around its semantic layer. The chat of Rill Cloud, and the MCP server used by Claude or ChatGPT, query metrics views with named measures and dimensions, then answer with text, a chart drawn by Rill, and a link to an explore dashboard with the same filters. A developer agent writes the files of a project. Instructions (`ai_instructions`) and skills in the project tell the models about your business.

BI Components is a format for the answer of a model you run. The model writes a few tags, your application shows them in a sandbox, and every query is checked before it reaches your data. There is no chat, no agent and no model in the library: they are yours.

### Running it

Rill is one Go binary with a Svelte web application. `rill start` runs a project on your machine with an embedded DuckDB, and is meant for the people who build dashboards. To share them, you deploy to Rill Cloud, which runs the project, refreshes its data on a schedule, and serves the dashboards, the APIs, the alerts and the chat. Its documentation describes no self-hosted Rill Cloud.

BI Components is one JavaScript file, about 70 kB compressed, which loads ECharts (about 370 kB) for the first chart. It is served by a CDN or bundled by your application. What answers the queries is DuckDB-WASM in the browser, or the backend you already run, with [one more endpoint](../guides/backend.md).

## What Rill has that BI Components does not

Not counting what makes Rill a platform (data loading and models, an OLAP engine, hosting, accounts, a visual editor, Git deployments), which BI Components leaves to your application on purpose. The list below is what a component library could have, and does not have today.

**Charts**

- Funnel, heatmap, scatter plot with zoom, maps of points or regions.
- A gallery of 32 chart types with parameters (histogram, box plot, waterfall, bullet, sparkline table, radar...), and raw Vega-Lite when that is not enough.
- A chart as a reusable component file, with parameters a dashboard binds.

**Tables**

- Pivots: dimensions in columns, measures on rows, rows that open and close.
- Leaderboards: the top values of a dimension, one list per dimension, that filter on a click.
- Column widths, wrapping, alignment and a label per column. Conditional formats by rules.
- A comparison per measure in two columns: change, and change in %. BI Components shows one variation column.

**Key figures**

- A grid of cards, one per measure, with the value of the previous period, the change and the change in %.

**Filters and periods**

- Filters on a measure (revenue above 1,000), excluded values, text search, a pasted list of values.
- Pinned and required filters, and filters that hold one value only.
- A comparison of the values of a dimension side by side.
- A time syntax for periods: previous complete months, "as of" the latest data, custom time grains (10 minutes, 6 hours), time zones.
- A period, a comparison and a grain per widget, different from those of the page.
- Controls for viewers on a widget or a group of widgets: pick the measure a chart shows, filter one block of the page.

**Measures**

- A file format for measures, with format, description, derived measures, window functions, quantiles, and time comparisons as measures.
- Rollups: queries routed to pre-aggregated tables when they can be.
- Exact and approximate values of a measure, switched by the viewer.
- Measures written by the viewer, in the dashboard.

**Text and layout**

- Values from a query inside a text block.
- Tabs, and blocks shown only to some viewers (`if: '{{ has "finance" .user.groups }}'`). In BI Components, tabs are HTML and CSS, and visibility is for your application.
- A text size for the whole dashboard or one widget, and themes in YAML.
- An interface in Spanish and Korean. BI Components has English and French labels.

**Export and sharing**

- Excel and Parquet files, and a whole dashboard as PDF or Excel.
- Reports by e-mail on a schedule, and alerts when a measure crosses a threshold.
- Bookmarks, and public addresses with a password.

## What BI Components has that Rill does not

- **It lives in your page.** No iframe, no second application: tags in your DOM, styled by your CSS, in any framework.
- **It has no server.** A static page queries a file in the browser; with a backend, one endpoint answers. Nothing to deploy, no Rill Cloud.
- **The viewer is your user.** No service token, no attributes copied into another system: each query arrives at your API with the session of your application.
- **Any engine answers.** A query is a small description, not SQL: your server can answer it from a semantic layer, an API or a cache.
- **The whole dashboard can be untrusted.** A dashboard written by a model or a customer runs in a sandbox, and every query is checked before it reaches your engine.
- **Dashboards in the answers of your own agent.** The model writes HTML in your chat, with your model and your interface.
- **Click to filter on every chart**, a bar or a slice included, with no attribute to write.
- **Scripts.** A [custom chart](../guides/custom-charts.md) is a few lines of JavaScript with the same API as the built-in components.
- **Free**, embedding included.
