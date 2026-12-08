# A dashboard on Cube, through your backend

<span class="setup__tag">2 · Your backend</span>

[Source on GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/cube) · [Guide](../guides/cube.md#the-example)

The dashboard of the [FastAPI example](fastapi-direct.md), answered by a self-hosted [Cube](https://cube.dev) on the orders of the examples. The tags do not change: `<score-card measure="revenue" compare>` asks for `revenue`, and the Python package (`bi_components.cube`) turns the query into a query of Cube's REST API. The server checks each query and applies the rights of the viewer.

```
dashboard.html ── POST /api/queries ──> app.py (FastAPI) ── /cubejs-api/v1/load ──> Cube ──> DuckDB, orders.csv
                                         checks each query,
                                         applies the viewer's rights
```

[Try it online](https://unytics.io/bi-components/examples/cube-backend/app/){ .md-button .md-button--primary }

Online, `app.py` runs on Cloud Run in front of the Cube of [Cube from the browser](cube.md), on the public sample orders. Choose who is viewing: the server applies the countries of the viewer. Its second page, `static`, sends the queries from the browser to Cube itself, with a token that `app.py` signs for the viewer. The secret of this Cube is the public one of the example: never use it for real data.

![The dashboard answered by Cube, viewed as Western Europe: four score cards, revenue by country with France, Germany and Spain only, revenue by week compared with last year, orders by category, order amounts, and a table by category](../assets/examples/cube-backend.webp)

*Viewed as "Western Europe": the server gives Cube a filter on France, Germany and Spain, and Belgium and Italy never appear. Taken in Chromium with Cube 1.8.37 run by `npm start`, and `app.py`.*

## The code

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

## Run it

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

Test the endpoint with the [conformance suite](../guides/conformance.md):

```bash
npx bi-components test-engine http://127.0.0.1:8000/api/queries
```

`CUBEJS_API_SECRET` is the secret Cube checks its tokens with. The example has a default one: set your own anywhere else, for Cube and for `app.py`. `CUBE_PUBLIC_URL` is the address of Cube's REST API from the browser, for the `static` page, and `BASE_URL_PATH` the path the app is served under (the online one: `bi-components/examples/cube-backend/app`). The pages use relative addresses.
