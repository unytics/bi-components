# BI Components vs Lightdash

[Lightdash](https://www.lightdash.com) is an open-source BI tool built on dbt. Your data team defines metrics in the YAML files of its dbt project; Lightdash reads them, and people explore them, save charts, build dashboards, receive them by e-mail or Slack, and ask an AI agent. It calls itself "Agentic BI".

Lightdash and BI Components share two ideas: a figure is defined once and asked for by name (`revenue`, not a SQL statement), and a dashboard is a text file a person or a model can write. They are not the same kind of thing:

- **Lightdash is a BI platform.** A server, a database, a web application, users, roles and spaces, connected to your warehouse. Dashboards live in Lightdash; you can show them in your product with an iframe or a React SDK, as an add-on.
- **BI Components is a library.** HTML tags you put in your own pages. Your application keeps its sign-in, its API and its rules, and the dashboard can be written by someone you do not trust: a model, or one of your customers.

<div class="compare" markdown>

| | Choose Lightdash | Choose BI Components |
|---|---|---|
| You want | A BI tool for your company, on your dbt project | Dashboards inside your own product or site |
| Where metrics are defined | In dbt YAML, read by Lightdash | In your server: any semantic layer, SQL views, or code |
| Who builds dashboards | Analysts in the web app, developers in YAML, an AI agent | Your developers, your users, or a model answering a user |
| Who reads them | People with a Lightdash account, or viewers of an embed | The users of your application, already signed in to it |
| Who runs the queries | Lightdash, on your warehouse | Your backend, or the browser (DuckDB-WASM) |
| You get | A product to host or to buy | A library to build with |

</div>

This page was written in December 2026, from the source of Lightdash 3.550.1 (released on 7 December 2026), its documentation and its website. Lightdash releases several times a day: check [its documentation](https://docs.lightdash.com) for what changed since.

## The same dashboard, twice

Revenue compared with the year before, revenue by country, a period and a filter on the channel.

=== "Lightdash"

    ``` yaml
    # models/orders.yml, in the dbt project: the metric
    models:
      - name: orders
        columns:
          - name: revenue
            meta:
              metrics:
                total_revenue:
                  type: sum
                  format: eur

    # lightdash/charts/revenue-by-country.yml: a saved chart
    name: Revenue by country
    tableName: orders
    metricQuery:
      exploreName: orders
      dimensions: [orders_country]
      metrics: [orders_total_revenue]
      sorts: [{ fieldId: orders_total_revenue, descending: true }]
      limit: 500
    chartConfig:
      type: cartesian
      config:
        layout: { xField: orders_country, yField: [orders_total_revenue] }
        eChartsConfig:
          series:
            - type: bar
              encode: { xRef: { field: orders_country }, yRef: { field: orders_total_revenue } }
    slug: revenue-by-country
    spaceSlug: sales

    # lightdash/dashboards/sales.yml: the dashboard
    name: Sales
    tiles:
      - { x: 0, "y": 0, w: 12, h: 6, type: saved_chart, properties: { chartSlug: revenue-this-year } }
      - { x: 12, "y": 0, w: 24, h: 9, type: saved_chart, properties: { chartSlug: revenue-by-country } }
    filters:
      dimensions:
        - id: period
          target: { fieldId: orders_order_date_day, tableName: orders }
          operator: inThePast
          values: [12]
          settings: { unitOfTime: months }
        - id: channel
          target: { fieldId: orders_channel, tableName: orders }
          operator: equals
          disabled: true
          label: Channel
    slug: sales
    spaceSlug: sales
    ```

    Three files, shortened: a metric in the dbt project, a saved chart, and the dashboard. The key figure, `revenue-this-year`, is a fourth file: a "big number" chart of revenue by year, sorted with the latest year first, which compares the first row with the second. `lightdash deploy` sends the metrics, `lightdash upload` the charts and the dashboard. Most dashboards are built in the web application instead, and downloaded as YAML with `lightdash download`.

=== "BI Components"

    ``` html
    <source-api url="/api/queries"></source-api>

    <period-filter default="365d"></period-filter>
    <value-filter dimension="channel"></value-filter>

    <score-card measure="revenue" compare="year"></score-card>
    <bar-chart measure="revenue" by="country"></bar-chart>

    <script src="https://unytics.io/bi-components/dist/bi-components.js" defer></script>
    ```

    A piece of any HTML page. Your endpoint `/api/queries` answers, and says what `revenue` is. Filters apply to every component of the page, and a click on a bar filters the others.

In Lightdash, the dashboard is a layout of saved charts, each with its full query and its settings. In BI Components, the dashboard is the queries: each tag says what it asks, and the page around it holds the selection.

## What each one does

<div class="compare" markdown>

| | Lightdash | BI Components |
|---|---|---|
| A dashboard is | Tiles on a grid, in the database of Lightdash: saved charts, text, headings, tabs. As code: YAML files | HTML, with [custom elements](../components.md) |
| Built with | The web application (Explore, chart editor, dashboard editor), YAML, or the AI agent | A text editor, your code, or a model |
| Charts | Bar, line, area, scatter and mixed; pie, funnel, treemap, gauge, sankey, maps; Vega-Lite; chart types made by a coding agent (Enterprise) | Bar, line, area, pie, doughnut, with several measures and two axes. Others with [your own ECharts code](../guides/custom-charts.md) |
| Tables | Pivots, totals and subtotals, conditional formats, bars in cells, frozen columns | One table with several dimensions and measures: totals, search, pages, bars, shades and variations in cells |
| Key figures | Big number, compared with the previous row of its result or with a second field, as a value or a percentage | Score card: compared with another period, a target, a sparkline |
| Filters | Dashboard filters on any field, with every operator (in the past N months, in the current quarter, between, starts with...). Parameters | Period, select, buttons, toggle. Every component follows every filter |
| Click on a chart to filter the page | From a menu: "Filter dashboard on country to", show only or exclude | Yes, on every chart and table, at once |
| Named measures | dbt YAML, or Lightdash YAML on your warehouse: sums, counts, percentiles, running totals, ratios, with formats, filters and joins | Any [semantic layer](../guides/sandbox.md#4-named-measures-sql-expressions-named-queries) your server has: the page only sends names |
| Data | Nine warehouses: BigQuery, Snowflake, Databricks, Redshift, Postgres, Trino, ClickHouse, Athena, DuckDB | Files in the browser (CSV, Parquet, JSON), or whatever your backend can query |
| Export | CSV, Excel, images, dashboard PDF, Google Sheets | [CSV and PNG](../components.md#download), per component |
| Scheduled deliveries | E-mail, Slack, Microsoft Teams, Google Chat, Google Sheets. Alerts on a threshold | None |
| Sign-in and rights | Accounts, five project roles, spaces. Row and column rules from user attributes. SSO with SAML and custom roles: Enterprise | Those of your application |
| Show it in your product | An iframe, or the React SDK, with a signed JWT: dashboards, charts, the AI agent, data apps (paid add-on) | Tags in your page, or a [sandboxed frame](../guides/sandbox.md) your page creates |
| AI | An agent that answers from the metrics, builds charts and dashboards, works in Slack and through MCP; data apps written by a coding agent (Enterprise) | No model. A format a model writes, and a sandbox to show it: [Generative AI](../guides/generative-ai.md) |
| Check a dashboard before showing it | `lightdash validate` (content against the project), `lightdash lint` (YAML against schemas) | [`validateDashboard`](../guides/api.md#validatedashboardhtml-options) and `npx bi-components validate` |
| To run it | A Node server, Postgres, workers, a headless browser for images; or Lightdash Cloud | A `<script>` tag. No server of its own |
| License and price | MIT, except an Enterprise directory under a source-available license. Cloud Pro: from $3,000 a month, unlimited users. Embedding: $0.05 per load after 1,000 | MIT. Free |

</div>

## When to use which

**Your company needs a BI tool, and your data team works in dbt.** Use Lightdash. It is built for this: metrics next to the models, an Explore page where people pick a metric and a dimension without SQL, saved charts, spaces, scheduled e-mails. Building this with BI Components means writing the application.

**People who do not write SQL want to explore.** Use Lightdash. Its Explore page, its metrics catalog and its drill-downs are made for them. BI Components has [a grid of small charts](../components.md#bar-chart-grid) to look at a table, not a query builder.

**You want charts inside your product, for your customers.** Use BI Components, unless your dashboards already live in Lightdash. The tags go in your pages, next to your own interface, with your styles, and each query goes to your API with the session of your user. Lightdash does this with an embed: your backend signs a JWT with the secret of the project, names a dashboard, and passes the attributes of the viewer, which Lightdash turns into row and column rules. It works, but the dashboard is built and stored in Lightdash, your customers' rules are written a second time as Lightdash user attributes, and each load is paid.

**Your users ask questions in a chat, and a model answers with a dashboard.** Use BI Components if the chat is yours, Lightdash if it can be Lightdash's. Lightdash's agent answers from your metrics, in Lightdash, in Slack, in Claude through MCP, or embedded in your product. With BI Components you keep your model, your prompt and your interface: the answer is HTML your application shows in a sandbox, where it can only ask for what [your server allows this user to see](../guides/security.md).

**You have a CSV or Parquet file and no server.** Use BI Components: a [static page](../guides/static-page.md) queries the file in the browser. Lightdash needs a server, a Postgres database and a warehouse (DuckDB counts).

**You need a pivot table, a funnel, a map, a PDF every Monday.** Use Lightdash. Its charts, tables and deliveries cover much more: see [what Lightdash has that BI Components does not](#what-lightdash-has-that-bi-components-does-not).

**You already have an application in React, Vue, Streamlit or plain HTML.** Use BI Components: the tags work [where HTML works](../guides/frameworks.md): see the [React](../examples/react-app.md) and [Vue](../examples/vue-app.md) apps of the examples. Lightdash's React SDK shows a Lightdash dashboard in a React application; its content is still made in Lightdash.

The two also work together: if your metrics are in Lightdash, a BI Components endpoint can answer each query through Lightdash's API, which runs a metric query with the rights of a user or a service account.

## Technical choices

### A saved chart or a tag

A Lightdash chart is a saved object. Its file holds a complete query (an explore, the IDs of its fields, filters, sorts, a limit, table calculations) and a full ECharts configuration. A dashboard places charts on a grid by their slug, and adds filters that apply to the tiles whose explore has the field. The format is rich and exact: everything the editor can set has a key. It is written by the editor, and read back by Lightdash. Writing it by hand is possible, and the documentation shows it done with coding agents, but a file is long, and it means nothing without the Lightdash project whose field IDs it names.

A BI Components tag is short because most of it is left out on purpose: `<bar-chart measure="revenue" by="country">`. The chart has no saved query and no state. Filters, the period and the clicks belong to the page, and every tag asks again when they change. The price is control: a tag has fewer settings than a Lightdash chart, and two charts of a page cannot follow different filters.

### Where metrics are defined

Lightdash has its own semantic layer, in YAML: in the `meta` of the columns of a dbt project, or in Lightdash files pointed at a warehouse. A metric has a type (sum, count distinct, percentile, running total, a formula on other metrics), a format, filters, and a description for people and agents. Joins between models are declared too. Lightdash compiles each query into SQL for the warehouse, with the rules of the viewer.

BI Components has none, and asks for none. With named measures, the page sends names and your server decides what they mean: a dbt semantic layer, Cube, SQL views, a dictionary in Python, or Lightdash itself. With SQL expressions (`table="orders" measure="sum(revenue)"`) there is no layer at all, which suits a static page or a model exploring a table.

### The viewer and the rules

In Lightdash the viewer is a Lightdash account, or for an embed an external viewer described by the JWT your backend signs. Rights come from roles and spaces (who sees which dashboard), and from user attributes (which rows and columns): a model can declare `sql_filter: ${region} = ${lightdash.attributes.region}`, and a field can require an attribute. For an embed, the attributes come from the JWT only.

In BI Components the viewer is the user of your application. Each query arrives at your API with the session or the token of that user, and your server applies the rules it already has. There is no second list of accounts and nothing to sign.

### Sandboxing

Lightdash's data apps (Enterprise) are the closest thing to a BI Components sandbox. A person describes an app in a prompt; a coding agent (Claude Code or Codex) writes a React application in an isolated machine, from the catalog of the project; Lightdash builds it with Vite and serves it in a frame. The two projects made the same choices:

<div class="compare" markdown>

| | Lightdash data apps | BI Components |
|---|---|---|
| The frame | `<iframe sandbox>` without same-origin, `allow-scripts` with forms, modals, downloads, pop-ups and navigation after a click | `<iframe sandbox="allow-scripts">`, and a second frame inside that stops navigation |
| Its policy | `default-src 'none'`; scripts, styles and requests only from the server that serves the app | `default-src 'none'`; scripts only `bi-components.js` and the files the page names; no requests |
| Data | Messages to the Lightdash page around it, which runs each request with the viewer's session | Messages to the page around it, which [checks each query](../guides/security.md#what-the-browser-checks-a-first-line) and asks your server |
| What the frame can ask | A metric query, a saved chart, exports, the current user, a call to an external API declared by an admin, saved state | A description of a query: names or expressions, never a statement |
| The code is | Written by a coding agent, built on the server, stored with versions | Written by anyone, run as written: nothing to build |
| Where it is shown | In Lightdash, on a dashboard, or in a Lightdash embed | In your page, where you call `embedDashboard` |

</div>

Two teams that let a model write what a browser runs chose the same boundary: a frame with no origin, a strict policy, and a page that answers its messages as the viewer. The difference is what each puts behind it. A Lightdash app is a product of Lightdash, with a build, versions, a builder and saved state. A BI Components dashboard is a text your application receives from a model and shows at once.

### Running it

Lightdash is a Node application with a Postgres database, a scheduler worker, optionally a headless browser for images and PDFs, and, for data apps, a sandbox provider and object storage. It is deployed with Docker or Kubernetes, or used as Lightdash Cloud. Its core is MIT. Embedding, the AI agent, data apps and the MCP server are in `packages/backend/src/ee`, under a source-available license that needs an Enterprise subscription in production.

BI Components is one JavaScript file and [an endpoint you write](../guides/backend.md). There is nothing to host that you do not already have.

## What Lightdash has that BI Components does not

Not counting what makes Lightdash a platform (accounts, spaces, the Explore page, the editors, warehouse connections, caching, the AI agent, data apps, scheduled deliveries), which BI Components leaves to your application on purpose. The list below is what a component library could have, and does not have today.

**Charts**

- Scatter, funnel, treemap, gauge, sankey.
- Maps: points, regions, heat maps, hexagons, on Leaflet.
- A chart written in Vega-Lite, saved like the others.
- Chart types a project adds, then picked by name in the editor, with typed inputs. BI Components has a script per dashboard.
- A type per series: bars, lines, areas and points mixed freely. BI Components mixes bars and lines.
- Settings for each series and axis: data labels, colors, axis bounds, totals on stacked bars, reference lines per series.
- Drill-down: from a bar, the rows behind it, or the same metric by another dimension.

**Tables**

- Pivots: dimensions in columns, and totals per row and per column.
- Subtotals, with groups that open and close.
- Conditional formats on rules: a color when a value is above a threshold, on a cell or a key figure.
- Frozen columns, hidden columns, metrics shown as rows.
- Calculations on the result: running totals, percent of the previous row or of the column total, ranks, or any SQL over the result.

**Key figures**

- A comparison with the previous row of any result, or with another field. BI Components compares periods.
- A gauge, with ranges.

**Filters**

- A filter on any field, with any operator: starts with, contains, greater than, in the current month, not in the past 7 days, between two dates.
- Calendar periods: "in the current quarter", "the previous complete month", "period to date". BI Components has days back, month to date and year to date.
- Hours, minutes and seconds as time grains.
- A filter that applies to some tiles only, or to another field on some tiles.
- A filter required before the dashboard runs.
- Parameters: values a viewer sets, used inside the SQL of metrics and dimensions.
- Filters grouped in sections, and locked on some tabs.

**Measures**

- A file format for measures, with types, formats, filters, joins, and descriptions for people and agents. BI Components leaves the dictionary to your server.
- SQL for nine warehouses. `compileSQL` writes DuckDB SQL.

**Layout**

- Tabs, text tiles, headings, a grid people move with the mouse. In BI Components these are HTML and CSS.
- Translations of the titles and texts of a dashboard, for an embed.

**Export**

- Excel, a PDF of a whole dashboard, a ZIP of every tile, Google Sheets. BI Components saves the CSV or the PNG of one component.

**Refresh**

- A dashboard that runs its queries again every few minutes, as the viewer chooses.

## What BI Components has that Lightdash does not

- **It lives in your page.** No iframe, no second application, no SDK: tags in your DOM, styled by your CSS, in any framework.
- **It has no server.** A static page queries a file in the browser; with a backend, one endpoint answers.
- **The viewer is your user.** No accounts to create, no JWT to sign, no attributes to copy: each query arrives at your API with the session of your application.
- **No platform to adopt.** Your metrics can stay where they are, and so can your sign-in.
- **A dashboard is a few lines** a model writes in one answer, and your application shows at once: nothing to save, build or upload.
- **The whole dashboard can be untrusted.** The sandbox holds the HTML and the scripts, and every query is checked before it reaches your engine.
- **Click to filter.** Every chart and table filters the page, with no menu and no attribute to write.
- **Free**, with no add-on per load.
