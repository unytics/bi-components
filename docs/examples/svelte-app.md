# A SvelteKit app

<span class="setup__tag">1 · Static page</span> <span class="setup__tag setup__tag--accent">3 · Sandbox</span>

[Open the app](https://unytics.io/bi-components/examples/svelte/){ .md-button .md-button--primary } [Source on GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/svelte){ .md-button }

A Svelte 5 app on SvelteKit, prerendered with `adapter-static`, which uses BI Components in the two ways an app can:

- **Static** (`/`): the tags are written in a `.svelte` file, as any HTML element. Svelte needs no wrapper and no setting. The browser answers their queries: DuckDB-WASM loads the sample orders, and the [file of measures](../guides/measures.md) says what `revenue` or `web_share` mean. No server.
- **Sandbox** ([`/sandbox/`](https://unytics.io/bi-components/examples/svelte/sandbox/)): a dashboard written by someone else (a model, another user) is shown in a sandboxed frame, with `embedDashboard`. The app is the Host: it sends every query of the frame to a FastAPI server, which checks it and applies the rights of the viewer.

It is the same app as the [React app](react-app.md) and the [Vue app](vue-app.md): the same dashboard, the same server, the same figures. Two differences come from SvelteKit: each mode is a route, a page of its own in the build, and every page is HTML written at build time.

## Static: the tags in Svelte

``` svelte title="src/routes/+page.svelte"
--8<-- "docs/examples/svelte/src/routes/+page.svelte"
```

- **Attributes** are written as in HTML: `measures-file`, `sort-by`, `breakdown-by`. A value from the state of the app (`{measure}`, a `$state`) is written into the attribute, and the component asks again when it changes.
- **Events** of a tag are DOM events: `ondata-loaded` on `<source-table>`, and `<svelte:document ondashboard-ready>` for the dashboard of the page. The app follows the selection with `window.dashboard.subscribe`, and asks DuckDB-WASM itself with `dashboard.sql`.
- **Prerendering.** The tags are in the HTML of the build: the layout of the page is there before any script runs. The library is not: its modules use `window` and `customElements` as soon as they run, so it is imported from `onMount`, which never runs on the server. The components draw once it is loaded.
- `?url`: Vite gives the CSV file and the file of measures addresses named after their content (`assetsInlineLimit: 0` keeps the small file of measures a file).

## Where the library comes from

``` js title="src/lib/library.js"
--8<-- "docs/examples/svelte/src/lib/library.js"
```

`src/app.html`, the shell of every page, names one folder:

``` html
<meta name="bi-components-libraries" content="%sveltekit.assets%/bi-components/">
```

`npm run dev` and `npm run build` copy the `dist/` folder of the package to `static/bi-components/`. The static mode imports `bi-components.js` from there, and each sandboxed frame loads the same file, with ECharts next to it: one download for both.

The folder is read once, when the app starts. SvelteKit changes pages without loading another document, and the folder is relative to the first page.

On this site, the meta of each page names the folder of the library of the site instead, whose address changes with each version: a browser never keeps an old copy.

## Sandbox: a dashboard someone else wrote

The dashboard is the HTML of the React and Vue apps, as a model writes it: tags and names of measures, no SQL (`src/lib/dashboard.html`). The app shows it, and answers its queries:

``` svelte title="src/routes/sandbox/+page.svelte"
--8<-- "docs/examples/svelte/src/routes/sandbox/+page.svelte"
```

- An [attachment](https://svelte.dev/docs/svelte/@attach) (`{@attach sandbox}`) creates the frame when the `<div>` is in the page, and destroys it when it leaves. The module of the Host is imported there, in the browser.
- `resolveQuery` (`src/lib/queries.js`, as in the React app) sends the queries of one render in one `POST`, with the viewer. It reads `profile` when a batch leaves: another viewer never creates the frame again. `$effect` calls `dashboard.setState`, and the dashboard asks again.

**The server** is the FastAPI server of the [playground](https://unytics.io/bi-components/examples/playground/), used as it is: `POST api/queries` takes `{ profile, queries }` and answers each query with the file of measures of the playground on DuckDB, after the row-level security of the viewer. On unytics.io the app and the server share one address, so the app calls `../playground/api/queries` and needs no CORS. In a real app, `profile` is not sent by the browser: the server reads who is looking from the session.

## Published under a path

``` js title="vite.config.js"
--8<-- "docs/examples/svelte/vite.config.js"
```

SvelteKit 3 takes its options in `vite.config.js`. `paths.base` is `/bi-components/examples/svelte` on this site (`BASE_PATH`, set by `npm run build:apps`), empty with `npm run dev`. `src/routes/+layout.js` sets `prerender = true` and `trailingSlash = 'always'`: `/sandbox/` is the file `sandbox/index.html`, which GitHub Pages serves.

## Run it locally

From a clone of the repository: the app takes BI Components from it (`"bi-components": "file:../../.."` in `package.json`; in your app, `"bi-components": "1.10.0"`).

```bash
npm ci && npm run build                                          # at the root: dist/
pip install -r docs/examples/playground/servers/fastapi/requirements.txt
uvicorn main:app --app-dir docs/examples/playground/servers/fastapi --port 8001
```

In a second terminal:

```bash
cd docs/examples/svelte
npm ci
npm run dev
```

Open the address Vite prints. `vite.config.js` forwards `/playground/api` to the server on port 8001 (`API=http://127.0.0.1:9000 npm run dev` for another one). The static mode needs no server. `npm run build` writes the static files to `dist/`; `npm run preview` serves them.

| File | |
|---|---|
| [`src/routes/+layout.svelte`](https://github.com/unytics/bi-components/blob/main/docs/examples/svelte/src/routes/+layout.svelte) | The two modes, one route each (a page has one dashboard). |
| [`src/routes/+page.svelte`](https://github.com/unytics/bi-components/blob/main/docs/examples/svelte/src/routes/+page.svelte) | The tags in the app, on DuckDB-WASM. |
| [`src/routes/sandbox/+page.svelte`](https://github.com/unytics/bi-components/blob/main/docs/examples/svelte/src/routes/sandbox/+page.svelte), [`src/lib/dashboard.html`](https://github.com/unytics/bi-components/blob/main/docs/examples/svelte/src/lib/dashboard.html) | The sandboxed dashboard and the menu of viewers. |
| [`src/lib/library.js`](https://github.com/unytics/bi-components/blob/main/docs/examples/svelte/src/lib/library.js) | The library, in the browser only. |
| [`src/lib/queries.js`](https://github.com/unytics/bi-components/blob/main/docs/examples/svelte/src/lib/queries.js) | `resolveQuery`: one `POST` per render. |
| [`src/app.html`](https://github.com/unytics/bi-components/blob/main/docs/examples/svelte/src/app.html), [`vite.config.js`](https://github.com/unytics/bi-components/blob/main/docs/examples/svelte/vite.config.js) | The shell of the pages, the options of SvelteKit, and the server during development. |

The tests of the repository build the app and open it in Chromium (`tests/svelte.e2e.mjs`), as it is built and as the site publishes it: the tags are in the prerendered HTML, the figures render, a filter and the measure change them, each viewer of the sandbox gets their own countries from the server, and the components render again after a change of page without reloading.
