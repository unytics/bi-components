# Vue · static

A Vue 3 app built with Vite (`<script setup>`). The reference dashboard of the examples, written with the Vue components of the library (`bi-components/vue`), on DuckDB-WASM in the browser. No server.

[Open live](https://unytics.io/bi-components/examples/vue-static/). Source: [static](https://github.com/unytics/bi-components/tree/main/docs/examples/vue-static) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/vue-sandbox) · [All examples](https://unytics.io/bi-components/examples/)

## What it is for

Your app owns the dashboard: you write it in a `.vue` file, in your repository, and the browser answers its queries. Use it for a page whose data a viewer may read whole. The guides: [Your page or app](https://unytics.io/bi-components/guides/page-or-app/), [On a file](https://unytics.io/bi-components/guides/on-a-file/).

## How it works

![The static setup: the page holds the components, DuckDB-WASM answers in the browser](https://unytics.io/bi-components/assets/diagrams/static.svg)

1. `<SourceTable>` loads `data/orders.csv` into DuckDB-WASM, with the file of measures `data/measures.json`.
2. The components ask for measures by name (`revenue`, `orders`): no SQL in the app.
3. Below the reference dashboard, a chart whose measure is the state of the app (`:measure`), and the filters of the dashboard read back in `@change`.

## Run it locally

From a clone of the repository (the app takes BI Components from it, `"bi-components": "file:../../.."`; in your app, `"bi-components": "1.14.0"`):

```bash
npm ci && npm run build                     # at the root: dist/
cd docs/examples/vue-static && npm ci
npm run dev
```

`npm run build` writes `dist/`, which works in any folder.

## Key files

| File | Role |
|---|---|
| `src/App.vue` | The dashboard: `<Dashboard>`, `<SourceTable>`, the charts, then the extra chart |
| `index.html` | `<meta name="bi-components-libraries">`: where the components find ECharts |
| `package.json` | `copy-library`: copies `dist/` of the package to `public/bi-components/` before `dev` and `build` |
| `../data/` | The sample orders, their measures and the reference dashboard, shared by the examples |

## Swap a piece

- **Another engine**: replace `<SourceTable>` by your [connector](https://unytics.io/bi-components/guides/your-server/); the components do not change.
- **React or Svelte**: the same app in [React](https://unytics.io/bi-components/examples/code/react-static/) and [Svelte](https://unytics.io/bi-components/examples/code/svelte-static/).
