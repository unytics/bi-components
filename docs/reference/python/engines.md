# Engines and queries

`bi_components`, `bi_components.measures`, `.cube`, `.metricflow`, `.dbt_semantic_layer`, `.engine_layer`, `.views`, `.spec`, `.sql`, `.answer` and `.contract`: the engine that answers the queries of a page, and the checks it makes. Guides: [Your server](../../guides/your-server.md), [Semantic layers](../../guides/semantic-layers.md), [Measures and SQL](../../guides/measures-and-sql.md). The other pages of the [Python library](index.md): its layers, its objects and the [rights](index.md#rights) every path takes.

## Answer the queries of a page { #answer }

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/py-answer.svg"
<figcaption>Your endpoint knows the viewer; <code>engine.answer</code> checks each query, adds their rights and bounds the answer.</figcaption>
</figure>

### Your own engine { #fastapi-in-ten-lines }

A page with `<source-api url="/api/queries">` sends the queries of its components in one request. An engine answers them: `answer` calls its `query` for each of them, with the rights of the viewer. For data the engines of the package do not read, subclass `Engine`:

``` python
from fastapi import Depends, FastAPI
from bi_components import Engine, columns_for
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
        sql = compile_sql(spec, tables=TABLES, date_columns={"sales": "date"})
        return {"columns": columns_for(spec), "rows": run(sql), "meta": {}}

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
    def query(self, spec, *, rights, options=None) -> dict  # yours: {"columns", "rows", "meta"}
    def capabilities(self) -> dict                               # yours
    def rights_key(self, rights) -> str                          # yours when rights are not a dict or None
    def check_select(self, sql) -> None                          # optional: one SELECT for query_data
    def select(self, sql, *, rights) -> tuple[list[str], list[tuple]]  # optional
    def answer(self, batch, *, rights, limits=Limits(), options=None, on_event=None) -> dict
    def reference(self, *, setup=None, outputs=True, components=None) -> str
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

The base of every engine. Write `query(spec, *, rights, options=None) -> {"columns", "rows", "meta"}` (`columns_for(spec)` of `bi_components.answer` writes the columns of a query) and `capabilities() -> dict`; it gives `answer(batch, ...)` (a request of `<source-api>`, `{"answers": {id: answer}}`: it checks the `contract` of each query before `query` and writes it in each answer, so `query` returns no contract), `reference(*, setup=None, outputs=True)` and `prompt_text()` (the tags it accepts and its names, for a model), `dictionary` (the names, for the validator), `validation_options()` (what [`Artifact.validate(engine)`](artifacts.md#check-a-dashboard-before-you-show-it) gives the validator) and `Engine.schema(name)` (the JSON Schemas of the contract). Optional: `check_select(sql) -> None` (raises `QueryError`) and `select(sql, *, rights) -> (columns, rows)`, one `SELECT` for `query_data`. `rights_key(rights) -> str`: the key of the rights, required when they are neither a dict nor None. `rights`: see [Rights](#rights).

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

For named measures, `MeasuresEngine("measures.yaml", connection)` reads a [file of measures](../measures-file.md) (a path, a dict or a `Measures`) on DuckDB, and is an engine that makes all the [checks](#what-each-function-checks) and looks the names up in the file. `Measures.load(path_or_dict)` reads and checks a file of measures. `MeasuresEngine.combine(a, b)` of `bi_components.measures` answers with several files (a `CombinedEngine`).

## Rights { #rights }

``` python
# bi_components
Rights = Any                                   # whatever the host and its engine agree on
Engine.rights_key(self, rights) -> str         # the key of the rights: what results are bound to
```

Every path that reads data takes `rights`, a required keyword with no default: `engine.query`, `engine.answer`, `engine.select`, `plan.answers`, `artifact.render`, `streamlit.dashboard`, and for `create_mcp_server` and `create_chat_app` the `rights` of the [`Caller`](conversation.md#caller) that `caller(request)` gives for each request. The library carries them without reading them: it hands them to the engine, as they are, on every path. What they are is agreed between the host and its engine: a dict, a user object, a token.

**Whose rights.** Not always the viewer's: the rights a query runs with. A page sends those of who looks at it; a scheduled send runs with those of its owner, or renders once per recipient with each one's; a shared artifact may run with those of its author. Hence the name `rights`, not `viewer`.

**`rights_key`.** Where the library keeps or signs a result (the [`ResultStore`](artifacts.md#resultstore) of `query_data` and the names `q_...` of its results, the answers [`streamlit.dashboard`](streamlit.md) keeps between reruns), it binds it to `engine.rights_key(rights)`, never to the rights. These paths call it first, so an engine without the key it needs fails on its first query, with a `TypeError`. By default, `rights_key` gives a canonical text of None or a mapping (the same for the same rights in any order; None and `{}` alike), and refuses any other object: `TypeError("your engine receives rights of type User: define rights_key(rights) to give their cache key")`. It never falls back on `str(rights)` or `id(rights)`. The key you write must be:

| Rule | Why |
|---|---|
| Deterministic across processes and restarts | The names of results are HMACs that every instance sharing `result_secret` computes alike, and a `ResultStore` may be shared. Never `id()` or `hash()`. |
| Different for rights that may see different rows | Two callers with the same key share results. Equal for equal rights, or results are computed again for nothing. |
| Without a secret in clear | Result stores keep it and it is signed into the names: hash a token (`hashlib.sha256`), or give the stable id of the user and of their groups. |

``` python
class Warehouse(Engine):
    def query(self, spec, *, rights, options=None):   # rights: the User of your sign-in
        return run(spec, as_user=rights.id)              # the row access policies of the warehouse apply
    def rights_key(self, rights):
        return "user:" + rights.id
```

An engine that wraps others hands them the rights, and returns their key: `ViewsEngine` returns the key of the engine it wraps; `CombinedEngine` (`MeasuresEngine.combine`) the key of its engines, or their keys in order as a JSON list when they differ. Write yours the same way.

`None` means nothing to the library. The engines of the package read it as every row, written on purpose; an engine of yours decides, and may refuse it.

**The dimension-filter convention.** The engines of the package (`MeasuresEngine`, `CubeEngine`, `MetricFlowEngine`, `DbtSemanticLayerEngine`, and `ViewsEngine` for the tables its views read) take `rights` as `{dimension: [allowed values]}`, applied inside each engine with `restrict_filters`. A help for engines without security of their own, not a rule: a source with its own (Cube's security context, row access policies of a warehouse, row level security) expects an identity, and your engine passes it. With this convention, `rights=None` and `rights={}` read every row. A dimension with no value (`{"country": []}`) is refused ("Access denied"). A key that names no dimension of the engine (no column of the tables a view reads) is refused too, [`QueryError`](errors.md)`("Access denied: ...")`: a typo never reads every row. Anything but a mapping or None: `TypeError`. For `CubeEngine`, these filters add to Cube's own security, they do not replace it. `ViewsEngine` filters the tables a view reads by column: a table-mode query or a `SELECT` needs this convention, and other rights are refused there with a `TypeError`, while its other queries go to your engine with the rights as they came.

## Where a query comes from { #query-origin }

``` python
# bi_components
query_origin() -> QueryOrigin | None           # in the thread where your engine answers
QueryOrigin(kind, tool=None, artifact=None, version=None)   # frozen; .to_dict()
query_origin_set(origin)                       # a context manager, for a call of your own
```

To measure each query (duration, cache, user, and what sent it), your engine reads `query_origin()` in `query` or `select`: the library sets it around each call it serves, in the thread where the engine runs. The contract of `Engine` does not change, and `options` stays the options of the page (a cache key must not depend on where a query comes from).

| `kind` | Served by | `tool` | `artifact`, `version` |
|---|---|---|---|
| `"tool"` | a tool of the MCP server: `query_data`, `run_queries` (a Claude artifact), a [`HostTool`](conversation.md#caller) of yours | its name | None |
| `"page"` | `api/queries` of the chat app, [`streamlit.dashboard`](streamlit.md) | None | the saved artifact the page shows, when it says so |
| `"render"` | `artifact.render`, `plan.answers` (outputs, scheduled sends) | the tool that renders, if one does | the artifact rendered, with `artifact.render` |

None outside of a call of the library: your own endpoint sets it with `with query_origin_set(QueryOrigin("page")):`. The origin holds neither the rights nor the query: the engine has them. The artifact of a page is what the browser sends next to the queries (`{"queries": ..., "artifact": {"id", "version"}}`; the chat page sends the one of its panel, a malformed one is answered 400): use it for measures, never for access, which the rights decide.

``` python
class Measured(Engine):
    def query(self, spec, *, rights, options=None):
        origin, started = query_origin(), time.monotonic()
        try:
            return self.inner.query(spec, rights=rights, options=options)
        finally:
            log.info("query", extra={"ms": (time.monotonic() - started) * 1000, **(origin.to_dict() if origin else {})})
```

## CubeEngine, MetricFlowEngine, DbtSemanticLayerEngine { #semantic-layers }

``` python
# bi_components
CubeEngine(url, *, api_secret=None, token=None, security_context=None, ...) -> CubeEngine
CubeEngine.page_token(security_context=None, *, expires_in=900) -> dict
MetricFlowEngine(manifest, connection=None, *, params=None, dimensions=None,
                 named_queries=None, max_limit=10000, sql_client=None)
DbtSemanticLayerEngine(environment_id=None, token=None, host=None, *, measures=None, dimensions=None,
                       params=None, named_queries=None, saved_queries=True,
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

In JavaScript, `answerQuery(spec, engine, run)`, `planQueries(spec, engine, { period })` and `composeAnswer(plan, rows)` of `bi-components/engine-layer` take the same keys, in camelCase, and give the same queries and answers.

### A simple query

What `run` gets: a subset of the [QuerySpec](../query-contract.md#the-contract), with the sort written out. No comparison, no bins: those are the layer's.

| Field | |
|---|---|
| `role` | Why the layer asks it: `rows` (the period of the page), `compared` (the period compared with), `first_day` or `last_day`. |
| `measures` | Measures, by their names. When the layer adds up again, the parts of a ratio (`revenue`, `orders` for `avg_order_value`). Empty for the values of a dimension. |
| `dimensions` | Dimensions to group by. |
| `date_granularity` | `null`, or one grain: `day`, `week`, `month`, `quarter`, `year`. |
| `date_range` | `null`, or two days, both included. |
| `filters`, `params` | As your check left them, the rights of the viewer applied. |
| `order` | `[[column, "asc" \| "desc"]]`, by the names of the components; the time column by its name. `[]`: any order. |
| `limit` | A number, or `null`. |

The rows of `run` are named as the components name them: the time column of the engine, `time_column` (the first day of the period, as a date, or a text `YYYY-MM-DD` optionally followed by a time: `2026-03-01T00:00:00Z`), the dimensions, the measures. Numbers are numbers.

### The engine of the layer

The arguments of `EngineLayer`, a dict in Python or an object in JavaScript:

| Key | |
|---|---|
| `name` | In the messages: `My engine cannot answer a histogram (bins) with customers: ...`. |
| `time_column` | The name of the time column in the rows of `run` (`"date"`, `"metric_time"`). The answer has the periods in the column `date`, whatever it is. |
| `measures` | `{name: {parts, label, format}}`. `parts` says how a measure is added up again from smaller groups: `{"add": "sum"}` (sums and counts), `{"add": "min"}`, `{"add": "max"}`, or `{"ratio": [numerator, denominator]}`, two measures added up first. `null` when it cannot be: distinct counts, averages, percentiles, cumulative measures. |
| `dimensions` | `{name: {label}}`. |
| `row_limit` | The most rows of one query the layer adds up again (`null`: no limit). A query that reaches it is refused, never cut. |
| `ratio_hint` | Text added to the refusal, where your engine says how to declare a ratio: `" (meta.ratio)"` for Cube, `" (parts in measures=)"` for the dbt Semantic Layer. |
| `native` | What your engine does itself. `{"comparisons": ["retail_445"]}`: those comparisons are sent in the simple query (`period_comparison_method`), and its rows give `<measure>_prev`, and `<measure>_variation` if it computes it (shown as it is, on its own base); the layer adds `<measure>_variation` when it is missing. `{"bins": true}`: `bins` is sent, and the rows hold the start of each bin. |
| `values_measure` | For an engine that cannot group without a measure: the measure asked for the values of a dimension, then dropped. |

`label` and `format` go to the `label` and `format` of each column of the answer.

### What the layer does

- **A comparison** (`compare="year"`): a second query on the period compared with, as the [comparison methods](../query-contract.md#comparison-methods) define it (`yoy`, `mom`, `prev_period`, `yoy_364`). Its rows are moved onto the current period and joined on the columns: `revenue_prev`, `revenue_variation`, the columns of role `previous` and `variation` of `revenue`.
- **A comparison whose periods do not match**: a week a year before does not start on a Monday, a month before a quarter is not a quarter. The period compared with is asked by day, and its days are added up again into the periods of the query, from `parts`. A measure without `parts` is refused, before any query.
- **Several days compared with one day**: by day, `mom` moves 30 and 31 March both onto 30 April, and `yoy` moves 28 and 29 February 2024 both onto 28 February 2025. The rows of those days are added up again from `parts`, as the measures engine does: their sum, their minimum or maximum, a ratio of their summed parts. A measure without `parts` (a distinct count) cannot be added up: the layer asks it again for those days together, one more `compared` query for each such day (no `date_granularity`, a `date_range` of two to four days), and gives that value. It is the number the measures engine computes: 4 customers over 30 and 31 March, not 2 + 3 when one customer bought on both days. The value of one of the days, or of the last one, would be a number no engine gives; an empty value would hide a day the engine can answer. Mom by day finds about five such days a year, yoy one each leap year; beyond 31 in one query, the query is refused, before any query: ask for a shorter period.
- **A comparison without a period**: the first and last days of the data first (with the filters), then the whole data and the period before it.
- **A histogram** (`bins`): the values of the dimension, cut into bins and added up again.
- **The order** of the [measures engine](../measures-file.md): by `sort_by`, else the time, else the first dimension, then by the other columns, missing values last. Then the limit.
- **`columns`**: the periods in `date`, the labels and formats of the measures and dimensions, the columns of role `previous` and `variation`, `bin_width` on the dimension of a histogram.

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

## columns_for, check_answer, label_of, format_of { #answer-helpers }

``` python
# bi_components (and bi_components.answer)
columns_for(spec, *, labels=None, formats=None, variations=None) -> list[dict]
check_answer(spec, answer) -> answer
label_of(answer, column) -> str
format_of(answer, column, attr_format=None) -> str | None
```

An [answer of the contract](../query-contract.md#the-answer) describes its rows in `columns`. For an engine of your own:

| Function | |
|---|---|
| `columns_for(spec, labels=..., formats=..., variations=..., variation_columns=False)` | The `columns` of the answer to a query, from the query alone, as `compile_sql` selects them: `date` first with `date_granularity`, then the dimensions, the attributes, the breakdown, the measures. Each option is keyed by name: `labels={"revenue": "Revenue"}`, `formats={"revenue": "eur"}`, `variations={"placement_rate": "absolute"}`. An alias (`sum(ca) as CA`) is the label of its column, a measure of a `normalized` query is `pct`, `bins` gives `bin_width`. With `period_comparison_method`, each measure also gets `<m>_prev` (role `previous`), and `<m>_variation` (role `variation`) with `variation_columns=True`, when your rows hold it (without it, the components compute the variation from the previous value). `columnsFor` of `src/answer.js` gives the same output. |
| `check_answer(spec, answer)` | Checks an answer against its query as the components do: `columns` present, no key of `meta` of contract 1, a column for each name of the query, `date` for a time series, each `role` with the `of` of a measure, no key of a row outside `columns`. Raises a `ValueError` that says what to write; returns the answer. `engine.answer` calls it on each answer of `query`. |
| `label_of(answer, column)`, `format_of(answer, column)` | The displayed name of a column (its `label`, else its name) and its format (`None` when none is said; a variation column: `pct` for a ratio, the format of its measure when absolute), for code that reads answers. |

`query` may also return the rows alone, a list: `engine.answer` gives them the `columns_for(spec)` of their query (in mode `named`, the keys of the rows).

## What each function checks { #what-each-function-checks }

A page runs in the browser of a visitor: anyone can send your endpoint any query. A refused query raises [`bi_components.QueryError`](errors.md), a `ValueError`, with a message written for the author of the dashboard.

Three row limits, each in its place: `sanitize_spec(max_limit=...)` (and `max_limit=` of each engine) bounds the `limit` a query may ask (10,000); `row_limit=` of `CubeEngine`, `DbtSemanticLayerEngine` and `EngineLayer` bounds the rows the engine fetches from the semantic layer before it finishes a query itself (50,000); `Limits(max_rows=...)` of `answer` bounds the rows of one answer sent to the browser (2,000).

| Function | It checks | It leaves to you |
|---|---|---|
| `sanitize_spec(raw, max_limit=10000)` | The shape of the query: its `contract` (`2`, kept in the copy; another one, or none, is refused), a known `mode`, lists of at most 50 names, filter values that are plain and short, dates as `YYYY-MM-DD`, a `limit` between 1 and `max_limit`, a sort on a column of the query (or `date` with `date_granularity`), no name `date` beside a granularity, `bins` on one dimension of the query with a width above 0. Unknown fields are dropped. In table mode: a plain table name, and expressions with no statement, sub-query, comment or unsafe function. | Which measures, dimensions, tables and named queries exist. |
| `restrict_filters(filters, rights, *, dimensions=None)` | Row-level security, `rights` as `{"region": [...]}`. The values asked are intersected with the allowed ones, so a click on an allowed value still narrows the result. A condition (`{"between": [a, b]}`, `{"contains": "text"}`) on a limited dimension becomes the allowed values that pass it. Refused: only values outside the allowed ones, or a user allowed nothing (an empty list never means "no restriction"); with `dimensions`, the names your engine knows, a right on any other name. | Who the user is, and what they may see. |
| `compile_sql(spec, tables=..., date_columns=..., check="words", dialect="duckdb")` | With `tables`: the table is one of them, and every word of every expression is one of its columns or a safe function. With `check="ast"` as well: each expression, read as a syntax tree, holds only columns of the table, literals, operators and safe functions, and the whole statement reads that table only ([details](#the-check-on-the-syntax-tree)). Values are written as escaped literals. `bins` (a [histogram](../query-contract.md#a-histogram)) groups its dimension by `floor(x / width) * width`. `dialect` writes the SQL for another database. | Running the SQL. Without `tables` nothing is checked: only for queries your own code wrote. |
| `engine.answer(body, *, rights, limits=Limits(), on_event=None)` | The body is a batch, of at most `limits.max_queries` queries (100). Each answer says `"contract": 2`; a query of another contract, or without one, is answered with an error that says what to update. A `QueryError` raised by `query` becomes the error of that query alone, its message shown. Any other exception (a plain `ValueError` too) is logged (logger `bi_components`) and answered with "Query failed": its detail never reaches the browser. An answer of more than `max_rows` rows (2,000) or `max_bytes` (256 KB) is refused, and so is each answer past `max_batch_bytes` (1 MB) for the batch. Dates and `Decimal` values are made plain for JSON; each answer gets `meta.computed_at`. `on_event` is called after each query, answered or refused, with its names and duration, never its rows: see [Observability](../evals.md#observability). | The HTTP layer: `answer` takes a `dict` and returns one. Answer a `QueryError` it raises itself (not a batch) with a 400. |

Other arguments of `sanitize_spec`: `comparisons` (the values of `compare` you know), `values_measure` (a measure to add when a filter asks for the values of a dimension), and `sanitize_params`, a function that gets the [`param-*` attributes](../query-contract.md#your-own-parameters) and returns those to keep. Without it they are dropped.

`answer` also answers `{"mode": "capabilities"}` with `capabilities()`, what your engine accepts, built by `bi_components.contract.build_capabilities(modes=[...], comparisons=[...], dictionary=..., tables=..., params=...)`, which checks the shape; `answer` adds the `contract` of the answer (`CONTRACT`, `2`): see [Capabilities](../query-contract.md#capabilities). `bi_components.comparisons` has the four comparison methods of the library, `COMPARISON_METHODS` (each with its label), and `comparison_range(method, (start, end))`, the period a period compares with: see [Comparison methods](../query-contract.md#comparison-methods). The JSON Schemas of the contract are in the package: `Engine.schema("query-spec")`, `Engine.schema("answer")` and `Engine.schema("answers")`.

The parts of these functions are public in their modules: `sanitize_spec` and `restrict_filters` in `bi_components.spec`; `compile_sql`, `check_table_spec(spec, tables=None, *, check="words")` and `check_expression(expression, columns=None, *, check="words")` in `bi_components.sql`. Without `tables` or `columns`, the two `check_*` check only the shape of the query or the words of the expression; with them, the names too.

`check="ast"` and `dialect` need [sqlglot](https://github.com/tobymao/sqlglot): `pip install "bi-components[sqlglot]"`. Without it the word check works as before, and either option raises an `ImportError` that says what to install. Use `check="ast"` whenever your engine runs SQL expressions sent by a page.

### The check on the syntax tree

The word check reads an expression as a list of words: each must be a column of the table or a safe word. The check on the syntax tree reads it as the database does, and allows only:

- the columns of the table of the query, with no table before them (`revenue`, `"revenue"`; not `other.revenue`);
- literals and operators: numbers, strings, `date '2026-01-01'`, `interval 1 day`, arithmetic, comparisons, `and`, `or`, `in (...)`, `between`, `like`, `||`, `case`, a cast to a plain type;
- the functions the word check allows: `sum`, `count`, `round`, `coalesce`, `date_trunc`, `strftime`, `lower`... One list for both checks.

Anything else is refused, however it is written or nested. Most hostile expressions are already refused by their words (`select`, `read_csv`, a comment). The tree also sees what words cannot:

| Expression, on a table with the columns `revenue`, `country`, `getvariable` | Refused with |
|---|---|
| `getvariable('key')`: a column name, called | `Forbidden function "getvariable" in expression: …` |
| `revenue::int[]` | `Forbidden type "INT[]" in expression: …` |
| `revenue[1]`, `[revenue, country]` | `Lists, structs and indexes are not allowed in expression: …` |
| `revenue -> 'key'` | `JSON operators (->, ->>) are not allowed in expression: …` |
| `revenue.country` | `Only the columns of the table are allowed, not "revenue.country", in expression: …` |
| `revenue country` | `An alias is only allowed at the end, as in "sum(revenue) as total" in expression: …` |

The messages are written for the author of the dashboard: a model that gets one back corrects its expression.

`compile_sql` runs the check on the syntax tree after the word check, never instead of it: a query passes both. The two read the text in different ways, so an expression one of them misreads is refused by the other. Then `compile_sql` reads the whole statement again, and refuses it if it reads another table than the one of the query. `check_expression(expression, columns, check="ast")` of `bi_components.sql` checks one expression, on its words and its tree, for an engine that builds its SQL itself.

### Another database than DuckDB

`compile_sql` writes DuckDB SQL. For another database, give its dialect, any dialect of [sqlglot](https://github.com/tobymao/sqlglot):

``` python
sql = compile_sql(spec, tables=TABLES, check="ast", dialect="bigquery")
```

The expressions are still read as DuckDB, the language of the library: the dashboards do not change with the database, and an engine that runs on several databases keeps one set. With `check="ast"`, the SQL is written from the syntax tree that was checked. `pip install "bi-components[sqlglot]"` first.

### The same rules as the JavaScript

`sanitize_spec`, `restrict_filters`, `compile_sql` and `Artifact.validate` (of `bi_components.spec`, `.sql` and `bi_components`) are ports of `sanitizeSpec`, `restrictFilters`, `compileSQL` and `validateDashboard`, which a JavaScript Host or a Node server uses. The test cases are data, in [`tests/fixtures/`](https://github.com/unytics/bi-components/tree/main/tests/fixtures), read by both test suites: the same query gives the same SQL, or is refused with the same message, and the same dashboard gets the same errors.

One difference matters. A named query (`dashboard.query('category_mix')`) arrives with the filters and the period of the page. In JavaScript the Host replaces them with the selection it holds; a server holds none, so `sanitize_spec` checks and keeps the ones it received. They only narrow a result: the rights of the user are yours to add, as for any query.
