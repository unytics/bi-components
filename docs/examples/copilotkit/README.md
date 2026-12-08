# A dashboard as the result of a tool: CopilotKit

A chat in Next.js on [CopilotKit](https://copilotkit.ai). Ask "revenue by country and by channel this year": the agent calls the frontend tool `show_dashboard` with the HTML of a dashboard, the handler of the tool checks it, and its render draws it with `embedDashboard`. A dashboard with errors goes back to the model, which corrects it.

**On the site:** <https://unytics.io/bi-components/examples/copilotkit/>, with a screenshot and its code. **Try it online:** <https://unytics.io/bi-components/examples/copilotkit/live>, with recorded answers (below).

| File | |
|---|---|
| `lib/dashboard.mjs` | The tool without CopilotKit: its name and description, the instructions of the agent (the components reference and the measures), and `checkDashboard`, which checks the HTML with `validateDashboard`. The tests of the repository call it. |
| `app/api/copilotkit/[[...slug]]/route.ts` | The runtime of CopilotKit: one agent, with the instructions. |
| `app/page.tsx`, `components/Chat.tsx` | The chat, and the frontend tool: `useFrontendTool`, whose handler answers the model and whose render draws a dashboard that passed the validator. Without a model, the recorded questions are the suggestions of the chat. |
| `lib/recorded.mjs` | Recorded mode: without `MODEL`, a language model of the AI SDK that replays recorded answers to three suggested questions, step by step. |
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

Then open <http://localhost:3000>. Without `MODEL`, the chat runs in recorded mode (below). `MODEL` is written `provider/model-name`, as `BuiltInAgent` of CopilotKit takes it, with the key of that provider.

## Recorded mode, and the online version

Without `MODEL` (`npm run dev` alone), `lib/recorded.mjs` takes the place of the model: it streams recorded answers to three suggested questions, a call of `show_dashboard` or a text at each step. Everything after the model is the same as with a real one: the tool checks each dashboard (the first recorded one names a measure that does not exist, `turnover`: it is refused, and the next step corrects it), the page draws it in a sandboxed frame, and its queries are answered by DuckDB on the server. Another question gets an answer that says so.

The online version (<https://unytics.io/bi-components/examples/copilotkit/live>) is this mode, with no key: the `Dockerfile` of this folder, built from the root of the repository, deployed on Cloud Run by `.github/workflows/deploy-example-apps.yml`. Next.js builds a server of its own (`output: 'standalone'`), and `BASE_PATH`, given at build time, is the path the app is served under (`basePath`):

```bash
docker build -f docs/examples/copilotkit/Dockerfile -t bi-components-copilotkit .     # at the root of the repository
docker run --rm -p 8080:8080 bi-components-copilotkit    # http://localhost:8080/bi-components/examples/copilotkit/live
```

In your own app, import the library from the package (`bi-components`, `bi-components/src/...`) and serve `bi-components.js` from it, or from jsDelivr with a pinned version.

## What is tested without a key

`tests/bridges_examples.test.mjs`, in the repository: the instructions, the answer of the handler for a dashboard shown and for one refused, and the recorded answers (each dashboard refused or shown as recorded, the steps the recorded model streams). `tests/example_apps.live.mjs` runs the image in Chromium, in the continuous integration (job `example-apps`) and after each deploy: a recorded question goes through the runtime of CopilotKit and the frontend tool, shows the errors of the refused dashboard, then a dashboard whose components are all drawn with data from the server, with no console error. A real model was not called.
