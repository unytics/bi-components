# When to use something else

BI Components is not a BI tool, a data agent or an assistant. It is the layer that shows dashboards in **your** apps, on **your** metrics engine: HTML tags that your developers and your LLM write, and that your engine answers with your definitions and the rights of the person looking.

Many products below are better choices when what you need is a whole product. Some work with BI Components rather than against it.

## Every product, in one line

<div class="compare" markdown>

| Product | Choose it when | Choose BI Components when |
|---|---|---|
| [Building it yourself](build-it-yourself.md#building-it-yourself) | One chart in one app, a very specific visual, no model | Several apps, or a model writes the dashboards: the validator and the sandbox are the long part |
| [A chart written by the model](build-it-yourself.md#a-chart-written-by-the-model) (Vega-Lite, Plotly) | One chart per question, for someone allowed to see the data | A dashboard with filters, live data, figures that never go through the model |
| [Claude and ChatGPT](assistants.md#claude-and-chatgpt) | People with accounts explore new questions | Readers without accounts, in your apps; the same tags in the assistant with MCP Apps |
| [nao](assistants.md#nao) | An analytics agent for your company, ready to use, tested on your questions | You build the agent into your product: BI Components is what it answers with |
| [A2UI, json-render, CopilotKit, the AI SDK](generative-ui.md) | Your agent shows forms, cards, confirmations | Your agent shows figures: use the BI Components catalog inside them |
| [Markdoc](generative-ui.md#markdoc) | Your site or your model writes Markdoc | Add `bi-components/markdoc`: the same tags, checked |
| [Lightdash](bi-tools.md#lightdash) | A BI tool for your company, on your dbt project | Dashboards inside your product, on the engine you have |
| [Rill](bi-tools.md#rill) | Fast dashboards on large event data, measures in one place | The same, and your users stay your users |
| [Evidence](reports-as-code.md#evidence) | A reporting site for your team, reports in Git | Dashboards in your product, or written by a model at run time |
| [dbt Charts](reports-as-code.md#dbt-charts) | Boards next to your dbt models, checked in CI, rendered as PDF or PNG | Each reader sees their own rows; a dashboard holds no SQL |
| [Mosaic](reports-as-code.md#mosaic) | Exploring millions of rows, fluid brushing, scientific charts | Business dashboards for readers who must not see the whole database |
| [Luzmo](embedded-analytics.md#luzmo) | Your customers build their own dashboards in an editor | Your metrics already have a home, and the price must not grow with usage |
| [Embeddable](embedded-analytics.md#embeddable) | Your own React components, assembled in a no-code builder | Your engine is not Cube, or a model writes the dashboard |
| [Metabase](embedded-analytics.md#metabase) | One BI tool for analysts, and a few charts in the product | The dashboard is part of your interface |
| [Cube Cloud](embedded-analytics.md#cube-cloud) | Dashboards and a chat built in Cube, embedded | Your measures are in Cube: BI Components [sits on it](../reference/semantic-layers.md#cube) |
| [Streamlit](../reference/python.md#streamlit-alone-or-with-bi-components) | A data app in Python that computes | Inside Streamlit, for the dashboards a model or a user writes |

</div>

The pages were written in December 2026, each from the version it names. These products change often: check their documentation for what changed since.

## When BI Components is the right choice

All of these together:

- The dashboards must appear **inside apps you already have**: Streamlit, an internal portal, a business app, your documentation.
- Their readers have **no account** on a BI tool, a warehouse or an assistant, and should not need one.
- The figures come from **your own engine**: your definitions, your comparable periods, your backends, your rights. Nothing to migrate, no metric to define twice.
- Some dashboards are **written by an LLM**, and must run without access to your app or the network.

If only one of them holds, one of the products above may serve you better.

## What BI Components does not have

The BI tools above have an editor, accounts, scheduled e-mails, alerts, drill-down, maps and many more chart types; most have an agent. BI Components has [ten chart types](../components.md#charts), key figures, a table with pivots and subtotals, filters, CSV and Excel downloads and print, and leaves the rest to your application or to a [custom chart](../guides/custom-charts.md). Each page says what the product has that BI Components does not.
