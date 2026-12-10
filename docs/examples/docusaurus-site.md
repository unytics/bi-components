# Metrics documentation in Docusaurus

<span class="setup__tag">1 · Static page</span>

[Open the site](https://unytics.io/bi-components/examples/docusaurus/){ .md-button .md-button--primary } [Source on GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/docusaurus){ .md-button }

A small [Docusaurus](https://docusaurus.io) 3 site that documents the metrics of a shop. Each page is MDX: text that says what a metric means, and its figures, live, drawn by the React components of BI Components (`bi-components/react`).

- **Shop metrics**: the key figures of the last 90 days, compared with a year before, and a period filter.
- **Revenue**: the definition of `revenue`, read from the file of measures, then score cards, a line chart compared with the year before, and two breakdowns. A filter of channel, and a click on a bar, filter every figure of the page.
- **By country**: a period, a channel and a customer type, a table of four measures by country, and a chart.

The figures are answered in the browser: DuckDB-WASM loads the sample orders, and the [file of measures](../guides/measures-and-sql.md#a-file-of-measures) says what `revenue`, `avg_order_value` or `web_share` mean. No server. The same file gives the definitions printed on the pages, so a page cannot say one thing and show another.

The switch of the navbar turns the site dark, and the figures with it. The guide: [Charts in your docs](../guides/static-page.md#charts-in-your-docs).

## A page

An MDX page writes the components as JSX, inside `<Metrics>`, the dashboard of the page:

``` mdx title="docs/revenue.mdx"
--8<-- "docs/examples/docusaurus/docs/revenue.mdx"
```

- **No import in the page.** `src/theme/MDXComponents.js` gives every MDX page the components it may use.
- **Named measures.** The components ask for `revenue` by name, with no `table` and no SQL: the file of measures answers. The same page would work on [your backend](../guides/backend.md) with `<SourceApi>` in place of `<SourceTable>`.
- **One dashboard per page.** The filters inside `<Metrics>` apply to every figure inside it.

``` js title="src/theme/MDXComponents.js"
--8<-- "docs/examples/docusaurus/src/theme/MDXComponents.js"
```

## The dashboard of a page

`<Metrics>` declares the data, once for the page, and follows the switch of the navbar:

``` jsx title="src/components/Metrics.jsx"
--8<-- "docs/examples/docusaurus/src/components/Metrics.jsx"
```

- **In the browser only.** Docusaurus renders each page to HTML when the site is built, in Node. `<BrowserOnly>` keeps the components out of that HTML: the text and the definitions are in it, the figures come in the browser, in a frame of the same height so that the page does not jump. The wrappers of `bi-components/react` are safe in Node too: they write their tags, and import the components in the browser, in an effect.
- **Never `import 'bi-components/components'`** at the top of a file rendered in Node: the build stops on `document is not defined`. Import it in an effect, or in a [client module](https://docusaurus.io/docs/advanced/client#client-modules) behind a test, since client modules run in Node too when the site is built:

    ``` js title="src/bi-components.js (in clientModules of docusaurus.config.js)"
    import ExecutionEnvironment from '@docusaurus/ExecutionEnvironment';

    if (ExecutionEnvironment.canUseDOM) {
      import('bi-components/components');
    }
    ```

- **`useBaseUrl`.** The site is served under `/bi-components/examples/docusaurus/`: the addresses of the files of `static/` take its `baseUrl`.
- **The filters of a page.** Docusaurus changes pages without loading them: the data and its dashboard stay. What the reader chose on a page is cleared when they leave it, so the next page starts from its own defaults.
- **Light and dark.** The components read the `--bic-*` variables of the page, which follow the switch on their own (below). The charts are drawn on a canvas: `dashboard.sync({ theme: { mode } })` draws them again in the other mode. Nothing is asked again.

## The definitions

`<Definition measure="revenue">` reads `measures.json` when the site is built: the definition is in the HTML of the page, and in its search index.

``` jsx title="src/components/Definition.jsx"
--8<-- "docs/examples/docusaurus/src/components/Definition.jsx"
```

## The look

The `--bic-*` variables of the [theme file](../guides/customization.md#the-theme-file) take the colours of Infima, the CSS of Docusaurus. Infima changes its variables with `data-theme="dark"`, so the components change with them.

``` css title="src/css/custom.css"
--8<-- "docs/examples/docusaurus/src/css/custom.css:1:40"
```

## The configuration

``` js title="docusaurus.config.js"
--8<-- "docs/examples/docusaurus/docusaurus.config.js"
```

- **ECharts and SSF.** The components are bundled with the site by webpack, so `bi-components.js` cannot tell where its libraries are. The `<meta name="bi-components-libraries">` of every page names a copy of the `dist/` folder of the package, which `npm run build` puts in `static/bi-components/`. Without it, they come from jsDelivr, and the console says so once.
- **On this site**, the meta names the library of the documentation instead, at an address that changes with each version: a browser never keeps an old copy. It is an absolute address: Docusaurus changes pages without loading them, and keeps the meta of the first page.
- **The data.** `staticDirectories` serves the sample data of the examples (`../data`) at the root of the site. In your site, put your files in `static/`. To answer from your server instead, put a `<SourceApi url="/api/queries" />` in `<Metrics>`: the pages do not change.
- **A versioned address in production.** npm writes the version you installed, and webpack names the bundle after its content. Do the same for what you load by its address: a folder named after the version for ECharts and SSF, or jsDelivr with a version. See [Install and versions](../guides/install.md#versions).
- **Without React**, the tags work as they are in MDX, with the attributes written as in HTML: `<score-card measure="revenue" compare="year"></score-card>`. Load the script once, with a version, in `scripts` of `docusaurus.config.js`: `{ src: 'https://cdn.jsdelivr.net/npm/bi-components@1.12.0/dist/bi-components.js', defer: true }`.

## Run it locally

From a clone of the repository: the site takes BI Components from it (`"bi-components": "file:../../.."` in `package.json`; in your site, `"bi-components": "1.12.0"`).

```bash
npm ci && npm run build          # at the root: dist/
cd docs/examples/docusaurus
npm install                      # no lock file: the latest versions package.json allows
npm start                        # http://localhost:3000/bi-components/examples/docusaurus/
```

`npm run build` writes the site in `dist/`, and `npm run serve` serves it.

| File | |
|---|---|
| [`docs/`](https://github.com/unytics/bi-components/tree/main/docs/examples/docusaurus/docs) | The three pages, in MDX. |
| [`src/components/Metrics.jsx`](https://github.com/unytics/bi-components/blob/main/docs/examples/docusaurus/src/components/Metrics.jsx) | The dashboard of a page: the data, in the browser only, and the light or dark mode. |
| [`src/components/Definition.jsx`](https://github.com/unytics/bi-components/blob/main/docs/examples/docusaurus/src/components/Definition.jsx) | The definition of a measure, from `measures.json`. |
| [`src/theme/MDXComponents.js`](https://github.com/unytics/bi-components/blob/main/docs/examples/docusaurus/src/theme/MDXComponents.js) | The components the MDX pages use without importing them. |
| [`src/css/custom.css`](https://github.com/unytics/bi-components/blob/main/docs/examples/docusaurus/src/css/custom.css) | The `--bic-*` variables, from the colours of Docusaurus; the grid of the figures. |
| [`docusaurus.config.js`](https://github.com/unytics/bi-components/blob/main/docs/examples/docusaurus/docusaurus.config.js) | The `baseUrl`, the meta of the libraries, the data. |

The tests of the repository build the site and open it in Chromium (`tests/docusaurus.e2e.mjs`): each page renders its figures, a filter changes them, a page reached by a link of the sidebar renders, and the switch of the navbar turns the components and the charts dark.
