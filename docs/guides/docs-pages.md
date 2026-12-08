# Charts in your docs

The tags work in any page that accepts HTML, and that includes the Markdown of a documentation site: MkDocs, Docusaurus, Hugo, Jekyll, a wiki. No plugin, no build step: the figures in the page are live, and filter each other.

This site is an example: it is written with MkDocs, and its [home page](../index.md) and [components page](../components.md) hold dashboards on a CSV file.

## In MkDocs

Write the tags in the Markdown file, and load the script once, in the page or in the theme:

``` markdown
# Orders of the week

The figures below are read from `orders.parquet`, published every night.

<source-table name="orders" url="../data/orders.parquet" date-column="date" measures-file="../data/measures.json"></source-table>

<score-card measure="revenue" compare="year"></score-card>
<bar-chart measure="revenue" by="country"></bar-chart>

<script src="https://unytics.io/bi-components/dist/bi-components.js" defer></script>
```

- With `md_in_html` (Material for MkDocs), tags can sit inside grids and tabs, as on the home page of this site.
- To load the script on every page, add it to `extra_javascript` in `mkdocs.yml`.
- The addresses of the files are relative to the page as it is served. MkDocs serves `guide.md` at `guide/`: one more `../` than in the Markdown folder.
- With the instant navigation of Material for MkDocs, the components follow the change of page: a `<source-table>` of the new page loads its data.

## In Docusaurus, Hugo, Jekyll

The same tags in the Markdown or the template of the page. In MDX (Docusaurus), write the attributes as in HTML, and load the script once in the configuration (`scripts` in `docusaurus.config.js`).

## In Markdoc

[Markdoc](https://markdoc.dev) does not let HTML through: a `<bar-chart>` in a Markdoc page is shown as text. Write the tags as Markdoc tags instead, with the config of `bi-components/markdoc`:

``` markdown
{% score-card measure="revenue" compare=true /%}
{% bar-chart measure="revenue" by="country" horizontal=true /%}
```

Each one renders as its element, `<bar-chart measure="revenue" by="country" horizontal>`. Load the script once in the layout of the site. See [Markdoc](generative-ui-catalogs.md#markdoc).

## What it is for

- **The documentation of a data product**: its volumes, its distributions, its freshness, read from the published file.
- **A report published as a page**: a Parquet file written each night by a job, the page that reads it written once.
- **The documentation of a team**, which shows what it describes: the figures of an API, the use of an internal tool.

Use [named measures](measures-and-sql.md) when the page is for many readers: each figure is defined once, in a file next to the data. SQL expressions fit a page written once by its author.

## What to know

- **Whoever opens the page can download the files.** Publish only what its readers may see. See [Data for each viewer](static-page.md#data-for-each-viewer).
- **The weight.** The components (about 450 kB compressed) and DuckDB-WASM (a few MB, downloaded by the first table) are kept by the browser. Fine for a report; heavy for a page that only shows one figure.
- **Size of the data.** A file of a few million rows queries well in a browser. Beyond, the queries belong on a server: see [your backend](backend.md).
