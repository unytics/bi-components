---
hide:
  - navigation
  - toc
---

# Cube: from the browser, or through your backend

Source: [static](https://github.com/unytics/bi-components/blob/main/docs/examples/cube.md) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/cube-sandbox) · [Guide](../reference/semantic-layers.md#cube)

One dashboard on [Cube](https://cube.dev), asked in two ways: from the browser, as on this page, or [through your backend](#through-your-backend), whose server turns each query into a query of Cube and applies the rights of the viewer. Cube runs on Cloud Run, on the public sample orders of the examples ([its folder](https://github.com/unytics/bi-components/tree/main/docs/examples/cube)).

## From the browser

<span class="setup__tag">1 · C: you write, Cube answers</span>

The components of this page send their queries straight to Cube, with no server of ours between them: `<source-cube>` turns each query into a query of Cube's REST API ([guide](../reference/semantic-layers.md#from-the-browser)).

The site runs this page. The sandbox source (`cube-sandbox`) shows the dashboard of the [version through your backend](code/cube.md), as if written by someone else (a model, another user), in a frame with no network and no token: its page, the Host, asks Cube for each query of the frame, with the token of the viewer. Compared with this page, it has a `dashboard.html`, a `resolveQuery` that asks Cube (`createCubeEngine`), and `embedDashboard` ([how](../reference/semantic-layers.md#in-a-sandboxed-frame)). It runs on your machine, against this Cube.

**A public token, for public data only.** This page writes its tokens in the HTML, signed with the public secret of the example: anyone can read them and use them. That is fine for sample orders, never for your data. With your data, the page asks your backend for a short token signed for the viewer (`token-url`), and Cube applies its rules: see [Who sees what](../reference/semantic-layers.md#who-sees-what).

<style>
.md-typeset .grid.cards.kpis { grid-template-columns: repeat(auto-fit, minmax(min(100%, 11rem), 1fr)); }
.md-typeset .grid.cards.charts { grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr)); }
.md-typeset .grid.cards > ul > li > p:first-child { margin-top: 0; }
.bic-toolbar { display: flex; flex-wrap: wrap; gap: .75rem 1.25rem; align-items: center; margin: 1rem 0; }
</style>

<!-- The token of "Global HQ": no `countries` claim, every country. Signed with dev-secret-for-the-example. -->
<!-- --8<-- [start:source] (parts shown by docs/examples/assemble.md and docs/reference/query-contract.md) -->
<source-cube url="https://unytics.io/bi-components/examples/cube-api/v1" token="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJwcm9maWxlIjoiZ2xvYmFsX2hxIiwiaWF0IjoxNzk2NzYyODk4LCJleHAiOjE5NTQ0NDI4OTh9.R5bpsUpUD2J-3ScFBEAy5g9XXKtUn-r2Yt-ZzrT6PAM"></source-cube>
<!-- --8<-- [end:source] -->
<script>
  // Locally: ?cube=http://localhost:4000/cubejs-api/v1 (the Cube of docs/examples/cube, same secret). Only on this machine.
  if (['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).get('cube')) {
    document.querySelector('source-cube').setAttribute('url', new URLSearchParams(location.search).get('cube'));
  }
</script>

<div class="bic-toolbar">
  <label>Viewing as
    <select id="profile">
      <option value="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJwcm9maWxlIjoiZ2xvYmFsX2hxIiwiaWF0IjoxNzk2NzYyODk4LCJleHAiOjE5NTQ0NDI4OTh9.R5bpsUpUD2J-3ScFBEAy5g9XXKtUn-r2Yt-ZzrT6PAM">Global HQ: every country</option>
      <option value="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJwcm9maWxlIjoid2VzdGVybl9ldXJvcGUiLCJjb3VudHJpZXMiOlsiRnJhbmNlIiwiR2VybWFueSIsIlNwYWluIl0sImlhdCI6MTc5Njc2Mjg5OCwiZXhwIjoxOTU0NDQyODk4fQ.hG05DRURgXk3mk2o1-a8ktymbHtibmpALehZ8NhXDTQ">Western Europe: France, Germany, Spain</option>
    </select>
  </label>
  <period-filter max="2026-11-29" presets="30d,90d,365d,ytd" default="2026-06-01, 2026-11-29"></period-filter>
  <value-filter dimension="channel" type="segmented" label="Channel"></value-filter>
  <value-filter dimension="country" type="select" label="Country"></value-filter>
  <option-filter option="period_comparison_method" type="segmented" label="Compare" default="yoy" choices="prev_period:vs previous period, yoy:vs last year, yoy_364:vs 52 weeks before"></option-filter>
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

-   **Orders by category**

    <pie-chart measure="orders" by="category" height="280px"></pie-chart>

-   **Order amounts**

    <histogram-chart measure="orders" by="order_amount" bin-width="100" height="280px"></histogram-chart>

</div>

<data-table by="category" measure="revenue, net_revenue, orders, units, avg_order_value, discount_rate" sort-by="revenue desc"></data-table>

The [playground](https://unytics.io/bi-components/examples/playground/chat/cube-weekdays) uses this Cube too: choose Cube in its account menu, **Measures engine**: the page asks Cube for the dashboards a model writes, with the same tokens; their sandboxed frame has no network ([how](../reference/semantic-layers.md#in-a-sandboxed-frame)).

The "Western Europe" token carries `"countries": ["France", "Germany", "Spain"]`: Cube adds them as a filter to every query (`queryRewrite` in [`cube.js`](https://github.com/unytics/bi-components/blob/main/docs/examples/cube/cube.js)). The country filter of the page cannot show another country: the page would need another token.

## Through your backend

<span class="setup__tag">1 · B: you write, your server answers</span>

The same dashboard, answered by Cube through a FastAPI server that checks each query and applies the countries of the viewer. It runs on your machine: [Cube · 1 · B](code/cube.md), with its diagram, its files and how to run it.

![The dashboard answered by Cube, viewed as Western Europe: four score cards, revenue by country with France, Germany and Spain only, revenue by week compared with last year, orders by category, order amounts, and a table by category](../assets/examples/cube-backend.webp)

*Viewed as "Western Europe": the server gives Cube a filter on France, Germany and Spain, and Belgium and Italy never appear.*

<script type="module" src="../../src/bi-components.js"></script>

<script>
  // Who is looking: another token, then every component asks again
  document.getElementById('profile').addEventListener('change', (event) => {
    document.querySelector('source-cube').setAttribute('token', event.target.value);
  });
</script>
