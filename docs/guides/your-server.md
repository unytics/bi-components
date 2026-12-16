---
budget: guide
---

# Your server

<span class="setup__tag">Who answers the queries? B · Your server</span>

The tags send their queries to one endpoint of your server: your API, or the `run_queries` tool of an MCP server. Each query describes a chart, never SQL. Your server answers with your definitions and the rights of whoever looks.

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/backend.svg"
</figure>

**Choose it when** the data is too large to download, or not the same for everyone, or your figures already have a home: a warehouse, a semantic layer, rights in your app. The same endpoint answers every writer: [your page](page-or-app.md), the Host of [a model in your app](model-in-your-app.md), and [Claude or ChatGPT](claude-chatgpt.md) through your MCP server.

--8<-- "docs/examples/_cards/fastapi.md"

## 1. Receive the queries

The page has one `<source-api url="/api/queries">`. The components of a render send their queries together; your server gives one answer per id, or an error shown in the component that asked.

``` text
POST /api/queries
{ "queries": {
    "q1": { "contract": 2, "mode": "semantic", "measures": ["revenue"], "date_range": ["2026-09-01", "2026-11-29"] },
    "q2": { "contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"] } } }

200
{ "answers": {
    "q1": { "contract": 2, "columns": [{ "name": "revenue", "label": "Revenue", "format": "eur" }], "rows": [{ "revenue": 592881.64 }] },
    "q2": { "contract": 2, "error": "Unknown names: margin" } } }
```

Each query and each answer says its [contract](../reference/query-contract.md#the-contract), `2`: refuse a query of another contract, or without one, with an error; the engines of the Python package do. An answer describes its columns in `columns`, one entry per key of the rows, with its label and format: `columns_for(spec)` of `bi_components.answer` (`columnsFor` in JavaScript) writes them from the query.

What each component asks, field by field: [What each component expects](../reference/query-contract.md#what-each-component-expects).

## 2. Answer the queries

The tags never say how a figure is computed, so your rules stay where they are: one definition of `revenue`, your calendar for `compare="year"`, the rights of the viewer. With the Python package and a [file of measures](measures-and-sql.md#a-file-of-measures):

``` python title="server.py"
import duckdb
from bi_components import MeasuresEngine
from fastapi import FastAPI

db = duckdb.connect()
db.execute("create table orders as select * from read_csv('orders.csv')")
engine = MeasuresEngine("measures.yaml", db)   # each measure, its SQL, label and format
app = FastAPI()

@app.post("/api/queries")
def queries(body: dict) -> dict:                # a sync endpoint: FastAPI runs it in a thread
    rights = {"country": ["France", "Spain"]}   # what the signed-in user may see
    return engine.answer(body, rights=rights)
```

Names come from the file, values are query parameters, and the rights are added to every query: a click on France stays France, a click outside them is refused. Your own engine is a subclass of `Engine`, a method from a query to `{ columns, rows, meta }`: [a complete server in 60 lines](../reference/query-contract.md#a-complete-server).

**Check everything.** Anyone can call your endpoint with any query. Rebuild each query from names you own, pass values as parameters, add the rights to every query, cap the rows: [What your server must check](../reference/query-contract.md#what-your-server-must-check).

## 3. Who is looking

Your server decides what each person may see; how it knows who is asking is up to you.

| | |
|---|---|
| A session cookie | Nothing to do: a request to the same site carries its cookies. |
| A token | ``api.headers = () => ({ authorization: `Bearer ${getToken()}` })``, called for each request. |
| Something the page knows | `<source-api url="/api/queries" body='{"workspace": "emea"}'>`, added to every request. |
| An API on another site | `credentials="include"`, and CORS on that server. |

A `body` selects among what the signed-in user is allowed; the session or the token says who they are.

## 4. Test it

``` bash
npx bi-components test-engine http://localhost:8000/api/queries
```

It sends the queries of every component, a refused name, a comparison, and says what your engine answers wrong. Your engine answers `{"mode": "capabilities"}` with its measures and modes, and the components and the prompt of a model follow ([Capabilities](../reference/query-contract.md#capabilities)).

## Go further

| To | See |
|---|---|
| Cube, MetricFlow, the dbt Semantic Layer behind it | [C · Semantic layers and hosted engines](semantic-layers.md) |
| Another engine | [Write a connector](write-a-connector.md) |
| Take SQL expressions and named queries too | [Three kinds of queries](../reference/query-contract.md#three-kinds-of-queries) |
| Batches, time-outs, the latest query wins | [How queries travel](../reference/query-contract.md#how-queries-travel) |
| Pass your own switches (`param-calendar`) | [Your own parameters](../reference/query-contract.md#your-own-parameters) |
| Answer comparisons of your own | [Comparison methods](../reference/query-contract.md#comparison-methods) |
| Read the JSON Schemas | [The contract](../reference/query-contract.md#the-contract) |
