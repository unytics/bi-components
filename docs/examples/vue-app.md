# A Vue app

<span class="setup__tag">1 · Static page</span> <span class="setup__tag setup__tag--accent">3 · Sandbox</span>

[Open the app](https://unytics.io/bi-components/examples/vue/){ .md-button .md-button--primary } [Source on GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/vue){ .md-button }

A Vue 3 app built with Vite (composition API, `<script setup>`), which uses BI Components in the two ways an app can:

- **Static**: the components are part of the app, through the Vue components of the library (`bi-components/vue`). The browser answers their queries: DuckDB-WASM loads the sample orders, and the [file of measures](../guides/measures.md) says what `revenue` or `web_share` mean. No server.
- **Sandbox**: a dashboard written by someone else (a model, another user) is shown in a sandboxed frame, with `SandboxedDashboard`. The app is the Host: it sends every query of the frame to a FastAPI server, which checks it and applies the rights of the viewer. Change the viewer at the top: the countries change, and the browser never decided it.

Both modes name the same measures: `revenue`, `orders`, `avg_order_value`. The static mode gets them from `data/measures.json`, the sandbox from the server's file of measures, on the same orders. The figures are the same.

The same app in React: [A React app](react-app.md). The components of `bi-components/vue`: [React, Vue, Svelte](../guides/frameworks.md).

## Static: the components in the app

The app gives the components its own state as props (`:measure`), and gets the dashboard's state back in `@change` (the filters the viewer chose). A click on a bar filters the other components.

``` vue title="src/StaticDashboard.vue"
--8<-- "docs/examples/vue/src/StaticDashboard.vue"
```

- `<SourceTable :url :measures-file>` loads the CSV file in DuckDB-WASM, in the browser. The components have no `table`: they ask for measures by name, as they would ask a server.
- `?url`: Vite gives the CSV file an address named after its content (the small file of measures goes inline).
- `<Dashboard>` adds no element to the page. Its events are those of the dashboard: `@change`, `@event`, `@ready`.

## Sandbox: a dashboard someone else wrote

The dashboard is HTML, as a model writes it. The app does not read it: it gives it to the frame.

``` html title="src/dashboard.html"
--8<-- "docs/examples/vue/src/dashboard.html"
```

The app shows it, and answers its queries:

``` vue title="src/SandboxDashboard.vue"
--8<-- "docs/examples/vue/src/SandboxDashboard.vue"
```

`resolveQuery` gets each query of the frame, checked. It gathers the queries of one render and sends them in one `POST`, with who is looking:

``` js title="src/queries.js"
--8<-- "docs/examples/vue/src/queries.js"
```

**The server** is the FastAPI server of the [playground](https://unytics.io/bi-components/examples/playground/), used as it is: `POST api/queries` takes `{ profile, queries }` and answers each query with the file of measures of the playground on DuckDB, after the row-level security of the viewer. See [Python, FastAPI, Streamlit](../guides/python.md) and its [source](https://github.com/unytics/bi-components/blob/main/docs/examples/playground/servers/fastapi/main.py). On unytics.io the app and the server share one address, so the app calls `../playground/api/queries` and needs no CORS.

In a real app, `profile` is not sent by the browser: the server reads who is looking from the session (a cookie, a token). Here the menu lets you try three viewers.

**The frame** loads `bi-components.js` by its address, and ECharts next to it: the app gives that address with `components`. `npm run build` copies the `dist/` folder of the package to `public/bi-components/`, and `index.html` names that folder once:

``` html
<meta name="bi-components-libraries" content="./bi-components/">
```

The components of the static mode read the same meta to find ECharts. On this site, the meta names the folder of the library of the site instead, whose address changes with each version: a browser never keeps an old copy.

## Run it locally

From a clone of the repository: the app takes BI Components from it (`"bi-components": "file:../../.."` in `package.json`; in your app, `"bi-components": "1.10.0"`).

```bash
npm ci && npm run build                                          # at the root: dist/
pip install -r docs/examples/playground/servers/fastapi/requirements.txt
uvicorn main:app --app-dir docs/examples/playground/servers/fastapi --port 8001
```

In a second terminal:

```bash
cd docs/examples/vue
npm ci
npm run dev
```

Open the address Vite prints. `vite.config.js` forwards `/playground/api` to the server on port 8001 (`API=http://127.0.0.1:9000 npm run dev` for another one). The static mode needs no server.

| File | |
|---|---|
| [`src/App.vue`](https://github.com/unytics/bi-components/blob/main/docs/examples/vue/src/App.vue) | The two modes, one at a time (a page has one dashboard), chosen by the address: `#sandbox`. |
| [`src/StaticDashboard.vue`](https://github.com/unytics/bi-components/blob/main/docs/examples/vue/src/StaticDashboard.vue) | The components in the app, on DuckDB-WASM. |
| [`src/SandboxDashboard.vue`](https://github.com/unytics/bi-components/blob/main/docs/examples/vue/src/SandboxDashboard.vue), [`src/dashboard.html`](https://github.com/unytics/bi-components/blob/main/docs/examples/vue/src/dashboard.html) | The sandboxed dashboard and the menu of viewers. |
| [`src/queries.js`](https://github.com/unytics/bi-components/blob/main/docs/examples/vue/src/queries.js) | `resolveQuery`: one `POST` per render. |
| [`vite.config.js`](https://github.com/unytics/bi-components/blob/main/docs/examples/vue/vite.config.js) | The server during development, and the folders outside the app. |

The tests of the repository build the app and open it in Chromium (`tests/apps.e2e.mjs`): the figures render, a filter and the measure change them, and in the sandbox each viewer gets their own countries from the server.
