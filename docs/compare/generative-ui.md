# BI Components with A2UI, CopilotKit and the Vercel AI SDK

"Generative UI" is the name for an agent that answers with an interface instead of text: a form to confirm, a card, a list to pick from. Three projects are often met when building one:

- **[A2UI](https://a2ui.org)**, an open protocol started by Google. The client keeps a **catalog** of approved components. The agent sends a declarative JSON description of what to show, built only from that catalog, never code. Each app draws it with its own native components: React, Angular, Lit, Flutter, SwiftUI. Version 1.0, the first stable one, was [announced in November 2026](https://developers.googleblog.com/en/a2ui-1-0-generative-ui). It is Apache 2.0.
- **[CopilotKit](https://copilotkit.ai)** and **[AG-UI](https://docs.ag-ui.com)**, its protocol between an agent and a user interface. AG-UI carries the events of an agent run (messages, tool calls, state) to the page. It is a transport, not a format for interfaces: it can carry A2UI, MCP Apps, or components you define. CopilotKit adds React components for chats and copilots on top.
- **The [Vercel AI SDK](https://ai-sdk.dev/docs/ai-sdk-ui/generative-user-interfaces)**, a TypeScript toolkit for model calls. Its generative UI connects the result of a tool call to a React component you wrote: the model calls `getWeather`, the page draws `<Weather>` with the result.

These projects and BI Components share a philosophy: the model writes a **declarative** description, from a **catalog** someone approved, and your application draws it. None of them is a competitor. They do not have data components, and BI Components has no agent, no chat and no protocol for one. They fit together.

This page was written in December 2026, from the announcement of A2UI 1.0, the documentation of CopilotKit and of the Vercel AI SDK. These projects change quickly: check their documentation for what changed since.

<div class="compare" markdown>

| | A2UI, CopilotKit, Vercel AI SDK | BI Components |
|---|---|---|
| What it is | A way for an agent to show interfaces in your app | A catalog of data components, and the sandbox they run in |
| The agent | Yours, connected by their SDKs and protocols | Yours, with no SDK |
| Components | General: cards, buttons, forms, lists. Yours, registered in the catalog | For data: charts, key figures, tables, filters |
| Data in a component | Sent by the agent, in the message or the tool result | Asked for by the component, answered by your engine |
| Format | JSON (A2UI), events (AG-UI), React props (AI SDK) | HTML tags |

</div>

## What generative UI frameworks leave to you

A chart in A2UI, or in a CopilotKit or AI SDK app, is a component you register. The agent gives it its data, as properties. This is the pattern of [a chart written by the model](llm-charts.md), with a component in place of a spec:

=== "A tool result drawn by a component"

    ``` tsx
    // The tool ran the query and returned the rows; the model chose the component
    case 'tool-revenueByCountry':
      return <RevenueChart rows={part.output.rows} />;
    ```

    The chart draws rows it received. To filter it, the agent runs the tool again.

=== "BI Components"

    ``` html
    <period-filter presets="ytd, last_year"></period-filter>
    <score-card measure="revenue" compare="year"></score-card>
    <bar-chart measure="revenue" by="country" compare="year"></bar-chart>
    ```

    The tags hold no data. They ask your engine, and ask again when the period changes or a bar is clicked.

What a catalog of data components needs, and what you would write for each of these frameworks:

- **A query described, not data embedded.** The component says what it shows (`measure="revenue" by="country"`), and your engine answers when it is displayed, for the person looking. Nothing goes through the model.
- **Cross-filtering.** A click on a bar filters the other components of the answer, with no round trip to the agent.
- **Comparisons.** `compare="year"`: a badge, a dashed series, a "Δ" column, with the comparable period your engine defines.
- **Pivots and totals** computed by the engine, not summed in the browser. See the [data table](../components.md#data-table).
- **Exports**: CSV, Excel, PNG, print.
- **A validator** whose errors are written for the model, and a [reference](../guides/generative-ai.md#the-system-prompt) to put in its prompt.

## How they work together today

The agent writes the HTML of the tags. Your interface shows it with [`embedDashboard`](../guides/sandbox.md), in a sandboxed frame with no network, and its queries go to your server.

**With the Vercel AI SDK**, a tool `showDashboard({ html })` checks the HTML with [`validateDashboard`](../guides/generative-ai.md#check-before-you-show) and returns the errors to the model, or the HTML. A React component draws its result:

``` tsx
function Dashboard({ html }: { html: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const dashboard = embedDashboard(ref.current!, { html, resolveQuery });
    return () => dashboard.destroy();
  }, [html]);
  return <div ref={ref} style={{ height: 600 }} />;
}
```

The tool can also take the dashboard as JSON, in the [JSON form of the tags](../guides/generative-ai.md#json-instead-of-html), with its JSON Schema as the input of the tool. The [example with the AI SDK](https://github.com/unytics/bi-components/tree/main/docs/examples/ai-sdk) does so.

**With CopilotKit**, the same component renders the result of the same tool, as any tool UI of CopilotKit. See the [example with CopilotKit](https://github.com/unytics/bi-components/tree/main/docs/examples/copilotkit).

**With A2UI**, register one custom component in your catalog, say `Dashboard`, whose only property is the dashboard, as HTML or in its JSON form, and whose renderer calls `embedDashboard`. The agent places it like any other component of the catalog: next to a text, under a form, in a card.

In the three cases, BI Components is the analytics part of the catalog, and your server stays the boundary: the checks in the browser are a first line, your server decides what is answered, with the rights of the viewer.

**In an assistant**, the same tags are shown by [MCP Apps](../guides/mcp-apps.md), which A2UI and CopilotKit also support.

## What is not there yet

**A catalog of A2UI components.** The tags have a [JSON form](../guides/api.md#the-json-form) (`{ "tag": "bar-chart", "measure": "revenue", "by": "country" }`), but BI Components ships no A2UI catalog: a dashboard goes into one component of yours, as above. Each tag as a component of the catalog, drawn natively by each A2UI renderer, would let an agent mix data components and forms in one message, on mobile too. It is a direction, not something BI Components ships.

**Native rendering.** BI Components runs in a browser, as Web Components on ECharts. An A2UI renderer for Flutter, SwiftUI or Jetpack Compose cannot draw it natively: in those apps it needs a web view.

## When to use which

**Your agent shows forms, confirmations, lists, cards.** Use A2UI, CopilotKit or the AI SDK. BI Components has no such components.

**Your agent shows figures.** Use BI Components for those, inside the framework you chose for the rest.

**You need native mobile interfaces from an agent.** Use A2UI. BI Components is for the web, and web views.

**You have not chosen an agent framework.** BI Components does not need one: a model call, `validateDashboard` and `embedDashboard` are enough. See the [Generative AI guide](../guides/generative-ai.md).
