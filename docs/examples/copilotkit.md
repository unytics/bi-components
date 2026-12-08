# A chat on CopilotKit

<span class="setup__tag">3 · Sandbox</span>

[Source on GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/copilotkit) · [Guide](../guides/sandbox.md)

A chat in Next.js on [CopilotKit](https://copilotkit.ai). Ask "revenue by country and by month": the agent calls the frontend tool `show_dashboard` with the HTML of a dashboard. The handler of the tool checks it and answers the agent: with the errors, which the model corrects, or with "shown". The render of the tool then draws the dashboard with `embedDashboard`, in a sandboxed frame. Its queries go to a route of the app, answered by the [file of measures](../guides/measures.md) of the examples on DuckDB.

[Try it online](https://unytics.io/bi-components/examples/copilotkit/live){ .md-button .md-button--primary }

Online, no model runs: the chat replays the recorded answers of a model to three suggested questions. Everything after the model is live: the tool checks each dashboard (the first one is refused, then corrected), the frame draws it, and its queries are answered by DuckDB on the server. To ask your own questions, [run it](#run-it) from a clone of the repository with the key of a model provider.

![The chat of the example: a question, a first dashboard refused by the validator, the corrected dashboard with two score cards, a stacked bar chart and a line chart compared with last year, and the answer of the agent](../assets/examples/copilotkit.webp)

The model sees the names of the measures only, `measure="revenue"`, never SQL. Every query of a dashboard is checked by `sanitizeSpec`, then by the file of measures.

The check in the handler runs in the browser: it tells the model what to fix. It is not a security boundary: the engine is. To check on the server too, give the agent a tool of its own (`defineTool` of `@copilotkit/runtime/v2`) and draw its result with a renderer of tool calls.

*The screenshot was taken in Chromium with recorded events of the agent (AG-UI) in place of the model: a first call with a measure that does not exist (`turnover`), refused by the handler, then the corrected call. Everything after the model ran: the handler, the render, the frame, and the queries on DuckDB.*

## The code

The tool, without CopilotKit: its name and description, the instructions of the agent (the components reference and the measures), and `checkDashboard`, which checks the HTML with `validateDashboard`. The tests of the repository call it without a model.

```js title="lib/dashboard.mjs"
--8<-- "docs/examples/copilotkit/lib/dashboard.mjs"
```

The chat, and the frontend tool: `useFrontendTool`, whose handler answers the model and whose render draws a dashboard that passed the validator. Without a model, the questions of the recorded answers are the suggestions of the chat:

```tsx title="components/Chat.tsx"
--8<-- "docs/examples/copilotkit/components/Chat.tsx"
```

The runtime of CopilotKit: one agent, with the instructions. Without `MODEL`, its model is the one of `lib/recorded.mjs`: a language model of the AI SDK, which `BuiltInAgent` runs on, that streams recorded steps (a call of `show_dashboard`, or a text). The handler, the render, the frame and the queries do not change. This is how the online version runs, with no key deployed.

```ts title="app/api/copilotkit/[[...slug]]/route.ts"
--8<-- "docs/examples/copilotkit/app/api/copilotkit/[[...slug]]/route.ts"
```

The dashboard in a sandboxed frame, with `embedDashboard`:

```tsx title="components/Dashboard.tsx"
--8<-- "docs/examples/copilotkit/components/Dashboard.tsx"
```

The queries of one render leave in one `POST` (`lib/queries.mjs`, as in the [AI SDK example](ai-sdk.md#the-code)), to `app/api/queries/route.ts`, where the file of measures answers them on `orders.csv`, in DuckDB (`lib/engine.mjs`). Yours replaces it. `app/bi-components/[file]/route.ts` serves `bi-components.js`, which each frame loads, and `layout.css`, `echarts.js` and `ssf.js` next to it.

## Run it

From a clone of the repository (the example imports `src/` and `dist/` of the repository):

```bash
npm ci && npm run build          # at the root of the repository: dist/
cd docs/examples/copilotkit
npm install
MODEL=provider/model-name OPENAI_API_KEY=... npm run dev   # or ANTHROPIC_API_KEY, GOOGLE_API_KEY...
```

Then open <http://localhost:3000>. Without `MODEL`, the chat answers the suggested questions with the recorded answers (`lib/recorded.mjs`). `MODEL` is written `provider/model-name`, as `BuiltInAgent` of CopilotKit takes it, with the key of that provider.

In your own app, import the library from the package (`bi-components`) and serve the files of its `dist/` folder, or load them from jsDelivr with a pinned version.

## What is tested without a key

`tests/bridges_examples.test.mjs`: the instructions, the answer of the handler for a dashboard shown and for one refused, and the recorded answers (each dashboard refused or shown as recorded, the steps the model streams). `tests/example_apps.live.mjs` runs the image of the online version in Chromium, in the continuous integration and after each deploy: a recorded question shows the errors of the refused dashboard, then a dashboard whose components are all drawn with data from the server. A real model was not called.

See also: [the same chat on the Vercel AI SDK](ai-sdk.md), which takes the JSON form of the dashboard, and [BI Components with CopilotKit](../compare/generative-ui.md) for when to use what.
