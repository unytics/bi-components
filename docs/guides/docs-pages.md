# Charts in your docs

The tags work in any page that accepts HTML, and that includes the Markdown of a documentation site: MkDocs, Docusaurus, Hugo, Jekyll, a wiki. No plugin, no build step: the figures in the page are live, and filter each other.

This site is an example: it is written with MkDocs, and its [home page](../index.md) and [components page](../components.md) hold dashboards on a CSV file. Another one is written with Docusaurus: [metrics documentation](../examples/docusaurus-site.md), [live](https://unytics.io/bi-components/examples/docusaurus/).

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

## In Docusaurus

A page of [Docusaurus](https://docusaurus.io) is MDX: Markdown with React components. Use the React components of the library, `bi-components/react`. [Example](../examples/docusaurus-site.md): a site of metrics documentation, [live](https://unytics.io/bi-components/examples/docusaurus/).

``` bash
npm install bi-components
```

``` mdx title="docs/revenue.mdx"
# Revenue

The money the shop makes from its orders, before returns.

<Metrics>
  <ValueFilter dimension="channel" type="segmented" />
  <ScoreCard measure="revenue" compare="year" sparkline="week" />
  <LineChart measure="revenue" time="week" compare="year" />
  <BarChart measure="revenue" by="country" sortBy="revenue" horizontal />
</Metrics>
```

`<Metrics>` is a component of the site: the data source of the page, in the browser only.

``` jsx title="src/components/Metrics.jsx"
import BrowserOnly from '@docusaurus/BrowserOnly';
import useBaseUrl from '@docusaurus/useBaseUrl';
import { useColorMode } from '@docusaurus/theme-common';
import { useEffect } from 'react';
import { Dashboard, SourceTable } from 'bi-components/react';

function FollowColorMode() {
  const { colorMode } = useColorMode();
  useEffect(() => {
    window.dashboard?.sync({ theme: { mode: colorMode } });
  }, [colorMode]);
  return null;
}

export default function Metrics({ children }) {
  const orders = useBaseUrl('/data/orders.parquet');
  const measures = useBaseUrl('/data/measures.json');
  return (
    <BrowserOnly fallback={<div style={{ minHeight: '30rem' }} />}>
      {() => (
        <Dashboard>
          <SourceTable name="orders" url={orders} dateColumn="date" measuresFile={measures} />
          <FollowColorMode />
          {children}
        </Dashboard>
      )}
    </BrowserOnly>
  );
}
```

To use the components in every MDX page without importing them, add them to `src/theme/MDXComponents.js` ([swizzling](https://docusaurus.io/docs/markdown-features/react#mdx-component-scope)):

``` js title="src/theme/MDXComponents.js"
import MDXComponents from '@theme-original/MDXComponents';
import { BarChart, LineChart, ScoreCard, ValueFilter } from 'bi-components/react';
import Metrics from '@site/src/components/Metrics';

export default { ...MDXComponents, Metrics, BarChart, LineChart, ScoreCard, ValueFilter };
```

**The data.** Put the files in `static/` (here `static/data/`): Docusaurus serves them under the `baseUrl` of the site, which `useBaseUrl` adds. A [file of measures](measures-and-sql.md#a-file-of-measures) next to the data defines each figure once; the components name measures, never SQL. To answer from your server instead, put a `<SourceApi url="/api/queries" />` in `<Metrics>`: the pages do not change.

**The filters** inside `<Metrics>` apply to every figure inside it: one `<Metrics>` per page. Docusaurus changes pages without loading them, and the data stays loaded: a filter chosen on a page stays on the next one. To start each page from its own defaults, clear them when the page is left:

``` jsx
function FiltersOfThePage() {
  useLayoutEffect(() => () => {
    window.dashboard?.filters.clear();
    window.dashboard?.filters.setDateRange(null);
  }, []);
  return null;
}
```

**Light and dark.** Docusaurus writes `data-theme="dark"` on `<html>`, as the components expect. Give the `--bic-*` variables of the [theme file](customization.md#the-theme-file) the colours of Infima, the CSS of Docusaurus, in `src/css/custom.css`: they follow the switch of the navbar. The charts are drawn on a canvas, so `FollowColorMode` above tells them: `dashboard.sync({ theme: { mode } })` draws them again, with no new query.

``` css title="src/css/custom.css"
:root {
  --bic-bg: var(--ifm-background-surface-color);
  --bic-fg: var(--ifm-font-color-base);
  --bic-muted: var(--ifm-color-emphasis-700);
  --bic-border: var(--ifm-color-emphasis-300);
  --bic-primary: var(--ifm-color-primary);
  --bic-font: var(--ifm-font-family-base);
}
```

**Server rendering.** `docusaurus build` renders each page to HTML in Node, where the components cannot run:

- The wrappers of `bi-components/react` are safe there: they write their tags, and import the components in the browser, in an effect. `<BrowserOnly>` (or `useIsBrowser()` in a component of yours) goes further and leaves the figures out of the HTML: nothing of them is worth prerendering, and the `fallback` keeps their height, so the page does not jump.
- Never `import 'bi-components/components'` at the top of a file that is rendered in Node: the build stops on `document is not defined`. Import it in an effect, or in a [client module](https://docusaurus.io/docs/advanced/client#client-modules) behind a test, since client modules run in Node too when the site is built:

    ``` js title="src/bi-components.js (in clientModules of docusaurus.config.js)"
    import ExecutionEnvironment from '@docusaurus/ExecutionEnvironment';

    if (ExecutionEnvironment.canUseDOM) {
      import('bi-components/components');
    }
    ```

- The HTML of a page, and its search index, hold the text, not the figures. Write in the text what a reader must find with a search: the definition of a metric, its rules. The example reads them from the file of measures when the site is built.

**ECharts and SSF.** Bundled by webpack, the components cannot tell where `echarts.js` and `ssf.js` are, and load them from jsDelivr (the console says so once). To serve them with the site, copy them from `node_modules/bi-components/dist/` to `static/`, in a folder named after the version, and name it in every page:

``` js title="docusaurus.config.js"
headTags: [
  { tagName: 'meta', attributes: { name: 'bi-components-libraries', content: '/bi-components/1.10.0/' } },
],
```

An absolute address: Docusaurus keeps the `<head>` of the first page, and a relative address would be read from the next one.

**A versioned address in production.** `npm install bi-components` writes the version in `package-lock.json`, and webpack names the bundle after its content: a new version is a new address. Do the same for anything you load by its address: a folder named after the version, as above, or jsDelivr with a version (`https://cdn.jsdelivr.net/npm/bi-components@1.10.0/dist/bi-components.js`). An address without a version, such as `https://unytics.io/bi-components/dist/bi-components.js`, changes with each release, and a browser may keep an old copy for hours.

**Without React.** The tags also work as they are in MDX, with the attributes written as in HTML: `<score-card measure="revenue" compare="year"></score-card>`. Load the script once, with a version, in `scripts` of `docusaurus.config.js`: `{ src: 'https://cdn.jsdelivr.net/npm/bi-components@1.10.0/dist/bi-components.js', defer: true }`.

## In Hugo, Jekyll

The same tags in the Markdown or the template of the page, and the script once in the layout, with a version.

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
