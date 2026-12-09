# Metrics documentation in Docusaurus

A Docusaurus 3 site that documents the metrics of a shop: each page is MDX, with the definition of a metric and its figures, live, drawn by the React components of BI Components (`bi-components/react`). The figures are answered in the browser by DuckDB-WASM, on the sample orders and their file of measures (`../data`). No server.

- `docs/`: the three pages (`index.mdx`, `revenue.mdx`, `by-country.mdx`).
- `src/components/Metrics.jsx`: the dashboard of a page, in the browser only (`<BrowserOnly>`), and the light or dark mode of the site.
- `src/components/Definition.jsx`: the definition of a measure, read from `measures.json` when the site is built.
- `src/theme/MDXComponents.js`: the components the pages use without importing them.
- `src/css/custom.css`: the `--bic-*` variables, from the colours of Docusaurus.

Live: <https://unytics.io/bi-components/examples/docusaurus/>. What each file does, with the code: <https://unytics.io/bi-components/examples/docusaurus-site/>.

## Run it

From a clone of the repository (the site takes BI Components from it: `"bi-components": "file:../../.."`; in your site, `"bi-components": "1.11.0"`):

```bash
npm ci && npm run build          # at the root: dist/
cd docs/examples/docusaurus
npm install                      # no lock file: the latest versions package.json allows
npm start                        # http://localhost:3000/bi-components/examples/docusaurus/
```

`npm run build` writes the site in `dist/`; `npm run serve` serves it.
