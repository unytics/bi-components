# Svelte · static

A Svelte 5 app on SvelteKit, prerendered with `adapter-static`. The reference dashboard of the examples, written as plain tags in a `.svelte` file, on DuckDB-WASM in the browser. No wrapper, no server.

[Open live](https://unytics.io/bi-components/examples/svelte-static/). Source: [static](https://github.com/unytics/bi-components/tree/main/docs/examples/svelte-static) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/svelte-sandbox) · [All examples](https://unytics.io/bi-components/examples/)

## What it is for

Your app owns the dashboard and the browser answers its queries. Svelte needs no wrapper: the tags are written as any HTML element. The guides: [Your page or app](https://unytics.io/bi-components/guides/page-or-app/), [On a file](https://unytics.io/bi-components/guides/on-a-file/).

## How it works

![The static setup: the page holds the components, DuckDB-WASM answers in the browser](https://unytics.io/bi-components/assets/diagrams/static.svg)

1. Every page is HTML written at build time: the layout is there before any script runs.
2. The library uses `window` and `customElements`, so `src/lib/library.js` imports it from `onMount`, which never runs on the server. The components draw once it is loaded.
3. `<source-table>` loads `data/orders.csv` into DuckDB-WASM, with the file of measures; Vite gives both files an address (`?url`).

## Run it locally

From a clone of the repository (the app takes BI Components from it, `"bi-components": "file:../../.."`; in your app, `"bi-components": "1.14.0"`):

```bash
npm ci && npm run build                      # at the root: dist/
cd docs/examples/svelte-static && npm ci
npm run dev
```

## Key files

| File | Role |
|---|---|
| `src/routes/+page.svelte` | The dashboard, as tags, then the extra chart and its measure menu |
| `src/lib/library.js` | Imports the library in the browser only |
| `src/app.html` | `<meta name="bi-components-libraries">`: the `static/bi-components/` folder, read once when the app starts |
| `vite.config.js` | `paths.base`: `/bi-components/examples/svelte-static` on the site (`BASE_PATH`), empty with `npm run dev` |
| `src/routes/+layout.js` | `prerender = true`, `trailingSlash = 'always'`: one `index.html` per route, served by GitHub Pages |

## Swap a piece

- **Another engine**: replace `<source-table>` by your [connector](https://unytics.io/bi-components/guides/your-server/).
- **React or Vue**: the same app in [React](https://unytics.io/bi-components/examples/code/react-static/) and [Vue](https://unytics.io/bi-components/examples/code/vue-static/).
