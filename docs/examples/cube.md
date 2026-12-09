---
hide:
  - navigation
  - toc
---

# Cube: from the browser, or through your backend

Source: [static](https://github.com/unytics/bi-components/blob/main/docs/examples/cube.md) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/cube-sandbox) · [Guide](../guides/semantic-layers.md#cube)

One dashboard on [Cube](https://cube.dev), asked in two ways: from the browser, as on this page, or [through your backend](#through-your-backend), whose server turns each query into a query of Cube and applies the rights of the viewer. Cube runs on Cloud Run, on the public sample orders of the examples ([its folder](https://github.com/unytics/bi-components/tree/main/docs/examples/cube)).

## From the browser

<span class="setup__tag">1 · Static page</span>

The components of this page send their queries straight to Cube, with no server of ours between them: `<source-cube>` turns each query into a query of Cube's REST API ([guide](../guides/semantic-layers.md#from-the-browser)).

The site runs this page. The sandbox source (`cube-sandbox`) shows the dashboard of the [version through your backend](#the-code), as if written by someone else (a model, another user), in a frame with no network and no token: its page, the Host, asks Cube for each query of the frame, with the token of the viewer. Compared with this page, it has a `dashboard.html`, a `resolveQuery` that asks Cube (`createCubeEngine`), and `embedDashboard` ([how](../guides/semantic-layers.md#in-a-sandboxed-frame)). It runs on your machine, against this Cube.

**A public token, for public data only.** This page writes its tokens in the HTML, signed with the public secret of the example: anyone can read them and use them. That is fine for sample orders, never for your data. With your data, the page asks your backend for a short token signed for the viewer (`token-url`), and Cube applies its rules: see [Who sees what](../guides/semantic-layers.md#who-sees-what).

<style>
.md-typeset .grid.cards.kpis { grid-template-columns: repeat(auto-fit, minmax(min(100%, 11rem), 1fr)); }
.md-typeset .grid.cards.charts { grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr)); }
.md-typeset .grid.cards > ul > li > p:first-child { margin-top: 0; }
.bic-toolbar { display: flex; flex-wrap: wrap; gap: .75rem 1.25rem; align-items: center; margin: 1rem 0; }
</style>

<!-- The token of "Global HQ": no `countries` claim, every country. Signed with dev-secret-for-the-example. -->
<!-- --8<-- [start:source] (parts shown by docs/examples/assemble.md and docs/guides/query-engine.md) -->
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

The [playground](https://unytics.io/bi-components/examples/playground/?c=cube-weekdays) uses this Cube too: choose Cube in its account menu: the page asks Cube for the dashboards a model writes, with the same tokens; their sandboxed frame has no network ([how](../guides/semantic-layers.md#in-a-sandboxed-frame)).

The "Western Europe" token carries `"countries": ["France", "Germany", "Spain"]`: Cube adds them as a filter to every query (`queryRewrite` in [`cube.js`](https://github.com/unytics/bi-components/blob/main/docs/examples/cube/cube.js)). The country filter of the page cannot show another country: the page would need another token.

## Through your backend

<span class="setup__tag">2 · Your backend</span>

[Source on GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/cube) · [Guide](../guides/semantic-layers.md#the-cube-of-the-examples)

The dashboard of the [FastAPI example](fastapi-direct.md), answered by a self-hosted Cube on the same orders. The tags do not change: `<score-card measure="revenue" compare>` asks for `revenue`, and the Python package (`bi_components.cube`) turns the query into a query of Cube's REST API. The server checks each query and applies the rights of the viewer.

```
dashboard.html ── POST /api/queries ──> app.py (FastAPI) ── /cubejs-api/v1/load ──> Cube ──> DuckDB, orders.csv
                                         checks each query,
                                         applies the viewer's rights
```

This version runs on your machine ([Run it](#run-it)), not on this site. Choose who is viewing: the server applies the countries of the viewer. Its second page, `static`, sends the queries from the browser to Cube itself, with a token that `app.py` signs for the viewer, instead of a token written in the page. The secret of the example is public: never use it for real data.

![The dashboard answered by Cube, viewed as Western Europe: four score cards, revenue by country with France, Germany and Spain only, revenue by week compared with last year, orders by category, order amounts, and a table by category](../assets/examples/cube-backend.webp)

*Viewed as "Western Europe": the server gives Cube a filter on France, Germany and Spain, and Belgium and Italy never appear. Taken in Chromium with Cube 1.8.37 run by `npm start`, and `app.py`.*

### The code

The page: tags that name measures and dimensions, one `<source-api>`, and a select box for the viewer.

```html title="dashboard.html"
--8<-- "docs/examples/cube/dashboard.html"
```

The server: the Cube engine of the Python package, the profiles of the viewers, and `POST /api/queries`. It also serves `static.html`, the same dashboard whose queries go from the browser to Cube, and signs its tokens at `GET /cube-token`.

```python title="app.py"
--8<-- "docs/examples/cube/app.py"
```

The data model of Cube: its measures and dimensions have the names of the other examples (`revenue`, `avg_order_value`, `country`...).

```yaml title="model/cubes/orders.yml"
--8<-- "docs/examples/cube/model/cubes/orders.yml"
```

The configuration of Cube: DuckDB, the secret of the tokens, the pages allowed to call it from a browser, and the countries of a token applied to every query (`queryRewrite`).

```js title="cube.js"
--8<-- "docs/examples/cube/cube.js"
```

### Run it

Cube, from the folder of the example. Without Docker (Node 22 or later):

```bash
cd docs/examples/cube
npm install
npm start          # http://localhost:4000
```

or with Docker: `docker compose up`.

Then the page, from the root of the repository:

```bash
pip install fastapi uvicorn
uvicorn app:app --app-dir docs/examples/cube --port 8000
```

Open <http://127.0.0.1:8000>, and <http://127.0.0.1:8000/static> for the page that queries Cube itself. `app.py` imports the package from `python/src`: nothing else to install. `CUBE_URL` gives another Cube server.

Test the endpoint with the [conformance suite](../guides/query-engine.md#test-your-engine):

```bash
npx bi-components test-engine http://127.0.0.1:8000/api/queries
```

`CUBEJS_API_SECRET` is the secret Cube checks its tokens with. The example has a default one: set your own anywhere else, for Cube and for `app.py`. `CUBE_PUBLIC_URL` is the address of Cube's REST API from the browser, for the `static` page, and `BASE_URL_PATH` the path the app is served under, behind a proxy (empty by default). The pages use relative addresses. [`Dockerfile.app`](https://github.com/unytics/bi-components/blob/main/docs/examples/cube/Dockerfile.app) builds the app as one image, for Cloud Run or any container platform.

<script type="module" src="../../src/bi-components.js"></script>

<script>
  // Who is looking: another token, then every component asks again
  document.getElementById('profile').addEventListener('change', (event) => {
    document.querySelector('source-cube').setAttribute('token', event.target.value);
  });
</script>
