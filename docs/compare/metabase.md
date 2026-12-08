# BI Components vs Metabase (embedded)

[Metabase](https://www.metabase.com) is a BI tool, open source under the AGPL. People ask questions with its query builder or in SQL, save them, and put them on dashboards. Metabase can also be embedded in your product, in several ways: guest embeds signed by your backend, modular embedding with web components or a React SDK, and the whole application in an iframe.

Metabase and BI Components both show charts in your product. They are not the same kind of thing:

- **Metabase is a BI application.** A server, its own database, users, groups and permissions, connected to your warehouse. Questions and dashboards live in Metabase; an embed shows them in your product.
- **BI Components is a library.** HTML tags you put in your own pages. Your application keeps its sign-in, its API and its rules.

<div class="compare" markdown>

| | Choose Metabase | Choose BI Components |
|---|---|---|
| You want | A BI tool for your company, that can also show its dashboards in your product | Dashboards inside your own product or site |
| Where metrics are defined | In Metabase: models, metrics, segments, SQL | In your server: any semantic layer, SQL views, or code |
| Who builds dashboards | People in Metabase, with the query builder, SQL, or Metabot | Your developers, your users, or a model answering a user |
| Who runs the queries | Metabase, on your warehouse | Your backend, or the browser (DuckDB-WASM) |
| You get | An application to host or to buy | A library to build with |

</div>

This page was written in December 2026, from Metabase's [embedding documentation](https://www.metabase.com/docs/latest/embedding/introduction) and [pricing](https://www.metabase.com/pricing/). Check them for what changed since.

## The ways to embed Metabase

<div class="compare" markdown>

| | Plans | The viewer | Rights |
|---|---|---|---|
| Guest embeds (static embedding before, now deprecated) | Every plan, open source included, with a "Powered by Metabase" badge on Open Source and Starter | Anonymous: your backend signs a JWT with `resource`, `params` and `exp`, with a secret shared with Metabase. View only | Locked parameters, set in the signed token |
| Modular embedding: web components, or the React SDK | Pro and Enterprise | A Metabase account, signed in with JWT or SAML SSO | Metabase's data permissions, per user |
| Full app embedding | Pro and Enterprise | A Metabase account, with SSO | Metabase's data permissions |
| Public links | | Anyone with the link | None |

</div>

Modular embedding offers questions, dashboards, the query builder and the AI chat as components. Its viewers sign in, so they are billed as users. Guest embed viewers are not.

## What each one does

<div class="compare" markdown>

| | Metabase | BI Components |
|---|---|---|
| A dashboard is | Saved questions on a grid, in Metabase's database | HTML, with [custom elements](../components.md) |
| Built with | The query builder, the SQL editor, the dashboard editor, Metabot | A text editor, your code, or a model |
| In your page | Web components (guest and modular), the React SDK (modular), or an iframe (full app) | Tags in your page, or a [sandboxed frame](../guides/sandbox.md) your page creates |
| Who the viewer is | Anonymous with a signed token, or a Metabase account | The user of your application |
| Row-level security | Locked parameters (guest), or Metabase's permissions per user (SSO) | Your endpoint: [`restrict_filters`](../guides/security.md) or the rules of your engine |
| AI | Metabot: questions in plain language. Bring your own key on every plan; Metabase's own service on its cloud, by tokens. In embeds: Pro and Enterprise | No model. A format a model writes, and a sandbox to show it: [Generative AI](../guides/generative-ai.md) |
| To run it | A Java server and a database, or Metabase Cloud | A `<script>` tag. No server of its own |
| License and price | AGPL, free. Starter from $100 a month, Pro from $575 a month (10 users, then per user), Enterprise from $20,000 a year | MIT. Free |

</div>

## When to use which

**Your company needs a BI tool, and the product needs a few charts too.** Use Metabase. One tool for the analysts, and the same questions in the product with a guest embed, free.

**People who do not write SQL want to explore.** Use Metabase. Its query builder is made for them, and modular embedding puts it in your product. BI Components has no query builder.

**Your customers must not get an account anywhere.** Both work. A Metabase guest embed is anonymous and view only; filters on the viewer go in the locked parameters of each token. With BI Components each query reaches your API with your session, and your server applies the rules it already has.

**The dashboard is part of your interface.** Use BI Components. The tags are in your DOM, styled by your CSS, next to your own components; a click on a chart filters the page. An embed is a piece of Metabase, with its look and its menus.

**A model writes the dashboard at run time.** Use BI Components: the answer is HTML your application shows in a sandbox, checked by your server. Metabot answers in Metabase, on Metabase's questions.

## Working together

A BI Components endpoint can answer from anything your server reaches, including the SQL Metabase models are built on. Metabase for the analysts, BI Components for the dashboards your product writes.

## What Metabase has that BI Components does not

- A query builder, a SQL editor, saved questions and collections.
- Drill-through, alerts, subscriptions by e-mail and Slack.
- Users, groups, permissions, SSO.
- Many chart types, maps and pivot tables.
- Metabot.

## What BI Components has that Metabase does not

- **It lives in your page.** No frame and no second application: tags in your DOM, in any framework.
- **The viewer is your user**, with no token per dashboard and no account.
- **Your engine answers.** Nothing to model again in Metabase.
- **The whole dashboard can be untrusted.** A dashboard written by a model runs in a sandbox, and every query is checked before it reaches your engine.
- **No server of its own**, and the MIT license.
