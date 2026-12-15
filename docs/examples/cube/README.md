# Cube · 1 · B

The dashboard of the FastAPI example, answered by a self-hosted [Cube](https://cube.dev) on the orders of the examples. The tags do not change: `<score-card measure="revenue">` asks for `revenue`, and the Python package (`bi_components.cube`) turns each query into a query of Cube's REST API. The server checks each query and applies the rights of the viewer.

This version runs on your machine. The site runs the page that asks Cube from the browser: [open it live](https://unytics.io/bi-components/examples/cube/). Source: [backend](https://github.com/unytics/bi-components/tree/main/docs/examples/cube) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/cube-sandbox) · [All examples](https://unytics.io/bi-components/examples/)

## What it is for

You already have Cube, or want a semantic layer with its own rules, and keep your backend in front of it to decide who sees what. The guide: [Semantic layers and hosted engines](https://unytics.io/bi-components/guides/semantic-layers/#cube).

## How it works

![The backend setup: the page sends each query to your server, which checks it and asks the engine](https://unytics.io/bi-components/assets/diagrams/backend.svg)

1. `dashboard.html` sends the queries of one render to `POST /api/queries` (`<source-api>`), with the viewer.
2. `app.py` checks each query, adds the countries of the viewer, and asks Cube (`/cubejs-api/v1/load`), which reads `../data/orders.csv` with DuckDB.
3. A second page, `/static`, asks Cube from the browser (`<source-cube>`) with a token that `app.py` signs for the viewer (`GET /cube-token`). Cube adds the countries of the token to every query (`queryRewrite` in `cube.js`).

## Run it locally

From the root of the repository, Cube (Node 22 or later, or `docker compose up` in the folder), then the page in a second terminal:

```bash
cd docs/examples/cube && npm install && npm start          # http://localhost:4000
pip install fastapi uvicorn
uvicorn app:app --app-dir docs/examples/cube --port 8000    # http://127.0.0.1:8000
```

`app.py` imports the package from `python/src`. Test the endpoint with `npx bi-components test-engine http://127.0.0.1:8000/api/queries`.

`CUBEJS_API_SECRET` is the secret Cube checks its tokens with. The example has a public default one: set your own anywhere else, for Cube and for `app.py`.

<details><summary>Variables of app.py</summary>

| Variable | |
|---|---|
| `CUBE_URL` | The Cube server, from `app.py`. `http://localhost:4000` by default. |
| `CUBE_PUBLIC_URL` | Cube's REST API, from the browser (the `static` page). `http://localhost:4000/cubejs-api/v1` by default. |
| `CUBEJS_API_SECRET` | The secret of Cube. |
| `BASE_URL_PATH` | The path the app is served under, behind a proxy: empty by default. |

</details>

## Key files

| File | Role |
|---|---|
| `model/cubes/orders.yml` | The data model: measures and dimensions named as in the other examples |
| `cube.js` | DuckDB, the secret of the tokens, the allowed origins (`http.cors`), `queryRewrite` |
| `package.json`, `docker-compose.yml` | Cube, without Docker or with it |
| `app.py`, `dashboard.html` | The page and its endpoint; the viewer profiles |
| `static.html` | The same dashboard, asking Cube from the browser |
| `Dockerfile` | The Cube of the live page, deployed by `deploy-streamlit-and-cube.yml` |
| `Dockerfile.app` | `app.py` and its pages as one image; the job `cube` of `tests.yml` builds it and checks both pages in Chromium |

The live page writes its tokens in the HTML. With another secret, sign them again:

```bash
PYTHONPATH=python/src python -c "from bi_components.cube import CubeEngine; print(CubeEngine('http://localhost:4000', api_secret='<secret>').page_token({'profile': 'global_hq'}, expires_in=5 * 365 * 86400)['token'])"
```

## Swap a piece

- **Sandbox**: [`cube-sandbox`](https://unytics.io/bi-components/examples/code/cube-sandbox/) shows `dashboard.html` in a frame with no network; its page asks Cube with the token of the viewer.
- **Another engine**: replace the Cube engine in `app.py`; the page does not change.
