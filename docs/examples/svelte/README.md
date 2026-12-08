# BI Components in a SvelteKit app

Two modes, one route each:

- **Static** (`/`, `src/routes/+page.svelte`): the tags written in Svelte, answered by DuckDB-WASM in the browser, on the sample orders (`../data`). Attributes from `$state`, DOM events (`ondata-loaded`, `ondashboard-ready`), the library imported in `onMount`.
- **Sandbox** (`/sandbox/`, `src/routes/sandbox/+page.svelte`): a dashboard written by someone else (`src/lib/dashboard.html`) in a sandboxed frame, created by `embedDashboard` in an attachment. The app is the Host: the FastAPI server of the playground answers each query, with the rights of the viewer.

Svelte 5, SvelteKit 3 with `adapter-static`: every page is prerendered. Published at <https://unytics.io/bi-components/examples/svelte/>. What each file does: [A SvelteKit app](https://unytics.io/bi-components/examples/svelte-app/).

## Run it

From the root of the repository, build the library, then start the FastAPI server for the sandbox mode:

```bash
npm ci && npm run build
pip install -r docs/examples/playground/servers/fastapi/requirements.txt
uvicorn main:app --app-dir docs/examples/playground/servers/fastapi --port 8001
```

Then, in this folder:

```bash
npm ci
npm run dev
```

Open <http://localhost:5173/>. The dev server forwards `/playground/api` to the FastAPI server (`API=http://...` for another address).

`npm run build` writes `dist/`, for the root of a server; `BASE_PATH=/some/path npm run build` for an app under a path. The site builds it with `npm run build:apps` at the root of the repository.

`bi-components` is the repository itself here (`file:../../..`). In an app of your own: `npm install bi-components`.
