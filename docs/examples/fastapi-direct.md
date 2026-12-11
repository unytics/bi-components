---
hide:
  - navigation
  - toc
---

# A dashboard on a FastAPI backend

<span class="setup__tag">1 · B: you write, your server answers</span>

Source: [static](https://github.com/unytics/bi-components/blob/main/docs/examples/fastapi-direct.md) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/fastapi-sandbox) · [Guide](../guides/your-server.md)

No frame and no DuckDB-WASM: the components of this page send their queries to a FastAPI server, one `POST` per batch, and draw its answers. They name measures and dimensions (no `table` attribute): the server knows what they mean, checks each query and applies row-level security for the viewer. It is the server of the [playground](https://unytics.io/bi-components/examples/playground/), used as it is.

This server answers named measures only. An endpoint can also accept SQL expressions written in the page (`table="orders" measure="sum(revenue)"`), checked then turned into SQL by the server, and queries it holds by their names: see [SQL expressions and named queries](../reference/query-contract.md#one-endpoint-for-the-three-kinds).

The site runs this page. The sandbox source (`fastapi-sandbox`) shows a dashboard written by someone else, a model or another user, in a frame with no network: its page, the Host, sends each query of the frame to the same server, with who is looking. Compared with this page, it shows the reference dashboard of the examples (`data/dashboard.html`), with a `resolveQuery` that sends the queries to the server, and `embedDashboard`. The [React](code/react-sandbox.md), Vue and Svelte sandbox apps show the same.

<style>
.md-typeset .grid.cards.kpis { grid-template-columns: repeat(auto-fit, minmax(min(100%, 11rem), 1fr)); }
.md-typeset .grid.cards.charts { grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr)); }
.md-typeset .grid.cards > ul > li > p:first-child { margin-top: 0; }
.bic-toolbar { display: flex; flex-wrap: wrap; gap: .75rem 1.25rem; align-items: center; margin: 1rem 0; }
</style>

<!-- Where the queries go: the FastAPI server of the playground, which on unytics.io shares this page's address.
     `body` is added to every request: here, who is looking. A real application identifies the viewer from its
     session instead (the cookies of the site go with each request), and the server applies their rights. -->
<!-- --8<-- [start:source] (parts shown by docs/examples/assemble.md and docs/reference/query-contract.md) -->
<source-api url="../playground/api/queries" body='{"profile": "global_hq"}'></source-api>
<!-- --8<-- [end:source] -->
<script>
  // Locally, the page and the API run on two ports: ?api=http://127.0.0.1:8001/api/queries
  // (and CORS_ORIGINS=http://127.0.0.1:8000 for the server). Only on this machine.
  if (['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).get('api')) {
    document.querySelector('source-api').setAttribute('url', new URLSearchParams(location.search).get('api'));
  }
</script>

<div class="bic-toolbar">
  <label>Viewing as
    <select id="profile">
      <option value="global_hq">Global HQ: every country</option>
      <option value="western_europe">Western Europe: France, Germany, Spain</option>
      <option value="unprovisioned">Unprovisioned: no country, refused</option>
    </select>
  </label>
  <period-filter max="2026-11-29" presets="30d,90d,365d,ytd" default="2026-06-01, 2026-11-29"></period-filter>
  <value-filter dimension="channel" type="segmented" label="Channel"></value-filter>
  <value-filter dimension="country" type="select" label="Country"></value-filter>
  <option-filter option="period_comparison_method" type="segmented" label="Compare" default="yoy" choices="prev_period:vs previous period, yoy:vs last year"></option-filter>
</div>

<div class="grid cards kpis" markdown>

-   <score-card title="Revenue" measure="revenue" compare></score-card>

-   <score-card title="Orders" measure="orders" compare></score-card>

-   <score-card title="Average order value" measure="avg_order_value" compare></score-card>

-   <score-card title="Discount rate" measure="discount_rate" compare></score-card>

</div>

<div class="grid cards charts" markdown>

-   **Revenue by country**

    <bar-chart measure="revenue" by="country" sort-by="revenue desc" height="280px"></bar-chart>

-   **Revenue by week**

    <line-chart measure="revenue" time="week" compare height="280px"></line-chart>

-   **Discount rate by month and channel**

    <line-chart measure="discount_rate" time="month" breakdown-by="channel" height="280px"></line-chart>

-   **Orders by category**

    <pie-chart measure="orders" by="category" height="280px"></pie-chart>

-   **Revenue by channel**

    <bar-chart measure="revenue" by="channel" sort-by="revenue desc" height="280px"></bar-chart>

-   **Average order value by category**

    <bar-chart measure="avg_order_value" by="category" horizontal sort-by="avg_order_value desc" height="280px"></bar-chart>

</div>

<data-table by="category" measure="revenue, net_revenue, orders, units, avg_order_value, discount_rate" sort-by="revenue desc"></data-table>

<script type="module" src="../../src/bi-components.js"></script>

<script>
  // Who is looking: every component asks again
  document.getElementById('profile').addEventListener('change', (event) => {
    document.querySelector('source-api').body = { profile: event.target.value };
  });
</script>
