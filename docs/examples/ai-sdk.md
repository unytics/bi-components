# A chat on the Vercel AI SDK

<span class="setup__tag">3 · Sandbox</span>

[Source on GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/ai-sdk) · [Guide](../guides/generative-ai.md#json-instead-of-html)

A chat in Next.js on the [AI SDK](https://ai-sdk.dev). Ask "revenue by country and by channel": the model calls the tool `showDashboard` with a dashboard in the [JSON form of the tags](../guides/generative-ai.md#json-instead-of-html). The tool checks it. A dashboard with errors goes back to the model, which corrects it; a dashboard that passed is drawn by the page with `embedDashboard`, in a sandboxed frame. Its queries go to a route of the app, answered by the [file of measures](../guides/measures-and-sql.md#a-file-of-measures) of the examples on DuckDB.

[Try it online](https://unytics.io/bi-components/examples/ai-sdk/live){ .md-button .md-button--primary }

Online, no model runs: the chat replays the recorded answers of a model to three suggested questions. Everything after the model is live: the tool checks each dashboard (the first one is refused, then corrected), the frame draws it, and its queries are answered by DuckDB on the server. To ask your own questions, [run it](#run-it) from a clone of the repository with the key of a model provider.

![The chat of the example: a question, a first dashboard refused by the validator, the corrected dashboard with score cards, a bar chart and a pie chart, and the answer of the model](../assets/examples/ai-sdk.webp)

The model sees the names of the measures only, `"measure": "revenue"`, never SQL. Every query of a dashboard is checked by `sanitizeSpec`, then by the file of measures.

*The screenshot was taken in Chromium with a recorded answer of the model in place of `/api/chat`: a first call with a measure that does not exist (`turnover`), refused, then the corrected call. Everything after the model ran: the tool, the page, the frame, and the queries on DuckDB.*

## What the model writes

The input of the tool: a list of tags, one object each.

```json
{ "title": "Revenue by country and by channel",
  "dashboard": [
    { "tag": "div", "class": "bic-row", "children": [
      { "tag": "score-card", "measure": "revenue", "compare": "year" },
      { "tag": "score-card", "measure": "orders", "compare": "year" }
    ] },
    { "tag": "bar-chart", "measure": "revenue", "by": "country" }
  ] }
```

## The code

The tool, without the SDK: its description, its input (`dashboardJsonSchema`), the instructions of the model (the components reference and the measures), and `showDashboard`, which checks the dashboard with `validateDashboardJson`. The tests of the repository call it without a model.

```js title="lib/dashboard.mjs"
--8<-- "docs/examples/ai-sdk/lib/dashboard.mjs"
```

The model, with `streamText` and the tool:

```ts title="app/api/chat/route.ts"
--8<-- "docs/examples/ai-sdk/app/api/chat/route.ts"
```

The conversation, with `useChat`. A call of `showDashboard` whose output says `shown` is drawn from its input. Without a model, the questions of the recorded answers are offered above the chat:

```tsx title="components/Chat.tsx"
--8<-- "docs/examples/ai-sdk/components/Chat.tsx"
```

The dashboard in a sandboxed frame, with `embedDashboard`:

```tsx title="components/Dashboard.tsx"
--8<-- "docs/examples/ai-sdk/components/Dashboard.tsx"
```

`resolveQuery` sends the queries of one render in one `POST`, as `<source-api>` does:

```js title="lib/queries.mjs"
--8<-- "docs/examples/ai-sdk/lib/queries.mjs"
```

The engine answers them. Here it is the file of measures on `orders.csv`, in DuckDB (`lib/engine.mjs`); yours replaces it.

```ts title="app/api/queries/route.ts"
--8<-- "docs/examples/ai-sdk/app/api/queries/route.ts"
```

`app/bi-components/[file]/route.ts` serves `bi-components.js`, which each frame loads, and `layout.css`, `echarts.js` and `ssf.js` next to it.

## Recorded answers

Without `MODEL`, `app/api/chat/route.ts` gives `streamText` the model of `lib/recorded.mjs` in place of a real one. It is a language model of the AI SDK that streams recorded steps: a call of `showDashboard`, or a text. The rest does not change: `streamText` runs the tool, the tool checks the dashboard and answers the model, and the page draws what passed. This is how the online version runs, with no key deployed.

```js title="lib/recorded.mjs"
--8<-- "docs/examples/ai-sdk/lib/recorded.mjs"
```

## Run it

From a clone of the repository (the example imports `src/` and `dist/` of the repository):

```bash
npm ci && npm run build          # at the root of the repository: dist/
cd docs/examples/ai-sdk
npm install
MODEL=provider/model-name AI_GATEWAY_API_KEY=... npm run dev
```

Then open <http://localhost:3000>. Without `MODEL`, the chat answers the suggested questions with the recorded answers. `MODEL` is a model of the [AI Gateway](https://vercel.com/docs/ai-gateway), written `provider/model-name`. To call a provider directly, install its package (`@ai-sdk/openai`, `@ai-sdk/anthropic`...) and give its model to `streamText` in `app/api/chat/route.ts`.

In your own app, import the library from the package (`bi-components`) and serve the files of its `dist/` folder, or load them from jsDelivr with a pinned version.

## What is tested without a key

`tests/bridges_examples.test.mjs`: the input schema of the tool (with Ajv), the instructions, a dashboard shown and one refused with the path of each error, the batching of the queries, the engine on `orders.csv`, and the recorded answers (each dashboard refused or shown as recorded, the steps the model streams). `tests/example_apps.live.mjs` runs the image of the online version in Chromium, in the continuous integration and after each deploy: a recorded question shows the errors of the refused dashboard, then a dashboard whose components are all drawn with data from the server. A real model was not called.

See also: [the same tool on CopilotKit](../guides/generative-ai.md#json-instead-of-html), which takes the HTML of the dashboard, and [BI Components with the AI SDK](../compare/generative-ui.md) for when to use what.
