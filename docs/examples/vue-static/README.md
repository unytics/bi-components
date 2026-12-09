# BI Components in a Vue app: static

A Vue 3 (`<script setup>`) app built with Vite. **Static**: the components in the app, through `bi-components/vue` (`src/App.vue`), on DuckDB-WASM, the sample orders and their file of measures (`../data`). No server.

The other version, a dashboard written by someone else in a sandboxed frame: [`../vue-sandbox`](../vue-sandbox).

Live: <https://unytics.io/bi-components/examples/vue-static/>. What each file does, with the code: <https://unytics.io/bi-components/examples/vue-app/>.

## Run it

From a clone of the repository (the app takes BI Components from it: `"bi-components": "file:../../.."`; in your app, `"bi-components": "1.11.0"`), build the library:

```bash
npm ci && npm run build                                          # at the root: dist/
```

Then:

```bash
cd docs/examples/vue-static
npm ci
npm run dev
```

No server: the browser answers every query. `npm run build` writes `dist/`, which works in any folder.
