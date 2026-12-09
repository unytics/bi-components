# BI Components and Cube

[Cube](https://cube.dev) is a semantic layer. You define measures, dimensions, joins and access rules in code; Cube Core, open source, answers them through REST, GraphQL and SQL APIs, with a cache. Cube Cloud, the commercial product, adds workbooks, dashboards, an analytics chat and agents, and can embed its dashboards and chat in your product.

So Cube is two things for BI Components:

- **An engine to sit on.** Cube Core answers the queries of the components: the Python package has [an engine for it](../guides/semantic-layers.md#cube), and [an example](../examples/cube.md#through-your-backend) runs a dashboard on a self-hosted Cube. This is not a choice between the two.
- **An alternative for embedded analytics.** Cube Cloud's dashboards and chat, embedded with a signed session, do what BI Components does in your product, in another way.

This page was written in December 2026, from Cube's [README](https://github.com/cube-js/cube), [pricing](https://cube.dev/pricing) and [embedding documentation](https://docs.cube.dev/embedding/iframe/auth/signed.md). Check them for what changed since.

## Cube as the engine

<div class="compare" markdown>

| Cube does | BI Components does |
|---|---|
| Defines `revenue`, `avg_order_value`, `country` in its data model | Asks for them by name: `<score-card measure="revenue">` |
| Writes the SQL, runs it, caches it, pre-aggregates | Draws the answer, and keeps the filters of the page |
| Applies its access policies to a security context | Lets your endpoint pass the viewer in that context, or filter the rows itself |
| Has no interface (Cube Core) | Is only an interface |

</div>

The engine of the package reads Cube's `/meta` for the names, labels and descriptions, and turns each query of the components into a query of `/cubejs-api/v1/load`. It passes the [conformance suite](../guides/query-engine.md#test-your-engine) against Cube 1.8, and its rows are those of the other engines of the package on the same data. Comparisons with the period before are a second query to Cube, joined by the engine: see [the guide](../guides/semantic-layers.md#comparisons-and-histograms).

## Cube's own embedded analytics

<div class="compare" markdown>

| | Choose Cube Cloud's embedding | Choose BI Components (on Cube or not) |
|---|---|---|
| You want | Dashboards and a chat made in Cube, shown in your product | Dashboards inside your product, written by your code or a model |
| Who builds dashboards | People in Cube's workbooks, helped by its agents | Your developers, your users, or a model answering a user |
| In your page | An iframe, with a signed session; a React SDK in public preview | Tags in your page, or a [sandboxed frame](../guides/sandbox.md) your page creates |
| Who the viewer is | An external user named by your backend (`externalId`), with `userAttributes` for the access policies | The user of your application |
| You get | A hosted product, Premium plan or above | A library to build with |

</div>

### What each one does

<div class="compare" markdown>

| | Cube Cloud | BI Components |
|---|---|---|
| A dashboard is | A workbook published as a dashboard, in Cube Cloud | HTML, with [custom elements](../components.md) |
| Embedding | Signed embedding: your backend calls `POST /api/v1/embed/generate-session` with an API key, and the iframe exchanges the session (five minutes, single use) for a token. Premium and Enterprise | Tags in your page; each query goes to your endpoint with your session |
| Rights | Access policies of the data model, with the `userAttributes` of the session | Your endpoint: [`restrict_filters`](../guides/security.md), or Cube's policies through the engine's `security_context` |
| AI | Analytics chat, agents for the data model and for workbooks and dashboards, an MCP server, in every plan | No model. A format a model writes, and a sandbox to show it: [Generative AI](../guides/generative-ai.md) |
| To run it | Cube Cloud | A `<script>` tag. No server of its own |
| License and price | Cube Core: Apache 2.0 (backend), MIT (client). Cube Cloud: free tier; Starter $40 and Premium $80 per developer a month; viewers $20 and explorers $40 a month on Premium; Enterprise on quote | MIT. Free |

</div>

## When to use which

**Your measures are in Cube, and you want dashboards in your product.** Use both: BI Components on top of Cube, through the [engine of the package](../guides/semantic-layers.md#cube) or your own endpoint. The measures stay in Cube; the dashboards are tags in your pages.

**Your team wants to build and publish dashboards without code.** Use Cube Cloud's workbooks and its signed embedding. BI Components has no builder.

**The dashboard must look and behave like the rest of your product.** Use BI Components. Its tags are in your DOM, styled by your CSS, and a click on a chart filters the page. Cube's embedded dashboards are an iframe.

**A model writes the dashboard, in your conversation.** Use BI Components if the model and the conversation are yours: the answer is HTML your application shows in a sandbox, and each query reaches Cube through your server. Use Cube's analytics chat if a chat run by Cube fits your product.

**You do not want a second account per viewer.** With BI Components, the viewer is the user of your application. With Cube's signed embedding, your backend names each viewer, and Cube keeps them as external users.

## What Cube Cloud has that BI Components does not

- Workbooks and a dashboard builder, with agents that help write them.
- An analytics chat, embedded or not, and an MCP server.
- Roles for developers, explorers and viewers.
- Hosting, caching with Cube Store, an SLA.

## What BI Components has that Cube Cloud's embedding does not

- **It lives in your page.** No iframe, no session to create: tags in your DOM, in any framework.
- **The viewer is your user**, known by your endpoint.
- **Any engine.** Cube today, another one tomorrow, without changing a dashboard.
- **The whole dashboard can be untrusted.** A dashboard written by a model runs in a sandbox, and every query is checked before it reaches Cube.
- **Free**, with no plan per viewer.
