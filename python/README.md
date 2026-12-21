# bi-components for Python

[BI Components](https://unytics.io/bi-components/) are HTML tags for dashboards: `<bar-chart>`, `<score-card>`, `<data-table>`... Each tag asks a query. This package is what a Python server needs to answer them: an engine checks the queries, applies the rights of the user and answers them (DuckDB on a file of measures, Cube, MetricFlow, the dbt Semantic Layer, or yours); an artifact is a dashboard, validated and rendered into an email, cards for Teams, Slack and Google Chat, Excel or PNG; and sandboxed dashboards show in Streamlit.

```bash
pip install bi-components
pip install "bi-components[duckdb]"   # the engine of a file of measures on DuckDB
```

It has no dependency. Python 3.10 or later (3.11 for the extras `mcp` and `chat`). Typed (`py.typed`). Full guide: <https://unytics.io/bi-components/reference/python/>.

The wheel of each platform carries the renderer of the outputs, so that no Node is needed: Linux x64 and arm64 (glibc 2.28 or later), macOS 11 or later (arm64 and x64), Windows x64 and arm64. Elsewhere pip installs the pure wheel, which renders with the system's Node.js (18 or later).

On Alpine (musl): the pure wheel is installed; install Node (`apk add nodejs`) to render outputs.

## Hello world

A file of measures on DuckDB is an engine: it checks a dashboard, and answers its queries with the rights of the viewer.

```python
import duckdb
from bi_components import Artifact, MeasuresEngine

db = duckdb.connect()
db.execute("create table sales as select * from (values (date '2026-01-05', 'France', 120.0), (date '2026-01-06', 'Spain', 80.0)) t(date, country, revenue)")
engine = MeasuresEngine({"contract": 2, "table": "sales", "time_column": "date",
                        "dimensions": [{"name": "country"}],
                        "measures": [{"name": "revenue", "sql": "sum(revenue)", "format": "eur"}]}, db)

print(Artifact(html='<bar-chart measure="revenue" by="country"></bar-chart>').validate(engine)["ok"])  # True
print(engine.answer({"queries": {"q1": {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"]}}},
                    rights={"country": ["France"]}))  # France only: the rights of the viewer
```

A page with `<source-api url="/api/queries">` sends the queries of its components in one request. With FastAPI, the endpoint is four lines (`rights_of` is yours: the rights of the signed-in user, `{dimension: [allowed values]}`; `None` or `{}` reads every row, written explicitly: `rights` is required everywhere data is read, and a right on a name the engine does not know is refused):

```python
@app.post("/api/queries")
def queries(body: dict):
    return engine.answer(body, rights=rights_of(current_user()))
```

## Your own engine

Any data an engine of the package does not read: subclass `Engine`, with `query` and `capabilities`. This one reads a table of DuckDB, in table mode:

```python
import duckdb
from fastapi import FastAPI, HTTPException
from bi_components import Engine, QueryError, columns_for
from bi_components.contract import build_capabilities
from bi_components.spec import restrict_filters, sanitize_spec
from bi_components.sql import compile_sql

app = FastAPI()
db = duckdb.connect()
db.execute("create table sales as select * from (values (date '2026-01-05', 'Bretagne', 120.0), (date '2026-01-06', 'Normandie', 80.0), (date '2026-02-01', 'Corse', 50.0)) t(date, region, revenue)")
TABLES = {"sales": ["date", "region", "revenue"]}  # what a page may read

class Sales(Engine):
    def capabilities(self):
        return build_capabilities(modes=["table"], tables=TABLES)

    def query(self, spec, *, rights, options=None):
        spec = sanitize_spec(spec, max_limit=5000)
        spec["filters"] = restrict_filters(spec["filters"], rights, dimensions=TABLES["sales"])
        cursor = db.cursor().execute(compile_sql(spec, tables=TABLES, date_columns={"sales": "date"}))
        names = [column[0] for column in cursor.description]
        # The columns of the answer, from the same query as the SQL: their order, labels, the column date
        return {"columns": columns_for(spec), "rows": [dict(zip(names, row)) for row in cursor.fetchall()], "meta": {}}

@app.post("/api/queries")
def queries(body: dict):
    try:  # in your application, the rights of the signed-in user
        return Sales().answer(body, rights={"region": ["Bretagne", "Normandie"]})
    except QueryError as error:  # the body is not a batch of queries
        raise HTTPException(400, str(error))
```

## Streamlit

```bash
pip install "bi-components[streamlit]"
```

```python
import duckdb
from bi_components import MeasuresEngine
from bi_components.streamlit import dashboard

engine = MeasuresEngine("measures.yaml", duckdb.connect("sales.duckdb"))
html = '<bar-chart measure="revenue" by="country"></bar-chart>'  # a dashboard, written by a user or a model
dashboard(html, engine=engine, rights={"country": ["France"]}, height=600, key="sales")
```

`html` runs in a sandboxed frame, with no network: all it can do is ask queries, which `engine` answers with `rights` (`rights=None` reads every row). For an advanced use, `resolve_query=lambda spec: ...` answers instead of an engine. The JavaScript of the components is in the package: no CDN.

## What it holds

One line per object:

| Object | What it is for | The typical call |
|---|---|---|
| `Engine` | Answers the queries of the components, with the rights of the viewer. | `engine.answer(body, rights=...)` |
| `MeasuresEngine`, `CubeEngine`, `MetricFlowEngine`, `DbtSemanticLayerEngine` | The engines of the package: a file of measures on DuckDB, Cube, MetricFlow, the dbt Semantic Layer. | `MeasuresEngine("measures.yaml", db)` |
| `Measures` | A file of measures, read and checked. | `Measures.load("measures.yaml")` |
| `Artifact` | A dashboard (HTML): check it, render it into an email, cards, Excel or PNG. | `Artifact(html=h).validate(engine)`, `.render(engine, rights=...)` |
| `Plan`, `RenderResult` | The steps of a render, when you run the queries yourself. | `plan = artifact.plan(); plan.render(plan.answers(engine, rights=...))` |
| `Channel`, `Delivery` | Optional: sends a `RenderResult` to Slack, Teams, Google Chat or email. Stateless, no scheduling. | `result.send([Delivery("slack", SlackWebhook(url))])` |
| `ArtifactStore`, `ConversationStore`, `ResultStore` | Where the versions, the conversations and the results of `query_data` live (on files, in memory, or yours). | `store.save(Artifact(html=h, title="Sales"))` |
| `create_mcp_server` | The engine as MCP tools, for a model. | `create_mcp_server(engine, caller=lambda request: Caller(rights=None))` |
| `Caller` | Who sends a request: rights for the engine, user, stores of artifacts and skills. Made once per request by the host, given to every tool. | `Caller(rights=rights_of(user), user=user.email, artifacts=store)` |
| `Agent` | The loop of a model that calls these tools. | `await Agent(ask, server).turn(messages)` |
| `HtmlPrompt` | For a model without tools: the prompt, the HTML of its answer, the correction. | `HtmlPrompt.for_engine(engine).system()` |
| `streamlit.dashboard`, `streamlit.visual` | A sandboxed dashboard, or a frozen visual, in Streamlit. | `dashboard(html, engine=engine, rights=rights)` |

At the root of `bi_components`:

| Name | What it is |
|---|---|
| `Engine` | The base of every engine: `query(spec, *, rights, options=None)` and `capabilities()` to write, then `answer(batch, *, rights, limits=...)` (a request of `<source-api>`), `reference()` and `prompt_text()` (for a model). `rights` is opaque to the library, handed to the engine as it is: the engines of the package read `{dimension: allowed values}`, or `None` for every row; yours may read a user object or a token, and defines `rights_key(rights)`, the key of the results kept for them. |
| `MeasuresEngine(measures, connection)` | The engine of a [file of measures](https://unytics.io/bi-components/guides/measures-and-sql/#a-file-of-measures) (a path, a dict, or a `Measures`) on DuckDB. YAML needs `pip install "bi-components[yaml]"`. |
| `CubeEngine(url, api_secret=...)` | The same engine, on the measures of a [Cube](https://unytics.io/bi-components/reference/semantic-layers/#cube) server, through its REST API. No dependency. |
| `MetricFlowEngine(manifest, connection)` | The same engine, on the metrics of a dbt project (its folder or its semantic manifest): [MetricFlow](https://unytics.io/bi-components/reference/semantic-layers/#metricflow) computes them. Needs `pip install "bi-components[metricflow]"`. |
| `DbtSemanticLayerEngine(environment_id, token, measures=[...])` | The same engine, on the metrics of the [dbt Semantic Layer](https://unytics.io/bi-components/reference/semantic-layers/#dbt-semantic-layer) of a dbt account. The token stays on your server; the engine adds the rights of the viewer to each query and lets a page ask only the metrics of `measures=`. Needs `pip install "bi-components[dbt]"` (Python 3.13 at most). |
| `Measures.load("measures.yaml")` | Reads and checks a file of measures: `.dictionary` is for the validator, `.prompt_text()` for a model. |
| `Limits` | What an answer and a batch may hold: rows, bytes, queries. |
| `QueryError` | A refused query: a `ValueError` whose message is shown where the chart would be. |
| `Rights` | The type of `rights`: `Any`, whatever the host and its engine agree on (`{dimension: allowed values}` or `None` for the engines of the package). |
| `columns_for(spec, labels=..., formats=..., variations=..., variation_columns=False)` | The `columns` of the answer to a query, from the query alone: what an engine of your own returns next to its rows (`compile_sql` gives the SQL of the same query). For a comparison, `<m>_prev`, and `<m>_variation` with `variation_columns=True`, when the rows hold it. |
| `label_of(answer, column)`, `format_of(answer, column)` | The displayed name and the format of a column of an answer, for code that reads answers. |
| `check_answer(spec, answer)` | Checks an answer against its query as the components do (its `columns`), and raises a `ValueError` that says what to write. |
| `Artifact(html=..., title=...)` | A dashboard: `validate(engine)`, `outputs`, `render(engine, rights=...)` (an email, cards, Excel, PNG). |
| `ArtifactStore`, `FileSystemArtifactStore`, `MemoryArtifactStore` | Where the versions of the artifacts are kept: `save(artifact)`, `get`, `versions`, `list` give `Artifact`s. |
| `Conversation`, `ConversationStore`, `FileSystemConversationStore`, `MemoryConversationStore` | Where the conversations are kept. |
| `ResultStore`, `MemoryResultStore` | Where the results of `query_data` (the MCP tools) are kept. |
| `Skill`, `SkillStore`, `FileSystemSkillStore`, `MemorySkillStore`, `LayeredSkillStore` | Skills, markdown documents that teach the model a kind of analysis, read by id; a `LayeredSkillStore` reads read-only layers, then a writable one. |
| `Caller` | Who sends a request (`rights`, `user`, `artifacts`, `skills`, `context`), for `create_mcp_server` and `create_chat_app`: the host gives `caller(request)`. |
| `static_dir()` | The folder (a `Path`) of the JavaScript library the package carries, at its version: `app.mount("/bi", StaticFiles(directory=static_dir()))`, then `<script src="/bi/bi-components.js">`. |

The rest is public in its module: `bi_components.spec` (`sanitize_spec`, `restrict_filters`), `bi_components.sql` (`compile_sql`, `check_expression`, `check_table_spec`), `bi_components.contract` (`build_capabilities`), `bi_components.engine_layer` (`EngineLayer`), `bi_components.views` (`ViewRegistry`), `bi_components.prompt` (`HtmlPrompt`), `bi_components.outputs`, `bi_components.channels`, `bi_components.mcp` (`create_mcp_server`, `HostTool`), `bi_components.errors` (`Forbidden`, `NotFound`, `Invalid`...), `bi_components.agent` (`Agent`), `bi_components.testing` (`recorded_model`), `bi_components.streamlit`. What is not in the `__all__` of its module, or starts with `_`, is private and may change.

Rendering never touches the network. `bi_components.channels` is an optional brick that sends: stateless, no scheduling.

A refused query raises `bi_components.QueryError`, a `ValueError`. Its message is written for the author of the dashboard: `Engine.answer` shows it where the chart would be. Any other exception is logged and answered with "Query failed". The outputs of a render (emails, cards) say "Query failed" for any failed query: the host reads the exceptions in `RenderResult.query_errors` and in the log.

`compile_sql` writes DuckDB SQL. For another database: `compile_sql(spec, tables=TABLES, check="ast", dialect="bigquery")`, with [sqlglot](https://github.com/tobymao/sqlglot) installed (`pip install "bi-components[sqlglot]"`). The expressions are still read as DuckDB.

## The same rules as the JavaScript

`sanitize_spec`, `restrict_filters` and `compile_sql` are ports of `sanitizeSpec`, `restrictFilters` and `compileSQL`, in [`src/connectors/`](https://github.com/unytics/bi-components/tree/main/src/connectors) of the repository. The test cases are data, in [`tests/fixtures/`](https://github.com/unytics/bi-components/tree/main/tests/fixtures): both languages read the same files, so the same query gives the same SQL, or is refused with the same message.

Three things differ, on purpose:

- A named query (`{"contract": 2, "mode": "named", "name": "top"}`) keeps the filters and the period sent with it, once checked. In JavaScript they come from the Host, which holds the selection of the viewer; a server holds none. Give `state=` to get the JavaScript behaviour.
- A table-mode query written by hand with a wrong type (`"measures": "sum(x)"` instead of a list) is refused with a `QueryError`. The JavaScript stops on a `TypeError`, or reads the text letter by letter.
- `restrict_filters` also takes a tuple or a set of allowed values.

## Develop

From the root of the repository. The package carries `dist/bi-components.js` and `dist/bi-components-host.js`: build them first, the installation fails without them.

```bash
npm ci && npm run build
```

```bash
pip install "./python[duckdb,streamlit]"
```

```bash
python3 -m unittest discover python/tests
```

The tests of the checks and of the compiler need nothing installed. Those of the examples of this README are skipped without `fastapi`, `httpx` and `duckdb`.
