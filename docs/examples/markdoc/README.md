# BI Components as Markdoc tags

A page written in [Markdoc](https://markdoc.dev) (`dashboard.mdoc`) with the tags of BI Components: `{% bar-chart measure="revenue" by="country" /%}`. Markdoc parses it, checks it with the config of `bi-components/markdoc`, and renders it to HTML, where each tag is its element: `<bar-chart measure="revenue" by="country">`. DuckDB-WASM, in the page, answers the queries on the orders and the file of measures of `../data`. No server and no key.

- `app.js`: the config (`markdocConfig`), the text checked (`validateMarkdoc`), then rendered (`Markdoc.renderers.html`).
- `dashboard-wrong-attribute.mdoc`: a page the check refuses, each problem with its line (`index.html?doc=wrong-attribute`): a measure that is not in the file of measures, an attribute no tag has, a value of the wrong type.

From the root of the repository:

```bash
npm ci && npm run build
npm run build:examples
python3 -m http.server 8000
```

Then open <http://localhost:8000/docs/examples/markdoc/>. Guide: [A2UI, json-render and Markdoc catalogs](https://unytics.io/bi-components/guides/generative-ui-catalogs/).
