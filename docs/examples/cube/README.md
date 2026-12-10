# A dashboard answered by Cube

The dashboard of the [FastAPI example](../fastapi-direct.md), answered by a self-hosted [Cube](https://cube.dev) on the orders of the examples. The tags do not change: `<score-card measure="revenue" compare>` asks for `revenue`, and [`bi_components.cube`](../../../python/src/bi_components/cube.py) turns the query into a query of Cube's REST API.

**On the site:** <https://unytics.io/bi-components/examples/cube/#through-your-backend>, with a screenshot and its code. The site runs the version queried from the browser ([the same page](https://unytics.io/bi-components/examples/cube/)); this one, `app.py` and its pages, runs on your machine.

```
dashboard.html ── POST /api/queries ──> app.py (FastAPI) ── /cubejs-api/v1/load ──> Cube ──> DuckDB, ../data/orders.csv
                                         checks each query,
                                         applies the viewer's rights
```

- `model/cubes/orders.yml`: the data model of Cube. Its measures and dimensions have the names of the other examples (`revenue`, `avg_order_value`, `country`...).
- `cube.js`, `package.json`, `docker-compose.yml`: the Cube server, with Docker or without.
- `app.py`, `dashboard.html`: the page and its endpoint.
- `static.html`: the same dashboard, whose queries go from the browser straight to Cube (`<source-cube>`). `app.py` serves it at `/static` and signs its tokens at `GET /cube-token?profile=...`.
- `Dockerfile`: the Cube of the [live example](https://unytics.io/bi-components/examples/cube/), on Cloud Run.
- The sandbox source of the example is in [`../cube-sandbox`](../cube-sandbox): the tags of `dashboard.html` in a frame with no network, whose Host asks Cube with the token of the viewer.
- `Dockerfile.app`: `app.py` and its pages as one image, for Cloud Run or any container platform, in front of a Cube. The site does not run it; the CI builds it and checks its pages.

```
static.html ── GET /cube-token ──> app.py: a token for the viewer, signed with the secret of Cube
            ── POST /cubejs-api/v1/load, Authorization: <token> ──> Cube: applies the countries of the token
```

Guide: [Cube](https://unytics.io/bi-components/guides/semantic-layers/#cube).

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

Open http://127.0.0.1:8000/static for the page that queries Cube itself. Cube allows `localhost`, `127.0.0.1` and `unytics.io` (`http.cors` in `cube.js`).

Test the endpoint with the conformance suite:

``` bash
npx bi-components test-engine http://127.0.0.1:8000/api/queries
```

`CUBEJS_API_SECRET` is the secret Cube checks its tokens with. The example has a default one (`dev-secret-for-the-example`): set your own anywhere else, for Cube and for `app.py`.

## On Cloud Run

The workflow `deploy-streamlit-and-cube.yml` builds `Dockerfile` (from the root of the repository) and deploys it as `bi-components-cube`; the site forwards `/bi-components/examples/cube-api/` to it. Its secret is the GitHub secret `CUBE_API_SECRET` if there is one, else the public one of the example: the data is the public sample orders, nothing else.

`Dockerfile.app` builds `app.py` and its pages as one image (from the root of the repository). The site does not run it: the job `cube` of `tests.yml` builds it and checks its two pages in Chromium, in front of a real Cube. `app.py` reads:

| Variable | |
|---|---|
| `CUBE_URL` | The Cube server, from `app.py`. `http://localhost:4000` by default. |
| `CUBE_PUBLIC_URL` | Cube's REST API, from the browser (the `static` page). `http://localhost:4000/cubejs-api/v1` by default. |
| `CUBEJS_API_SECRET` | The secret of Cube. |
| `BASE_URL_PATH` | The path the app is served under, behind a proxy: empty by default. The pages use relative addresses. |

[`../cube.md`](../cube.md) writes its tokens in the page. With another secret, sign them again:

``` bash
PYTHONPATH=python/src python -c "from bi_components.cube import cube_token; print(cube_token('<secret>', {'profile': 'global_hq'}, expires_in=5 * 365 * 86400)['token'])"
```

## What was run

`npm start` and the page were run with Cube 1.8.37 and its DuckDB driver, on Node 22: the conformance suite passes its 11 cases, and the parity tests (`python/tests/test_cube.py`) give the rows of the measures engine. `static.html` was opened in Chromium against that Cube: no console error, requests to Cube and `/cube-token` only, and the Western Europe token shows France, Germany and Spain only. `Dockerfile` is the Cube of the site: the deployment builds it and puts it on Cloud Run, and checks that it accepts the token of the page. `docker-compose.yml` was not run here: it uses the image of the same version, with the same files.
