# Engines and queries

`bi_components`, `bi_components.measures`, `.cube`, `.metricflow`, `.dbt_semantic_layer`, `.engine_layer`, `.views`, `.spec`, `.sql` and `.contract`: the engine that answers the queries of a page, and the checks it makes. Guides: [Your server](../../guides/your-server.md), [Semantic layers](../../guides/semantic-layers.md), [Measures and SQL](../../guides/measures-and-sql.md). The other pages of the [Python library](index.md): its layers, its objects and the [rights](index.md#rights) every path takes.

## Answer the queries of a page { #answer }

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/py-answer.svg"
<figcaption>Your endpoint knows the viewer; <code>engine.answer</code> checks each query, adds their rights and bounds the answer.</figcaption>
</figure>

### Your own engine { #fastapi-in-ten-lines }

A page with `<source-api url="/api/queries">` sends the queries of its components in one request. An engine answers them: `answer` calls its `query` for each of them, with the rights of the viewer. For data the engines of the package do not read, subclass `Engine`:

``` python
from fastapi import Depends, FastAPI
from bi_components import Engine
from bi_components.contract import build_capabilities
from bi_components.spec import restrict_filters, sanitize_spec
from bi_components.sql import compile_sql

TABLES = {"sales": ["date", "region", "revenue"]}

class Sales(Engine):
    def capabilities(self):
        return build_capabilities(modes=["table"], tables=TABLES)

    def query(self, spec, *, rights, options=None):
        spec = sanitize_spec(spec, max_limit=5000)
        spec["filters"] = restrict_filters(spec["filters"], rights, dimensions=["region"])
        return {"rows": run(compile_sql(spec, tables=TABLES, date_columns={"sales": "date"})), "meta": {}}

app = FastAPI()

@app.post("/api/queries")
def queries(body: dict, user=Depends(current_user)):
    return Sales().answer(body, rights={"region": user.regions})
```

`run` and `current_user` are yours: `run` sends the SQL to your database and returns a list of rows, each a `dict`; `current_user` is the dependency of your sign-in. A complete server, with DuckDB, is in the [README of the package](https://github.com/unytics/bi-components/tree/main/python#your-own-engine).

This endpoint answers the components written with `table="sales"` (SQL expressions). For named measures (`measure="revenue"`), the engine of the package is written: `MeasuresEngine("measures.yaml", connection)` ([below](#measuresengine)), or `CubeEngine`, `MetricFlowEngine`, `DbtSemanticLayerEngine` ([below](#semantic-layers); guide: [Your server](../../guides/your-server.md)).

## Engine { #engine }

``` python
# bi_components
class Engine:
    def query(self, spec, *, rights, options=None) -> dict  # yours: {"rows", "meta"}
    def capabilities(self) -> dict                               # yours
    def check_select(self, sql) -> None                          # optional: one SELECT for query_data
    def select(self, sql, *, rights) -> tuple[list[str], list[tuple]]  # optional
    def answer(self, batch, *, rights, limits=Limits(), options=None, on_event=None) -> dict
    def reference(self, *, setup=None, outputs=True) -> str
    def prompt_text(self) -> str
    def validation_options(self) -> dict                         # what Artifact.validate(engine) gives the validator
    dictionary: dict
    @staticmethod
    def schema(name) -> dict
```

``` python
answers = engine.answer(body, rights={"region": ["West"]})   # {"answers": {id: answer}}
system = engine.reference(setup="sandbox") + engine.prompt_text()
```

The base of every engine. Write `query(spec, *, rights, options=None) -> {"rows", "meta"}` and `capabilities() -> dict`; it gives `answer(batch, ...)` (a request of `<source-api>`, `{"answers": {id: answer}}`), `reference(*, setup=None, outputs=True)` and `prompt_text()` (the tags it accepts and its names, for a model), `dictionary` (the names, for the validator), `validation_options()` (what [`Artifact.validate(engine)`](artifacts.md#check-a-dashboard-before-you-show-it) gives the validator) and `Engine.schema(name)` (the JSON Schemas of the contract). Optional: `check_select(sql) -> None` (raises `QueryError`) and `select(sql, *, rights) -> (columns, rows)`, one `SELECT` for `query_data`. `rights`: see [Rights](index.md#rights).

Every engine of the package is a subclass of `Engine` (`MeasuresEngine` in `bi_components.measures`, `CubeEngine`, `MetricFlowEngine`, `DbtSemanticLayerEngine`), made by its class: subclass one to change a step. The contract: [Query contract](../query-contract.md).

## Limits { #limits }

``` python
# bi_components; None: no limit
Limits(max_rows=2000, max_bytes=262144, max_batch_bytes=1048576, max_queries=100)
```

``` python
engine.answer(body, rights=rights, limits=Limits(max_rows=10_000))
```

What one answer and a batch may hold: `max_rows` (2,000), `max_bytes` (256 KB), `max_batch_bytes` (1 MB), `max_queries` (100); `None`: no limit.

## MeasuresEngine, Measures { #measuresengine }

``` python
# bi_components
MeasuresEngine(measures, connection, *, max_limit=10000, named_queries=None) -> MeasuresEngine
Measures.load(path_or_dict) -> Measures  # dictionary, capabilities(), prompt_text()
# bi_components.measures
MeasuresEngine.combine(*engines) -> CombinedEngine
```

``` python
engine = MeasuresEngine("measures.yaml", duckdb.connect("sales.duckdb"))
```

For named measures, `MeasuresEngine("measures.yaml", connection)` reads a [file of measures](../../guides/measures-and-sql.md#a-file-of-measures) (a path, a dict or a `Measures`) on DuckDB, and is an engine that makes all the [checks](#what-each-function-checks) and looks the names up in the file. `Measures.load(path_or_dict)` reads and checks a file of measures. `MeasuresEngine.combine(a, b)` of `bi_components.measures` answers with several files (a `CombinedEngine`).

## CubeEngine, MetricFlowEngine, DbtSemanticLayerEngine { #semantic-layers }

``` python
# bi_components
CubeEngine(url, *, api_secret=None, token=None, security_context=None, ...) -> CubeEngine
CubeEngine.page_token(security_context=None, *, expires_in=900) -> dict
MetricFlowEngine(manifest, connection=None, *, time_column="date", params=None, dimensions=None,
                 named_queries=None, max_limit=10000, sql_client=None)
DbtSemanticLayerEngine(environment_id=None, token=None, host=None, *, measures=None, dimensions=None,
                       time_column="date", params=None, named_queries=None, saved_queries=True,
                       dialect=None, max_limit=10000, row_limit=50000, timeout=60, transport=None)
```

``` python
engine = CubeEngine("https://cube.example.com", api_secret=os.environ["CUBEJS_API_SECRET"])
token = engine.page_token({"region": "West"})  # for a page that calls Cube itself
```

When the measures are dbt metrics, `MetricFlowEngine(dbt_project, connection)` makes the same checks and lets [MetricFlow](../semantic-layers.md#metricflow) compute them: `pip install "bi-components[metricflow]"`. When they are in Cube, `CubeEngine(url, api_secret=...)` makes the same checks and sends each query to [Cube](../semantic-layers.md#cube), through its REST API. When they are in dbt Cloud, `DbtSemanticLayerEngine(environment_id=..., token=...)` makes the same checks and sends each query to the [dbt Semantic Layer](../semantic-layers.md#dbt-semantic-layer): `pip install "bi-components[dbt]"`. The last two are imported when first used: their extras are optional. Their options: [Semantic layers](../semantic-layers.md).

## EngineLayer { #enginelayer }

``` python
# bi_components.engine_layer
EngineLayer(*, time_column, measures, dimensions=None, row_limit=None, ratio_hint=None, native=None,
            values_measure=None, name=None)
    def query(self, spec, run) -> dict  # plan, run the simple queries, compose
    def plan(self, spec, period=...) -> dict  # period: the [first, last] days of the data, once known
    def compose(self, plan, rows) -> dict
```

``` python
LAYER = EngineLayer(name="My engine", time_column="date",
                    measures=MEASURES, dimensions=DIMENSIONS)
return LAYER.query(spec, run=my_api)  # my_api(simple_query) returns its rows
```

For another semantic layer, [write a connector](../../guides/write-a-connector.md): it translates simple queries, and `EngineLayer` answers the rest.

## ViewRegistry, ViewsEngine { #views }

``` python
# bi_components.views
ViewRegistry(tables, *, secret, dialect="duckdb", describe=None, max_views=8, max_sql=20000)
ViewRegistry.for_duckdb(connection, tables, *, secret, **options) -> ViewRegistry
    def check_sql(self, sql, *, name="") -> dict
    def capabilities(self) -> dict  # capabilities.views
    def engine(self, engine, connection, *, max_limit=10000) -> ViewsEngine
extract_views(html) -> tuple[str, list[dict]]  # the dashboard without its views, and the views
```

``` python
tables = {"orders": ["date", "country", "amount"]}
registry = ViewRegistry.for_duckdb(connection, tables, secret=SECRET)
engine = registry.engine(MeasuresEngine("measures.yaml", connection), connection)
answer = engine.query(spec, rights=rights, options={"views": token})  # the token of the views of the page
```

`bi_components.views` checks and runs the [views a model writes](../../guides/measures-and-sql.md#views-written-by-the-model) (`<source-view>`, opt-in): `ViewRegistry(tables, secret=..., dialect=..., describe=...)` checks them on their syntax tree and signs them (`ViewRegistry.for_duckdb(connection, tables, secret=...)` on DuckDB: the columns of each view read by the database), `registry.engine(engine, connection)` (a `ViewsEngine`) answers `table="name"` with them, the token of the views given as `options={"views": token}`, and sends every other query to your engine, `extract_views(html)` takes them out of a dashboard (a tuple: the dashboard without them, and the list of views), and `registry.check_sql(sql)` checks one SELECT as a view. A refused view raises [`ViewError`](errors.md), whose `code` is the one of the validator (`view-not-select`, `view-table`...). It needs sqlglot.

## What each function checks { #what-each-function-checks }

A page runs in the browser of a visitor: anyone can send your endpoint any query. A refused query raises [`bi_components.QueryError`](errors.md), a `ValueError`, with a message written for the author of the dashboard.

Three row limits, each in its place: `sanitize_spec(max_limit=...)` (and `max_limit=` of each engine) bounds the `limit` a query may ask (10,000); `row_limit=` of `CubeEngine`, `DbtSemanticLayerEngine` and `EngineLayer` bounds the rows the engine fetches from the semantic layer before it finishes a query itself (50,000); `Limits(max_rows=...)` of `answer` bounds the rows of one answer sent to the browser (2,000).

| Function | It checks | It leaves to you |
|---|---|---|
| `sanitize_spec(raw, max_limit=10000)` | The shape of the query: a known `mode`, lists of at most 50 names, filter values that are plain and short, dates as `YYYY-MM-DD`, a `limit` between 1 and `max_limit`, a sort on a column of the query, `bins` on one dimension of the query with a width above 0. Unknown fields are dropped. In table mode: a plain table name, and expressions with no statement, sub-query, comment or unsafe function. | Which measures, dimensions, tables and named queries exist. |
| `restrict_filters(filters, rights, *, dimensions=None)` | Row-level security, `rights` as `{"region": [...]}`. The values asked are intersected with the allowed ones, so a click on an allowed value still narrows the result. A condition (`{"between": [a, b]}`, `{"contains": "text"}`) on a limited dimension becomes the allowed values that pass it. Refused: only values outside the allowed ones, or a user allowed nothing (an empty list never means "no restriction"); with `dimensions`, the names your engine knows, a right on any other name. | Who the user is, and what they may see. |
| `compile_sql(spec, tables=..., date_columns=..., check="words", dialect="duckdb")` | With `tables`: the table is one of them, and every word of every expression is one of its columns or a safe function. With `check="ast"` as well: each expression, read as a syntax tree, holds only columns of the table, literals, operators and safe functions, and the whole statement reads that table only ([details](../../guides/measures-and-sql.md#the-check-on-the-syntax-tree)). Values are written as escaped literals. `bins` (a [histogram](../query-contract.md#a-histogram)) groups its dimension by `floor(x / width) * width`. `dialect` writes the SQL for another database. | Running the SQL. Without `tables` nothing is checked: only for queries your own code wrote. |
| `engine.answer(body, *, rights, limits=Limits(), on_event=None)` | The body is a batch, of at most `limits.max_queries` queries (100). A `QueryError` raised by `query` becomes the error of that query alone, its message shown. Any other exception (a plain `ValueError` too) is logged (logger `bi_components`) and answered with "Query failed": its detail never reaches the browser. An answer of more than `max_rows` rows (2,000) or `max_bytes` (256 KB) is refused, and so is each answer past `max_batch_bytes` (1 MB) for the batch. Dates and `Decimal` values are made plain for JSON; each answer gets `meta.computed_at`. `on_event` is called after each query, answered or refused, with its names and duration, never its rows: see [Observability](../evals.md#observability). | The HTTP layer: `answer` takes a `dict` and returns one. Answer a `QueryError` it raises itself (not a batch) with a 400. |

Other arguments of `sanitize_spec`: `comparisons` (the values of `compare` you know), `time_column` (the name of the time column of a time series, `"date"`), `values_measure` (a measure to add when a filter asks for the values of a dimension), and `sanitize_params`, a function that gets the [`param-*` attributes](../query-contract.md#your-own-parameters) and returns those to keep. Without it they are dropped.

`answer` also answers `{"mode": "capabilities"}` with `capabilities()`, what your engine accepts, built by `bi_components.contract.build_capabilities(modes=[...], comparisons=[...], dictionary=..., tables=..., params=...)`, which checks the shape and adds `contract`, the version of the contract (`CONTRACT`, `"1"`): see [The contract](../query-contract.md#capabilities). `bi_components.comparisons` has the four comparison methods of the library, `COMPARISON_METHODS` (each with its label), and `comparison_range(method, (start, end))`, the period a period compares with: see [Comparison methods](../query-contract.md#comparison-methods). The JSON Schemas of the contract are in the package: `Engine.schema("query-spec")`, `Engine.schema("answer")` and `Engine.schema("answers")`.

The parts of these functions are public in their modules: `sanitize_spec` and `restrict_filters` in `bi_components.spec`; `compile_sql`, `check_table_spec(spec, tables=None)` and `check_expression(expression, columns=None)` in `bi_components.sql`. Without `tables` or `columns`, the two `check_*` check only the shape of the query or the words of the expression; with them, the names too.

`check="ast"` and `dialect` need [sqlglot](https://github.com/tobymao/sqlglot): `pip install "bi-components[sqlglot]"`. Without it the word check works as before, and either option raises an `ImportError` that says what to install. Use `check="ast"` whenever your engine runs SQL expressions sent by a page.

### Another database than DuckDB

`compile_sql` writes DuckDB SQL. For another database, give its dialect, any dialect of [sqlglot](https://github.com/tobymao/sqlglot):

``` python
sql = compile_sql(spec, tables=TABLES, check="ast", dialect="bigquery")
```

The expressions are still read as DuckDB, the language of the library: the dashboards do not change with the database, and an engine that runs on several databases keeps one set. With `check="ast"`, the SQL is written from the syntax tree that was checked. `pip install "bi-components[sqlglot]"` first.

### The same rules as the JavaScript

`sanitize_spec`, `restrict_filters`, `compile_sql` and `Artifact.validate` (of `bi_components.spec`, `.sql` and `bi_components`) are ports of `sanitizeSpec`, `restrictFilters`, `compileSQL` and `validateDashboard`, which a JavaScript Host or a Node server uses. The test cases are data, in [`tests/fixtures/`](https://github.com/unytics/bi-components/tree/main/tests/fixtures), read by both test suites: the same query gives the same SQL, or is refused with the same message, and the same dashboard gets the same errors.

One difference matters. A named query (`dashboard.query('category_mix')`) arrives with the filters and the period of the page. In JavaScript the Host replaces them with the selection it holds; a server holds none, so `sanitize_spec` checks and keeps the ones it received. They only narrow a result: the rights of the user are yours to add, as for any query.
