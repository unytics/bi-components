# Generative UI frameworks

"Generative UI" is the name for an agent that answers with an interface instead of text: a form to confirm, a card, a list to pick from. Four projects are often met when building one, and a fifth, Markdoc, when the answer is a page:

- **[A2UI](https://a2ui.org)**, an open protocol started by Google. The client keeps **catalogs** of approved components; the agent sends a JSON description of a surface built only from them, never code; each app draws it natively (Lit, React, Angular, Flutter, SwiftUI, Jetpack Compose). Apache 2.0.
- **[json-render](https://json-render.dev)**, from Vercel Labs. A catalog of components with Zod schemas, `catalog.prompt()` for the system prompt, and a spec the model writes that a registry draws (React, Vue, Svelte, React Native). Apache 2.0.
- **[CopilotKit](https://copilotkit.ai)** and **[AG-UI](https://docs.ag-ui.com)**, its protocol that carries the events of an agent run to the page. A transport, not a format: it can carry A2UI, json-render, MCP Apps or your own components.
- **The [Vercel AI SDK](https://ai-sdk.dev/docs/ai-sdk-ui/generative-user-interfaces)**: the result of a tool call drawn by a React component you wrote.
- **[Markdoc](https://markdoc.dev)**, from Stripe: Markdown with tags, parsed into a tree, checked against a schema, rendered to HTML or React. [Evidence](reports-as-code.md#evidence) writes its pages in it. MIT.

None of them is a competitor. They share a philosophy with BI Components (the model writes a **declarative** description, from a **catalog** someone approved, and your application draws it), but they have no data components that ask an engine, and BI Components has no agent, no chat and no protocol for one. They fit together.

Written in December 2026, with `@a2ui/web_core` and `@a2ui/lit` 0.17.0 (protocol 1.0), `@json-render/core` and `@json-render/react` 0.23.2 and `@markdoc/markdoc` 0.7.0, and from the documentation of CopilotKit and of the AI SDK.

<div class="compare" markdown>

| | A2UI, json-render, CopilotKit, AI SDK | BI Components |
|---|---|---|
| What it is | A way for an agent to show interfaces in your app | A catalog of data components, and the sandbox they run in |
| The agent | Yours, connected by their SDKs and protocols | Yours, with no SDK |
| Components | General: cards, buttons, forms, lists | For data: charts, key figures, tables, filters |
| Data in a component | Sent by the agent, in the message, the state or the tool result | Asked for by the component, answered by your engine |
| Format | JSON (A2UI, json-render), events (AG-UI), React props (AI SDK) | HTML tags, their JSON form, Markdoc tags, or an A2UI or json-render catalog |

</div>

## What their charts leave to you

The basic catalog of A2UI 1.0 has no chart: a chart is a component of a catalog of yours, fed by the message. In json-render a `Metric` takes its `value` as a prop, and a chart its points. In a CopilotKit or AI SDK app, a chart is a component you write, drawn with the result of a tool. In each case the agent, or a tool it called, gives the rows: the pattern of [a chart written by the model](build-it-yourself.md#a-chart-written-by-the-model).

=== "A chart of the framework"

    ``` json
    { "type": "BarGraph", "props": { "data": [{ "label": "France", "value": 84210 }, { "label": "Spain", "value": 29455 }] } }
    ```

    The chart draws rows it received. To filter it, the agent runs its query again.

=== "BI Components in the same catalog"

    ``` json
    { "type": "BarChart", "props": { "measure": "revenue", "by": "country", "horizontal": true } }
    ```

    The component holds no data. It asks your engine, and asks again when the period changes or a bar is clicked.

What the BI Components catalog brings to these frameworks: a query described rather than data embedded, so the model cannot make up a figure; cross-filtering with no round trip to the agent (the selection goes back to it as an action, if it asks); comparisons and totals computed by your engine; exports; and a validator whose errors name the component the agent wrote and the measures it may use.

## How they work together

- **A2UI**: `bi-components/a2ui` is an A2UI 1.0 catalog, one component per tag and a `Dashboard` that holds the connection to your engine, drawn by the Lit, React and Angular renderers next to the basic catalog.
- **json-render**: `bi-components/json-render` gives the Zod definitions of the same components, rules for `catalog.prompt()`, and a React registry, to spread into your catalog.
- **Markdoc**: `bi-components/markdoc` is a Markdoc config where every tag is a Markdoc tag: `{% bar-chart measure="revenue" by="country" /%}` renders as `<bar-chart measure="revenue" by="country">`, and `validateMarkdoc` runs Markdoc's checks, then the validator.
- **The AI SDK**: a tool `showDashboard` takes the dashboard in its [JSON form](../reference/generative-ai.md#json-instead-of-html), returns the validator's errors to the model, or the dashboard, drawn with [`embedDashboard`](../guides/model-in-your-app.md). See the [example](../examples/code/ai-sdk.md).
- **CopilotKit**: the same, as a frontend tool; see [the code in Generative AI](../reference/generative-ai.md#json-instead-of-html). Since AG-UI carries A2UI, a CopilotKit agent can also send surfaces of the A2UI catalog.
- **In an assistant**, the same tags are shown by [MCP Apps](../guides/claude-chatgpt.md), which A2UI and CopilotKit also support.

The [catalogs guide](../reference/generative-ui-catalogs.md) has the code. See them live, with no key: a recorded conversation [in A2UI](../examples/generative-ui/a2ui.html), [in json-render](../examples/generative-ui/json-render.html) and [in Markdoc](../examples/generative-ui/markdoc.html), the same questions in the three.

## Markdoc { #markdoc }

Markdoc describes a page as text, where A2UI and json-render describe an interface as JSON. It is better than HTML when **people** write the page: it reads as a document, it has what a long report needs, its parser has a real schema with errors per line, and a Markdoc page cannot hold a script, so there is nothing to sandbox. Markdoc tags mean something only to the config that defines them; BI Components tags are HTML and work in any page with no parser. With `bi-components/markdoc` you get both: see [Markdoc](../reference/generative-ui-catalogs.md#markdoc) in the catalogs guide. Evidence, which writes its pages in Markdoc with SQL in them, is compared in [Reports as code](reports-as-code.md#evidence).

## Catalog or sandbox

The catalogs draw the components in your page, next to the other components of the agent: one design, one surface, filters the agent sees. A dashboard in [`embedDashboard`](../guides/model-in-your-app.md) runs in a sandboxed frame, with its own state and no access to the page. Pick the catalog when the agent composes your interface, the sandbox when it writes whole dashboards, several per conversation, or HTML you show as it is.

## What is not there

- **Native rendering.** BI Components runs in a browser, as Web Components on ECharts. An A2UI renderer for Flutter, SwiftUI or Jetpack Compose needs a web view.
- **One engine per page.** The components of every surface of a page ask the engine of the last `Dashboard` shown.

## When to use which

- **Your agent shows forms, confirmations, lists, cards.** Use A2UI, json-render, CopilotKit or the AI SDK. BI Components has no such components.
- **Your agent shows figures from your data.** Use the BI Components catalog inside the framework you chose for the rest, so the figures come from your engine.
- **Your agent shows a few numbers it already has**, with no filter and no engine behind. A chart or a measure of the framework is simpler.
- **You need native mobile interfaces from an agent.** Use A2UI.
- **Your site, or your model, already writes Markdoc.** Add `bi-components/markdoc` to its config.
- **You have not chosen an agent framework.** BI Components does not need one: a model call, `validateDashboard` and `embedDashboard` are enough. See [Generative AI](../guides/generative-ai.md).
