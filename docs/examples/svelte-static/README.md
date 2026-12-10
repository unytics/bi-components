# BI Components in a SvelteKit app: static

A Svelte 5 app on SvelteKit 3, prerendered with `adapter-static`. **Static**: the tags written in Svelte, as any HTML element (`src/routes/+page.svelte`), answered by DuckDB-WASM in the browser, on the sample orders and their file of measures (`../data`). Attributes from `$state`, DOM events (`ondata-loaded`, `ondashboard-ready`), the library imported in `onMount`. No server.

The other version, a dashboard written by someone else in a sandboxed frame: [`../svelte-sandbox`](../svelte-sandbox).

Live: <https://unytics.io/bi-components/examples/svelte-static/>. What each file does, with the code: <https://unytics.io/bi-components/examples/svelte-app/>.

## Run it

From a clone of the repository (the app takes BI Components from it: `"bi-components": "file:../../.."`; in your app, `"bi-components": "1.12.0"`), build the library:

```bash
npm ci && npm run build                                          # at the root: dist/
```

Then:

```bash
cd docs/examples/svelte-static
npm ci
npm run dev
```

No server: the browser answers every query. `npm run build` writes `dist/`, for the root of a server; `BASE_PATH=/some/path npm run build` for an app under a path. The site builds it with `npm run build:apps` at the root of the repository.
