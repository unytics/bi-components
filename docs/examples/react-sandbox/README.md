# BI Components in a React app: sandbox

A React 19 app built with Vite. **Sandbox**: a dashboard written by someone else (the reference dashboard of the examples, `../data/dashboard.html`) in a sandboxed frame, with `SandboxedDashboard` of `bi-components/react` (`src/App.jsx`). The app is the Host: every query goes to the FastAPI server of the playground (`src/queries.js`), which applies the rights of the viewer.

The same app on a static source: [`../react-static`](../react-static).

Live: <https://unytics.io/bi-components/examples/react-sandbox/>. What each file does, with the code: <https://unytics.io/bi-components/examples/react-app/>.

## Run it

From a clone of the repository (the app takes BI Components from it: `"bi-components": "file:../../.."`; in your app, `"bi-components": "1.14.0"`), build the library, then start the FastAPI server:

```bash
npm ci && npm run build                                          # at the root: dist/
pip install -r docs/examples/server/requirements.txt
uvicorn server:app --app-dir docs/examples/server --port 8001
```

Then, in a second terminal:

```bash
cd docs/examples/react-sandbox
npm ci
npm run dev
```

`vite.config.js` forwards `/playground/api` to the server (`API=http://127.0.0.1:9000 npm run dev` for another address). `npm run build` writes `dist/`, which works in any folder.
