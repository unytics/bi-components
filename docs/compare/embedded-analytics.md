# Embedded analytics

[Luzmo](https://www.luzmo.com), [Embeddable](https://embeddable.com), [Metabase](https://www.metabase.com) and [Cube Cloud](https://cube.dev) sell what BI Components does in your product: charts for your customers, inside your pages. They differ from it in where the data, the dashboards and the viewers live:

- **An embedded analytics product hosts them.** Datasets or models, dashboards, and a list of viewers are in the product. Your backend asks it for a token or a session per viewer, and passes the attributes its rules need; its servers run the queries.
- **BI Components is a library.** The dashboard is HTML in your page. Each query goes to your endpoint with the session of your user, and your engine answers it with the rules it already has.

Written in December 2026, from the websites, pricing and developer documentation of the four products, linked below; prices checked again on 11 December 2026. Check them for what changed since.

## Luzmo { #luzmo }

A commercial embedded analytics platform. You connect your data, build dashboards in its editor (or let your customers build them), and show them with `<luzmo-embed-dashboard>`, a web component, and a token your backend asks for. Luzmo Flex composes charts in your own code on Luzmo's queries; Luzmo AI answers questions with charts.

<div class="compare" markdown>

| | Choose Luzmo | Choose BI Components |
|---|---|---|
| You want | Customer-facing analytics as a product, with an editor for your customers | Dashboards inside your product, on the engine you have |
| Where measures are defined | In Luzmo: datasets, formulas, its query layer | In your server: any semantic layer, SQL views, or code |
| The viewer | A user named in the [embed token](https://developer.luzmo.com/guide/dashboard-embedding--generating-an-authorization-token.md): suborganization, role, access, expiry | The user of your application |
| Who runs the queries | Luzmo, on your databases or on data it syncs | Your backend, or the browser (DuckDB-WASM) |
| Price | Proprietary. From €1,995 a month, billed yearly, plus usage (AI conversations, synced rows or active users). See [pricing](https://www.luzmo.com/pricing) | MIT. Free |

</div>

**Where Luzmo wins.** Your customers build their own dashboards: the editor is made for people who do not code, embedded with the `designer` role. You have no measures engine and no team to run one: datasets, formulas, caching and multi-tenant administration come with it. Support and an SLA.

**Where BI Components wins.** Your measures already have a home, and are not written again in Luzmo. No token to ask for, no second list of users. A dashboard written by a model runs in a sandbox. The price does not grow with usage.

## Embeddable { #embeddable }

The closest of these tools to BI Components: code first, a custom element in your page (`<em-beddable token="...">`), and data models in the language of Cube. Your developers write React components and models in their repository and push them to Embeddable; dashboards are assembled in a no-code builder, or [in code](https://docs.embeddable.com/dashboards/dashboards-as-code).

<div class="compare" markdown>

| | Choose Embeddable | Choose BI Components |
|---|---|---|
| You want | Your own chart components, with a builder for the people who make dashboards | Ready components, written by your developers or a model |
| Where measures are defined | `*.cube.yml` models in your repository, run by Embeddable | In your server: any semantic layer, SQL views, or code |
| The viewer | A token from the [Tokens API](https://docs.embeddable.com/deployment/tokens-api), with a security context read by the models' access policies | The user of your application |
| Who runs the queries | Embeddable, connected to your database | Your backend, or the browser (DuckDB-WASM) |
| Price | Proprietary. A flat monthly subscription, quoted per project; no price per viewer | MIT. Free |

</div>

**Where Embeddable wins.** People who do not code assemble the dashboards from pieces your developers made, with versions and environments chosen by the token. Each component can match your design system exactly, since you write it in React; BI Components has a fixed set, with [themes](../guides/customization.md) and [custom charts](../guides/custom-charts.md). Hosted execution and caching, AI chat.

**Where BI Components wins.** Your engine is not Cube, or must not be reached by a third party: queries go from your page to your server. A model writes the dashboard at run time and it shows at once; an Embeddable dashboard is built and published first. Both speak Cube: a self-hosted Cube with the same model can answer BI Components.

## Metabase { #metabase }

A BI tool, open source under the AGPL: a query builder, SQL, saved questions and dashboards. It embeds in three ways: **guest embeds** (every plan, anonymous viewers, a JWT your backend signs with locked parameters; a "Powered by Metabase" badge on Open Source and Starter), **modular embedding** (web components or a React SDK, Pro and Enterprise, viewers signed in as Metabase users and billed as such), and the **full app** in an iframe. See its [embedding documentation](https://www.metabase.com/docs/latest/embedding/introduction).

<div class="compare" markdown>

| | Choose Metabase | Choose BI Components |
|---|---|---|
| You want | A BI tool for your company, that also shows its dashboards in your product | Dashboards inside your own product or site |
| Where measures are defined | In Metabase: models, metrics, segments, SQL | In your server |
| The viewer | Anonymous with a signed token, or a Metabase account | The user of your application |
| Who runs the queries | Metabase, on your warehouse | Your backend, or the browser (DuckDB-WASM) |
| Price | AGPL, free. Starter from $100, Pro from $575 a month (10 users, then per user), Enterprise from $20,000 a year. See [pricing](https://www.metabase.com/pricing/) | MIT. Free |

</div>

**Where Metabase wins.** One tool for the analysts, and the same questions in the product with a free guest embed. People who do not write SQL explore with its query builder, which modular embedding puts in your product. Drill-through, alerts, subscriptions, pivots, maps, Metabot.

**Where BI Components wins.** The dashboard is part of your interface: tags in your DOM, styled by your CSS, and a click on a chart filters the page. An embed is a piece of Metabase, with its look and its menus. Nothing to model again in Metabase. A model writes the dashboard, checked by your server; Metabot answers in Metabase, on Metabase's questions.

## Cube Cloud { #cube-cloud }

[Cube](https://cube.dev) is two things for BI Components. **Cube Core**, the open-source semantic layer, is an engine to sit on: the Python package and `<source-cube>` answer the components from it ([Cube](../reference/semantic-layers.md#cube)). That is not a choice between the two. **Cube Cloud** adds workbooks, dashboards, an analytics chat and agents, and embeds its dashboards and chat in your product: that is the alternative.

<div class="compare" markdown>

| | Choose Cube Cloud's embedding | Choose BI Components (on Cube or not) |
|---|---|---|
| You want | Dashboards and a chat made in Cube, shown in your product | Dashboards inside your product, written by your code or a model |
| Who builds dashboards | People in Cube's workbooks, helped by its agents | Your developers, your users, or a model answering a user |
| In your page | An iframe with a [signed session](https://docs.cube.dev/embedding/iframe/auth/signed.md) (five minutes, single use); a React SDK in preview | Tags in your page, or a [sandboxed frame](../guides/model-in-your-app.md) |
| The viewer | An external user your backend names (`externalId`), with `userAttributes` for the access policies | The user of your application |
| Price | Core: Apache 2.0 and MIT. Cloud: free tier; Starter $40, Premium $80 per developer a month; viewers $20 and explorers $40 on Premium; embedding from Premium. See [pricing](https://cube.dev/pricing) | MIT. Free |

</div>

**Where Cube Cloud wins.** Your team builds and publishes dashboards without code, helped by agents. An analytics chat, embedded or not, and an MCP server. Roles, hosting, Cube Store caching, an SLA.

**Where BI Components wins.** Your measures stay in Cube and the dashboards are tags in your pages, with no iframe and no session to create. The viewer is your user, known by your endpoint, with no second account per viewer. Cube today, another engine tomorrow, without changing a dashboard.

## When to use which

- **Your customers must build their own dashboards.** Use Luzmo, or Embeddable for a builder on your own components. BI Components has no editor.
- **You have no measures engine and no team to run one.** An embedded product gives you one. With BI Components you need an engine behind your endpoint, even a small one: see [Your server](../guides/your-server.md).
- **Your company needs a BI tool, and the product needs a few charts too.** Use Metabase.
- **Your measures already have a home**: a semantic layer, Cube, SQL views, an API. Use BI Components; nothing is defined twice, and no viewer is copied anywhere.
- **The dashboard must look and behave like the rest of your product.** Use BI Components.
- **A model writes the dashboard, in your conversation.** Use BI Components if the model and the conversation are yours: the answer is HTML shown in a sandbox, and each query is checked by your server.
- **Your price must not grow with usage.** BI Components is free.
- **Both.** The self-service area where customers build in one of these products; the dashboards your code or your model writes with BI Components, on your engine.
