# A Vue app

<span class="setup__tag">1 · Static page</span> <span class="setup__tag setup__tag--accent">3 · Sandbox</span>

[Open the app](https://unytics.io/bi-components/examples/vue-static/){ .md-button .md-button--primary }

Source: [static](https://github.com/unytics/bi-components/tree/main/docs/examples/vue-static) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/vue-sandbox)

Two Vue 3 apps built with Vite (composition API, `<script setup>`), one for each way an app can use BI Components:

- **Static** (`vue-static`): the components are part of the app, through the Vue components of the library (`bi-components/vue`). The browser answers their queries: DuckDB-WASM loads the sample orders, and the [file of measures](../guides/measures-and-sql.md#a-file-of-measures) says what `revenue` or `web_share` mean. No server.
- **Sandbox** (`vue-sandbox`): a dashboard written by someone else (a model, another user) is shown in a sandboxed frame, with `SandboxedDashboard`. The app is the Host: it sends every query of the frame to a FastAPI server, which checks it and applies the rights of the viewer. Change the viewer at the top: the countries change, and the browser never decided it.

The site runs the static version. Each folder is a complete app: copy the one you need. Compared with the static app, the sandbox app shows the reference dashboard of the examples (`data/dashboard.html`), `resolveQuery` in `src/queries.js`, and `SandboxedDashboard`.

Both name the same measures: `revenue`, `orders`, `avg_order_value`. The static app gets them from `data/measures.json`, the sandbox from the server's file of measures, on the same orders. The figures are the same.

The same apps in React: [A React app](react-app.md). The components of `bi-components/vue`: [React, Vue, Svelte](../guides/frameworks.md).

## Static: the components in the app

The app writes the reference dashboard of the examples (`data/dashboard.html`) with its components, then adds a chart whose measure is its own state, a prop (`:measure`), and gets the dashboard's state back in `@change` (the filters the viewer chose). A click on a bar filters the other components.

``` vue title="vue-static/src/App.vue"
--8<-- "docs/examples/vue-static/src/App.vue"
```

- `<SourceTable :url :measures-file>` loads the CSV file in DuckDB-WASM, in the browser. The components have no `table`: they ask for measures by name, as they would ask a server.
- `?url`: Vite gives the CSV file an address named after its content (the small file of measures goes inline).
- `<Dashboard>` adds no element to the page. Its events are those of the dashboard: `@change`, `@event`, `@ready`.

## Sandbox: a dashboard someone else wrote

The dashboard is HTML, as a model writes it. The app does not read it: it gives it to the frame.

``` html title="data/dashboard.html"
--8<-- "docs/examples/data/dashboard.html"
```

The app shows it, and answers its queries:

``` vue title="vue-sandbox/src/App.vue"
--8<-- "docs/examples/vue-sandbox/src/App.vue"
```

`resolveQuery` gets each query of the frame, checked. It gathers the queries of one render and sends them in one `POST`, with who is looking:

``` js title="vue-sandbox/src/queries.js"
--8<-- "docs/examples/vue-sandbox/src/queries.js"
```

**The server** is the example server (FastAPI) of the [playground](https://unytics.io/bi-components/examples/playground/), used as it is: `POST api/queries` takes `{ profile, queries }` and answers each query with the file of measures of the playground on DuckDB, after the row-level security of the viewer. See [Python, FastAPI, Streamlit](../guides/python.md) and its [source](https://github.com/unytics/bi-components/blob/main/docs/examples/server/server.py). On unytics.io the app and the server share one address, so the app calls `../playground/api/queries` and needs no CORS.

In a real app, `profile` is not sent by the browser: the server reads who is looking from the session (a cookie, a token). Here the menu lets you try three viewers.

**The frame** loads `bi-components.js` by its address, and ECharts next to it: the app gives that address with `components`. `npm run build` copies the `dist/` folder of the package to `public/bi-components/`, and `index.html` names that folder once:

``` html
<meta name="bi-components-libraries" content="./bi-components/">
```

The static app has the same meta: its components read it to find ECharts. On this site, the meta names the folder of the library of the site instead, whose address changes with each version: a browser never keeps an old copy.

## Run it locally

From a clone of the repository: each app takes BI Components from it (`"bi-components": "file:../../.."` in `package.json`; in your app, `"bi-components": "1.14.0"`).

```bash
npm ci && npm run build                                          # at the root: dist/
```

The static app needs nothing more:

```bash
cd docs/examples/vue-static
npm ci
npm run dev
```

The sandbox app needs the FastAPI server. Start it, then the app in a second terminal:

```bash
pip install -r docs/examples/server/requirements.txt
uvicorn server:app --app-dir docs/examples/server --port 8001
```

```bash
cd docs/examples/vue-sandbox
npm ci
npm run dev
```

Open the address Vite prints. `vite.config.js` forwards `/playground/api` to the server on port 8001 (`API=http://127.0.0.1:9000 npm run dev` for another one).

| File | |
|---|---|
| [`vue-static/src/App.vue`](https://github.com/unytics/bi-components/blob/main/docs/examples/vue-static/src/App.vue) | The components in the app, on DuckDB-WASM. |
| [`vue-static/vite.config.js`](https://github.com/unytics/bi-components/blob/main/docs/examples/vue-static/vite.config.js) | The sample data, outside the app folder. |
| [`vue-sandbox/src/App.vue`](https://github.com/unytics/bi-components/blob/main/docs/examples/vue-sandbox/src/App.vue), [`data/dashboard.html`](https://github.com/unytics/bi-components/blob/main/docs/examples/data/dashboard.html) | The sandboxed dashboard and the menu of viewers. |
| [`vue-sandbox/src/queries.js`](https://github.com/unytics/bi-components/blob/main/docs/examples/vue-sandbox/src/queries.js) | `resolveQuery`: one `POST` per render. |
| [`vue-sandbox/vite.config.js`](https://github.com/unytics/bi-components/blob/main/docs/examples/vue-sandbox/vite.config.js) | The server during development. |

The tests of the repository build both apps and open them in Chromium (`tests/apps.e2e.mjs`): in the static app the figures render, and a filter and the measure change them; in the sandbox app each viewer gets their own countries from the server. A test checks that the three sandbox apps, in React, Vue and Svelte, show the same `dashboard.html` (`tests/example_sources.test.mjs`).
