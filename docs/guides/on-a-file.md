---
budget: guide
---

# On a file

<span class="setup__tag">Who answers the queries? A · The browser, on a file</span>

The data is a file. The browser downloads it once and queries it with DuckDB-WASM: no server to run, any host works.

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/static.svg"
</figure>

**Choose it when** what a viewer may see fits in a file: a report, documentation, public data, the dashboard of each customer from a file written for them. Data too large to download, or not the same for everyone: [B · Your server](your-server.md). Not in Claude: `<source-table>` does not load in an artifact, and your MCP server answers ([Claude and ChatGPT](claude-chatgpt.md)).

--8<-- "docs/examples/_cards/measures-explorer.md"

## 1. Load your data

``` html
<!-- Parquet, CSV or JSON, gzip too, recognized by its extension -->
<source-table name="orders" url="data/orders.parquet" date-column="date"></source-table>

<!-- Named measures, defined once in a file next to the data -->
<source-table name="orders" url="orders.parquet" date-column="date" measures-file="measures.json"></source-table>
<score-card measure="revenue" compare="year"></score-card>
```

`<source-table>` loads the file into the database of the browser and names it. A file on another site must allow cross-origin requests (CORS). A script can give the records instead of a file, and a `<source-view>` prepares them with SQL. Every way to load: [Source table](../reference/components.md#source-table).

## 2. Serve each viewer their rows

The browser downloads the file as it does the page: protect it the same way, and put in it only what this viewer may see. An address on your site is requested with the viewer's cookies, so your application can answer it with their rows:

``` html
<source-table name="orders" url="/data/orders.parquet?customer=42" date-column="date"></source-table>
```

Answer it with `Cache-Control: private, no-store`. A filter of the page hides rows, it does not protect them: what a viewer may not see must not be in their file.

## 3. In a sealed frame

A dashboard written by a model runs in a frame with no network: it cannot download its file. Your page loads it instead and answers the frame with the same engine, so the same HTML gives the same figures:

``` js
const engine = createDuckDBEngine();
engine.load(html, { base: dashboardUrl });   // its files are relative to the dashboard
embedDashboard(container, { html, resolveQuery: engine.resolveQuery });
```

Detail: [DuckDB-WASM in the Host](../reference/embed-dashboard.md#duckdb-wasm-dashboards-with-source-table). [Open Data Analytics](https://opendata.unytics.io) shows a gallery of dashboards built this way.

## Go further

| To | See |
|---|---|
| Ask by name, or with any SQL expression | [Measures and SQL](measures-and-sql.md) |
| Formats, failures, time zones, data from a script, views | [Source table](../reference/components.md#source-table) |
| Signed addresses, tokens, a file per viewer | [Security controls](../reference/security-controls.md#a-static-page) |
