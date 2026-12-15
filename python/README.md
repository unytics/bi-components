# bi-components for Python

[BI Components](https://unytics.io/bi-components/) are HTML tags for dashboards: `<bar-chart>`, `<score-card>`, `<data-table>`... Each tag asks a query. This package is what a Python server needs to answer them: an engine checks the queries, applies the rights of the user and answers them (DuckDB on a file of measures, Cube, MetricFlow, the dbt Semantic Layer, or yours); an artifact is a dashboard, validated and rendered into an email, cards for Teams, Slack and Google Chat, Excel or PNG; and sandboxed dashboards show in Streamlit.

```bash
pip install bi-components
```

It has no dependency. Python 3.10 or later. Full guide: <https://unytics.io/bi-components/reference/python/>.

## FastAPI

A page with `<source-api url="/api/queries">` sends the queries of its components in one request. This server answers them from DuckDB, with an engine of its own (a subclass of `Engine`: `query` and `capabilities`):

```python
import duckdb
from fastapi import FastAPI, HTTPException
from bi_components import Engine, QueryError
from bi_components.contract import capabilities
from bi_components.spec import restrict_filters, validate_spec
from bi_components.sql import compile_sql

app = FastAPI()
db = duckdb.connect()
db.execute("create table sales as select * from (values (date '2026-01-05', 'Bretagne', 120.0), (date '2026-01-06', 'Normandie', 80.0), (date '2026-02-01', 'Corse', 50.0)) t(date, region, revenue)")
TABLES = {"sales": ["date", "region", "revenue"]}  # what a page may read

class Sales(Engine):
    def capabilities(self):
        return capabilities(modes=["table"], tables=TABLES)

    def query(self, spec, user=None, *, options=None):
        spec = validate_spec(spec, max_limit=5000)
        spec["filters"] = restrict_filters(spec["filters"], user)
        cursor = db.cursor().execute(compile_sql(spec, tables=TABLES, date_columns={"sales": "date"}))
        names = [column[0] for column in cursor.description]
        return {"rows": [dict(zip(names, row)) for row in cursor.fetchall()], "meta": {}}

@app.post("/api/queries")
def queries(body: dict):
    try:  # in your application, the rights of the signed-in user
        return Sales().answer(body, user={"region": ["Bretagne", "Normandie"]})
    except QueryError as error:  # the body is not a batch of queries
        raise HTTPException(400, str(error))
```

With a [file of measures](https://unytics.io/bi-components/guides/measures-and-sql/#a-file-of-measures), the engine is written: `duckdb_engine("measures.yaml", db)`.

## Streamlit

```bash
pip install "bi-components[streamlit]"
```

```python
import streamlit as st
from bi_components.streamlit import dashboard

dashboard(html, resolve_query=lambda spec: engine.query(spec, rights), height=600, key="sales")
```

`html` is a dashboard written by someone else, a user or a model. It runs in a sandboxed frame, with no network: all it can do is ask queries, which `resolve_query` answers. The JavaScript of the components is in the package: no CDN.

## What it holds

At the root of `bi_components`:

| Name | What it is |
|---|---|
| `Engine` | The base of every engine: `query(spec, user)` and `capabilities()` to write, then `answer(batch, user=..., limits=...)` (a request of `<source-api>`), `reference()` and `prompt_text()` (for a model). `Artifact(html=html).render(engine, user=...)` renders the outputs of a dashboard. `user` is the rights of the viewer, `{dimension: allowed values}`. |
| `duckdb_engine(measures, connection)` | The engine of a [file of measures](https://unytics.io/bi-components/guides/measures-and-sql/#a-file-of-measures) (a path, a dict, or `load_measures(...)`) on DuckDB. YAML needs `pip install "bi-components[yaml]"`. |
| `cube_engine(url, api_secret=...)` | The same engine, on the measures of a [Cube](https://unytics.io/bi-components/reference/semantic-layers/#cube) server, through its REST API. No dependency. |
| `metricflow_engine(dbt_project, connection)` | The same engine, on the metrics of a dbt project: [MetricFlow](https://unytics.io/bi-components/reference/semantic-layers/#metricflow) computes them. Needs `pip install "bi-components[metricflow]"`. |
| `dbt_semantic_layer_engine(environment_id=..., token=..., metrics=[...])` | The same engine, on the metrics of the [dbt Semantic Layer](https://unytics.io/bi-components/reference/semantic-layers/#dbt-semantic-layer) of a dbt account. The token stays on your server; the engine adds the rights of the viewer to each query and lets a page ask only the metrics of `metrics=`. Needs `pip install "bi-components[dbt]"` (Python 3.13 at most). |
| `load_measures("measures.yaml")` | Reads and checks a file of measures: `.dictionary` is for the validator, `.prompt_text()` for a model. |
| `Limits` | What an answer and a batch may hold: rows, bytes, queries. |
| `QueryError` | A refused query: a `ValueError` whose message is shown where the chart would be. |
| `Artifact(html=..., title=...)` | A dashboard: `validate(engine)`, `outputs`, `render(engine, user=...)` (an email, cards, Excel, PNG). |
| `ArtifactStore`, `FileSystemArtifactStore` | Where the versions of the artifacts are kept: `save`, `get`, `versions`, `list` give `Artifact`s. |
| `Conversation`, `ConversationStore`, `FileSystemConversationStore` | Where the conversations are kept. |
| `ResultStore`, `MemoryResultStore` | Where the results of `query_data` (the MCP tools) are kept. |
| `static_dir()` | The folder of the JavaScript library the package carries, at its version: `app.mount("/bi", StaticFiles(directory=static_dir()))`, then `<script src="/bi/bi-components.js">`. |

The rest is public in its module: `bi_components.spec` (`validate_spec`, `restrict_filters`), `bi_components.sql` (`compile_sql`, `validate_expression`, `validate_table_spec`, `validate_bins`), `bi_components.contract` (`capabilities`), `bi_components.engine_layer` (`EngineLayer`), `bi_components.views` (`ViewRegistry`), `bi_components.conversation` (`HtmlPrompt`), `bi_components.outputs`, `bi_components.channels`, `bi_components.mcp`, `bi_components.agent`, `bi_components.testing` (`recorded_model`), `bi_components.streamlit`. A dashboard is checked with `Artifact(html=html).validate(engine)`.

A refused query raises `bi_components.QueryError`, a `ValueError`. Its message is written for the author of the dashboard: `Engine.answer` shows it where the chart would be. Any other exception is logged and answered with "Query failed".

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
