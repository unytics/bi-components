# BI Components with A2UI, json-render, Markdoc, CopilotKit and the AI SDK

"Generative UI" is the name for an agent that answers with an interface instead of text: a form to confirm, a card, a list to pick from. Four projects are often met when building one, and a fifth, Markdoc, when the answer is a page:

- **[A2UI](https://a2ui.org)**, an open protocol started by Google. The client keeps **catalogs** of approved components. The agent sends a declarative JSON description of a surface, built only from those catalogs, never code. Each app draws it with its own native components: Lit, React, Angular, Flutter, SwiftUI, Jetpack Compose. Version 1.0 of the protocol is the current one. Apache 2.0.
- **[json-render](https://json-render.dev)**, from Vercel Labs. You define a catalog of components with Zod schemas, `catalog.prompt()` writes the system prompt, and the model answers with a spec (a flat list of elements) that a registry draws: React, Vue, Svelte, React Native and more. Apache 2.0.
- **[CopilotKit](https://copilotkit.ai)** and **[AG-UI](https://docs.ag-ui.com)**, its protocol between an agent and a user interface. AG-UI carries the events of an agent run (messages, tool calls, state) to the page. It is a transport, not a format for interfaces: it can carry A2UI, json-render specs, MCP Apps, or components you define. CopilotKit adds React components for chats and copilots on top.
- **The [Vercel AI SDK](https://ai-sdk.dev/docs/ai-sdk-ui/generative-user-interfaces)**, a TypeScript toolkit for model calls. Its generative UI connects the result of a tool call to a React component you wrote: the model calls `getWeather`, the page draws `<Weather>` with the result.
- **[Markdoc](https://markdoc.dev)**, from Stripe, which made it for its documentation. Markdown with tags: `{% callout %}`. A text is parsed into a tree, checked against a schema of tags and attributes, and rendered to HTML or React. It was not made for agents, but [Evidence](evidence.md) writes its pages in it, and Evidence has an agent that writes them. MIT.

These projects and BI Components share a philosophy: the model writes a **declarative** description, from a **catalog** someone approved, and your application draws it. None of them is a competitor. They have no data components that ask an engine, and BI Components has no agent, no chat and no protocol for one. They fit together.

This page was written in December 2026, with `@a2ui/web_core` and `@a2ui/lit` 0.17.0 (protocol 1.0), `@json-render/core` and `@json-render/react` 0.23.2 and `@markdoc/markdoc` 0.7.0, and from the documentation of CopilotKit and of the AI SDK. What it says of Evidence was checked on December 8, 2026, in [its documentation](https://docs.evidence.dev) and the source of Evidence Core. These projects change quickly: check their documentation for what changed since.

<div class="compare" markdown>

| | A2UI, json-render, CopilotKit, AI SDK | BI Components |
|---|---|---|
| What it is | A way for an agent to show interfaces in your app | A catalog of data components, and the sandbox they run in |
| The agent | Yours, connected by their SDKs and protocols | Yours, with no SDK |
| Components | General: cards, buttons, forms, lists. Yours, registered in the catalog | For data: charts, key figures, tables, filters |
| Data in a component | Sent by the agent, in the message, the state or the tool result | Asked for by the component, answered by your engine |
| Format | JSON (A2UI, json-render), events (AG-UI), React props (AI SDK) | HTML tags, their JSON form, Markdoc tags, or a catalog of A2UI and json-render |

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

See them live, with no key: a recorded conversation [in A2UI](../examples/generative-ui/a2ui.html), [in json-render](../examples/generative-ui/json-render.html) and [in Markdoc](../examples/generative-ui/markdoc.html), drawn by the real renderers next to their own components, with what the agent sent, a reply the validator refuses, and the action a filter sends back. The same questions in the three, to compare them.

**With the Vercel AI SDK**, a tool `showDashboard` takes the dashboard in its [JSON form](../guides/generative-ai.md#json-instead-of-html), checks it with the validator and returns the errors to the model, or the dashboard, which a React component draws with [`embedDashboard`](../guides/sandbox.md). See the [example with the AI SDK](https://github.com/unytics/bi-components/tree/main/docs/examples/ai-sdk). An AI SDK app can also render json-render specs or A2UI surfaces, with the catalogs above.

**With CopilotKit**, the same: a tool whose render draws the dashboard, as any tool UI of CopilotKit, in the [example with CopilotKit](https://github.com/unytics/bi-components/tree/main/docs/examples/copilotkit). Since AG-UI carries A2UI, a CopilotKit agent can also send surfaces of the A2UI catalog.

In every case your server stays the boundary: the checks in the browser and in the agent are a first line, your engine decides what is answered, with the rights of the viewer.

**With Markdoc**, `bi-components/markdoc` is a Markdoc config: every tag of BI Components as a Markdoc tag, with the same names and attributes. `{% bar-chart measure="revenue" by="country" /%}` renders as `<bar-chart measure="revenue" by="country">`. See [Markdoc](#markdoc-a-format-to-write-pages) below.

**In an assistant**, the same tags are shown by [MCP Apps](../guides/mcp-apps.md), which A2UI and CopilotKit also support.

## Markdoc: a format to write pages

A2UI and json-render describe an interface as JSON. Markdoc describes a page as text: Markdown, with tags where the page needs more than Markdown. It is two things here: another format for the dashboards a model writes, and one more host for the tags of BI Components.

### How Evidence uses it

Evidence writes its pages in Markdoc (Evidence Core depends on a fork of `@markdoc/markdoc`, and draws the tree with Svelte 5). From [its documentation](https://docs.evidence.dev/core-concepts/markdown):

- **Components are Markdoc tags**, in snake case: `{% bar_chart data="demo.daily_orders" x="category" y="sum(total_sales)" /%}`. `data` is a table, or the name of a query of the page. Attributes are typed (text, number, true or false, object) and checked.
- **Queries are code blocks.** A block ```` ```sql name ```` runs on the data of the project (ClickHouse SQL, unless a direct connector is used), and `{% table data="name" /%}` shows its rows. A query can use another one: `{{other_query}}`.
- **Variables** come from the frontmatter and from inputs: `{% dropdown id="category" %}` gives `{{ category }}`, usable in text and in SQL.
- **Checks**: `evidence validate` checks every page of a project, and the editor underlines a wrong tag or attribute.

### The same dashboard, three ways

=== "Evidence (Markdoc)"

    ```` markdown
    # Sales

    ```sql big_orders
    select order_id, country, revenue
    from shop.orders
    where revenue > 1000
    ```

    {% big_value
        data="shop.orders"
        value="sum(revenue)"
        fmt="usd"
        date_range={ date="date" range="last 12 months" }
        comparison={ compare_vs="prior year" }
    /%}

    {% bar_chart data="shop.orders" x="country" y="sum(revenue)" /%}

    {% table data="big_orders" /%}
    ````

    SQL in the page and in the attributes. The Evidence server runs it on the warehouse.

=== "BI Components (Markdoc)"

    ``` markdown
    # Sales

    {% period-filter default="365d" /%}

    {% score-card measure="revenue" format="usd" compare="year" /%}

    {% bar-chart measure="revenue" by="country" /%}

    {% data-table by="category" measure=["revenue", "orders"] totals=true /%}
    ```

    The same Markdoc, with the config of `bi-components/markdoc`. Names of measures and dimensions, no SQL: your engine answers.

=== "BI Components (HTML)"

    ``` html
    <h1>Sales</h1>

    <period-filter default="365d"></period-filter>

    <score-card measure="revenue" format="usd" compare="year"></score-card>

    <bar-chart measure="revenue" by="country"></bar-chart>

    <data-table by="category" measure="revenue, orders" totals></data-table>
    ```

    What the Markdoc on the left renders to, and what a model writes without Markdoc.

### Side by side

<div class="compare" markdown>

| | Markdoc, and Evidence | BI Components |
|---|---|---|
| What the model writes | Markdown with `{% %}` tags. In Evidence, SQL blocks and SQL expressions in the attributes | HTML tags, or their JSON form. Markdoc tags with `bi-components/markdoc` |
| Validation | `Markdoc.validate` against the schema of the tags: an unknown tag or attribute, a wrong type, a value outside its choices, a missing attribute, checks of your own. Each problem with its line. Evidence: `evidence validate`, on every page of a project | `validateDashboard`: attributes, values, the measures and dimensions of your dictionary, what a sandbox refuses. Each problem with its line. `validateMarkdoc` runs Markdoc's checks, then this one |
| Streaming | No streaming API: `parse` takes the whole text. A text cut in the middle still parses; the unfinished tag at the end is shown as text | No streaming API either. The browser draws an unfinished HTML text; the validator checks the whole answer before it is shown |
| What runs | Nothing the author writes: HTML is shown as text, and a tag is what the config defines. Evidence runs JavaScript only in three tags (`html`, `custom_echart`, `custom_map`), each in a sandboxed frame | The tags. In HTML, scripts too ([custom charts](../guides/custom-charts.md)): a dashboard written by someone else goes in a [sandbox](../guides/sandbox.md). In Markdoc, no script |
| How data is queried | Markdoc has no data. Evidence: the SQL of the page, run by the Evidence server with the identity of its connection. Evidence Studio adds rules per viewer | Each component describes its query (measures, dimensions, filters, period). The browser sends it to your engine, which checks it and answers for the viewer. Or DuckDB-WASM, on a file |
| Rendering | An HTML string or React elements; a renderer of your own. Evidence: Svelte 5 | Custom elements, in any page and any framework |
| Text around the figures | Markdown, made for it: headings, lists, a value in a sentence. Evidence adds variables, conditions, partials | HTML. `<inline-value>` puts a figure in a sentence |
| Fit for a model | Short and readable. The tags look like Liquid or Jinja templates. The errors of the schema are precise | Models write HTML well. A [reference](../guides/generative-ai.md#the-system-prompt) of about 3,000 tokens, and a validator whose errors name your measures |

</div>

### Where Markdoc is better

- **People write it.** A page in Markdoc reads as a document: headings, paragraphs, a few tags. HTML is longer to write and to review.
- **Documents.** Markdoc has what a long report needs, and Evidence adds variables in sentences, sections shown when a query has rows, partials, components of your own.
- **A mature parser** with a real schema: every attribute typed, the choices listed, errors with their line, an HTML renderer that escapes every text. Stripe documents its products with it.
- **Nothing to sandbox.** A Markdoc page cannot hold a script, so its author cannot run code in it. A dashboard in HTML can, which is why BI Components needs a sandbox for dashboards written by someone else.

### Where BI Components differs

- **The tags are HTML.** They work in any page, with no parser and no build: a static file, React, a docs site, an MCP App. Markdoc tags mean something only to the Markdoc config that defines them, and Evidence tags only inside an Evidence project.
- **A typed data contract.** A tag names measures and dimensions; the validator checks them against the dictionary of your engine, and your engine checks the query again. In Evidence, a page holds SQL, and what it may read is what its connection may read, or what the rules of Evidence Studio allow the viewer.
- **Queries from the browser, to your engine.** Each component asks for its data when it is shown, with the session of the viewer, and asks again when a filter changes. Nothing runs on a server of BI Components.

### BI Components in Markdoc

The two are not exclusive. `bi-components/markdoc` gives the tags of BI Components as Markdoc tags, as `bi-components/a2ui` does for A2UI. A Markdoc site, or a model that writes Markdoc, gets the components with their checks:

``` js
import Markdoc from '@markdoc/markdoc';
import { markdocConfig, validateMarkdoc } from 'bi-components/markdoc';

const { ok, errors } = validateMarkdoc(source, { measures });    // errors: [{ line, code, message }]
const html = Markdoc.renderers.html(Markdoc.transform(Markdoc.parse(source), markdocConfig()));
```

The config is written from the manifest of the library, as the catalogs are. See [Markdoc](../guides/generative-ui-catalogs.md#markdoc), the [example](https://github.com/unytics/bi-components/tree/main/docs/examples/markdoc), and [a conversation in Markdoc](../examples/generative-ui/markdoc.html): the answers of an agent as text, with the figures in the sentences and the charts between them.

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

**People write reports as documents, and a team reads them.** Use Evidence, in Markdoc. If the figures must come from your engine, or show in your own site, use the Markdoc tags of BI Components.

**Your site, or your model, already writes Markdoc.** Add `bi-components/markdoc` to its config: the same components, checked by Markdoc and by the validator.

**You have not chosen an agent framework.** BI Components does not need one: a model call, `validateDashboard` and `embedDashboard` are enough. See the [Generative AI guide](../guides/generative-ai.md).
