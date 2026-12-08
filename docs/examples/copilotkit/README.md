# A dashboard as the result of a tool: CopilotKit

A chat in Next.js on [CopilotKit](https://copilotkit.ai). Ask "revenue by country and by channel this year": the agent calls the frontend tool `show_dashboard` with the HTML of a dashboard, the handler of the tool checks it, and its render draws it with `embedDashboard`. A dashboard with errors goes back to the model, which corrects it.

**On the site:** <https://unytics.io/bi-components/examples/copilotkit/>, with a screenshot and its code.

| File | |
|---|---|
| `lib/dashboard.mjs` | The tool without CopilotKit: its name and description, the instructions of the agent (the components reference and the measures), and `checkDashboard`, which checks the HTML with `validateDashboard`. The tests of the repository call it. |
| `app/api/copilotkit/[[...slug]]/route.ts` | The runtime of CopilotKit: one agent, with the instructions. |
| `app/page.tsx` | The chat, and the frontend tool: `useFrontendTool`, whose handler answers the model and whose render draws a dashboard that passed the validator. |
| `components/Dashboard.tsx` | `embedDashboard(element, { html, resolveQuery })`: the dashboard in a sandboxed frame. |
| `lib/queries.mjs` | `resolveQuery`: the queries of one render in one `POST`. |
| `app/api/queries/route.ts`, `lib/engine.mjs` | The engine: the [file of measures](../data/measures.json) of the examples on [`orders.csv`](../data/orders.csv), in DuckDB. Yours replaces it. |
| `app/bi-components/[file]/route.ts` | Serves the `dist/` of the repository: `bi-components.js`, which each frame loads, and `layout.css`, `echarts.js` and `ssf.js` next to it, with the CORS header a frame needs. |

The model sees the names of the measures only: `measure="revenue"`, never SQL. Every query of a dashboard is checked by `sanitizeSpec`, then by the file of measures.

The check runs in the browser, in the handler of the tool: it tells the model what to fix. It is not a security boundary: the engine is. To check on the server too, give the agent a tool of its own (`defineTool` of `@copilotkit/runtime/v2`) and draw its result with a renderer of tool calls.

## Run it

From a clone of the repository (the example imports `src/` and `dist/` of the repository):

```bash
npm ci && npm run build          # at the root of the repository: dist/
cd docs/examples/copilotkit
npm install
MODEL=provider/model-name OPENAI_API_KEY=... npm run dev   # or ANTHROPIC_API_KEY, GOOGLE_API_KEY...
```

Then open <http://localhost:3000>. `MODEL` is written `provider/model-name`, as `BuiltInAgent` of CopilotKit takes it, with the key of that provider.

In your own app, import the library from the package (`bi-components`, `bi-components/src/...`) and serve `bi-components.js` from it, or from jsDelivr with a pinned version.

## What is tested without a key

`tests/bridges_examples.test.mjs`, in the repository: the instructions, and the answer of the handler for a dashboard shown and for one refused. The page was also checked in Chromium with recorded events of the agent (AG-UI) in place of the model: the call of `show_dashboard` is checked, the dashboard is drawn and its queries are answered; a dashboard with an unknown measure is not drawn and its errors go back to the agent. A real model was not called.
