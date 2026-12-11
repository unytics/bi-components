# Static page

<span class="setup__tag">Setup 1 of 3</span>

You write the dashboard, the data is a file. The browser downloads the file and queries it locally with [DuckDB-WASM](https://duckdb.org/docs/api/wasm/overview). There is nothing to install, nothing to build and no server to run.

<div class="flow">
  <div class="flow__box flow__box--yours"><strong>Your page</strong>The tags, written by you</div>
  <div class="flow__arrow">SQL, built by the components</div>
  <div class="flow__box"><strong>DuckDB-WASM</strong>A database inside the browser</div>
  <div class="flow__arrow">downloads once</div>
  <div class="flow__box"><strong>Data files</strong>CSV, Parquet, JSON, or records pushed by a script</div>
</div>

**Choose it when** what a viewer may see fits in a file a browser can reasonably download: reports, documentation, public data, prototypes, and also the dashboard of each customer of your application, from a file written for them. The file is served as your page is: to anyone, to signed-in users only, or [with each viewer's own rows](#data-for-each-viewer).

**Choose another setup when** the data is too large to download, or must be computed by your own engine at each query: [your backend](backend.md) answers the queries instead. For a dashboard written by a model or by a user, see the [sandbox](sandbox.md).

## Your first dashboard

### 1. Write an HTML file

Create `my_first_dashboard.html` with this content:

``` html title="my_first_dashboard.html"
<source-table
  name="orders"
  url="https://unytics.io/bi-components/examples/data/orders.csv"
  date-column="date">
</source-table>

<period-filter presets="all,90d,365d,ytd"></period-filter>

<score-card title="Revenue" table="orders" measure="sum(revenue)" format="eur"></score-card>

<bar-chart
  table="orders"
  measure="sum(revenue)"
  by="country">
</bar-chart>

<line-chart
  table="orders"
  measure="sum(revenue)"
  by="date_trunc('month', date)">
</line-chart>

<script src="https://unytics.io/bi-components/dist/bi-components.js" defer></script>
```

What each part does:

- `<source-table>` loads a file into the database of the browser and names it.
- Each component describes what it shows: a `measure` (any SQL aggregate) of a `table`, split `by` a column or an expression.
- The `<script>` loads BI Components, one file with no code to write. It makes the tags work; DuckDB-WASM is downloaded from jsDelivr when the first table loads. The tag can also go in the `<head>`.
- The script also adds `layout.css` and the font Inter from its own folder: `layout.css` lays out the page around the components (a grid, the score cards in one row, a card for each chart). To do without them, write `<script src="..." data-layout="false">`: the components look the same, one under the other. See [Layout](customization.md#layout).

### 2. Open it in a browser

Open the file in any recent browser. This is the same page, live:

<source-table
  name="orders"
  url="../../examples/data/orders.csv"
  date-column="date">
</source-table>

<period-filter presets="all,90d,365d,ytd"></period-filter>

<score-card title="Revenue" table="orders" measure="sum(revenue)" format="eur"></score-card>

<bar-chart table="orders" measure="sum(revenue)" by="country"></bar-chart>

<line-chart table="orders" measure="sum(revenue)" by="date_trunc('month', date)"></line-chart>

### 3. Play with it

The dashboard is interactive without any code:

- **Click** a bar: the other components are filtered on that country. Click it again, or click the background of the chart, to remove the filter.
- **`Ctrl` / `Cmd` + click** selects several values.
- The **period** applies to every table that declares a `date-column`.

## Load your data

`<source-table>` is invisible. It takes its data from an address, or from a script.

``` html
<!-- A file: Parquet, CSV or JSON (gzip too: orders.csv.gz), recognized by its extension -->
<source-table name="orders" url="data/orders.parquet" date-column="date"></source-table>

<!-- Choose or compute columns while loading -->
<source-table name="orders" url="orders.csv" columns="*, date_trunc('month', date) as month, revenue - cost as margin"></source-table>

<!-- An API that returns JSON; `format` says what it is when the address has no extension -->
<source-table name="stars" url="https://example.com/api/stars" format="json"></source-table>
```

**The format of a file** is the `format` attribute (`parquet`, `csv`, `tsv`, `json`) when it is there; else the extension of the address (`.parquet`, `.csv`, `.tsv`, `.json`, `.ndjson`, with or without `.gz`); else the `Content-Type` of the answer (`text/csv`, `application/json`, `...parquet`); else the first bytes of the file (`PAR1` is Parquet, `[` or `{` is JSON); else CSV. A gzip file (`.csv.gz`, or any file that starts as gzip) is unzipped in the page. An export API without extension (Opendatasoft, Eurostat) is read as it is, without `format`.

**When it fails**: a download that meets a network error or an error of the server (5xx) is tried twice more, after a short wait; then each component of the table says which file could not be read, and why (HTTP 404, or no answer, CORS included). A table that takes more than 3 minutes to load, or a DuckDB-WASM that does not start within a minute, is an error too, never a skeleton forever. DuckDB-WASM cannot run in a Claude artifact, whose page may not download it: the components say so; there, the figures come from the MCP connector of the dashboards ([A live dashboard in a Claude artifact](../examples/claude-artifact.md)).

**Dates with a time zone** (`2026-12-10T23:15:03Z` in a CSV, `TIMESTAMP WITH TIME ZONE` in a Parquet file) are read as timestamps in UTC: `time::date`, `time - interval 7 day` and `date-column="time"` work as with any date.

**From a script**, for data you fetch or compute yourself: leave `url` out, give the records, then load. Calling `load(true)` again replaces the data and refreshes every component. A `<source-table>` given another `url` or other `columns` loads again by itself.

``` html
<source-table name="stars"></source-table>

<script type="module">
  const table = document.querySelector('source-table[name="stars"]');
  table.data = await (await fetch('https://example.com/api/stars')).json();   // an array of records
  await table.load(true);
</script>
```

**A SQL view** prepares the data once for several components: a join, an aggregation, nested JSON made flat. Use its name as a table.

``` html
<source-view name="top_days">
  select date, sum(revenue) as revenue from orders group by 1 order by 2 desc limit 5
</source-view>

<data-table table="top_days" by="date" measure="max(revenue)"></data-table>
```

Things to know:

- **The browser downloads the file**, so a file on another domain must allow cross-origin requests (CORS). Whoever opens the page can read all of it: see below to serve each viewer their own.
- **Several tables** can live in one page. A click filters the components of every table that has the clicked column.
- **Parquet and JSON files** make DuckDB-WASM download a reader from `extensions.duckdb.org` the first time; CSV files and records pushed by a script need nothing more.

All the attributes: [Data sources](../components.md#data-sources).

## Data for each viewer

The file is downloaded by the viewer's browser, as the page is: it can be protected the same way, and hold only what this viewer may see.

- **Behind your login.** An address on the same site as the page is requested with its cookies: `url="/data/orders.parquet"` is answered by your application, which knows who is asking.
- **One file per viewer.** That address can return a file written for this viewer, with their rows only: a Parquet file exported by your server for each customer, or the answer of an endpoint that runs one query for the signed-in user. The components then filter, group and compute in the browser, on what they were given.
- **On another site**, such as a bucket: give a signed address that expires, written into the page by your server for this viewer. Cookies are not sent to another site.
- **With a token**, load the data from a script: fetch it with your headers, then give the records to the table.

``` html
<source-table name="orders" date-column="date"></source-table>

<script type="module">
  const response = await fetch('/api/my-orders', { headers: { authorization: `Bearer ${token}` } });
  const table = document.querySelector('source-table[name="orders"]');
  table.data = await response.json();   // only this viewer's rows
  await table.load(true);
</script>
```

The browser keeps a file it has downloaded. When the same address serves different viewers, answer it with `Cache-Control: private, no-store`, or put the viewer in the address (`/data/orders.parquet?customer=42`), so that a second account in the same browser never gets the file of the first.

What a viewer may not see must not be in their file: a filter of the page hides rows, it does not protect them. When the rows of a viewer are too many to download, the queries belong on your server: that is [your backend](backend.md).

## SQL expressions, or named measures

A component asks in one of two languages, as it would a backend.

**SQL expressions**, with `table`: any DuckDB aggregate as a measure, any expression as `by`.

``` html
<score-card title="Customers" table="orders" measure="count(distinct customer_id)" format="int"></score-card>
<bar-chart table="orders" measure="sum(revenue) / count(*)" by="strftime(date, '%Y')" where="channel = 'Web'"></bar-chart>
<data-table table="orders" by="country" measure="sum(revenue) as Revenue, round(avg(revenue), 2) as Average" sort-by="Revenue desc"></data-table>
```

A trailing `as Name` gives the displayed name. `where` restricts one component; filters and the period restrict all of them. The SQL statement itself is always built by the library.

**Named measures**, without `table`, when the source has a [file of measures](measures-and-sql.md):

``` html
<source-table name="orders" url="orders.parquet" date-column="date" measures-file="measures.json"></source-table>

<score-card measure="revenue" compare="year"></score-card>
<bar-chart measure="revenue" by="country"></bar-chart>
```

Each figure is defined once, in the file, with its label and format; `compare` works as with a backend; and the same tags move to your engine later without a change. The two languages mix in one page, and share the filters.

## Put it anywhere

The page is static, so any host works: your own website or web application, GitHub Pages, Cloudflare Pages, Netlify, an S3 or Cloud Storage bucket.

The tags are standard custom elements. They also work inside:

- **a documentation site** such as MkDocs (this one), Docusaurus, Hugo or Jekyll: write the tags in the Markdown file. See [Charts in your docs](#charts-in-your-docs);
- **a framework** such as React, Vue or Svelte: `npm install bi-components`, then `import 'bi-components/components'`. See [React, Vue, Svelte](frameworks.md).

To keep a page working as it is, load a fixed version of the script rather than the latest one: see [Install and versions](install.md).

## Charts in your docs

The tags work in any page that accepts HTML, and that includes the Markdown of a documentation site. No plugin, no build step: the figures in the page are live, and filter each other. This site is written with MkDocs, and its [home page](../index.md) and [components page](../components.md) hold dashboards on a CSV file.

It suits the documentation of a data product (its volumes, its freshness, read from the published file), a report published as a page (a Parquet file written each night by a job, the page written once), or the docs of a team that show what they describe. Use [named measures](measures-and-sql.md) when the page is for many readers: each figure is defined once, in a file next to the data. The components (about 470 kB compressed with ECharts) and DuckDB-WASM (a few MB, downloaded by the first table) are kept by the browser: fine for a report, heavy for a page that shows one figure.

### MkDocs

Write the tags in the Markdown file, and load the script once, in the page or in the theme:

``` markdown
# Orders of the week

The figures below are read from `orders.parquet`, published every night.

<source-table name="orders" url="../data/orders.parquet" date-column="date" measures-file="../data/measures.json"></source-table>

<score-card measure="revenue" compare="year"></score-card>
<bar-chart measure="revenue" by="country"></bar-chart>

<script src="https://cdn.jsdelivr.net/npm/bi-components@1.14.0/dist/bi-components.js" defer></script>
```

- With `md_in_html` (Material for MkDocs), tags can sit inside grids and tabs, as on the home page of this site.
- To load the script on every page, add it to `extra_javascript` in `mkdocs.yml`.
- The addresses of the files are relative to the page as it is served. MkDocs serves `guide.md` at `guide/`: one more `../` than in the Markdown folder.
- With the instant navigation of Material for MkDocs, the components follow the change of page: a `<source-table>` of the new page loads its data.

Hugo and Jekyll take the same tags in the Markdown or the template of the page, and the script once in the layout, with a version.

### Docusaurus

A page of [Docusaurus](https://docusaurus.io) is MDX: use the React components of `bi-components/react`, inside a component of your site that declares the data of the page in `<BrowserOnly>`:

``` mdx title="docs/revenue.mdx"
<Metrics>
  <ValueFilter dimension="channel" type="segmented" />
  <ScoreCard measure="revenue" compare="year" sparkline="week" />
  <LineChart measure="revenue" time="week" compare="year" />
</Metrics>
```

`docusaurus build` renders each page in Node, where the components cannot run: never `import 'bi-components/components'` at the top of a file, and keep the figures out of the prerendered HTML. The [example](../examples/docusaurus-site.md), a site of metrics documentation ([live](https://unytics.io/bi-components/examples/docusaurus/)), shows the whole site: `<Metrics>`, the light and dark switch, the filters of each page, the definitions read from the file of measures, and where ECharts is served from. Without React, the tags also work as they are in MDX, with the script in `scripts` of `docusaurus.config.js`.

### Markdoc

[Markdoc](https://markdoc.dev) does not let HTML through: a `<bar-chart>` in a Markdoc page is shown as text. Write the tags as Markdoc tags instead, with the config of `bi-components/markdoc`:

``` markdown
{% score-card measure="revenue" compare=true /%}
{% bar-chart measure="revenue" by="country" horizontal=true /%}
```

Each one renders as its element, `<bar-chart measure="revenue" by="country" horizontal>`. Load the script once in the layout of the site. See [Markdoc](generative-ui-catalogs.md#markdoc).

## Go further

- [Components](../components.md): every tag and its attributes.
- [Custom charts and scripts](custom-charts.md): `window.dashboard` gives your scripts the same data and filters, and `dashboard.sql()` runs any SQL on the local database.
- [Theme, layout, formats, language](customization.md).

Examples of this setup:

- [Sales dashboard](https://unytics.io/bi-components/examples/sales-dashboard/): score cards, charts, a table, filters, a light and dark switch.
- [Data from any API](../examples/conference-proposals.md): a nested JSON answer made flat by a SQL view, and data fetched from an API by a script.

<script type="module" src="../../src/bi-components.js"></script>
