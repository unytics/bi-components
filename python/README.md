# bi-components for Python

[BI Components](https://unytics.io/bi-components/) are HTML tags for dashboards: `<bar-chart>`, `<score-card>`, `<data-table>`... Each tag asks a query. This package is what a Python server needs to answer them: it checks the queries, applies the rights of the user, compiles them to SQL, and shows sandboxed dashboards in Streamlit.

```bash
pip install bi-components
```

It has no dependency. Python 3.10 or later. Full guide: <https://unytics.io/bi-components/reference/python/>.

## FastAPI

A page with `<source-api url="/api/queries">` sends the queries of its components in one request. This server answers them from DuckDB:

```python
import duckdb
from fastapi import FastAPI, HTTPException
from bi_components import QueryError, answer_batch, compile_sql, restrict_filters, validate_spec

app = FastAPI()
db = duckdb.connect()
db.execute("create table sales as select * from (values (date '2026-01-05', 'Bretagne', 120.0), (date '2026-01-06', 'Normandie', 80.0), (date '2026-02-01', 'Corse', 50.0)) t(date, region, revenue)")
TABLES = {"sales": ["date", "region", "revenue"]}  # what a page may read
REGIONS = ["Bretagne", "Normandie"]  # in your application: the rights of the signed-in user

def resolve(spec):
    spec = validate_spec(spec, max_limit=5000)
    spec["filters"] = restrict_filters(spec["filters"], {"region": REGIONS})
    cursor = db.cursor().execute(compile_sql(spec, tables=TABLES, date_columns={"sales": "date"}))
    names = [column[0] for column in cursor.description]
    return {"rows": [dict(zip(names, row)) for row in cursor.fetchall()], "meta": {}}

@app.post("/api/queries")
def queries(body: dict):
    try:
        return answer_batch(body, resolve)
    except QueryError as error:  # the body is not a batch of queries
        raise HTTPException(400, str(error))
```

## Streamlit

```bash
pip install "bi-components[streamlit]"
```

```python
import streamlit as st
from bi_components.streamlit import dashboard

dashboard(html, resolve_query=resolve, height=600, key="sales")
```

`html` is a dashboard written by someone else, a user or a model. It runs in a sandboxed frame, with no network: all it can do is ask queries, which `resolve` answers. The JavaScript of the components is in the package: no CDN.

## What each function does

| Function | What it does |
|---|---|
| `validate_spec(raw, max_limit=10000, ...)` | Rebuilds a clean query from what a page sent. Unknown fields are dropped; a wrong type, a size over the limits, or SQL where a name is expected is refused. |
| `restrict_filters(filters, {"region": [...]})` | Row-level security. Keeps the values asked that the user may see. Refuses when none is allowed, or when the user is allowed nothing. |
| `compile_sql(spec, tables=..., date_columns=..., check="words", dialect="duckdb")` | The DuckDB SQL of a table-mode query. With `tables`, the table and every word of every expression must be known. `check="ast"` also checks each expression on its syntax tree; `dialect="snowflake"` writes the SQL for another database. Both need `pip install "bi-components[sqlglot]"`. |
| `answer_batch(body, resolve)` | Answers a request of `<source-api>`: calls `resolve` for each query, and turns what it raises into the error of that query alone. |
| `bi_components.streamlit.dashboard(html, resolve_query=...)` | Shows a sandboxed dashboard in a Streamlit app. |
| `static_dir()` | The folder of the JavaScript library the package carries, at its version: `app.mount("/bi", StaticFiles(directory=static_dir()))`, then `<script src="/bi/bi-components.js">`. |
| `load_measures("measures.yaml")` | Reads a [file of measures](https://unytics.io/bi-components/guides/measures-and-sql/#a-file-of-measures). `.duckdb(connection).query(spec, rights)` answers the named measures on DuckDB; `.dictionary` is for the validator; `.prompt_text()` is for a model. YAML needs `pip install "bi-components[yaml]"`. |
| `bi_components.metricflow.metricflow_engine(dbt_project, connection)` | The same engine, on the metrics of a dbt project: [MetricFlow](https://unytics.io/bi-components/reference/semantic-layers/#metricflow) computes them. Needs `pip install "bi-components[metricflow]"`. |
| `bi_components.cube.cube_engine(url, api_secret=...)` | The same engine, on the measures of a [Cube](https://unytics.io/bi-components/reference/semantic-layers/#cube) server, through its REST API. No dependency. |
| `bi_components.dbt_semantic_layer.dbt_semantic_layer_engine(environment_id=..., token=..., metrics=[...])` | The same engine, on the metrics of the [dbt Semantic Layer](https://unytics.io/bi-components/reference/semantic-layers/#dbt-semantic-layer) of a dbt account, with the Python client of dbt Labs. The token stays on your server; the engine adds the rights of the viewer to each query and lets a page ask only the metrics of `metrics=`. Needs `pip install "bi-components[dbt]"` (Python 3.13 at most). |

A refused query raises `bi_components.QueryError`, a `ValueError`. Its message is written for the author of the dashboard: `answer_batch` shows it where the chart would be. Any other exception is logged and answered with "Query failed".

`compile_sql` writes DuckDB SQL. For another database: `compile_sql(spec, tables=TABLES, check="ast", dialect="bigquery")`, with [sqlglot](https://github.com/tobymao/sqlglot) installed (`pip install "bi-components[sqlglot]"`). The expressions are still read as DuckDB.

## The same rules as the JavaScript

`validate_spec`, `restrict_filters` and `compile_sql` are ports of `sanitizeSpec`, `restrictFilters` and `compileSQL`, in [`src/connectors/`](https://github.com/unytics/bi-components/tree/main/src/connectors) of the repository. The test cases are data, in [`tests/fixtures/`](https://github.com/unytics/bi-components/tree/main/tests/fixtures): both languages read the same files, so the same query gives the same SQL, or is refused with the same message.

Three things differ, on purpose:

- A named query (`{"mode": "named", "name": "top"}`) keeps the filters and the period sent with it, once checked. In JavaScript they come from the Host, which holds the selection of the viewer; a server holds none. Give `state=` to get the JavaScript behaviour.
- A table-mode query written by hand with a wrong type (`"metrics": "sum(x)"` instead of a list) is refused with a `QueryError`. The JavaScript stops on a `TypeError`, or reads the text letter by letter.
- `restrict_filters` also takes a tuple or a set of allowed values.

## Develop

From the root of the repository. The package carries `dist/bi-components.js` and `dist/bi-components-host.js`: build them first, the installation fails without them.

```bash
npm ci && npm run build
```

```bash
pip install "./python[streamlit]"
```

```bash
python3 -m unittest discover python/tests
```

The tests of the checks and of the compiler need nothing installed. Those of the FastAPI example are skipped without `fastapi`, `httpx` and `duckdb`.
