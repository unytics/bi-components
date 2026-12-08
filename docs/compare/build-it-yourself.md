# BI Components vs building it yourself

The most common alternative to BI Components is not another product. It is a team that writes its own: a few chart components on [ECharts](https://echarts.apache.org/) or another library, an endpoint that runs the queries, and, when a model is involved, a prompt that teaches it the components. With a coding agent, a first version takes days, and a good one a few weeks.

That is a fair choice, and sometimes the right one. This page says what such a project usually underestimates, and when you should build it yourself anyway.

BI Components is not a BI tool. It is the dashboard layer for **your own metrics engine**, inside **the apps you already have**. Each tag asks a question, `<score-card measure="revenue" compare="year">`, and your engine answers it, with your definitions, your backends and the rights of the person looking. Building it yourself means building this layer.

<div class="compare" markdown>

| | Build it yourself | Use BI Components |
|---|---|---|
| You need | One chart, or a few, in one app | Dashboards in several apps, or written by a model |
| The visual | Very specific: a design no chart library draws as it is | Standard charts, tables, key figures and filters |
| Who writes the dashboards | Your developers, in your code | Your developers, or a model, in HTML |
| The engine | Yours | Yours: BI Components only asks it questions |
| What you maintain | The components, the protocol, the validator, the sandbox | One endpoint, and your measures |

</div>

## What the first version looks like

The first week goes well. A `BarChart` component takes rows and draws them. An endpoint runs a query. A prompt lists the components, and the model writes JSON or JSX that uses them. On the demo, it works.

=== "Built in a week"

    ``` jsx
    <BarChart data={rows} x="country" y="revenue" />
    ```

    The page runs the query, passes the rows, and the chart draws them.

=== "BI Components"

    ``` html
    <bar-chart measure="revenue" by="country" compare="year" download></bar-chart>
    ```

    The tag is the query. It asks your engine again when a filter changes.

The difference is not in the chart. It is in what comes next.

## What the first version leaves out

Each item below is small on its own. Together they are the part that takes months, and that each new app asks for again.

**Cross-filtering.** A click on a bar filters every other chart, `Ctrl` + click selects several values, a second click clears it. The chart you clicked keeps showing every country, with the selection highlighted, so its own filter must be left out of its own query. Every component must know the selection of the page, and ask again.

**Comparisons and comparable periods.** "Revenue vs last year" is a second query with another period, a badge, a dashed series, a "Δ" column. What "last year" means is not a date subtraction for every business: a retail calendar compares week 12 with week 12, and a store opened in March is not comparable before its first year. With BI Components, the tag says `compare="year"` and [your engine decides](../guides/query-engine.md) what it means.

**Pivots and totals.** A table with a dimension in columns, subtotals and a total row. The total of a margin rate is not the sum of the rates: the engine must compute it with a second query. A home-made table usually sums what it received.

**Exports.** CSV, Excel with real numbers and formats, a PNG of a chart, a page that prints well on A4. Each one is a day; each one has edge cases (a cell that starts with `=` is a formula in Excel, unless you write it as text).

**State in the URL.** A viewer filters, copies the address, sends it to a colleague, and the link opens the same view. See [`<url-state>`](../components.md#selection-in-the-address).

**A validator, and errors written for the model.** A model writes `<bar-chart metric="revenue" />`. Nothing appears, and nobody knows why. BI Components [reads the HTML before it is shown](../guides/generative-ai.md#check-before-you-show) and answers: "`<bar-chart>` needs one of these attributes: measure, measures. "metric" is not "measure"". That sentence goes back to the model, and the next version is fixed. Writing these messages, for every tag and attribute, and keeping them true at each release, is ongoing work.

**Isolation of generated code.** If a model writes the dashboard, what it writes is untrusted code. It must run in a [sandboxed frame](../guides/sandbox.md) with no network, a Content Security Policy written before the first byte of the dashboard, a second frame so it cannot navigate away with data, and a message protocol where every query is rebuilt from a strict schema. Getting this almost right is easy; the [security page](../guides/security.md) lists what "right" took.

**MCP Apps.** The same dashboards in Claude, ChatGPT and other clients: a resource, a tool, a bridge, a frame in a frame. See [MCP Apps](../guides/mcp-apps.md).

**Maintenance when ten apps depend on it.** The first app owns the components. The second copies them. By the fifth, there are three versions of the bar chart, and the prompt of the model describes one that no longer exists. A library with a [reference generated from its code](../guides/generative-ai.md#the-system-prompt) and a test suite keeps one grammar for every app.

## When to build it yourself

**You need one chart, in one app, and no model writes it.** Use ECharts, or your design system's chart, directly. BI Components would add a grammar you do not need.

**The visual is very specific.** A floor plan of a store, a custom gauge, a chart your designers drew by hand. Write it. In a BI Components dashboard it can also be a [custom chart](../guides/custom-charts.md): your ECharts code, with the same data access as the tags.

**Your dashboards are a product feature, designed screen by screen.** When every pixel is decided by a designer and nothing is generated, a set of components written for your design system may fit better.

**You do not have a metrics engine, and do not want one.** BI Components asks questions; something must answer them. On a file, [DuckDB-WASM in the browser](../guides/static-page.md) answers. On your data, you write [one endpoint](../guides/backend.md), or use the [Python package](../guides/python.md) on DuckDB.

## When not to

**A model writes the dashboards.** The validator, the sandbox and the reference for the model are most of the work, and the riskiest part to get wrong.

**Several apps need dashboards.** One grammar, one engine, every app. The founding use case of BI Components was a conversational interface inside an existing Streamlit app, used by thousands of people in stores and at headquarters of a large retail network, on a custom metrics engine that runs some queries on Snowflake and others on DuckDB. The same tags were then offered to the other teams building business apps: they did not each write a chart library.

**The people looking have no account on the warehouse.** Your server answers, with their rights. The browser never holds a credential, and the model never writes a query.

## What you still write with BI Components

BI Components does not remove your part. You still write:

- **The engine**, or connect yours: what `revenue` means, on which table, in which backend. See [Answer the queries](../guides/query-engine.md) and [Measures and SQL](../guides/measures-and-sql.md).
- **The rights**: which rows this person may see. Your server applies them to every query.
- **The prompt** around the [components reference](../guides/generative-ai.md#the-system-prompt), with your measures and their meaning.
- **The page** around the dashboard: your layout, your CSS, your sign-in.

What you do not write is the layer in between: the components, the filters, the comparisons, the exports, the validator and the sandbox.
