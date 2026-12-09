# BI Components vs Embeddable

[Embeddable](https://embeddable.com) is a commercial toolkit for embedded analytics. Your developers write React components and data models in their own repository and push them to Embeddable. Dashboards are then built from those components in a no-code builder, or in code. Your product shows them with one tag, `<em-beddable token="...">`, and a token your backend asks for.

Embeddable is the closest of the embedded analytics tools to BI Components: code first, a custom element in your page, and a data model on [Cube](cube.md). The difference is where it runs:

- **Embeddable is a hosted runtime.** Your components and models are pushed to Embeddable, which runs the queries on your database and serves the dashboards.
- **BI Components is a library.** The components are in one JavaScript file; the queries go to your endpoint, and your engine answers them.

<div class="compare" markdown>

| | Choose Embeddable | Choose BI Components |
|---|---|---|
| You want | Your own chart components, with a builder for the people who make dashboards | Ready components, written by your developers or a model |
| Where metrics are defined | Data models in `*.cube.yml` files, in your repository, run by Embeddable | In your server: any semantic layer, SQL views, or code |
| Who builds dashboards | People in the no-code builder, or developers in code | Your developers, your users, or a model answering a user |
| Who runs the queries | Embeddable, directly on your database | Your backend, or the browser (DuckDB-WASM) |
| You get | A subscription | A library to build with |

</div>

This page was written in December 2026, from Embeddable's website and [documentation](https://docs.embeddable.com). Check them for what changed since.

## What each one does

<div class="compare" markdown>

| | Embeddable | BI Components |
|---|---|---|
| A dashboard is | A layout of your components, made in the builder or [in code](https://docs.embeddable.com/dashboards/dashboards-as-code), published as a version | HTML, with [custom elements](../components.md) |
| Components | React components you write, or a ready suite, pushed with `npm run embeddable:push` | Bar, line, area, pie, tables, score cards, filters. Others with [your own ECharts code](../guides/custom-charts.md) |
| In your page | `<em-beddable token="...">`, a custom element loaded by a script, used as is in React, Vue or Angular ([embedding](https://docs.embeddable.com/deployment/embedding)) | Tags in your page, or a [sandboxed frame](../guides/sandbox.md) your page creates |
| Measures | Data models in the language of Cube: "Under the hood, Embeddable uses a popular data modeling language called Cube" ([data modeling](https://docs.embeddable.com/data-modeling/introduction)) | Any [semantic layer](../guides/sandbox.md#4-named-measures-sql-expressions-named-queries) your server has: the page only sends names |
| Who the viewer is | A token from the [Tokens API](https://docs.embeddable.com/deployment/tokens-api): dashboard, version, user, environment, filters, roles | The user of your application |
| Row-level security | A security context in the token (`{"user_id": 1534}`), read by [access policies](https://docs.embeddable.com/data-modeling/row-level-security/introduction) of the models | Your endpoint: [`restrict_filters`](../guides/security.md) or the rules of your engine |
| AI | AI chat, in every plan | No model. A format a model writes, and a sandbox to show it: [Generative AI](../guides/generative-ai.md) |
| To run it | Embeddable's cloud, in the EU or the US | A `<script>` tag. No server of its own |
| License and price | Proprietary. A flat monthly subscription, quoted by project scope; no price per viewer ([pricing](https://embeddable.com/pricing)) | MIT. Free |

</div>

## When to use which

**People who do not code must assemble the dashboards.** Use Embeddable. Developers make the pieces, the builder lets a product or customer-success team arrange them, and versions are published. BI Components has no builder.

**You want charts that look exactly like your design system.** Embeddable lets you write each component in React. BI Components has a fixed set of components, with [themes and CSS variables](../guides/customization.md) and [your own ECharts code](../guides/custom-charts.md) for the rest.

**Your metrics engine already exists, and it is not Cube.** Use BI Components. Embeddable's models are Cube models run by Embeddable; BI Components sends names to your endpoint, whatever answers there.

**A model writes the dashboard at run time.** Use BI Components. Its dashboard is a few lines of HTML a model writes in one answer, shown at once in a sandbox. An Embeddable dashboard is built and published before it is shown.

**You cannot send queries through a third party.** Use BI Components: queries go from your page to your server. With Embeddable, its runtime connects to your database.

## Working together

Both speak Cube. Measures modelled for Embeddable are Cube measures: a self-hosted Cube with the same model can answer BI Components through [the Cube engine](../guides/semantic-layers.md#cube). Embeddable for the dashboards a builder makes, BI Components for those your code or your model writes.

## What Embeddable has that BI Components does not

- A no-code builder, on components your developers write.
- Versions and environments of dashboards (production, staging, a database per tenant), chosen by the token.
- Hosted query execution and caching.
- AI chat.
- Support.

## What BI Components has that Embeddable does not

- **No runtime of its own.** One JavaScript file; the queries go to your server.
- **The viewer is your user.** No token to ask for: each query arrives at your API with your session.
- **Any engine.** Cube, MetricFlow, SQL views, your own API.
- **The whole dashboard can be untrusted.** A dashboard written by a model runs in a sandbox, and every query is checked before it reaches your engine.
- **Free and open source**, MIT.
