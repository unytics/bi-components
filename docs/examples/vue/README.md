# BI Components in a Vue app

A Vue 3 (`<script setup>`) app built with Vite, with BI Components used both ways:

- **Static** (`src/StaticDashboard.*`): the components in the app, through `bi-components/vue`, on DuckDB-WASM, the sample orders and their file of measures (`../data`). No server.
- **Sandbox** (`src/SandboxDashboard.*`, `src/dashboard.html`): a dashboard written by someone else, in a sandboxed frame. The app is the Host: every query goes to the FastAPI server of the playground, which applies the rights of the viewer.

Live: <https://unytics.io/bi-components/examples/vue/>. What each file does, with the code: <https://unytics.io/bi-components/examples/vue-app/>.

## Run it

From a clone of the repository (the app takes BI Components from it: `"bi-components": "file:../../.."`; in your app, `"bi-components": "1.10.0"`):

```bash
npm ci && npm run build                                          # at the root: dist/
pip install -r docs/examples/playground/servers/fastapi/requirements.txt
uvicorn main:app --app-dir docs/examples/playground/servers/fastapi --port 8001
```

Then, in a second terminal:

```bash
cd docs/examples/vue
npm ci
npm run dev
```

`vite.config.js` forwards `/playground/api` to the server (`API=http://127.0.0.1:9000 npm run dev` for another address). `npm run build` writes `dist/`, which works in any folder.
