# Vue · 2 · B

A Vue 3 app built with Vite (`<script setup>`). A dashboard written by someone else (the reference dashboard of the examples) runs in a sandboxed frame, with `SandboxedDashboard` of `bi-components/vue`. The app is the Host: a FastAPI server answers every query, with the rights of the viewer.

The site runs the static version: [open it live](https://unytics.io/bi-components/examples/vue-static/). Source: [static](https://github.com/unytics/bi-components/tree/main/docs/examples/vue-static) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/vue-sandbox) · [All examples](https://unytics.io/bi-components/examples/)

## What it is for

A model or another user writes the dashboard; your app shows it without trusting it. Change the viewer at the top: the countries change, and the browser never decided it. The guide: [A model in your app](https://unytics.io/bi-components/guides/model-in-your-app/).

## How it works

![The sandbox setup: the dashboard runs in a frame without network, the Host checks each query and your server answers](https://unytics.io/bi-components/assets/diagrams/sandbox.svg)

1. `SandboxedDashboard` puts `data/dashboard.html` in a frame with no network and no access to the app.
2. The frame asks for measures by name. The Host checks each query, then `resolveQuery` (`src/queries.js`, `httpResolver` of the library) sends each query in its own `POST`, with the viewer: each component draws as soon as its answer arrives.
3. The server of the playground answers `POST api/queries` on DuckDB, after the row-level security of the viewer. In a real app it reads the viewer from the session.

## Run it locally

From a clone of the repository, build the library and start the server, then the app in a second terminal:

```bash
npm ci && npm run build && pip install -r docs/examples/server/requirements.txt
uvicorn server:app --app-dir docs/examples/server --port 8001
cd docs/examples/vue-sandbox && npm ci && npm run dev
```

`vite.config.js` forwards `/playground/api` to the server (`API=http://127.0.0.1:9000 npm run dev` for another address).

## Key files

| File | Role |
|---|---|
| `src/App.vue` | The viewer menu and `<SandboxedDashboard>` |
| `src/queries.js` | `resolveQuery`: the queries of one render in one request |
| `index.html` | `<meta name="bi-components-libraries">`: the `bi-components.js` each frame loads |
| `../data/dashboard.html` | The dashboard, as a model writes it: tags and names of measures, no SQL |

## Swap a piece

- **Another server**: point `resolveQuery` to your backend; it must answer `{ contract, columns, rows, meta }` for each query (the [query contract](https://unytics.io/bi-components/reference/query-contract/)).
- **React or Svelte**: the same app in [React](https://unytics.io/bi-components/examples/code/react-sandbox/) and [Svelte](https://unytics.io/bi-components/examples/code/svelte-sandbox/).
