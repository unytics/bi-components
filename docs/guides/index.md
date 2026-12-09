# Get started

A dashboard is a few HTML tags: `<score-card>`, `<bar-chart>`, `<data-table>`, `<value-filter>`. A tag says **what to show** and asks for it; **your engine answers** ([the contract](query-engine.md)). Where the tags run and who writes them gives three setups, with the same tags in each.

## Choose your setup

Two questions decide:

1. **Who writes the dashboard?** You, or someone you cannot trust with your page: a language model, another user.
2. **Who answers the queries?** The browser, on a file it downloads, or your server, query by query.

| | Who writes the dashboard | Who answers the queries | Setup |
|---|---|---|---|
| A report, a page of your site, a dashboard per customer | You | The browser, on a file: public, or served to each viewer with their own rows | [**1 · Static page**](static-page.md) |
| The dashboards of your product | You | Your server, with access rules | [**2 · Your backend**](backend.md) |
| Generative BI, dashboards built by your users | A model, or your users | Your server, with access rules | [**3 · Sandbox**](sandbox.md) |

You have a metrics engine, or an API that computes your figures: start with [your backend](backend.md), then the [sandbox](sandbox.md) when a model writes the dashboards. No engine yet, or just trying: the [static page](static-page.md) takes five minutes, with a [file of measures](measures-and-sql.md) next to your data, and the same tags move to your engine later.

## 1 · Static page

<div class="flow">
  <div class="flow__box flow__box--yours"><strong>Your page</strong>The tags, written by you</div>
  <div class="flow__arrow">SQL, built by the components</div>
  <div class="flow__box"><strong>DuckDB-WASM</strong>A database inside the browser</div>
  <div class="flow__arrow">downloads once</div>
  <div class="flow__box"><strong>Data files</strong>CSV, Parquet, JSON, or records pushed by a script</div>
</div>

``` html
<source-table name="orders" url="orders.csv" date-column="date"></source-table>

<score-card title="Revenue" table="orders" measure="sum(revenue)" format="eur"></score-card>
<bar-chart table="orders" measure="sum(revenue)" by="country"></bar-chart>

<script src="https://unytics.io/bi-components/dist/bi-components.js" defer></script>
```

- **You add** `<source-table>`, with a [file of measures](measures-and-sql.md) (`measures-file="measures.json"`) to ask by name.
- **Choose it when** what a viewer may see fits in a file, served as your page is: to anyone, to signed-in users, or written for each viewer with their rows. No query server: any host works.

[Static page guide](static-page.md){ .md-button } [Live example](https://unytics.io/bi-components/examples/sales-dashboard/){ .md-button }

## 2 · Your backend

<div class="flow">
  <div class="flow__box flow__box--yours"><strong>Your page</strong>The tags, written by you</div>
  <div class="flow__arrow">one <code>POST</code> per render: "revenue by country"</div>
  <div class="flow__box flow__box--yours"><strong>Your API</strong>Checks each query, applies the rights of the signed-in user</div>
  <div class="flow__arrow">your SQL</div>
  <div class="flow__box"><strong>Your data</strong>Warehouse, database, semantic layer</div>
</div>

``` html
<source-api url="/api/queries"></source-api>

<score-card measure="revenue" compare="year"></score-card>
<bar-chart measure="revenue" by="country"></bar-chart>

<script src="https://unytics.io/bi-components/dist/bi-components.js" defer></script>
```

- **You add** `<source-api>`, and one endpoint on your server.
- **Choose it when** you write the dashboards yourself and the data must stay on your server: too large to download, or computed by your own engine.
- **Not for** a dashboard written by someone else: its scripts would run in your page. That is setup 3.

[Backend guide](backend.md){ .md-button } [Live example](../examples/fastapi-direct.md){ .md-button }

## 3 · Sandbox

<div class="flow">
  <div class="flow__box flow__box--untrusted"><strong>Sandboxed frame</strong>The dashboard, written by a model or a user. No network, no access to your page</div>
  <div class="flow__arrow">asks: "revenue by country"</div>
  <div class="flow__box flow__box--yours"><strong>Your page</strong><code>embedDashboard</code> checks each query first, then calls your <code>resolveQuery</code></div>
  <div class="flow__arrow">your call</div>
  <div class="flow__box flow__box--yours"><strong>Your API</strong>Decides: checks the query, applies the viewer's rights, answers</div>
</div>

``` js
import { embedDashboard } from 'https://unytics.io/bi-components/dist/bi-components-host.js';

embedDashboard(document.getElementById('dashboard'), {
  html: dashboardHtml,                       // written by a model or a user: untrusted
  resolveQuery: (query) => fetch('/api/query', { method: 'POST', body: JSON.stringify(query) }).then((r) => r.json()),
});
```

- **You add** one call to `embedDashboard` in your page, and a function that answers a query.
- **Choose it when** a model generates the dashboard, or your users build and share their own. It can only *ask* your page for data, and sees what its viewer may see, whoever wrote it.

[Sandbox guide](sandbox.md){ .md-button } [Generative AI guide](generative-ai.md){ .md-button } [Playground](https://unytics.io/bi-components/examples/playground/){ .md-button }

## Side by side

<div class="compare" markdown>

| | 1 · Static page | 2 · Your backend | 3 · Sandbox |
|---|---|---|---|
| File to load | `bi-components.js` | `bi-components.js` | `bi-components-host.js` |
| Access rules | Whoever may download the file: serve it to whom you choose, with the rows you choose | Your server, on every query | Your server, on every query |
| Server code | None | One endpoint | Usually one endpoint |

</div>

An application often uses two of them: setup 2 for the dashboards its team writes, setup 3 for those its users generate. Both can call the same endpoint.

A query names what it wants in one of three ways, in every setup: a named measure (`measure="revenue"`), a SQL expression on a table (`table="orders" measure="sum(revenue)"`), or a named query, from a script. Your endpoint accepts those you choose. Direct SQL needs no definition at all; named measures give one definition of each figure. See [Measures and SQL](measures-and-sql.md).

## Next

- [Components](../components.md): every tag and its attributes, with live examples.
- [Your metrics engine](query-engine.md): what your server receives and returns, for setups 2 and 3.
- [Generative AI](generative-ai.md): the system prompt and the loop.
- [React, Vue, Svelte](frameworks.md), [Python](python.md), [Many apps, one engine](platform.md), [Install and versions](install.md).
- [Examples](../examples/README.md): working pages for each setup, with their source.
