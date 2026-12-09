# BI Components vs dbt Charts

[dbt Charts](https://dbtcharts.com) is a language for dashboards from dbt Labs, released as open source in 2026. A dashboard, a "board", is a YAML file: SQL queries, variables for the filters, charts that map columns to axes, and a layout. The `dct` command line validates it, serves it, and renders it as HTML, PDF, PNG or SVG. dbtCharts.com hosts the boards of a Git repository for a team.

This page compares that product: the `dbt-charts` package and its hosted platform. It is not about [dbt Insights](https://docs.getdbt.com/docs/explore/navigate-dbt-insights), the query console of the dbt platform, which also has a chart tab.

dbt Charts and BI Components were both designed so that a language model can write a dashboard, and both keep it as a short text. They differ in who the text is for:

- **dbt Charts is for a data team.** Boards live next to the dbt models, are reviewed in pull requests and checked in CI. Each board holds its SQL, run by `dct` or by the platform with the warehouse credential of the project. Readers are colleagues, on dbtCharts.com or in exported files.
- **BI Components is a library for your application.** It gives you HTML tags to put in a page of your own. A tag holds no SQL: it describes a query, and your server answers it for the person looking. The dashboard can be written by someone you do not trust: a model, or one of your customers.

<div class="compare" markdown>

| | Choose dbt Charts | Choose BI Components |
|---|---|---|
| You are building | Dashboards for your company, next to your dbt project | Dashboards inside your own product or site |
| Who writes dashboards | Your data team, with a coding agent | Your developers, your users, or a model answering a user |
| Who reads them | Colleagues, on dbtCharts.com, or as PDF and images | The users of your application, already signed in to it |
| Who runs the queries | `dct` or dbtCharts.com, with the credential of the project | Your backend, as the viewer, or the browser (DuckDB-WASM) |
| A dashboard holds | SQL | Names of measures and dimensions, or one SQL expression per attribute |

</div>

This page was written in December 2026, from the source of dbt Charts (version 0.13.0 of 25 November 2026, `main` of 7 December 2026), its documentation at docs.dbtcharts.com and its website. dbt Charts is in beta and its syntax will change before 1.0: check [its documentation](https://docs.dbtcharts.com) for what changed since.

## The same dashboard, twice

=== "dbt Charts"

    ``` yaml
    title: Sales

    variables:
      period:
        input: daterange
        default: last_12_months
      channel:
        input: select
        options:
          query: channels

    queries:
      channels: SELECT DISTINCT channel FROM {{ ref('orders') }}
      total: |
        SELECT SUM(revenue) AS revenue
        FROM {{ ref('orders') }}
        WHERE {{ filter('channel', channel) }}
          AND {{ filter_date_range('date', period) }}
      by_country: |
        SELECT country, SUM(revenue) AS revenue
        FROM {{ ref('orders') }}
        WHERE {{ filter('channel', channel) }}
          AND {{ filter_date_range('date', period) }}
        GROUP BY 1

    charts:
      revenue:
        label: Revenue
        query: total
        type: kpi
        value: revenue
      revenue_by_country:
        title: Revenue by country
        query: by_country
        type: bar
        x: country
        y: revenue
        link: "?country={{ x }}"

    rows:
      - revenue
      - revenue_by_country
    ```

    A file `charts/sales.yml` in a dbt project. `dct serve` shows it at `/sales/`; dbtCharts.com shows it once pushed. Each query names the variables it follows. A comparison with last year is more SQL in `total`, shown with the `support:` of the KPI. The `link:` sets a `country` variable when a bar is clicked; another query must use it to be filtered.

=== "BI Components"

    ``` html
    <source-api url="/api/queries"></source-api>

    <period-filter default="365d"></period-filter>
    <value-filter dimension="channel"></value-filter>

    <score-card measure="revenue" compare="year"></score-card>
    <bar-chart measure="revenue" by="country" title="Revenue by country"></bar-chart>

    <script src="https://unytics.io/bi-components/dist/bi-components.js" defer></script>
    ```

    A piece of any HTML page. Your endpoint `/api/queries` answers, and knows what `revenue` means. Filters apply to every component of the page, and a click on a bar filters the others.

## What each one does

<div class="compare" markdown>

| | dbt Charts | BI Components |
|---|---|---|
| A dashboard is | A YAML file: queries, variables, charts, layout | HTML, with [custom elements](../components.md) |
| Text around the charts | Markdown blocks in the layout, or a Markdown file with charts in its prose | HTML |
| Charts | 16 core types: bar, histogram, line, area, scatter, heatmap, pie, donut, KPI, table, maps (points, bubbles, regions, shapes), callout, spark bar. Funnel. Shapes composed from them: lollipop, bullet, slope, bump, streamgraph, small multiples, moving averages, layered charts, annotations | Bar, line, area, pie, doughnut, with several measures, a second axis and reference lines. Others with [your own ECharts code](../guides/custom-charts.md) |
| Tables | Pivots, pages, spark columns, conditional formats, links per cell. Totals come from the query | Several dimensions and measures, sort, search, pages, a total row computed by the engine, bars, shades and deltas in cells |
| Key figures | KPI: a value and a support row (a variation computed in SQL) | Score card: value, comparison with a period, sparkline, target |
| Filters | 13 inputs: select, multiselect, text, number, slider, date, date range with calendar presets, checkbox, radio... Each query says which variables it follows | Period, select, buttons, toggle. Every component follows every filter |
| Click on a chart to filter the page | When the chart has a `link: "?variable={{ x }}"`, and queries use that variable | Yes, on every chart and table |
| Named measures | A source can carry a MetricFlow bundle: queries write `AGG(revenue)`, compiled to SQL | Any [semantic layer](../guides/sandbox.md#4-named-measures-sql-expressions-named-queries) your server has, the [dbt Semantic Layer](../guides/semantic-layers.md#dbt-semantic-layer) or [MetricFlow](../guides/semantic-layers.md#metricflow) included: the page only sends names |
| Data | Warehouses through dbt adapters (BigQuery, Snowflake, Databricks, Redshift, Postgres, Trino...), DuckDB, CSV, Parquet, JSON | Files in the browser (CSV, Parquet, JSON), or whatever your backend can query |
| Export | A board or a chart as PDF, PNG, SVG, HTML; the rows as JSON. No scheduled e-mails | A chart, a key figure or a table as CSV, a chart as PNG |
| Sign-in and rights | `dct serve`: none. dbtCharts.com: organizations, roles, access per folder and per board, links for people outside | Those of your application |
| Show it in your product | A rendered HTML or SVG file, a Markdown extension for MkDocs, a Streamlit component | Tags in your page, or a [sandboxed frame](../guides/sandbox.md) your page creates |
| Dashboards written by a model | A coding agent with `dct` and its skills, an MCP server, an agent in dbtCharts.com, a connector for Claude and ChatGPT | In your own chat: [Generative AI](../guides/generative-ai.md) |
| Checking a dashboard | `dct validate`: codes, line, fix, link to the docs; warnings after the queries ran; a CI workflow | `validateDashboard` and `npx bi-components validate`: tags, attributes, measures of your dictionary, rules of the sandbox |
| To run it | `dct`, a Python program (3.11 to 3.14), or dbtCharts.com | A `<script>` tag. No server of its own. |
| Price | Apache 2.0. dbtCharts.com: free up to three collaborators; a per-seat plan is announced, not priced yet | Free (MIT) |

</div>

## When to use which

**Your data team has a dbt project, and wants dashboards that do not break.** Use dbt Charts. A board reads models with `ref()`, so renaming a column and fixing the boards that read it is one pull request. `dct impact <column>` lists the boards a change touches, and `dct validate` runs in CI with no warehouse. BI Components knows nothing of dbt: your endpoint does.

**You want reports as files: a PDF, an image in a document, a chart in a README.** Use dbt Charts. Its render engine draws the same board as HTML, PDF, PNG or SVG, on the server. BI Components draws in a browser, and exports one chart at a time, from a button.

**You need maps, scatter plots, heatmaps, funnels, small multiples, pivots.** Use dbt Charts. Its charts are many more: see [what dbt Charts has that BI Components does not](#what-dbt-charts-has-that-bi-components-does-not).

**Your colleagues need a place to read the boards, with access per team.** Use dbtCharts.com: Git sync, roles, access per folder, comments, an agent that edits boards. With BI Components you would build that site yourself.

**You want charts inside your product, for your customers.** Use BI Components. The tags go in your pages, next to your interface, with your styles, and each query goes to your API with the session of your user. dbt Charts shows boards on its own server, `dct serve` or dbtCharts.com, or as files rendered in advance. Its queries run with one credential for the whole project, so every reader of a board sees the same rows; I found no row-level security per reader in its documentation. If your metrics are in the dbt Semantic Layer, the [engine of the Python package](../guides/semantic-layers.md#dbt-semantic-layer) answers the components from it, with the rights of each user added on your server.

**Your users ask questions in a chat, and a model answers with a dashboard.** Use BI Components. A dbt Charts board holds SQL, which `dct` runs with the credential of the source: its author must be trusted with that credential, which suits a data team and its agent, not a customer. A BI Components dashboard holds no statement: it runs in a [sandbox](../guides/security.md), and can only ask for what your server allows this user to see.

**You have a CSV or Parquet file and no server.** Use BI Components: a [static page](../guides/static-page.md) queries the file in the browser. dbt Charts reads such files too, but in `dct`, a Python process; without it you get files rendered in advance.

The two work together. The models and the MetricFlow measures a dbt project defines can answer the queries of BI Components, behind your endpoint. dbt Charts for the internal boards of the data team, BI Components for what customers see in the product.

## Technical choices

### YAML around SQL, or tags around a question

**dbt Charts wraps SQL in YAML.** Its README says it: SQL says what data you want to see, the YAML says how to see it. A query is ordinary SQL with Jinja (`{{ ref() }}`, `{{ filter() }}`, the variables); a chart names a query and its columns (`x: month`, `y: revenue`, `color: channel`). The query owns the grain of the data, and a table shows exactly what its query returns: totals, for instance, are rows the SQL adds. The format is closed: unknown fields are refused, `style:` is typed and not CSS, and the text of a board is Markdown with raw HTML escaped by default.

- A board can be checked completely without a browser. `dct validate` knows every field and returns a code, a line, a fix and a link; warnings point at queries and data that look wrong (an aggregate of an aggregate, a column that is all `NULL`).
- The author has the whole power of SQL: joins, window functions, a comparison with last year written by hand.
- The price is that each board repeats its logic. Two queries that should follow the same filter both write `{{ filter('channel', channel) }}`, and a comparison is SQL to write, in each board that shows one.

**BI Components uses the language of the browser.** `<bar-chart>` is a custom element: the browser parses it and runs it. A tag says what to compute (`measure="revenue" by="country" compare="year"`), never how. The query that reaches your server is a small object: measures, dimensions, filters, period.

- There is nothing to build and nothing to adopt: the same tag works in a static file, a React component, a Markdown site, a Streamlit app.
- Filters, comparisons and totals are written once, by the engine, not in each dashboard.
- Layout and text are HTML and CSS, which models write well.
- The price is expressiveness: what a question needs must exist on your server, as a measure or a table. A dashboard cannot join two tables for one chart.

### Who runs the SQL, and as whom

<div class="compare" markdown>

| | dbt Charts | BI Components |
|---|---|---|
| The SQL is written by | The author of the board | Your server (`compileSQL`), or it is not SQL at all |
| It runs | In `dct`, or in dbtCharts.com | In your backend, or DuckDB-WASM in the browser |
| With the identity of | The source: a dbt profile, or a read-only warehouse user given to the platform | The viewer, through the session of your application |
| Who may see what | Who may open which board: roles and access per path on dbtCharts.com; nothing in `dct serve` | Which rows each viewer may read: [your server decides](../guides/security.md) |
| Spending | Results cached with a time to live, one query for many readers of a board, row limits | What your server does |

</div>

The choice of dbt Charts is consistent with its readers: colleagues who may read what the project's credential reads, and authors who are trusted to write SQL. Access is decided per board, not per row. The choice of BI Components comes from the opposite case: the reader is a customer, the author may be a model, and a query is data to check against a dictionary, never a statement to run.

### Filters

In dbt Charts a variable does nothing on its own. It becomes a control above the board, a parameter in the address (`/sales/?channel=Web`), and a value that queries read: `WHERE {{ filter('channel', channel) }}`. A chart filters the page when it has a link that sets a variable, `link: "?country={{ x }}"`; marks then fade except the one selected. It is explicit, and lets two charts of a board ignore each other.

In BI Components the selection belongs to the page. Every component follows every filter, and a click on a bar is a filter too, with no attribute to write. [`<url-state>`](../components.md#selection-in-the-address) keeps the selection in the address when a link must open the same view.

### Drawing

dbt Charts has its own render engine, written in Rust, that draws every chart as SVG on the server. The same drawing becomes an HTML page, a PNG, a PDF, or even characters in a terminal, and a small script adds tooltips in the browser. It takes care of details: names of the series placed beside their lines, value labels that move off each other, five built-in themes.

BI Components draws in the browser with Apache ECharts. A chart reacts at once to a click or a hover, and follows the CSS variables and the dark mode of your page. An image of a chart is the PNG ECharts makes, from the download button.

### Running it

dbt Charts is a Python package, `dct`, that connects to the warehouse through dbt adapters. `dct serve` is a local server (FastAPI) with no access control; dbtCharts.com reads boards from a Git repository and adds sign-in, roles, comments and an agent.

BI Components is one JavaScript file, served by a CDN or bundled by your application. What answers the queries is DuckDB-WASM in the browser, or the backend you already run, with [one more endpoint](../guides/backend.md).

## What dbt Charts has that BI Components does not

Not counting what makes dbt Charts a platform (hosting, Git sync, sign-in and access per board, comments, its agent, its connector for Claude and ChatGPT), which BI Components leaves to your application on purpose. The list below is what a component library could have, and does not have today.

**Charts**

- Scatter, histogram, heatmap, funnel, maps (points, bubbles, regions), spark bars, and composed shapes: lollipop, bullet, slope, bump, dot plot, streamgraph, ranges, moving averages.
- Small multiples: one small chart per value of a column.
- Annotations: a point or a period with a text, more than a reference line.
- Value labels on the marks, names of the series beside their lines, axis bounds, logarithmic axes.
- A custom chart written as a template of SVG, with no script. BI Components takes JavaScript, which needs the sandbox.
- Five themes, and custom themes written as data. BI Components has light and dark, and CSS variables.

**Tables**

- Pivots: values of a column as columns.
- Sparklines in cells, links per cell, conditional formats with rules, frozen columns.
- A small table attached under a chart, with its data.

**Key figures**

- A callout: a card with a message and a tone (warning, positive...).

**Filters and periods**

- Text, number, slider, single date, checkbox and radio inputs; a filter required before the board shows.
- Filters that depend on each other: the options of one come from a query on the other.
- Calendar periods: `last_12_months`, `this_fiscal_quarter`, `previous_3_quarters`. BI Components has days back, month to date and year to date.
- A click that opens another board with the clicked value as its filter: drill-down between dashboards, in the page, a dialog or a new tab.

**Layout and text**

- Tabs, a grid with explicit positions, collapsible sections, as keys of the format. In BI Components these are HTML and CSS.
- A board reused inside another, and parts shared between boards.
- A Markdown document with charts inside its prose.

**Export**

- A whole dashboard as PDF, PNG or SVG, drawn on the server: for an e-mail, a slide, a README.
- The data of every query of a board as JSON, from the command line.

**Writing and checking a dashboard**

- A validator that also checks the queries against the warehouse, and warnings after they ran, each with a link to a page that explains it.
- A command that lists the dashboards using a column, before it changes.
- A command that rewrites dashboards to a new version of the syntax.
- An editor extension: autocompletion, errors as you type, a live preview.
- Importers that fetch a dashboard from Looker, Omni, Sigma or Hex, for an agent to rewrite.
- Skills for coding agents, shipped with the command line.

**Data**

- SQL in one dialect translated to the warehouse that runs it.
- A cache of results with a time to live, per board or per query.

## What BI Components has that dbt Charts does not

- **It lives in your page.** No second server, no iframe: tags in your DOM, styled by your CSS, in any framework.
- **The viewer is your user.** Each query arrives at your API with the session of your application, so each reader sees their own rows.
- **The whole dashboard can be untrusted.** It holds no SQL statement; the sandbox holds the HTML and the scripts, and every query is checked before it reaches your engine.
- **Click to filter, and filters for the whole page**, with nothing to wire in each query.
- **Comparisons and totals computed by the engine**: `compare="year"` on a card, `totals` on a table, with no SQL to write.
- **A CSV of what a component shows**, from a button on the component.
- **No server at all** for a static page: the browser queries the file.
