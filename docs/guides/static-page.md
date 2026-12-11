---
budget: guide
---

# Static page

<span class="setup__tag">Setup 1 of 3</span>

You write the dashboard, the data is a file. The browser downloads it once and queries it with DuckDB-WASM: no server to run, any host works.

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/static.svg"
</figure>

**Choose it when** what a viewer may see fits in a file: a report, documentation, public data, the dashboard of each customer from a file written for them. Otherwise, see [your backend](backend.md), or the [sandbox](sandbox.md) for a dashboard written by a model. Not in a Claude artifact: `<source-table>` does not load there, and your MCP server answers ([Claude and ChatGPT](claude-chatgpt.md)).

--8<-- "docs/examples/_cards/sales-dashboard.md"

## 1. Write an HTML file

``` html title="dashboard.html"
<source-table name="orders" url="https://unytics.io/bi-components/examples/data/orders.csv" date-column="date"></source-table>

<period-filter presets="all,90d,365d,ytd"></period-filter>
<score-card title="Revenue" table="orders" measure="sum(revenue)" format="eur"></score-card>
<bar-chart table="orders" measure="sum(revenue)" by="country"></bar-chart>
<line-chart table="orders" measure="sum(revenue)" by="date_trunc('month', date)"></line-chart>

<script src="https://unytics.io/bi-components/dist/bi-components.js" defer></script>
```

Open it in a browser. `<source-table>` loads the file into the database of the browser and names it; each component asks for a `measure` (any SQL aggregate) of that `table`, split `by` a column. Click a bar: the other components filter on that country. The script also lays out the page, with `layout.css` and the font Inter.

## 2. Load your data

``` html
<!-- Parquet, CSV or JSON, gzip too, recognized by its extension -->
<source-table name="orders" url="data/orders.parquet" date-column="date"></source-table>

<!-- Named measures, defined once in a file next to the data -->
<source-table name="orders" url="orders.parquet" date-column="date" measures-file="measures.json"></source-table>
<score-card measure="revenue" compare="year"></score-card>
```

A file on another site must allow cross-origin requests (CORS). A script can give the records instead of a file, and a `<source-view>` prepares them with SQL. Every way to load: [Source table](../components.md#source-table).

## 3. Serve each viewer their rows

The browser downloads the file as it does the page: protect it the same way, and put in it only what this viewer may see. An address on your site is requested with the viewer's cookies, so your application can answer it with their rows:

``` html
<source-table name="orders" url="/data/orders.parquet?customer=42" date-column="date"></source-table>
```

Answer it with `Cache-Control: private, no-store`. A filter of the page hides rows, it does not protect them: what a viewer may not see must not be in their file. When their rows are too many to download, the queries belong on [your backend](backend.md).

## Go further

| To | See |
|---|---|
| Ask by name, or with any SQL expression | [Measures and SQL](measures-and-sql.md) |
| Formats, failures, time zones, data from a script, views | [Source table](../components.md#source-table) |
| Signed addresses, tokens, a file per viewer | [Security model](../reference/security-controls.md#a-static-page) |
| Charts in MkDocs, Docusaurus or Markdoc | [Charts in your docs](../reference/frameworks.md#charts-in-your-docs) |
| React, Vue, Svelte | [React, Vue, Svelte](in-your-app.md) |
| Pin a version, host the files yourself | [Install and versions](install.md) |
| Your own chart on the same data | [Custom charts and scripts](custom-charts.md) |
| See files queried in the browser, many dashboards in one app | [Open Data Analytics](https://opendata.unytics.io) |
