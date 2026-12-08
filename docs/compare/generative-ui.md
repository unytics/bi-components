# BI Components with A2UI, json-render, CopilotKit and the AI SDK

"Generative UI" is the name for an agent that answers with an interface instead of text: a form to confirm, a card, a list to pick from. Four projects are often met when building one:

- **[A2UI](https://a2ui.org)**, an open protocol started by Google. The client keeps **catalogs** of approved components. The agent sends a declarative JSON description of a surface, built only from those catalogs, never code. Each app draws it with its own native components: Lit, React, Angular, Flutter, SwiftUI, Jetpack Compose. Version 1.0 of the protocol is the current one. Apache 2.0.
- **[json-render](https://json-render.dev)**, from Vercel Labs. You define a catalog of components with Zod schemas, `catalog.prompt()` writes the system prompt, and the model answers with a spec (a flat list of elements) that a registry draws: React, Vue, Svelte, React Native and more. Apache 2.0.
- **[CopilotKit](https://copilotkit.ai)** and **[AG-UI](https://docs.ag-ui.com)**, its protocol between an agent and a user interface. AG-UI carries the events of an agent run (messages, tool calls, state) to the page. It is a transport, not a format for interfaces: it can carry A2UI, json-render specs, MCP Apps, or components you define. CopilotKit adds React components for chats and copilots on top.
- **The [Vercel AI SDK](https://ai-sdk.dev/docs/ai-sdk-ui/generative-user-interfaces)**, a TypeScript toolkit for model calls. Its generative UI connects the result of a tool call to a React component you wrote: the model calls `getWeather`, the page draws `<Weather>` with the result.

These projects and BI Components share a philosophy: the model writes a **declarative** description, from a **catalog** someone approved, and your application draws it. None of them is a competitor. They have no data components that ask an engine, and BI Components has no agent, no chat and no protocol for one. They fit together.

This page was written in December 2026, with `@a2ui/web_core` and `@a2ui/lit` 0.17.0 (protocol 1.0) and `@json-render/core` and `@json-render/react` 0.23.2, and from the documentation of CopilotKit and of the AI SDK. These projects change quickly: check their documentation for what changed since.

<div class="compare" markdown>

| | A2UI, json-render, CopilotKit, AI SDK | BI Components |
|---|---|---|
| What it is | A way for an agent to show interfaces in your app | A catalog of data components, and the sandbox they run in |
| The agent | Yours, connected by their SDKs and protocols | Yours, with no SDK |
| Components | General: cards, buttons, forms, lists. Yours, registered in the catalog | For data: charts, key figures, tables, filters |
| Data in a component | Sent by the agent, in the message, the state or the tool result | Asked for by the component, answered by your engine |
| Format | JSON (A2UI, json-render), events (AG-UI), React props (AI SDK) | HTML tags, their JSON form, or a catalog of A2UI and json-render |

</div>

## What their charts leave to you

The basic catalog of A2UI 1.0 has no chart: a chart is a component of a catalog of yours, usually fed by the message or the data model of the surface. In the documentation of json-render, a `Metric` takes its `value` as a prop, and a chart its points. In a CopilotKit or AI SDK app, a chart is a component you write, drawn with the result of a tool. In each case the agent, or a tool it called, gives the rows. This is the pattern of [a chart written by the model](llm-charts.md):

=== "A chart of the framework"

    ``` json
    { "type": "BarGraph", "props": { "data": [{ "label": "France", "value": 84210 }, { "label": "Spain", "value": 29455 }] } }
    ```

    The chart draws rows it received. To filter it, the agent runs its query again and sends new rows.

=== "BI Components in the same catalog"

    ``` json
    { "type": "BarChart", "props": { "measure": "revenue", "by": "country", "horizontal": true } }
    ```

    The component holds no data. It asks your engine, and asks again when the period changes or a bar is clicked.

What the catalog of BI Components brings to these frameworks:

- **A query described, not data embedded.** The component says what it shows, and your engine answers when it is displayed, for the person looking. Nothing goes through the model, and the model cannot make up a figure.
- **Cross-filtering.** A click on a bar filters the other components of the dashboard, with no round trip to the agent. What the viewer selected goes back to the agent as an action, if it asks.
- **Comparisons.** `compare: "year"`: a badge, a dashed series, a "Δ" column, with the comparable period your engine defines.
- **Pivots and totals** computed by the engine, not summed in the browser. See the [data table](../components.md#data-table).
- **Exports**: CSV, Excel, PNG, print.
- **A validator** whose errors name the component the agent wrote, and the measures it may use.

## How they work together

**With A2UI**, `bi-components/a2ui` is a catalog of A2UI 1.0: one component per tag (`ScoreCard`, `BarChart`, `DataTable`, `PeriodFilter`...) and a `Dashboard` that holds the connection to your engine. Its instructions carry your data dictionary. Its elements are universal A2UI elements: the Lit, React and Angular renderers draw them. The agent places them next to the components of the basic catalog, in the same surface. See [A2UI and json-render catalogs](../guides/generative-ui-catalogs.md).

**With json-render**, `bi-components/json-render` gives the definitions of the same components (Zod schemas), rules for `catalog.prompt()`, and a React registry. Spread them into your catalog next to shadcn or your own components.

See both live, with no key: a recorded conversation [in A2UI](../examples/generative-ui/a2ui.html) and [in json-render](../examples/generative-ui/json-render.html), drawn by the real renderers next to their own components, with the messages the agent sent, a reply the validator refuses, and the action a filter sends back.

**With the Vercel AI SDK**, a tool `showDashboard` takes the dashboard in its [JSON form](../guides/generative-ai.md#json-instead-of-html), checks it with the validator and returns the errors to the model, or the dashboard, which a React component draws with [`embedDashboard`](../guides/sandbox.md). See the [example with the AI SDK](https://github.com/unytics/bi-components/tree/main/docs/examples/ai-sdk). An AI SDK app can also render json-render specs or A2UI surfaces, with the catalogs above.

**With CopilotKit**, the same: a tool whose render draws the dashboard, as any tool UI of CopilotKit, in the [example with CopilotKit](https://github.com/unytics/bi-components/tree/main/docs/examples/copilotkit). Since AG-UI carries A2UI, a CopilotKit agent can also send surfaces of the A2UI catalog.

In every case your server stays the boundary: the checks in the browser and in the agent are a first line, your engine decides what is answered, with the rights of the viewer.

**In an assistant**, the same tags are shown by [MCP Apps](../guides/mcp-apps.md), which A2UI and CopilotKit also support.

## Catalog or sandbox

The catalogs draw the components in your page, next to the other components of the agent: one design, one surface, filters that the agent sees. A dashboard in [`embedDashboard`](../guides/sandbox.md) runs in a sandboxed frame, with its own state and no access to the page. Pick the catalog when the agent composes your interface, the sandbox when it writes whole dashboards, several per conversation, or HTML you show as it is.

## What is not there

**Native rendering.** BI Components runs in a browser, as Web Components on ECharts. An A2UI renderer for Flutter, SwiftUI or Jetpack Compose cannot draw it natively: in those apps it needs a web view.

**One engine per page.** The components of every surface of a page ask the engine of the last `Dashboard` shown.

## When to use which

**Your agent shows forms, confirmations, lists, cards.** Use A2UI, json-render, CopilotKit or the AI SDK. BI Components has no such components.

**Your agent shows figures from your data.** Use the catalog of BI Components inside the framework you chose for the rest, so that the figures come from your engine.

**Your agent shows a few numbers it already has**, from a tool or the conversation, with no filter and no engine behind. A chart or a metric of the framework is simpler.

**You need native mobile interfaces from an agent.** Use A2UI. BI Components is for the web, and web views.

**You have not chosen an agent framework.** BI Components does not need one: a model call, `validateDashboard` and `embedDashboard` are enough. See the [Generative AI guide](../guides/generative-ai.md).
