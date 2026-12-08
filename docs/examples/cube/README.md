# A dashboard answered by Cube

The dashboard of the [FastAPI example](../fastapi-direct.md), answered by a self-hosted [Cube](https://cube.dev) on the orders of the examples. The tags do not change: `<score-card measure="revenue" compare>` asks for `revenue`, and [`bi_components.cube`](../../../python/src/bi_components/cube.py) turns the query into a query of Cube's REST API.

```
dashboard.html ── POST /api/queries ──> app.py (FastAPI) ── /cubejs-api/v1/load ──> Cube ──> DuckDB, ../data/orders.csv
                                         checks each query,
                                         applies the viewer's rights
```

- `model/cubes/orders.yml`: the data model of Cube. Its measures and dimensions have the names of the other examples (`revenue`, `avg_order_value`, `country`...).
- `cube.js`, `package.json`, `docker-compose.yml`: the Cube server, with Docker or without.
- `app.py`, `dashboard.html`: the page and its endpoint.

Guide: [Cube](https://unytics.io/bi-components/guides/cube/).

## Run it

Cube, from this folder. Without Docker (Node 22 or later):

``` bash
npm install
npm start          # http://localhost:4000
```

or with Docker:

``` bash
docker compose up
```

Then the page, from the root of the repository:

``` bash
pip install fastapi uvicorn
uvicorn app:app --app-dir docs/examples/cube --port 8000
```

Open http://127.0.0.1:8000. `app.py` imports the package from `python/src`: nothing else to install.

Test the endpoint with the conformance suite:

``` bash
npx bi-components test-engine http://127.0.0.1:8000/api/queries
```

`CUBEJS_API_SECRET` is the secret Cube checks its tokens with. The example has a default one (`dev-secret-for-the-example`): set your own anywhere else, for Cube and for `app.py`.

## What was run

`npm start` and the page were run with Cube 1.8.37 and its DuckDB driver, on Node 22: the conformance suite passes its 11 cases, and the parity tests (`python/tests/test_cube.py`) give the rows of the measures engine. `docker-compose.yml` was not run: it uses the image of the same version, with the same files.
