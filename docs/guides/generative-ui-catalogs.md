# A2UI, json-render and Markdoc catalogs

An agent built on [A2UI](https://a2ui.org) or [json-render](https://json-render.dev) places components from a catalog. BI Components ships a catalog for each: charts, key figures, tables and filters that the agent places by naming measures and dimensions. Your engine computes the figures, through the connection your application gives (a [`<source-api>`](backend.md), or a file). The agent never writes a figure.

=== "A2UI 1.0"

    ``` json
    { "id": "root", "component": "Dashboard", "columns": 2, "children": ["revenue", "by_country"] },
    { "id": "revenue", "component": "ScoreCard", "measure": "revenue", "compare": "year" },
    { "id": "by_country", "component": "BarChart", "measure": "revenue", "by": "country", "horizontal": true }
    ```

=== "json-render"

    ``` json
    { "root": "dashboard", "elements": {
      "dashboard": { "type": "Dashboard", "props": { "columns": 2 }, "children": ["revenue", "by_country"] },
      "revenue": { "type": "ScoreCard", "props": { "measure": "revenue", "compare": "year" }, "children": [] },
      "by_country": { "type": "BarChart", "props": { "measure": "revenue", "by": "country", "horizontal": true }, "children": [] } } }
    ```

=== "The same in HTML"

    ``` html
    <score-card measure="revenue" compare="year"></score-card>
    <bar-chart measure="revenue" by="country" horizontal></bar-chart>
    ```

Each component is a tag of BI Components. Its props are the attributes of the tag, in camelCase (`breakdownBy` for `breakdown-by`). A list is accepted where the tag takes names separated by commas: `"measure": ["revenue", "orders"]`.

This page was written in December 2026 with `@a2ui/web_core` and `@a2ui/lit` 0.17.0 (A2UI protocol 1.0), and `@json-render/core` and `@json-render/react` 0.23.2. Both projects change quickly. The [Markdoc](#markdoc) tags, at the end of this page, were written with `@markdoc/markdoc` 0.7.0.

## What the catalogs hold

- **A `Dashboard`**, the container. It holds the connection to your engine, which your application gives and the agent never sees. Its children are the components; filters in it filter all of them, a click on a bar filters the others. `columns` lays them out in a grid, `span` on a child takes several columns.
- **The components that ask the engine**: `ScoreCard`, `InlineValue`, `BarChart`, `LineChart`, `AreaChart`, `PieChart`, `DoughnutChart`, `ScatterChart`, `HistogramChart`, `HeatmapChart`, `FunnelChart`, `WaterfallChart`, `DataTable`, `PeriodFilter`, `ValueFilter`, `OptionFilter`.
- **Named measures only.** The attributes that take SQL (`table`, `where`, `date-column`) are left out, and so are the sources, `<url-state>` and the tags that explore a table. They belong to the application.
- **`params`**: an object for the `param-*` attributes. `{ "scope": "like_for_like" }` is `param-scope="like_for_like"`.

Both catalogs are written from the [manifest](generative-ai.md#the-system-prompt), as the reference and the validator are. A new attribute of a tag is in the catalogs at the next release.

## A2UI

``` bash
npm install bi-components @a2ui/web_core @a2ui/lit lit
```

### The catalog, on the side of the agent

``` js
import { a2uiCatalog, validateA2ui, problemsText } from 'bi-components/a2ui';

const catalog = a2uiCatalog({ catalogId: 'https://example.com/catalogs/sales.json', measures });
```

`catalog` is an A2UI catalog document: `catalogId`, `instructions`, and one JSON Schema per component. Give it to your agent as any catalog: `Catalog.fromJson(catalog)` with `@a2ui/agent`, or the `instructions` in your own prompt.

- **`measures`** is the JSON of a [file of measures](measures.md). `capabilities` (what your engine answers to `{ mode: 'capabilities' }`) or `dictionary` (`{ metrics, dimensions }`) work too. With them, the instructions end with your data dictionary, and the `measure` and `by` props take your names only (`$defs.Measure`, `$defs.Dimension`).
- **`catalogId`**: give your own with your measures. The catalog is a contract, and yours is no longer the generic one.
- Without options, it is the generic catalog: `bi-components/a2ui/catalog.json` in the package, and [online](https://unytics.io/bi-components/dist/bi-components.catalog.json) at its `catalogId`. Its instructions end with `{{DATA_DICTIONARY}}`, for you to replace.

The instructions are short rules (no figures, the names of the dictionary only, a `Dashboard` at the root), an example message, the reference of every component and prop, and the data dictionary.

### Check each message before it is sent

``` js
const result = validateA2ui(messages, { catalogId: catalog.catalogId, measures });
if (!result.ok) {
  return askAgentAgain(problemsText(result.errors));
}
```

`validateA2ui` reads the surfaces of the messages (`createSurface`, `updateComponents`, `deleteSurface`), turns each one into the [JSON form](api.md#the-json-form) of the tags and runs the validator on it. Each problem names the component the agent wrote, in the words of the catalog:

``` text
The components have problems. Fix them and send the components again:
- margin_card: "gross_margin" is not a measure the server knows. The measures are: revenue, orders, units, avg_order_value, web_revenue, web_share.
- by_country: "contry" is not a dimension the server knows. Did you mean "country"? The dimensions are: country, channel, category, customer_type, order_amount.
```

Components of other catalogs (a `Text`, a `Row` of the basic catalog) are left to them; what they hold is checked. `a2uiToDashboardJson(messages)` gives the JSON form alone, for `dashboardToHtml` or a Python backend.

The validator runs in your agent and in the browser. It is a first line: your engine, on the server, decides what is answered, with the rights of the viewer. See [Security](security.md).

### The renderer

``` js
import { MessageProcessor } from '@a2ui/web_core';
import { basicCatalog } from '@a2ui/web_core/catalogs/basic/v1';
import { biCatalog } from 'bi-components/a2ui/lit';

const catalog = biCatalog({
  catalogId: 'https://example.com/catalogs/sales.json',
  measures,
  source: { tag: 'source-api', url: '/api/queries', headers: () => ({ authorization: `Bearer ${token()}` }) },
});
const processor = new MessageProcessor([catalog, basicCatalog], undefined, { outboundListener: sendToAgent, unifiedOutbound: true });
```

`biCatalog` takes the options of `a2uiCatalog`, and gives each component an element: a universal A2UI element (`A2uiLitElement`) that draws the tag with its props as attributes. The Lit, React and Angular renderers of A2UI mount these elements as they are.

`source` is the connection of the `Dashboard`: a node of the JSON form, `<source-api>` for your backend (its `headers` a function) or `<source-table>` on a file. Without it, the page has its own connection.

A surface whose `catalogId` is yours can still use the basic catalog for text and layout, with `@catalogId` on those components:

``` json
{ "id": "intro", "component": "Text", "@catalogId": "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json", "text": "Revenue is up on last year." }
```

### What the viewer selects goes back to the agent

When the viewer changes a filter, the period or an option, the `Dashboard` writes `{ filters, dateRange, options }` to the data model of the surface at `/dashboard`, then sends its `onFilterChange` action, if the agent gave one:

``` json
{ "id": "root", "component": "Dashboard", "children": ["..."],
  "onFilterChange": { "event": { "name": "filtersChanged", "context": { "filters": { "@path": "/dashboard/filters" } } } } }
```

The agent gets an A2UI `action` message:

``` json
{ "version": "1.0", "action": { "name": "filtersChanged", "surfaceId": "sales", "sourceComponentId": "root", "context": { "filters": { "channel": "Web" } } } }
```

Only once the viewer acted in the dashboard: the defaults of the filters, at start, send nothing. The components do not wait for the agent: they ask the engine again at once. `biCatalog({ onChange })` gives the same state to your application.

## json-render

``` bash
npm install bi-components @json-render/core @json-render/react zod react react-dom
```

### The catalog and the prompt

``` js
import { biCatalog } from 'bi-components/json-render/react';
import { biRules, validateSpec, problemsText } from 'bi-components/json-render';

const catalog = biCatalog({ measures });
const system = catalog.prompt({ customRules: biRules({ measures }) });
```

`biCatalog` calls `defineCatalog` of json-render with the schema of `@json-render/react`. To mix with your own components (shadcn, yours), spread the definitions:

``` js
import { defineCatalog } from '@json-render/core';
import { schema } from '@json-render/react/schema';
import { biComponents } from 'bi-components/json-render';

const catalog = defineCatalog(schema, { components: { ...shadcnComponents, ...biComponents({ measures }) }, actions });
```

`biComponents` gives the Zod schemas of the props, written from the manifest. With `measures`, `measure` and `by` are enums of your names. `biRules` gives the rules and the data dictionary for `customRules`; `biRules({ reference: true })` adds what each prop means, since the prompt of json-render lists the props with their types only.

The prompt of json-render asks for "realistic sample data". The rules of `biRules` tell the model the opposite for these components: figures come from your engine.

### Check each spec

``` js
const result = validateSpec(spec, { measures });
if (!result.ok) {
  return askAgentAgain(problemsText(result.errors));
}
```

`catalog.validate(spec)` of json-render checks the structure. `validateSpec` checks the components with the validator of BI Components, each problem with the key of its element. Elements of other catalogs (a `Card`) are left to them.

### The registry

``` js
import { JSONUIProvider, Renderer } from '@json-render/react';
import { biRegistry } from 'bi-components/json-render/react';

const { registry, handlers } = biRegistry(catalog, {
  source: { tag: 'source-api', url: '/api/queries', headers: () => ({ authorization: `Bearer ${token()}` }) },
  actions: { tellAgent: async (params) => sendToAgent(params) },
});

<JSONUIProvider registry={registry} handlers={handlers(() => setState, () => state)}>
  <Renderer spec={spec} registry={registry} />
</JSONUIProvider>
```

Each element is drawn by the [React component](frameworks.md) of its tag. The `Dashboard` renders the connection. `biRegistryComponents()` gives the render functions alone, to spread in a registry of your own.

When the viewer filters, the `Dashboard` writes `{ filters, dateRange, options }` to the state at `/dashboard` and emits `filterChange`. The agent binds it to an action of your catalog:

``` json
"on": { "filterChange": { "action": "tellAgent", "params": { "filters": { "$state": "/dashboard/filters" } } } }
```

## Markdoc

[Markdoc](https://markdoc.dev) is the Markdown of Stripe's documentation, with tags: `{% callout %}`. Evidence writes its pages in it. `bi-components/markdoc` gives the tags of BI Components as Markdoc tags, with the same names and attributes as in HTML:

``` markdown
# Sales

{% period-filter default="365d" /%}

Revenue over the period: {% inline-value measure="revenue" format="eur" /%}.

{% score-card measure="revenue" compare=true /%}
{% bar-chart measure=["revenue", "orders"] by="country" horizontal=true /%}
```

``` bash
npm install bi-components @markdoc/markdoc
```

``` js
import Markdoc from '@markdoc/markdoc';
import { markdocConfig, validateMarkdoc } from 'bi-components/markdoc';

const config = markdocConfig();      // { tags }: spread them into your config, next to your own tags
const html = Markdoc.renderers.html(Markdoc.transform(Markdoc.parse(source), config));
```

Each tag renders as its element: `{% bar-chart ... /%}` becomes `<bar-chart measure="revenue, orders" by="country" horizontal></bar-chart>`, which `bi-components.js` draws. The React renderer of Markdoc works too: the elements are custom elements.

- **What Markdoc adds to HTML**: `true` and `false` for the attributes written alone (`horizontal=true`, `compare=true`), lists (`measure=["revenue", "orders"]`), and `params={scope: "like_for_like"}` for `param-scope`. A `{% tab-group %}` makes a tab of each heading in it. The SQL of a `{% source-view %}` goes in a code block between its two tags.
- **What it takes away**: HTML. Markdoc shows `<script>` as text, so a Markdoc page has no [custom chart](custom-charts.md) and runs no code of its author.
- **Every tag**, unlike the catalogs above: the sources and the attributes that take SQL too. A Markdoc page is often written by its author, as an HTML page is. When a model writes it for a viewer, check it with `setup: 'sandbox'` and show the HTML in [`embedDashboard`](sandbox.md).

### Check a page

``` js
const result = validateMarkdoc(source, { measures, setup: 'page' });
// result.errors: [{ code, line, tag, message }], the line in the Markdoc text
```

Markdoc checks the attributes first, with the types and choices of the manifest: an attribute no tag has, a wrong type, a value that is not a choice, a missing `measure`. Then the [validator](generative-ai.md#check-before-you-show) of the library reads the HTML: a measure not in your dictionary, what a sandbox refuses. Each problem has its line in the Markdoc text:

``` text
line 5: "gross_margin" is not a measure the server knows. The measures are: revenue, orders, units, avg_order_value, web_revenue, web_share.
line 7: Invalid attribute: 'group-by'. Did you mean 'by'?
line 7: Attribute 'horizontal' must be type of 'Boolean'
```

`setup`, `capabilities` and `dictionary` are those of [`validateDashboard`](api.md#validatedashboardhtml-options); `measures` is the JSON of a [file of measures](measures.md), as for the catalogs. Give `config` when yours has tags of its own.

The config is written from the [manifest](generative-ai.md#the-system-prompt), as the catalogs are. `bi-components/markdoc/schema.json` is the same schema as JSON, without functions, for an editor or a tool in another language.

## The examples

### Live conversations

Three pages of this site, with no agent and no key: [a conversation in A2UI](../examples/generative-ui/a2ui.html), [the same in json-render](../examples/generative-ui/json-render.html) and [the same questions in Markdoc](../examples/generative-ui/markdoc.html). In A2UI and json-render, five recorded turns, each drawn by the real renderer (the Lit renderer of A2UI, the React renderer of json-render) and answered by DuckDB-WASM in the page:

1. key figures with a comparison, and a line chart against last year, in a `Card` with a `Text`;
2. a horizontal bar chart with a breakdown, a doughnut, a stacked area over time, and a `Button` that sends an action;
3. a scatter chart and a histogram. The first reply names an unknown measure: the validator refuses it, the problem goes back to the agent with the id of its component, and the corrected reply is drawn;
4. a period filter, a value filter and a table: the filters drive every answer of the page;
5. the action a filter sends to the agent, shown in the transcript, and the agent's recorded answer to it.

In Markdoc, the same turns are text: sentences around the tags, figures inside the sentences (`{% inline-value %}`), a tag of the application for the button (`{% ask-agent %}`), the refused reply sent back with its line in the text.

Open "What the agent sent" under each answer to read the A2UI messages (`createSurface`, `updateComponents`), the json-render spec or the Markdoc text. Source: [`docs/examples/generative-ui`](https://github.com/unytics/bi-components/tree/main/docs/examples/generative-ui). Locally: `npm run build && npm run build:examples`, then serve the repository root and open `docs/examples/generative-ui/a2ui.html`.

### One recorded message

Two pages with no agent and no key: a recorded message (A2UI) or spec (json-render) of an agent, checked, drawn, and answered by DuckDB-WASM in the page, on the orders of the examples. Each has a second recorded answer, with an unknown measure, that the validator refuses.

- [`docs/examples/a2ui`](https://github.com/unytics/bi-components/tree/main/docs/examples/a2ui): the Lit renderer of A2UI, a `Text` of the basic catalog among the components, and the A2UI actions in a panel.
- [`docs/examples/json-render`](https://github.com/unytics/bi-components/tree/main/docs/examples/json-render): the React renderer of json-render, and an action of the catalog that tells the agent.

From the root of the repository:

``` bash
npm ci && npm run build && npm run build:examples
python3 -m http.server 8000
```

Then open <http://localhost:8000/docs/examples/a2ui/> and <http://localhost:8000/docs/examples/json-render/>. The browser tests run both.

### A Markdoc page

[`docs/examples/markdoc`](https://github.com/unytics/bi-components/tree/main/docs/examples/markdoc): a page in Markdoc, with its source, filters, key figures, a chart and a tab group, checked with `validateMarkdoc`, rendered by Markdoc and answered by DuckDB-WASM. A second page has a measure that does not exist, a misspelled attribute and a value of the wrong type: the check refuses it, each problem with its line. Same commands, then open <http://localhost:8000/docs/examples/markdoc/>. A conversation in Markdoc is [live on this site](../examples/generative-ui/markdoc.html), next to the ones in A2UI and json-render.

## Limits

- **One connection per page.** The components of every surface ask the engine of the last `Dashboard` shown. Several dashboards with their own filters in one conversation: use [`embedDashboard`](sandbox.md), one frame each.
- **The web only.** The elements are Web Components on ECharts. The Flutter, SwiftUI and Jetpack Compose renderers of A2UI cannot draw them natively; they need a web view.
- **No figures in the message.** A component that draws data the agent sends is not in these catalogs on purpose. If your agent has rows from a tool, a chart of the framework is the right tool.
- **Props are literals.** A2UI data bindings (`{ "@path": ... }`) and json-render `$state` expressions are resolved by the frameworks before the components get them, but the validator checks what the agent wrote: give measures and dimensions as names.

See also [A2UI, json-render, Markdoc, CopilotKit, AI SDK](../compare/generative-ui.md) for when to use what.
