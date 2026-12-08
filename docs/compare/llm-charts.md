# BI Components vs letting the model write a chart

The default way to get a chart from a language model needs no library at all. A tool queries your engine and returns rows. The model reads them, then writes a chart: a [Vega-Lite](https://vega.github.io/vega-lite/) spec, a [Plotly](https://plotly.com/javascript/) figure, an [ECharts](https://echarts.apache.org/) option, or a Python script with matplotlib. The data is inside the spec. Your interface draws it.

This works, and it is how most assistants and agent frameworks answer "show me revenue by country". It has one large advantage: there is nothing to adopt. The model already knows these formats.

BI Components works the other way. The model writes tags, `<bar-chart measure="revenue" by="country">`, with no data in them. Each tag asks a question, and **your engine answers it** when the dashboard is displayed, for the person looking at it.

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

## The same answer, twice

A user asks for revenue by country, this year against last year.

=== "Vega-Lite, written by the model"

    ``` json
    {
      "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
      "title": "Revenue by country, 2026 vs 2025",
      "data": {
        "values": [
          { "country": "France", "year": "2026", "revenue": 417942.98 },
          { "country": "France", "year": "2025", "revenue": 389120.50 },
          { "country": "Spain", "year": "2026", "revenue": 174938.66 },
          { "country": "Spain", "year": "2025", "revenue": 181004.10 },
          { "country": "Italy", "year": "2026", "revenue": 152310.07 },
          { "country": "Italy", "year": "2025", "revenue": 140877.92 }
        ]
      },
      "mark": "bar",
      "encoding": {
        "x": { "field": "country", "type": "nominal" },
        "xOffset": { "field": "year" },
        "y": { "field": "revenue", "type": "quantitative" },
        "color": { "field": "year" }
      }
    }
    ```

    Before writing this, the model called a tool that ran two queries and returned the rows. It copied them into `values`. With 40 countries, it copies 80 rows.

=== "BI Components, written by the model"

    ``` html
    <period-filter presets="ytd, last_year, 90d"></period-filter>

    <score-card measure="revenue" compare="year"></score-card>
    <bar-chart measure="revenue" by="country" compare="year"></bar-chart>
    <data-table by="country" measure="revenue, margin_rate" compare="year" totals></data-table>
    ```

    The model ran nothing and saw no figures. Each tag is sent to your engine as a query, which decides what "the same period last year" means.

## What a chart in the answer does well

- **Nothing to adopt.** The formats are public, well documented, and in every model's training data.
- **Any chart.** Vega-Lite and Plotly draw almost anything: a model can write a chart no component library has.
- **The model saw the data.** It can comment on it in the same answer: "Spain is the only country down."
- **A frozen result.** The chart is a document. It shows what was true when it was asked, and it can be pasted into a report.

If one chart per question is what your users need, and they are allowed to see the data the model sees, this pattern is simpler. Use it.

## What it does not do

**One chart per answer, not a dashboard.** Each question gives a picture. There are no key figures above it, no table below it, and no period to change. To see another period, the user asks again, and the model writes a new chart.

**No cross-filter.** A click on Spain does not filter anything: the other charts, if there are any, are separate specs with their own data. In BI Components a click on a bar filters the page, with nothing for the model to wire.

**The data goes through the model.** Every row is read by the model, then written again in the spec. This has four costs:

- **Tokens.** A thousand rows is tens of thousands of tokens, read once and written once. A dashboard of tags is a few hundred tokens, whatever the size of the data.
- **Numbers copied with mistakes.** Models make errors when they copy long lists of numbers: a digit, a row skipped, two values swapped. Nothing tells the user.
- **Data sent to the model provider.** Every figure of the answer leaves your infrastructure. For some companies and some data, this is not allowed.
- **Computed by the model.** A total, a variation, a rate of the whole: if the model computes them, they are as reliable as its arithmetic. In BI Components, [your engine computes the totals](../components.md#data-table) and the comparisons.

**Nothing to replay or refresh.** The spec holds the numbers of the day it was written, for the person who asked. Saved and opened next month, it shows last month. Sent to a colleague with other rights, it shows what the author could see. A BI Components dashboard is **a text with no data**: it asks again at each display, when the filters change, and always as the viewer. Store a few kilobytes of HTML, and show it again later, to someone else.

**The model must be allowed to see the data.** To write the chart, the model reads the rows. With BI Components the model writes names of measures, and SQL expressions only where your server allows them; it never sees the rows unless your agent gives them, and never writes the query. Your server writes it. See [Measures and SQL](../guides/measures-and-sql.md).

## Can it be both?

Yes. The two are not exclusive:

- **Give the model the figures too, when it should comment on them.** Your agent can run a query, give the model the result to write a sentence, and still answer with tags. The text is about the data; the dashboard stays live.
- **When no component fits,** a BI Components dashboard can hold a [custom chart](../guides/custom-charts.md): a script with ECharts, written by the model, that asks your engine for its rows like the tags do. It runs in the [sandbox](../guides/sandbox.md), with no network.
- **In an assistant,** the same tags can be shown in the conversation with [MCP Apps](../guides/mcp-apps.md): the model writes the dashboard, the client shows it, and the queries go to your server. See also [BI Components with Claude and ChatGPT](assistants.md).

## When to use which

**One chart for a quick question, by someone allowed to see the data, in a conversation.** Let the model write it.

**A dashboard, with filters and comparisons.** Use BI Components.

**Large results, sensitive data, or a provider that must not see the figures.** Use BI Components: the data never goes through the model.

**A dashboard that must be saved, shared, or opened again next month.** Use BI Components: it holds no data, and asks again.

**Figures that must match the official definitions**, a comparable period of your retail calendar, a margin computed one way. Use BI Components: your engine computes them, not the model.
