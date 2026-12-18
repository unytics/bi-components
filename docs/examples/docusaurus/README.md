# Docusaurus · 1 · A

A Docusaurus 3 site that documents the measures of a shop. Each page is MDX: what a measure means, then its figures, live, drawn by the React components of the library (`bi-components/react`) on DuckDB-WASM in the browser. No server.

[Open live](https://unytics.io/bi-components/examples/docusaurus/). [Source](https://github.com/unytics/bi-components/tree/main/docs/examples/docusaurus) · [All examples](https://unytics.io/bi-components/examples/)

## What it is for

Charts in your documentation, from the same file of measures as the definitions printed next to them: a page cannot say one thing and show another. The navbar switch turns the figures dark too. The guide: [Charts in your docs](https://unytics.io/bi-components/reference/frameworks/#charts-in-your-docs).

## How it works

![The static setup: the page holds the components, DuckDB-WASM answers in the browser](https://unytics.io/bi-components/assets/diagrams/static.svg)

1. Docusaurus renders each page in Node. `<Measures>` keeps the components in `<BrowserOnly>`: the text and the definitions are in the HTML, the figures come in the browser. Never `import 'bi-components/components'` at the top of a file rendered in Node.
2. `<Measures>` declares the data once per page, clears the filters when the reader leaves, and calls `dashboard.sync({ theme: { mode } })` when the switch changes.
3. `<Definition>` reads `measures.json` when the site is built.

## Run it locally

From a clone of the repository (the site takes BI Components from it, `"bi-components": "file:../../.."`; in your site, `"bi-components": "1.23.0"`):

```bash
npm ci && npm run build                          # at the root: dist/
cd docs/examples/docusaurus && npm install       # no lock file
npm start                                        # http://localhost:3000/bi-components/examples/docusaurus/
```

## Key files

| File | Role |
|---|---|
| `docs/` | The three pages, in MDX |
| `src/components/Measures.jsx` | The data of a page, in the browser only, and the light or dark mode |
| `src/components/Definition.jsx` | The definition of a measure, from `measures.json` |
| `src/theme/MDXComponents.js` | The components the pages use without importing them |
| `src/css/custom.css` | The `--bic-*` variables, from the colours of Docusaurus |
| `docusaurus.config.js` | The `baseUrl`, `<meta name="bi-components-libraries">` (ECharts and SSF, copied to `static/bi-components/`), the data |

`tests/docusaurus.e2e.mjs` builds the site and checks each page, a filter, a page reached by a link, and the dark mode.

## Swap a piece

- **Your server**: put `<SourceApi url="/api/queries" />` in `<Measures>`; the pages do not change.
- **Without React**: the tags work as they are in MDX (`<score-card measure="revenue" compare="year"></score-card>`), with the script in `scripts` of `docusaurus.config.js`, with a version.
