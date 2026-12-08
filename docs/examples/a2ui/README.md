# BI Components as an A2UI catalog

A recorded message of an agent (`agent-message.json`), with the A2UI catalog of BI Components, drawn by the Lit renderer of A2UI. The agent named measures and dimensions; DuckDB-WASM, in the page, answers the queries on the orders and the file of measures of `../data`. No agent and no key.

- `app.js`: the catalog for the measures (`biCatalog`), the message checked (`validateA2ui`), the surfaces drawn (`MessageProcessor`, `<a2ui-surface>`), the actions to the agent shown in a panel.
- `agent-message.json`: a `Dashboard` with filters, key figures, charts and a table, and a `Text` of the basic catalog. Its `onFilterChange` sends `filtersChanged` with the filters of the viewer.
- `agent-message-unknown-measure.json`: a message the validator refuses, each problem with the id of its component (`index.html?message=unknown-measure`).

From the root of the repository:

```bash
npm ci && npm run build
npx esbuild docs/examples/a2ui/app.js --bundle --format=esm --outfile=docs/examples/a2ui/app.bundle.js
python3 -m http.server 8000
```

Then open <http://localhost:8000/docs/examples/a2ui/>. Guide: [A2UI and json-render catalogs](https://unytics.io/bi-components/guides/generative-ui-catalogs/).
