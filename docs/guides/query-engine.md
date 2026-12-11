---
budget: guide
---

# Your metrics engine

BI Components draws; **your engine answers**. Each tag sends a query, a JSON description of what it shows: names of measures and dimensions, filters, a period. Never SQL, unless your engine accepts it. Your engine answers `{ rows, meta }`, with your definitions and the rights of whoever looks.

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/engine.svg"
</figure>

**Choose it when** your figures already have a home: definitions in a warehouse or a semantic layer, rights in your app. The same engine answers every setup: a [static page](static-page.md) through `<source-api>`, [your backend](backend.md), the Host of a [sandbox](sandbox.md), or the `run_queries` tool of an [MCP server](claude-chatgpt.md). In [Get started](index.md#who-answers-the-queries), it is the answer B · Your server.

--8<-- "docs/examples/_cards/fastapi.md"

## 1. Receive the queries

The components of a render send their queries together, in one request. Each has an id; your server gives one answer per id, or an error shown in the component that asked.

``` text
POST /api/queries
{ "queries": {
    "q1": { "mode": "semantic", "metrics": ["revenue"], "date_range": ["2026-09-01", "2026-11-29"] },
    "q2": { "mode": "semantic", "metrics": ["revenue"], "dimensions": ["country"] } } }

200
{ "answers": {
    "q1": { "rows": [{ "revenue": 592881.64 }], "meta": { "formats": { "revenue": "eur" } } },
    "q2": { "error": "Unknown names: margin" } } }
```

A score card asks for one row, a chart for one row per value of `by`, a comparison for the period before too. What each component asks, field by field: [What each component expects](../reference/query-contract.md#what-each-component-expects).

## 2. Answer with your rules

The tags never say how a figure is computed, so your rules stay where they are: one definition of `revenue`, your calendar for `compare="year"`, the backend that suits each measure, and the rights of the viewer, read from the session of your app. The Python package does the loop and the checks:

``` python title="server.py"
from bi_components import answer_batch, load_measures

engine = load_measures("measures.yaml").duckdb(db)        # or your own code

@app.post("/api/queries")
async def queries(request: Request) -> dict:
    rights = rights_of(request)                          # {"country": ["France", "Spain"]}
    return answer_batch(await request.json(), lambda spec: engine.query(spec, rights))
```

Your own engine is a function from a query to `{ rows, meta }`: [a complete server in 60 lines](../reference/query-contract.md#a-complete-server). Route by measure, cache, call an API: nothing in the page changes.

**Check everything.** The page runs in the viewer's browser; anyone can call your endpoint with any query. Rebuild each query from names you own, pass values as parameters, add the rights to every query, and cap the rows: [What your server must check](../reference/query-contract.md#what-your-server-must-check).

## 3. Test it

``` bash
npx bi-components test-engine http://localhost:8000/api/queries
```

The command sends the queries of every component, a refused name, a comparison and a histogram, and says what your engine answers wrong. Tell it what you support: your engine answers `{"mode": "capabilities"}` with its measures, its comparisons and its modes, and the components and the prompt of a model follow ([Capabilities](../reference/query-contract.md#capabilities)).

## Engines that answer already

| Engine | Where | Guide |
|---|---|---|
| A file of measures, on DuckDB | the browser (`<source-table measures-file>`) or Python | [Measures and SQL](measures-and-sql.md) |
| Cube, MetricFlow, the dbt Semantic Layer | Python; Cube from the browser too | [Connect Cube, MetricFlow, dbt, Supabase](connect.md) |
| Supabase | the browser, row-level security | [Connect Cube, MetricFlow, dbt, Supabase](connect.md) |
| Another one | a connector of your own | [Write a connector](../reference/write-a-connector.md) |

## Go further

| To | See |
|---|---|
| Take SQL expressions and named queries too | [Three kinds of queries](../reference/query-contract.md#three-kinds-of-queries) |
| Pass your own switches (`param-calendar`) | [Your own parameters](../reference/query-contract.md#your-own-parameters) |
| Answer comparisons of your own | [Comparison methods](../reference/query-contract.md#comparison-methods) |
| Read the JSON Schemas | [The contract](../reference/query-contract.md#the-contract) |
