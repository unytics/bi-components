# When to use something else

**Dashboards as code, one backend for every client.** A dashboard is a few HTML tags. Claude or ChatGPT write them in a conversation, your developers write them in your app, your app can generate them. One backend answers all of them: an MCP server for the assistants, an HTTP API for your app, in the same process, with your definitions and the rights of the person looking.

<div class="flow">
  <div class="flow__box"><strong>Who writes</strong>Claude, ChatGPT, your app, a developer</div>
  <div class="flow__arrow">HTML tags</div>
  <div class="flow__box flow__box--yours"><strong>Your backend</strong>An MCP server for the assistants, an HTTP API for your app: one process</div>
  <div class="flow__arrow">checked queries, the viewer's rights</div>
  <div class="flow__box flow__box--yours"><strong>Your engine</strong>Your definitions, your data</div>
</div>

A dashboard built in a conversation does not stay there: it is saved in your platform, the same HTML, and opens in your app or in Claude. [Open Data Analytics](https://opendata.unytics.io) runs this in public on open data. How the backend is built: [One backend, every client](assistants.md#one-backend-every-client).

BI Components is not a BI tool, a data agent or an assistant. It is the layer between them and your engine.

*Tested in Claude; ChatGPT not yet tested.*

Many products below are better choices when what you need is a whole product. Some work with BI Components rather than against it.

## Every product, in one line

<div class="compare" markdown>

| Product | Choose it when | Choose BI Components when |
|---|---|---|
| [Building it yourself](build-it-yourself.md#building-it-yourself) | One chart in one app, a very specific visual, no model | Several apps, or a model writes the dashboards: the validator and the sandbox are the long part |
| [A chart written by the model](build-it-yourself.md#a-chart-written-by-the-model) (Vega-Lite, Plotly) | One chart per question, for someone allowed to see the data | A dashboard with filters, live data, figures that never go through the model |
| [An artifact on a connector](build-it-yourself.md#an-artifact-on-a-connector) (free chart code) | One person explores their own data in Claude | The definitions come from your engine, and the dashboard must leave Claude |
| [Claude and ChatGPT](assistants.md#claude-and-chatgpt), Claude Data | Everyone has an account, and the dashboards stay in the assistant | One backend for Claude, ChatGPT and your app; dashboards kept in your platform |
| [MotherDuck Dives](assistants.md#motherduck-dives) | Your data is in MotherDuck | Your engine is yours, and the dashboard lives in your app |
| [Hex, Evidence, Lightdash, Rill in Claude](assistants.md#bi-tools-in-the-conversation) | Your company works in that platform | The dashboard belongs to your own app |
| [nao](assistants.md#nao) | An analytics agent for your company, ready to use, tested on your questions | The same dashboards in your assistants and in your product |
| [Open Data Analytics](https://opendata.unytics.io) | Public data: a connector for Claude and a gallery of reviewed dashboards | It is BI Components: the same path, on your data |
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

The pages were written in December 2026, each from the version it names; AI in the conversation and the artifact on a connector on 11 December 2026. These products change often: check their documentation for what changed since.

## When BI Components is the right choice

Take the two questions of [Get started](../guides/index.md), and add a third.

**Who writes the dashboards?**

- **You or your developers**, in pages and apps you already have: Streamlit, a portal, a business app, your documentation.
- **A model in your app**, for readers with no account on a BI tool, a warehouse or an assistant. What it writes runs in a sealed frame, with no network.
- **Claude or ChatGPT**, through one connector: your MCP server.

**Who answers the queries?**

- **Your own engine**: your definitions, your comparable periods, your backends, the rights of the person looking. Nothing to migrate, no metric defined twice.
- Or, with no server, **a file**, read in the browser by DuckDB-WASM.

**Where does the dashboard live?**

- **In your platform, open in every client.** A dashboard made in a conversation is saved on your server, and opens again in Claude and in your app.

If you need only one client, or no dashboard of yours outlives the conversation, one of the products above may serve you better.

## What BI Components does not have

The BI tools above have an editor, accounts, scheduled e-mails, alerts, drill-down, maps and many more chart types; most have an agent. BI Components has [ten chart types](../components.md#charts), key figures, a table with pivots and subtotals, filters, CSV and Excel downloads and print, and leaves the rest to your application or to a [custom chart](../guides/custom-charts.md). Each page says what the product has that BI Components does not.
