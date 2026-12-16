# Building it yourself, or a chart from the model

The most common alternative to BI Components is not another product. It is one of three things a team does on its own:

- **It writes its own components**: a few charts on [ECharts](https://echarts.apache.org/) or another library, an endpoint that runs the queries, and, when a model is involved, a prompt that teaches it the components. With a coding agent, a first version takes days, and a good one a few weeks.
- **It lets the model write a chart**: a tool queries your engine and returns rows, the model reads them and writes a [Vega-Lite](https://vega.github.io/vega-lite/) spec, a [Plotly](https://plotly.com/javascript/) figure or an ECharts option, with the data inside. This is how most assistants and agent frameworks answer "show me revenue by country".
- **It lets the model write an artifact on a connector**: in Claude, the model writes a page with its own chart code, which calls the `query` tool of a database connector each time it opens. No library, no data in the page.

Both are fair choices, and sometimes the right ones. This page says what each one leaves out, and when to choose it anyway.

BI Components works another way. Each tag asks a question, `<score-card measure="revenue" compare="year">`, with no data in it, and **your engine answers it** when the dashboard is displayed, with your definitions and the rights of the person looking.

## Building it yourself { #building-it-yourself }

<div class="compare" markdown>

| | Build it yourself | Use BI Components |
|---|---|---|
| You need | One chart, or a few, in one app | Dashboards in several apps, or written by a model |
| The visual | Very specific: a design no chart library draws as it is | Standard charts, tables, key figures and filters |
| Who writes the dashboards | Your developers, in your code | Your developers, or a model, in HTML |
| The engine | Yours | Yours: BI Components only asks it questions |
| What you maintain | The components, the protocol, the validator, the sandbox | One endpoint, and your measures |

</div>

### What the first version leaves out

The first week goes well: a `BarChart` takes rows and draws them, an endpoint runs a query, the model writes JSX that uses them. The difference is in what comes next. Each item below is small on its own; together they take months, and each new app asks for them again.

- **Cross-filtering.** A click on a bar filters every other chart, `Ctrl` + click selects several values. The chart you clicked keeps showing every value, so its own filter must be left out of its own query.
- **Comparisons.** "Revenue vs last year" is a second query, a badge, a dashed series, a "Δ" column. What "last year" means is not a date subtraction for every business: a retail calendar compares week 12 with week 12. With BI Components the tag says `compare="year"` and [your engine decides](../guides/your-server.md).
- **Pivots and totals.** The total of a margin rate is not the sum of the rates: the engine must compute it. A home-made table usually sums what it received.
- **Exports.** CSV, Excel with real numbers, a PNG, a page that prints on A4. Each one is a day, with edge cases (a cell that starts with `=` is a formula in Excel).
- **State in the URL.** A filtered view, sent as a link, opens the same view: [`<url-state>`](../reference/components.md#selection-in-the-address).
- **A validator, with errors written for the model.** A model writes `<bar-chart metric="revenue">`; nothing appears. BI Components [reads the HTML before it is shown](../reference/validate.md#validatedashboardhtml-options) and answers: "`<bar-chart>` needs one of these attributes: measure, measures". That sentence goes back to the model. Keeping such messages true for every tag, at each release, is ongoing work.
- **Isolation of generated code.** What a model writes is untrusted code. It must run in a [sandboxed frame](../guides/model-in-your-app.md) with no network, a policy written before the first byte, a second frame so it cannot navigate away with data, and queries rebuilt from a strict schema. Almost right is easy; the [security model](../guides/security.md) lists what right took.
- **MCP Apps.** The same dashboards in Claude, ChatGPT and other clients: see [MCP Apps](../guides/claude-chatgpt.md).
- **Ten apps.** The second app copies the components, and by the fifth there are three bar charts, and the prompt describes one that no longer exists. A library with a [reference generated from its code](../reference/generative-ai.md#the-system-prompt) keeps one grammar.

### When to build it yourself

- **One chart, in one app, and no model writes it.** Use ECharts, or your design system's chart. BI Components would add a grammar you do not need.
- **The visual is very specific**: a floor plan of a store, a gauge your designers drew. Write it. In a BI Components dashboard it can also be a [custom chart](../guides/custom-charts.md).
- **Your dashboards are a product feature, designed screen by screen**, and nothing is generated. Components written for your design system may fit better.
- **You have no measures engine, and do not want one.** BI Components asks questions; something must answer. On a file, [DuckDB-WASM in the browser](../guides/page-or-app.md) does; on your data, [one endpoint](../guides/your-server.md) or the [Python package](../guides/in-your-app.md).

### When not to

- **A model writes the dashboards.** The validator, the sandbox and the reference for the model are most of the work, and the riskiest part to get wrong.
- **Several apps need dashboards.** BI Components started as a conversational interface inside an existing Streamlit app, used by thousands of people in the stores and at the headquarters of a large retail network, on a custom engine that runs some queries on Snowflake and others on DuckDB. The same tags then served the other teams building business apps: they did not each write a chart library.
- **The people looking have no account on the warehouse.** Your server answers, with their rights. The browser holds no credential, and the model writes no query.

With BI Components you still write the engine (or connect yours: [Your server](../guides/your-server.md)), the rights, the prompt around the [components reference](../reference/generative-ai.md#the-system-prompt), and the page around the dashboard. You do not write the layer in between.

## A chart written by the model { #a-chart-written-by-the-model }

<div class="compare" markdown>

| | Let the model write a chart | Use BI Components |
|---|---|---|
| The answer is | One chart, with its data | A dashboard: charts, key figures, tables, filters |
| The data | Goes through the model, then into the spec | Stays between your engine and the page |
| Filters, a click on a bar | None, or a new question to the model | Built in: every component asks again |
| Comparisons, totals | What the model computes, or copies | Computed by your engine |
| Later, or for someone else | The same numbers, frozen | Asked again, with the rights of the viewer |
| To adopt | Nothing | A script, a prompt, and an endpoint |

</div>

### What it does well

- **Nothing to adopt.** The formats are public and in every model's training data.
- **Any chart.** Vega-Lite and Plotly draw almost anything.
- **The model saw the data**, so it can comment on it: "Spain is the only country down."
- **A frozen result.** The chart shows what was true when it was asked, and pastes into a report.

If one chart per question is what your users need, and they may see the data the model sees, this pattern is simpler. Use it.

### What it does not do

- **A dashboard.** Each question gives one picture: no key figures above it, no table below, no period to change, no click that filters.
- **Keep the data away from the model.** Every row is read by the model, then written again in the spec. A thousand rows is tens of thousands of tokens; a dashboard of tags is a few hundred, whatever the data. Models make mistakes copying long lists of numbers (a digit, a row skipped), and nothing tells the user. Every figure goes to the model provider, which some companies and some data do not allow. A total or a variation is as reliable as the model's arithmetic.
- **Replay or refresh.** The spec holds the numbers of the day, for the person who asked. Opened next month, it shows last month; sent to a colleague, it shows what the author could see. A BI Components dashboard is a text with no data: it asks again at each display, as the viewer.

With BI Components the model writes names of measures, and SQL expressions only where your server allows them ([Measures and SQL](../guides/measures-and-sql.md)). It never sees the rows unless your agent gives them, and never writes the query.

### Why tags suit a model { #why-tags-suit-a-model }

- **What it writes is contained.** The HTML and its scripts run in a frame that can reach no server and cannot read your page; your engine answers with the rights of the viewer. See the [security model](../guides/security.md).
- **Small and declarative.** `<bar-chart measure="revenue" by="country">` is the whole chart. There is no code to get wrong, no library version, no build. When no tag fits, the model can write a script with [ECharts](https://echarts.apache.org/) and the same data access, in the same sandbox.
- **Mistakes are visible, not dangerous.** The validator and a refused query say what is wrong, in words the model reads: it corrects the page in one turn.
- **Iteration is cheap.** "Compare with last year" changes one attribute. The whole page is small enough to be rewritten at each turn.

### Both

- **Give the model the figures too**, when it should comment on them: your agent runs a query for the sentence, and still answers with tags. The text is about the data; the dashboard stays live.
- **When no component fits**, the dashboard can hold a [custom chart](../guides/custom-charts.md): ECharts code, written by the model, that asks your engine for its rows and runs in the [sandbox](../guides/model-in-your-app.md).
- **In an assistant**, the figures the model read show in the conversation, frozen, with [MCP Apps](../guides/claude-chatgpt.md); a live dashboard is an artifact: see below.

### When to use which

- **One chart for a quick question, by someone allowed to see the data.** Let the model write it.
- **A dashboard, with filters and comparisons.** Use BI Components.
- **Large results, sensitive data, or a provider that must not see the figures.** Use BI Components.
- **A dashboard saved, shared, or opened again next month.** Use BI Components: it holds no data.
- **Figures that must match the official definitions**: your retail calendar, a margin computed one way. Use BI Components: your engine computes them.

## An artifact on a connector { #an-artifact-on-a-connector }

In Claude, a model can write a live dashboard with no library at all: an artifact with its own chart code (Chart.js, ECharts, D3) that calls the `query` tool of a connector each time it opens. [MotherDuck documents it](https://motherduck.com/docs/key-tasks/ai-and-motherduck/claude-artifacts/) for its connector: each viewer uses their own connection, and the artifact is shared within the Claude organization only. It is the substitute closest to a [BI Components artifact](../reference/claude-artifacts.md), and the one to beat.

<div class="compare" markdown>

| | Free code on a connector | A BI Components artifact |
|---|---|---|
| The page holds | Chart code and SQL statements, written by the model | Tags with names of measures, and one script line |
| The connector | Any connector with a `query` tool | Your MCP server, whose `run_queries` checks every query |
| Filters, comparisons, totals | Wired again in each artifact, by the model | Built in: [`<period-filter>`](../reference/components.md#filters), `compare="year"`, totals from your engine |
| What a figure means | What the SQL of the day computes | Your definitions, in your engine |
| Outside Claude | Nothing: the page calls `window.claude` | The same HTML, saved with `save_artifact`, is a page of your app |

</div>

**Where free code wins.** Nothing to adopt, any chart, any connector: the model knows Chart.js already. For one person exploring their own data in Claude, it is enough.

**Where BI Components wins.** The model writes tags, not queries: nothing reaches your engine that your server has not checked. The definitions come from your engine, so two artifacts on revenue show the same revenue. And the dashboard leaves Claude: [the same one opens in your app](assistants.md#any-client-any-engine), on the same engine.

Whether the tags beat free code on the same server, on real questions, is not measured yet: see the [evaluations](../guides/evals.md) for what is.

