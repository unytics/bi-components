---
budget: guide
---

# Your page or app

<span class="setup__tag">Who writes the tags? 1 · You</span>

You write the tags in your page, as any HTML. One source tag says who answers their queries; the other tags never change.

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/page.svg"
</figure>

**Choose it when** you write the dashboards: a report, your docs, the pages of your product. When a model or your users write them, see [A model in your app](model-in-your-app.md); in Claude or ChatGPT, [Claude and ChatGPT](claude-chatgpt.md).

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

Open it in a browser. Each component asks for a `measure` of a `table`, split `by` a column. Click a bar: the other components filter on that country. The script also lays out the page, with `layout.css` and the font Inter.

## 2. Choose who answers

Replace the source tag; keep the rest.

| Source tag | Who answers |
|---|---|
| `<source-table>` | [A · The browser, on a file](on-a-file.md) |
| `<source-api>` | [B · Your server](your-server.md) |
| `<source-cube>`, `<source-supabase>` | [C · A hosted engine](semantic-layers.md) |

With `<source-api>`, Cube or Supabase, the components name measures the engine knows (`measure="revenue"`) instead of SQL, and DuckDB-WASM is never downloaded.

## 3. In your app

The tags are HTML elements: React, Vue and Svelte render them as they are, with typed wrappers if you want them; Streamlit and Python apps too. See [In your app](in-your-app.md).

## Go further

| To | See |
|---|---|
| Ask by name, or with any SQL expression | [Measures and SQL](measures-and-sql.md) |
| Theme, layout, formats, language | [Customization](customization.md) |
| Charts in MkDocs, Docusaurus or Markdoc | [Charts in your docs](../reference/frameworks.md#charts-in-your-docs) |
| A single-page app | [In a single-page application](../reference/frameworks.md#in-a-single-page-application) |
| A PDF on the server | [Print](../reference/components.md#a-pdf-on-the-server) |
| Your own chart on the same data | [Custom charts and scripts](custom-charts.md) |
| Tags of your own, for every dashboard | [Add your own components](own-components.md) |
| Pin a version, host the files yourself | [Install and versions](../reference/install.md) |
