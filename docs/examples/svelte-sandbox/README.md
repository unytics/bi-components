# Svelte · 2 · B

A Svelte 5 app on SvelteKit. A dashboard written by someone else (the reference dashboard of the examples) runs in a sandboxed frame, with `embedDashboard`. The app is the Host: a FastAPI server answers every query, with the rights of the viewer.

The site runs the static version: [open it live](https://unytics.io/bi-components/examples/svelte-static/). Source: [static](https://github.com/unytics/bi-components/tree/main/docs/examples/svelte-static) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/svelte-sandbox) · [All examples](https://unytics.io/bi-components/examples/)

## What it is for

A model or another user writes the dashboard; your app shows it without trusting it. The guide: [A model in your app](https://unytics.io/bi-components/guides/model-in-your-app/).

## How it works

![The sandbox setup: the dashboard runs in a frame without network, the Host checks each query and your server answers](https://unytics.io/bi-components/assets/diagrams/sandbox.svg)

1. An [attachment](https://svelte.dev/docs/svelte/@attach) (`{@attach sandbox}`) creates the frame when its `<div>` enters the page and destroys it when it leaves. The module of the Host is imported there, in the browser.
2. `resolveQuery` (`src/lib/queries.js`, `httpResolver` of the library) sends each query in its own `POST`, with the viewer it reads when the query leaves: each component draws as soon as its answer arrives, and another viewer never creates the frame again.
3. `$effect` calls `dashboard.setState`, and the dashboard asks again. The server applies the row-level security of the viewer; in a real app it reads the viewer from the session.

## Run it locally

From a clone of the repository, build the library and start the server, then the app in a second terminal:

```bash
npm ci && npm run build && pip install -r docs/examples/server/requirements.txt
uvicorn server:app --app-dir docs/examples/server --port 8001
cd docs/examples/svelte-sandbox && npm ci && npm run dev
```

## Key files

| File | Role |
|---|---|
| `src/routes/+page.svelte` | The viewer menu, the attachment that creates the frame |
| `src/lib/queries.js` | `resolveQuery`: the queries of one render in one request |
| `src/app.html` | `<meta name="bi-components-libraries">`: the `bi-components.js` each frame loads |
| `../data/dashboard.html` | The dashboard, as a model writes it: tags and names of measures, no SQL |

## Swap a piece

- **Another server**: point `resolveQuery` to your backend; it must answer `{ contract, columns, rows, meta }` for each query (the [query contract](https://unytics.io/bi-components/reference/query-contract/)).
- **React or Vue**: the same app in [React](https://unytics.io/bi-components/examples/code/react-sandbox/) and [Vue](https://unytics.io/bi-components/examples/code/vue-sandbox/).
