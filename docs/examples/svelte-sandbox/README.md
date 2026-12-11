# BI Components in a SvelteKit app: sandbox

A Svelte 5 app on SvelteKit 3, prerendered with `adapter-static`. **Sandbox**: a dashboard written by someone else (the reference dashboard of the examples, `../data/dashboard.html`) in a sandboxed frame, created by `embedDashboard` in an attachment (`src/routes/+page.svelte`). The app is the Host: every query goes to the FastAPI server of the playground, which applies the rights of the viewer.

The same app on a static source: [`../svelte-static`](../svelte-static).

The site runs the static version: <https://unytics.io/bi-components/examples/svelte-static/>. What each file does, with the code: <https://unytics.io/bi-components/examples/svelte-app/>.

## Run it

From a clone of the repository (the app takes BI Components from it: `"bi-components": "file:../../.."`; in your app, `"bi-components": "1.14.0"`), build the library, then start the FastAPI server:

```bash
npm ci && npm run build                                          # at the root: dist/
pip install -r docs/examples/server/requirements.txt
uvicorn server:app --app-dir docs/examples/server --port 8001
```

Then, in a second terminal:

```bash
cd docs/examples/svelte-sandbox
npm ci
npm run dev
```

`vite.config.js` forwards `/playground/api` to the server (`API=http://127.0.0.1:9000 npm run dev` for another address). `npm run build` writes `dist/`, for the root of a server; `BASE_PATH=/some/path npm run build` for an app under a path. The tests of the repository build it with `npm run build:apps` at the root.
