---
budget: guide
---

# Your backend

<span class="setup__tag">Setup 2 of 3</span>

You write the dashboard, the data stays on your server. The components send their queries to one endpoint of your API, which answers with the rights of the signed-in user.

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/backend.svg"
</figure>

**Choose it when** you write the dashboards of your product, on data too large to download or not the same for everyone. A dashboard written by a model or a user goes in the [sandbox](sandbox.md), which can call the same endpoint; with no server at all, see the [static page](static-page.md).

See it working: [FastAPI](../examples/fastapi-direct.md), a dashboard on a FastAPI server, with three viewer profiles whose rights the server applies.

## 1. The page

``` html
<source-api url="/api/queries"></source-api>

<period-filter presets="30d,90d,365d,ytd" default="90d"></period-filter>
<score-card measure="revenue" compare="year"></score-card>
<bar-chart measure="revenue" by="country"></bar-chart>
<data-table by="category" measure="revenue, orders" sort-by="revenue"></data-table>

<script src="https://unytics.io/bi-components/dist/bi-components.js" defer></script>
```

The same script as in a static page. `<source-api>` sends the queries of a render to your server as one `POST`, and DuckDB-WASM is never downloaded. The components name measures and dimensions your server knows.

## 2. Answer the queries

Each query describes a chart, never a SQL statement: `{ "mode": "semantic", "metrics": ["revenue"], "dimensions": ["country"], "date_range": [...] }`. Your server answers each one with `{ rows, meta }`, or `{ error }`, shown in the component that asked. With the Python package and a [file of measures](measures-and-sql.md#a-file-of-measures):

``` python title="server.py"
import duckdb
from bi_components import answer_batch, load_measures
from fastapi import FastAPI, Request

db = duckdb.connect()
db.execute("create table orders as select * from read_csv('orders.csv')")
engine = load_measures("measures.yaml").duckdb(db)   # each measure, its SQL, label and format
app = FastAPI()

@app.post("/api/queries")
async def queries(request: Request) -> dict:
    rights = {"country": ["France", "Spain"]}   # what the signed-in user may see
    return answer_batch(await request.json(), lambda spec: engine.query(spec, rights))
```

Names come from the file, values are query parameters, and the rights are added to every query: a click on France stays France, a click outside them is refused. Your own engine instead: [a complete server in 60 lines](query-engine.md#a-complete-server), and every field of a query: [Your metrics engine](query-engine.md).

## 3. Who is looking

Your server decides what each person may see; how it knows who is asking is up to you.

| | |
|---|---|
| A session cookie | Nothing to do: a request to the same site carries its cookies. |
| A token | ``api.headers = () => ({ authorization: `Bearer ${getToken()}` })``, called for each request. |
| Something the page knows | `body`: `<source-api url="/api/queries" body='{"workspace": "emea"}'>`, added to every request. |
| An API on another site | `credentials="include"`, and CORS on that server. |

Never trust the page to say what its user may see: anyone can call your API with any query. A `body` selects among what the signed-in user is allowed; the session or the token says who they are.

## Go further

| To | See |
|---|---|
| Take SQL expressions and named queries too | [One endpoint for the three kinds](query-engine.md#one-endpoint-for-the-three-kinds) |
| Batches, time-outs, the latest query wins | [How queries travel](query-engine.md#how-queries-travel) |
| A single-page app, a Markdown site | [In a single-page application](frameworks.md#in-a-single-page-application) |
| A PDF on the server | [Print](../components.md#a-pdf-on-the-server) |
| Cube, MetricFlow, the dbt Semantic Layer behind it | [Semantic layers](semantic-layers.md), and [Cube through your backend](../examples/cube.md#through-your-backend) |
| Your own chart on the same endpoint | [Custom charts and scripts](custom-charts.md) |
