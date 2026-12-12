# AI SDK · 2 · B

A chat in Next.js on the [Vercel AI SDK](https://ai-sdk.dev). Ask "revenue by country and by channel this year": the model calls the tool `showDashboard` with a dashboard in the [JSON form of the tags](https://unytics.io/bi-components/reference/generative-ai/#json-instead-of-html), the tool checks it, and the page draws it with `embedDashboard`. A dashboard with errors goes back to the model, which corrects it.

[Open live](https://unytics.io/bi-components/examples/ai-sdk/live), with recorded answers. [Source](https://github.com/unytics/bi-components/tree/main/docs/examples/ai-sdk) · [All examples](https://unytics.io/bi-components/examples/)

## What it is for

A dashboard as the result of a tool, in a chat you build. The model sees the names of the measures only, never SQL. The guide: [Generative AI](https://unytics.io/bi-components/guides/generative-ai/).

## How it works

![The sandbox setup: the dashboard runs in a frame without network, the Host checks each query and your server answers](https://unytics.io/bi-components/assets/diagrams/sandbox.svg)

```json
{ "dashboard": [
  { "tag": "score-card", "measure": "revenue", "compare": "year" },
  { "tag": "bar-chart", "measure": "revenue", "by": "country" }
] }
```

1. `streamText` gives the model the tool, its input schema and the instructions: the components reference and the measures.
2. `showDashboard` checks the input with `validateDashboardJson`; a call whose output says `shown` is drawn from its input, in a sandboxed frame.
3. The frame's queries go to `app/api/queries` in one `POST` per render. Each is checked by `sanitizeSpec`, then by the file of measures, and DuckDB answers on the server.

## Run it locally

From a clone of the repository (the example imports `src/` and `dist/` of the repository):

```bash
npm ci && npm run build                          # at the root: dist/
cd docs/examples/ai-sdk && npm install
MODEL=provider/model-name AI_GATEWAY_API_KEY=... npm run dev    # http://localhost:3000
```

`MODEL` is a model of the [AI Gateway](https://vercel.com/docs/ai-gateway). To call a provider directly, install its package and give its model to `streamText` in `app/api/chat/route.ts`.

Without `MODEL`, the chat runs in **recorded mode**: `lib/recorded.mjs` replays answers to three suggested questions, step by step. Everything after the model is real: the first recorded dashboard names `turnover`, which does not exist, is refused, and the next step corrects it. The live version is this mode, with no key: the `Dockerfile`, deployed by `deploy-example-apps.yml` (`output: 'standalone'`, `BASE_PATH` at build time).

## Key files

| File | Role |
|---|---|
| `lib/dashboard.mjs` | The tool without the SDK: description, input (`dashboardJsonSchema`), instructions, `showDashboard` |
| `app/api/chat/route.ts` | The model, with `streamText` and the tool |
| `app/page.tsx`, `components/Chat.tsx` | The conversation, with `useChat`; the recorded questions without a model |
| `components/Dashboard.tsx` | `embedDashboard(element, { json, resolveQuery })` |
| `lib/queries.mjs` | `resolveQuery`: the queries of one render in one request |
| `app/api/queries/route.ts`, `lib/engine.mjs` | The engine: the file of measures of the examples on `orders.csv`, in DuckDB |
| `app/bi-components/[file]/route.ts` | Serves `dist/`: the `bi-components.js` each frame loads, with the CORS header a frame needs |
| `proxy.ts` | Optional: with `ORIGIN_AUTH`, answers only the proxy that sends it in `X-Origin-Auth` (on unytics.io, the Cloudflare Worker) |

`tests/bridges_examples.test.mjs` checks the schema, a dashboard shown and one refused, the batching, the engine and the recorded answers, without a key. `tests/example_apps.live.mjs` runs the image in Chromium in CI and after each deploy. A real model was not called.

## Swap a piece

- **Your engine**: replace `lib/engine.mjs`; the tool and the page do not change.
- **Your library build**: in your app, import `bi-components` from the package and serve `bi-components.js` from it, or from jsDelivr with a pinned version.
