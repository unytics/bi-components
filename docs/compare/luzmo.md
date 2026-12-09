# BI Components vs Luzmo

[Luzmo](https://www.luzmo.com) is a commercial embedded analytics platform. You connect your data to Luzmo, build dashboards in its editor (or let your customers build them), and show them in your product with a token your backend asks for. Luzmo runs the queries. It also sells Luzmo Flex, a toolkit of web components to compose charts in your own code, and Luzmo AI, which answers questions about the data.

Luzmo and BI Components both put charts inside your product, as components in your page rather than a second application. They differ in where the data and the dashboards live:

- **Luzmo is a hosted platform.** Datasets, dashboards, users and their rights are in Luzmo. Your backend creates an embed token for each viewer; the component shows what that token allows.
- **BI Components is a library.** The dashboard is HTML in your page or in your database. Each query goes to your endpoint, with the session of your user, and your engine answers it.

<div class="compare" markdown>

| | Choose Luzmo | Choose BI Components |
|---|---|---|
| You want | Customer-facing analytics as a product, with an editor for your customers | Dashboards inside your product, on the engine you have |
| Where metrics are defined | In Luzmo: datasets, formulas, its query layer | In your server: any semantic layer, SQL views, or code |
| Who builds dashboards | Your team or your customers in Luzmo's editor; a model, with Luzmo AI | Your developers, your users, or a model answering a user |
| Who runs the queries | Luzmo, on your databases or on data it syncs | Your backend, or the browser (DuckDB-WASM) |
| You get | A subscription | A library to build with |

</div>

This page was written in December 2026, from Luzmo's website and developer documentation. Check [its pricing](https://www.luzmo.com/pricing) and [its documentation](https://developer.luzmo.com) for what changed since.

## What each one does

<div class="compare" markdown>

| | Luzmo | BI Components |
|---|---|---|
| A dashboard is | An object in Luzmo, made in its editor | HTML, with [custom elements](../components.md) |
| Built with | The dashboard editor, also embedded in your product for your customers; Luzmo AI; Flex in code | A text editor, your code, or a model |
| In your page | `<luzmo-embed-dashboard>`, a web component, with Angular, React, React Native and Vue versions. It renders in the page; the editor renders in an iframe ([reference](https://developer.luzmo.com/guide/embedding--component-api-reference)) | Tags in your page, or a [sandboxed frame](../guides/sandbox.md) your page creates |
| Charts in your own code | Luzmo Flex: `<luzmo-viz-item>`, `<luzmo-item-grid>`, filters and field pickers, on Luzmo's queries ([Flex](https://www.luzmo.com/flex)) | Every component, on your queries |
| Who the viewer is | A user named in the embed token: `username`, `suborganization`, a role (`viewer`, `designer`, `owner`), access to dashboards and datasets, an expiry ([token](https://developer.luzmo.com/guide/dashboard-embedding--generating-an-authorization-token.md)) | The user of your application |
| Row-level security | Parameter filters on the datasets, set by the token your backend asks for | Your endpoint: [`restrict_filters`](../guides/security.md) or the rules of your engine |
| AI | Luzmo AI: questions answered with charts, in your app, in a chat, through MCP. 500 conversations a month included | No model. A format a model writes, and a sandbox to show it: [Generative AI](../guides/generative-ai.md) |
| To run it | Luzmo's cloud. Private infrastructure on an Enterprise contract | A `<script>` tag. No server of its own |
| License and price | Proprietary. From €1,995 a month, billed yearly, one plan; usage on top (AI conversations, synced rows, or active users) | MIT. Free |

</div>

## When to use which

**Your customers must build their own dashboards.** Use Luzmo. Its editor is made for people who do not write code, and it can be embedded with the `designer` role. BI Components has no editor: a dashboard is written by a developer or by a model.

**You have no metrics engine, and no team to run one.** Luzmo gives you one: datasets, formulas, caching, multi-tenant access. With BI Components you need an engine behind your endpoint, even a small one: a [file of measures](../guides/measures-and-sql.md#a-file-of-measures), [MetricFlow](../guides/semantic-layers.md#metricflow), [Cube](../guides/semantic-layers.md#cube).

**Your metrics already have a home.** Use BI Components. A semantic layer, SQL views or an API already know what `revenue` is and who may see which rows. With Luzmo the datasets, formulas and rights are written again in Luzmo, and the queries run there.

**A model writes the dashboard, in your conversation.** Use BI Components if the model and the conversation are yours: the answer is a few lines of HTML your application shows in a sandbox, and each query is checked by your server. Use Luzmo AI if a chat that Luzmo runs, on Luzmo's datasets, fits your product.

**Your price must not grow with usage.** BI Components is free. Luzmo has a base price and usage on top.

The two can work together in one product: Luzmo for the self-service area where customers build, BI Components for the dashboards your own code or your model writes, on your engine.

## What Luzmo has that BI Components does not

- A dashboard editor, for your team and for your customers, embedded with a role.
- Datasets, connections and formulas: a query layer you do not have to build.
- Multi-tenant administration: suborganizations, roles, collections, token expiry and inactivity.
- A chat that answers questions with charts, also through MCP.
- Support and an SLA.

## What BI Components has that Luzmo does not

- **The viewer is your user.** No token to ask for, no second list of users: each query arrives at your API with your session.
- **Your engine answers.** No dataset to copy or connect, no formula to write twice.
- **The whole dashboard can be untrusted.** A dashboard written by a model runs in a sandbox, and every query is checked before it reaches your engine.
- **No server of its own.** A static page can query a file in the browser.
- **Free and open source**, MIT.
