# BI Components in a React app: static

A React 19 app built with Vite. **Static**: the components in the app, through `bi-components/react` (`src/App.jsx`), on DuckDB-WASM, the sample orders and their file of measures (`../data`). No server.

The other version, a dashboard written by someone else in a sandboxed frame: [`../react-sandbox`](../react-sandbox).

The site runs the sandbox version: <https://unytics.io/bi-components/examples/react-sandbox/>. What each file does, with the code: <https://unytics.io/bi-components/examples/react-app/>.

## Run it

From a clone of the repository (the app takes BI Components from it: `"bi-components": "file:../../.."`; in your app, `"bi-components": "1.14.0"`), build the library:

```bash
npm ci && npm run build                                          # at the root: dist/
```

Then:

```bash
cd docs/examples/react-static
npm ci
npm run dev
```

No server: the browser answers every query. `npm run build` writes `dist/`, which works in any folder.
