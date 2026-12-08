# BI Components as a json-render catalog

A recorded spec of an agent (`agent-spec.json`), with the json-render catalog of BI Components, drawn by `@json-render/react`. The agent named measures and dimensions; DuckDB-WASM, in the page, answers the queries on the orders and the file of measures of `../data`. No agent and no key.

- `app.js`: the catalog for the measures (`biCatalog`) and its prompt (`biRules`), the spec checked (`validateSpec`), the registry (`biRegistry`) with the connection of the `Dashboard`, and an action of the catalog, `tellAgent`, that the `Dashboard` triggers when the viewer filters.
- `agent-spec-unknown-measure.json`: a spec the validator refuses, each problem with the key of its element (`index.html?spec=unknown-measure`).

From the root of the repository:

```bash
npm ci && npm run build
npx esbuild docs/examples/json-render/app.js --bundle --format=esm --outfile=docs/examples/json-render/app.bundle.js --define:process.env.NODE_ENV='"production"'
python3 -m http.server 8000
```

Then open <http://localhost:8000/docs/examples/json-render/>. Guide: [A2UI and json-render catalogs](https://unytics.io/bi-components/guides/generative-ui-catalogs/).
