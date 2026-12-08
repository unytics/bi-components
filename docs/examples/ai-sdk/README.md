# A dashboard as the result of a tool: the Vercel AI SDK

A chat in Next.js on the [AI SDK](https://ai-sdk.dev). Ask "revenue by country and by channel this year": the model calls the tool `showDashboard` with a dashboard in the [JSON form of the tags](https://unytics.io/bi-components/guides/generative-ai/#json-instead-of-html), the tool checks it, and the page draws it with `embedDashboard`. A dashboard with errors goes back to the model, which corrects it.

**On the site:** <https://unytics.io/bi-components/examples/ai-sdk/>, with a screenshot and its code. **Try it online:** <https://unytics.io/bi-components/examples/ai-sdk/live>, with recorded answers (below).

```json
{ "dashboard": [
  { "tag": "score-card", "measure": "revenue", "compare": "year" },
  { "tag": "bar-chart", "measure": "revenue", "by": "country" }
] }
```

| File | |
|---|---|
| `lib/dashboard.mjs` | The tool without the SDK: its description, its input (`dashboardJsonSchema`), the instructions of the model (the components reference and the measures), and `showDashboard`, which checks the dashboard with `validateDashboardJson`. The tests of the repository call it. |
| `app/api/chat/route.ts` | The model, with `streamText` and the tool. |
| `app/page.tsx`, `components/Chat.tsx` | The conversation, with `useChat`. A call of `showDashboard` whose output says `shown` is drawn from its input. Without a model, the recorded questions are offered above the chat. |
| `lib/recorded.mjs` | Recorded mode: without `MODEL`, a language model of the AI SDK that replays recorded answers to three suggested questions, step by step. |
| `components/Dashboard.tsx` | `embedDashboard(element, { json, resolveQuery })`: the dashboard in a sandboxed frame. |
| `lib/queries.mjs` | `resolveQuery`: the queries of one render in one `POST`. |
| `app/api/queries/route.ts`, `lib/engine.mjs` | The engine: the [file of measures](../data/measures.json) of the examples on [`orders.csv`](../data/orders.csv), in DuckDB. Yours replaces it. |
| `app/bi-components/[file]/route.ts` | Serves the `dist/` of the repository: `bi-components.js`, which each frame loads, and `layout.css`, `echarts.js` and `ssf.js` next to it, with the CORS header a frame needs. |

The model sees the names of the measures only: `measure="revenue"`, never SQL. Every query of a dashboard is checked by `sanitizeSpec`, then by the file of measures.

## Run it

From a clone of the repository (the example imports `src/` and `dist/` of the repository):

```bash
npm ci && npm run build          # at the root of the repository: dist/
cd docs/examples/ai-sdk
npm install
MODEL=provider/model-name AI_GATEWAY_API_KEY=... npm run dev
```

Then open <http://localhost:3000>. Without `MODEL`, the chat runs in recorded mode (below). `MODEL` is a model of the [AI Gateway](https://vercel.com/docs/ai-gateway), written `provider/model-name`. To call a provider directly, install its package (`@ai-sdk/openai`, `@ai-sdk/anthropic`...) and give its model to `streamText` in `app/api/chat/route.ts`.

## Recorded mode, and the online version

Without `MODEL` (`npm run dev` alone), `lib/recorded.mjs` takes the place of the model: it streams recorded answers to three suggested questions, a call of `showDashboard` or a text at each step. Everything after the model is the same as with a real one: the tool checks each dashboard (the first recorded one names a measure that does not exist, `turnover`: it is refused, and the next step corrects it), the page draws it in a sandboxed frame, and its queries are answered by DuckDB on the server. Another question gets an answer that says so.

The online version (<https://unytics.io/bi-components/examples/ai-sdk/live>) is this mode, with no key: the `Dockerfile` of this folder, built from the root of the repository, deployed on Cloud Run by `.github/workflows/deploy-example-apps.yml`. Next.js builds a server of its own (`output: 'standalone'`), and `BASE_PATH`, given at build time, is the path the app is served under (`basePath`):

```bash
docker build -f docs/examples/ai-sdk/Dockerfile -t bi-components-ai-sdk .     # at the root of the repository
docker run --rm -p 8080:8080 bi-components-ai-sdk    # http://localhost:8080/bi-components/examples/ai-sdk/live
```

In your own app, import the library from the package (`bi-components`, `bi-components/src/...`) and serve `bi-components.js` from it, or from jsDelivr with a pinned version.

## What is tested without a key

`tests/bridges_examples.test.mjs`, in the repository: the input schema of the tool (with Ajv), the instructions, a dashboard shown and one refused with the path of each error, the batching of the queries, the engine on `orders.csv`, and the recorded answers (each dashboard refused or shown as recorded, the steps the recorded model streams). `tests/example_apps.live.mjs` runs the image in Chromium, in the continuous integration (job `example-apps`) and after each deploy: a recorded question shows the errors of the refused dashboard, then a dashboard whose components are all drawn with data from the server, with no console error. A real model was not called.
