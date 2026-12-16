# Python, FastAPI, Streamlit

The guide: [In your app](../guides/in-your-app.md). This page holds the detail: the package in layers, its objects, one diagram per path through them, then [every object, one by one](#every-object).

BI Components run in the browser. A Python application answers their queries, and the Python package does the part every application repeats: it checks each query, applies the rights of the user, compiles SQL expressions, renders the outputs of a dashboard, serves its tools to a model, and shows sandboxed dashboards in Streamlit.

``` bash
pip install bi-components
```

It has no dependency, and needs Python 3.10 or later (3.11 for the extras `mcp` and `chat`, which FastMCP needs). Each engine and integration has its extra (`pip install "bi-components[duckdb]"`, `[mcp]`, `[chat]`, `[sqlglot]`...): without it, the import says what to install. The package is typed (`py.typed`).

## Hello world { #hello-world }

A file of measures on DuckDB is an engine: it checks a dashboard, and answers its queries with the rights of the viewer.

```python
import duckdb
from bi_components import Artifact, MeasuresEngine

db = duckdb.connect()
db.execute("create table sales as select * from (values (date '2026-01-05', 'France', 120.0), (date '2026-01-06', 'Spain', 80.0)) t(date, country, revenue)")
engine = MeasuresEngine({"version": 1, "table": "sales", "time_column": "date",
                        "dimensions": [{"name": "country"}],
                        "measures": [{"name": "revenue", "sql": "sum(revenue)", "format": "eur"}]}, db)

print(Artifact(html='<bar-chart measure="revenue" by="country"></bar-chart>').validate(engine)["ok"])  # True
print(engine.answer({"queries": {"q1": {"mode": "semantic", "measures": ["revenue"], "dimensions": ["country"]}}},
                    rights={"country": ["France"]}))  # France only: the rights of the viewer
```

A page with `<source-api url="/api/queries">` sends the queries of its components in one request. With FastAPI, the endpoint is four lines; `rights_of` is yours, the rights of the signed-in user:

```python
@app.post("/api/queries")
def queries(body: dict):
    return engine.answer(body, rights=rights_of(current_user()))
```

Both server-side setups use the package:

| Setup | In Python you write | Example |
|---|---|---|
| [B · Your server](../guides/your-server.md) | One endpoint that answers batches of queries | [A dashboard on a FastAPI backend](../examples/fastapi-direct.md) |
| [2 · A model in your app](../guides/model-in-your-app.md) | The same endpoint and a page that calls `embedDashboard`, or one call in a Streamlit app | The [playground](https://unytics.io/bi-components/examples/playground/), on FastAPI, or one call in the [Streamlit example](https://unytics.io/bi-components/examples/streamlit/) |

## The package, in layers { #layers }

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/py-layers.svg"
<figcaption>Your engine, in the tint, is the one piece every path goes through.</figcaption>
</figure>

| Layer | Modules | What it gives | Guide |
|---|---|---|---|
| Integrations | `bi_components.streamlit`, `.chat`, `.testing` | `dashboard` and `visual` in Streamlit, `create_chat_app` (the chat kit, served), `recorded_model` (a model with no key) | [In your app](../guides/in-your-app.md), [Chat kit](../guides/chat-kit.md) |
| Conversation and agent | `bi_components.agent`, `.prompt` | `Agent` (the loop: `turn`, `stream` as events, `turn_sync`), `Turn`, `sse`; `HtmlPrompt`, for a model without tools | [Generative AI](../guides/generative-ai.md) |
| MCP server | `bi_components.mcp` | `create_mcp_server(engine, ...)`: five tools and the `ui://` resource | [Claude and ChatGPT](../guides/claude-chatgpt.md) |
| Artifacts and outputs | `bi_components` (`Artifact`), `.outputs`, `.channels` | `Artifact.validate`, `.plan`, `.render`; `Plan`, `RenderResult` and its `send`; the channels, an optional brick | [Outputs](../guides/outputs.md) |
| Storage | `bi_components.store` | `ArtifactStore`, `ConversationStore`, `ResultStore` and their implementations, on files or in memory | [Claude and ChatGPT](../guides/claude-chatgpt.md) |
| Engines | `bi_components`, `.measures`, `.cube`, `.metricflow`, `.dbt_semantic_layer`, `.engine_layer`, `.views`, `.errors` | `Engine` and its classes (`MeasuresEngine`, `CubeEngine`...), `Measures`, `Limits`, `QueryError` and the other exceptions, `Rights`, `EngineLayer`, `ViewRegistry` | [Your server](../guides/your-server.md), [Semantic layers](../guides/semantic-layers.md) |
| Checks | `bi_components.spec`, `.sql`, `.contract` | `sanitize_spec`, `restrict_filters`, `compile_sql`, `build_capabilities`: stateless functions | [Measures and SQL](../guides/measures-and-sql.md) |

## The objects { #objects }

A method lives on the object it acts on: a dashboard is checked with `artifact.validate(engine)`, an engine answers with `engine.answer(batch, rights=...)`, a registry of views makes its engine with `registry.engine(...)`. An engine is made by its class, one way each (`MeasuresEngine(...)`, `CubeEngine(...)`); a function of a module either makes an object (`create_mcp_server`) or is a stateless check (`sanitize_spec`, `compile_sql`). Everything else is private: it is not in the `__all__` of its module, or its name starts with `_` (the modules `_state`, `_mcp_app` and `_syntax_tree` too), and it may change in any version. The docstring of each public class ends with its extension points: what to subclass or override, all public names (`Engine.query`, `ArtifactStore.write_version`, `ChatChannel.post_card`...).

### Rights { #rights }

Every path that reads data takes `rights`, a required keyword: `engine.answer`, `engine.query`, `engine.select`, `plan.answers`, `artifact.render`, `streamlit.dashboard`, and a function for `create_mcp_server` and `create_chat_app`. `rights` is `{dimension: [allowed values]}` (the type `bi_components.Rights`). `rights=None` and `rights={}` read every row: written, never implied by a forgotten argument. A dimension with no value (`{"country": []}`) is refused ("Access denied"). A key that names no dimension of the engine (no column of the tables a view reads) is refused too, `QueryError("Access denied: ...")`: a typo never reads every row.

| Object | What it is for | The typical call |
|---|---|---|
| `Engine` | Answers the queries of the components, with the rights of the viewer. | `engine.answer(body, rights=...)` |
| `Measures` | A file of measures, read and checked. | `Measures.load("measures.yaml")` |
| `Artifact` | A dashboard (HTML): check it, render it into an email, cards, Excel or PNG. | `Artifact(html=h).validate(engine)`, `.render(engine, rights=...)` |
| `Plan`, `RenderResult` | The steps of a render, when you run the queries yourself. | `plan = artifact.plan(); plan.render(plan.answers(engine, rights=...))` |
| `Channel`, `Delivery` | Optional: sends a `RenderResult` to Slack, Teams, Google Chat or email. Stateless, no scheduling. | `result.send([Delivery("slack", SlackWebhook(url))])` |
| `ArtifactStore`, `ConversationStore`, `ResultStore` | Where the versions, the conversations and the results of `query_data` live. | `store.save(Artifact(html=h, title="Sales"))`, `store.get(id)` |
| `create_mcp_server` | The engine as MCP tools, for a model. | `create_mcp_server(engine, rights=lambda: None)` |
| `Agent` | The loop of a model that calls these tools. | `await Agent(ask, server).turn(messages)` |
| `HtmlPrompt` | For a model without tools: the prompt, the HTML of its answer, the correction. | `HtmlPrompt.for_engine(engine).system()` |
| `streamlit.dashboard`, `streamlit.visual` | A sandboxed dashboard, or a frozen visual, in Streamlit. | `dashboard(html, engine=engine, rights=rights)` |

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/py-objects-report.svg"
<figcaption>A dashboard, its report and the engine. Cyan arrows: what a method returns. Grey arrows: what it calls.</figcaption>
</figure>

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/py-objects-chat.svg"
<figcaption>A conversation: the loop calls the tools of the MCP server, which call the engine and the stores.</figcaption>
</figure>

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

This endpoint answers the components written with `table="sales"` (SQL expressions). For named measures (`measure="revenue"`), the engine of the package is written: `MeasuresEngine("measures.yaml", connection)`, or `CubeEngine`, `MetricFlowEngine`, `DbtSemanticLayerEngine` ([Your server](../guides/your-server.md)).

### The root of the package { #root }

`from bi_components import ...` gives what a server uses; the rest is public in its module (below).

<div class="py-sig" markdown>

| Name | What it is |
|---|---|
| `Engine` | The base of every engine. Write `query(spec, *, rights, options=None) -> {"rows", "meta"}` and `capabilities() -> dict`; it gives `answer(batch, *, rights, limits=Limits(), options=None, on_event=None)` (a request of `<source-api>`, `{"answers": {id: answer}}`), `reference(*, setup=None, outputs=True)` and `prompt_text()` (the tags it accepts and its names, for a model), `dictionary` (the names, for the validator), `validation_options()` (what `Artifact.validate(engine)` gives the validator) and `Engine.schema(name)` (the JSON Schemas of the contract). Optional: `check_select(sql) -> None` (raises `QueryError`) and `select(sql, *, rights) -> (columns, rows)`, one `SELECT` for `query_data`. `rights`: see [Rights](#rights). |
| `MeasuresEngine(measures, connection, *, max_limit=10000, named_queries=None)` | The engine of a [file of measures](../guides/measures-and-sql.md#a-file-of-measures) (a path, a dict or a `Measures`) on DuckDB. |
| `CubeEngine(url, *, api_secret=None, token=None, security_context=None, ...)` | [Cube](semantic-layers.md#cube), through its REST API. |
| `MetricFlowEngine(manifest, connection=None, *, time_column="date", ...)`, `DbtSemanticLayerEngine(environment_id=None, token=None, host=None, *, measures=None, ...)` | [MetricFlow](semantic-layers.md#metricflow) and the [dbt Semantic Layer](semantic-layers.md#dbt-semantic-layer). Imported when first used: their extras are optional. |
| `Measures.load(path_or_dict)` | Reads and checks a file of measures: a `Measures` (`dictionary`, `prompt_text()`). |
| `Limits` | What one answer and a batch may hold: `max_rows` (2,000), `max_bytes` (256 KB), `max_batch_bytes` (1 MB), `max_queries` (100); `None`: no limit. |
| `QueryError` | A refused query: a `ValueError` whose message is shown where the chart would be. Only a `QueryError` is shown: any other exception is "Query failed", its detail in the log. |
| `BIComponentsError` | The base of every exception of the package: `QueryError` and the others of [`bi_components.errors`](#errors). |
| `Rights` | The type of `rights`: `Mapping[str, Any] | None`. See [Rights](#rights). |
| `Artifact` | A dashboard: `html`, `title`, `id`, `version`, `author`, `created_at`, `metadata`. `Artifact(html=...)` needs no store. `validate(engine=None, **options)`, `outputs`, `plan(*, outputs=None, today=None, timezone=None)`, `render(engine, *, rights, outputs=None, ...)`. |
| `ArtifactStore`, `FileSystemArtifactStore`, `MemoryArtifactStore`, `Conversation`, `ConversationStore`, `FileSystemConversationStore`, `MemoryConversationStore`, `ResultStore`, `MemoryResultStore` | Where artifacts, conversations and the results of `query_data` are kept: [Keep artifacts and conversations](#store). |
| `Skill`, `SkillSummary`, `SkillStore`, `FileSystemSkillStore`, `MemorySkillStore`, `Skills` | Markdown documents that teach the model a kind of analysis, and their certified and personal stores: [Skills](#skills). |
| `static_dir()` | The folder (a `Path`) of the JavaScript library the package carries. |

</div>

Every engine of the package is a subclass of `Engine` (`MeasuresEngine` in `bi_components.measures`, `CubeEngine`, `MetricFlowEngine`, `DbtSemanticLayerEngine`), made by its class: subclass one to change a step.

### Serve the library from your server { #static-dir }

The package carries the JavaScript library at exactly its own version. `static_dir()` is its folder: mount it, and your pages load the library from your own origin, at the version that checks their queries.

``` python
from fastapi.staticfiles import StaticFiles
from bi_components import static_dir

app.mount("/bi", StaticFiles(directory=static_dir()), name="bi")

@app.middleware("http")
async def library_cors(request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/bi/"):
        response.headers["Access-Control-Allow-Origin"] = "*"  # sandboxed frames have no origin
    return response
```

A page then loads `<script src="/bi/bi-components.js" defer></script>`, or imports `embedDashboard` from `/bi/bi-components-host.js`; an MCP App gets the full address (`create_mcp_server(..., script="https://example.com/bi/bi-components-host.js")`). Run from a clone of the repository without building the package, it is `dist/`. Two cases load another copy: a result of `show_dashboard` written with another version is shown with that version, from jsDelivr, and an artifact saved in Claude loads the library pinned on jsDelivr, since Claude serves no file of yours.

### What each function checks { #what-each-function-checks }

A page runs in the browser of a visitor: anyone can send your endpoint any query. A refused query raises `bi_components.QueryError`, a `ValueError`, with a message written for the author of the dashboard.

Three row limits, each in its place: `sanitize_spec(max_limit=...)` (and `max_limit=` of each engine) bounds the `limit` a query may ask (10,000); `row_limit=` of `CubeEngine`, `DbtSemanticLayerEngine` and `EngineLayer` bounds the rows the engine fetches from the semantic layer before it finishes a query itself (50,000); `Limits(max_rows=...)` of `answer` bounds the rows of one answer sent to the browser (2,000).

| Function | It checks | It leaves to you |
|---|---|---|
| `sanitize_spec(raw, max_limit=10000)` | The shape of the query: a known `mode`, lists of at most 50 names, filter values that are plain and short, dates as `YYYY-MM-DD`, a `limit` between 1 and `max_limit`, a sort on a column of the query, `bins` on one dimension of the query with a width above 0. Unknown fields are dropped. In table mode: a plain table name, and expressions with no statement, sub-query, comment or unsafe function. | Which measures, dimensions, tables and named queries exist. |
| `restrict_filters(filters, rights, *, dimensions=None)` | Row-level security, `rights` as `{"region": [...]}`. The values asked are intersected with the allowed ones, so a click on an allowed value still narrows the result. A condition (`{"between": [a, b]}`, `{"contains": "text"}`) on a limited dimension becomes the allowed values that pass it. Refused: only values outside the allowed ones, or a user allowed nothing (an empty list never means "no restriction"); with `dimensions`, the names your engine knows, a right on any other name. | Who the user is, and what they may see. |
| `compile_sql(spec, tables=..., date_columns=..., check="words", dialect="duckdb")` | With `tables`: the table is one of them, and every word of every expression is one of its columns or a safe function. With `check="ast"` as well: each expression, read as a syntax tree, holds only columns of the table, literals, operators and safe functions, and the whole statement reads that table only ([details](../guides/measures-and-sql.md#the-check-on-the-syntax-tree)). Values are written as escaped literals. `bins` (a [histogram](../reference/query-contract.md#a-histogram)) groups its dimension by `floor(x / width) * width`. `dialect` writes the SQL for another database. | Running the SQL. Without `tables` nothing is checked: only for queries your own code wrote. |
| `engine.answer(body, *, rights, limits=Limits(), on_event=None)` | The body is a batch, of at most `limits.max_queries` queries (100). A `QueryError` raised by `query` becomes the error of that query alone, its message shown. Any other exception (a plain `ValueError` too) is logged (logger `bi_components`) and answered with "Query failed": its detail never reaches the browser. An answer of more than `max_rows` rows (2,000) or `max_bytes` (256 KB) is refused, and so is each answer past `max_batch_bytes` (1 MB) for the batch. Dates and `Decimal` values are made plain for JSON; each answer gets `meta.computed_at`. `on_event` is called after each query, answered or refused, with its names and duration, never its rows: see [Observability](../reference/evals.md#observability). | The HTTP layer: `answer` takes a `dict` and returns one. Answer a `QueryError` it raises itself (not a batch) with a 400. |

Other arguments of `sanitize_spec`: `comparisons` (the values of `compare` you know), `time_column` (the name of the time column of a time series, `"date"`), `values_measure` (a measure to add when a filter asks for the values of a dimension), and `sanitize_params`, a function that gets the [`param-*` attributes](../reference/query-contract.md#your-own-parameters) and returns those to keep. Without it they are dropped.

`answer` also answers `{"mode": "capabilities"}` with `capabilities()`, what your engine accepts, built by `bi_components.contract.build_capabilities(modes=[...], comparisons=[...], dictionary=...)`: see [The contract](../reference/query-contract.md#capabilities). The JSON Schemas of the contract are in the package: `Engine.schema("query-spec")`, `Engine.schema("answer")` and `Engine.schema("answers")`.

For named measures, `MeasuresEngine("measures.yaml", connection)` reads a [file of measures](../guides/measures-and-sql.md#a-file-of-measures) and is an engine that makes all these checks and looks the names up in the file; `MeasuresEngine.combine(a, b)` of `bi_components.measures` answers with several files (a `CombinedEngine`). When the measures are dbt metrics, `MetricFlowEngine(dbt_project, connection)` makes the same checks and lets [MetricFlow](../reference/semantic-layers.md#metricflow) compute them: `pip install "bi-components[metricflow]"`. When they are in Cube, `CubeEngine(url, api_secret=...)` makes the same checks and sends each query to [Cube](../reference/semantic-layers.md#cube). When they are in dbt Cloud, `DbtSemanticLayerEngine(environment_id=..., token=...)` makes the same checks and sends each query to the [dbt Semantic Layer](../reference/semantic-layers.md#dbt-semantic-layer): `pip install "bi-components[dbt]"`. For another semantic layer, [write a connector](../reference/write-a-connector.md): it translates simple queries, and `EngineLayer` of `bi_components.engine_layer` answers the rest.

The parts of these functions are public in their modules: `sanitize_spec` and `restrict_filters` in `bi_components.spec`; `compile_sql`, `check_table_spec(spec, tables=None)` and `check_expression(expression, columns=None)` in `bi_components.sql`. Without `tables` or `columns`, the two `check_*` check only the shape of the query or the words of the expression; with them, the names too.

`bi_components.views` checks and runs the [views a model writes](../guides/measures-and-sql.md#views-written-by-the-model) (`<source-view>`, opt-in): `ViewRegistry(tables, secret=..., dialect=..., describe=...)` checks them on their syntax tree and signs them (`ViewRegistry.for_duckdb(connection, tables, secret=...)` on DuckDB: the columns of each view read by the database), `registry.engine(engine, connection)` (a `ViewsEngine`) answers `table="name"` with them, the token of the views given as `options={"views": token}`, and sends every other query to your engine, `extract_views(html)` takes them out of a dashboard (a tuple: the dashboard without them, and the list of views), and `registry.check_sql(sql)` checks one SELECT as a view. A refused view raises `ViewError`, whose `code` is the one of the validator (`view-not-select`, `view-table`...). It needs sqlglot.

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

## Check a dashboard before you show it

A dashboard written by a model, or by a person in a form, is checked before it is shown:

``` python
from bi_components import Artifact, MeasuresEngine

engine = MeasuresEngine("measures.yaml", connection)
result = Artifact(html=html).validate(engine, setup="sandbox")
if not result["ok"]:
    for error in result["errors"]:
        print(error["line"], error["code"], error["message"])
```

For this dashboard, with a file of measures that has `revenue` (synonym `turnover`) and `orders`:

``` html
<score-card measure="turnover"></score-card>
<h2>By country</h2>
<bar-chart measure="revenue" by="country" sort-by="orders"></bar-chart>
```

it prints:

```
1 unknown-measure "turnover" is not a measure the server knows. Did you mean "revenue"? The measures are: revenue, orders.
3 refused-query The engine refuses the query of <bar-chart>: Invalid sort_by: orders.
```

It returns `{"ok", "errors", "warnings"}`, each problem a dict with `code`, `line`, `tag`, `attribute` and `message`. It runs in Python, with the standard library: no Node.js, no JavaScript engine.

It says what [`validateDashboard`](../reference/generative-ai.md#check-before-you-show) says in JavaScript: the same rules, the same codes, the same messages. The rules of each tag and attribute come from the manifest of the components, which the package carries, and the test cases are shared ([`tests/fixtures/validate_dashboard.json`](https://github.com/unytics/bi-components/blob/main/tests/fixtures/validate_dashboard.json)). Then, because it runs next to the engine, it checks each query the dashboard sends as the page loads, as the server would:

| What | Checked with | The problem |
|---|---|---|
| Every query | `sanitize_spec`: the `limit` (up to `max_limit`), a sort on a column of the query, `bins`, the comparisons the engine knows, its `param-*` values (from `capabilities` or the file of measures) | `refused-query` |
| With `measures=` | The check of its engine: the names, an attribute shown without its dimension, a time series on a file without `time_column` | `refused-query` |
| SQL expressions (`table="..."`), with sqlglot | Each expression read as a syntax tree, as `compile_sql(..., check="ast")` reads it: against `tables` when given, else it must be one valid expression | `invalid-table-query` |

Without sqlglot, the SQL expressions are checked word by word, as in the browser: `pip install "bi-components[sqlglot]"` adds the syntax tree. A query that depends on the viewer (an `*-option` attribute, a filter value) is not guessed. `checks="browser"` gives exactly what the JavaScript validator gives, without these checks.

`Artifact(html=html).validate(engine, **options)` is the one way to check a dashboard. With an engine, it gives what `engine.validation_options()` returns: its capabilities (and, for a file of measures or views, their checks); an option you give wins. Without, `validate(**options)` takes them as arguments:

<div class="py-api" markdown>

| Argument | |
|---|---|
| `setup` | `"page"`, `"backend"` or `"sandbox"`. With `"sandbox"`, what a sandboxed frame refuses is reported. |
| `measures` | A [file of measures](../guides/measures-and-sql.md#a-file-of-measures): a `Measures`, its JSON or its path. Gives the names, the capabilities and the checks of its engine. |
| `dictionary` | Or the names alone: `{"measures", "dimensions", "attributes", "synonyms"}`. |
| `capabilities` | Or what your engine answers to `{"mode": "capabilities"}`: its modes, comparisons, params, names and tables. |
| `tables`, `date_columns` | `{table: [columns]}` for the SQL expressions, `{table: column}` for their date column. |
| `checks` | `"engine"` (the default) or `"browser"`. |
| `max_limit` | The biggest `limit` your engine accepts, as given to `sanitize_spec` (10000). |
| `frozen_only`, `figures` | Every component reads a result of `query_data` and no filter (a visual of a conversation); a figure typed in the text of a `<bi-markdown>` is a warning. |

</div>

The [MCP tools](../reference/generative-ai.md#in-python) of the example server use it: `show_dashboard` and `save_artifact` refuse a dashboard with problems, and the model reads them and corrects it.

## Send a dashboard: email, Teams, Slack, Google Chat, Excel, PNG { #outputs }
`bi_components.outputs` renders the [output tags](../guides/outputs.md) of a page on your server: the queries with the filters frozen at their defaults, the answers of your engine, then the files of each output. Rendering never touches the network. `bi_components.channels` is an optional brick that sends a render: stateless, no scheduling; your own scheduler decides when.

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/py-send.svg"
<figcaption>The library renders: no network, no secret. Your server sends, with the channels it made from its own keys.</figcaption>
</figure>

```python
from bi_components import Artifact

result = Artifact(html=html).render(engine, rights={"store": ["M001"]}, today="2026-12-14", timezone="Europe/Paris")
result.write("out/")                       # email.eml, teams.json, slack.json, google_chat.json, *.xlsx, *.png
message = result.email.to_mime(sender="reports@example.com", to=["team@example.com"])
```

<div class="py-sig" markdown>

| | |
|---|---|
| `artifact.plan(*, outputs=None, today=None, timezone=None)` | A `Plan`: the queries of the outputs (all, or those named in `outputs`) and the frozen selection. |
| `plan.answers(engine, *, rights)` | The answers file. `plan.answers_from(run)`: from your function `run(spec)`; `plan.answers_from_results(results, errors=...)`: from your own results by key. A query that fails is written "Query failed" (what the outputs show); the exception goes to the log. |
| `plan.render(answers, *, outputs=None, ...)` | `RenderResult`: `ok`, `files`, `report`, `messages`, and `email`, `teams`, `slack`, `google_chat` by name; `send(deliveries)`. |
| `artifact.render(engine, *, rights, outputs=None, ...)` | Plan, answer with the engine and `rights` (those of whoever the output is for; see [Rights](#rights)), and render. The outputs say "Query failed"; `result.query_errors` gives the host each exception, by query key. `artifact.outputs` lists the outputs a dashboard declares. |
| `result.email` | `to_mime(...)` (an `EmailMessage` for `smtplib`), `to_eml(...)`, `to_graph_message(...)` (Microsoft Graph `sendMail`). |
| `python -m bi_components render` | The command line of `bi-components render`, with the same arguments. |

</div>

The render runs a small renderer: a wheel of your platform (Linux x64 and arm64, macOS, Windows) carries it as one executable, so there is no Node to install; the pure wheel uses the system's `node` (18 or later), and `BIC_RENDER_BIN` names one of your own. Each call starts it and waits for it to exit. Every argument, every class: [Outputs, Python](outputs.md#python). An example host: [`render.py`](https://github.com/unytics/bi-components/blob/main/docs/examples/outputs/render.py).

### Send them: channels { #channels }

`bi_components.channels` is an optional brick, on your server: stateless, no scheduling. A channel is a destination, made once with its address, its key or its recipients, and `send(output)` answers `SendResult(ok, message)`. The message is written for a person, in the channel's own words when it refuses, and never holds the address, the key or the recipients. Nothing is logged. No dependency: `urllib` and `smtplib`.

```python
from bi_components import Artifact
from bi_components.channels import Delivery, SendGridEmail, SlackWebhook

deliveries = [
    Delivery("slack", SlackWebhook(os.environ["SLACK_WEBHOOK"], name="sales-slack")),
    Delivery("email", SendGridEmail(os.environ["SENDGRID_API_KEY"], "reports@example.com", to=["team@example.com"])),
]
result = Artifact(html=html).render(engine, rights=rights, today="2026-12-14")
for done in result.send(deliveries):
    print(done.output, done.channel, done.ok, done.message)
```

<div class="py-sig" markdown>

| | |
|---|---|
| `SlackWebhook(url)`, `TeamsWebhook(url)`, `GoogleChatWebhook(url)` | Post a card (`result.slack`, `teams`, `google_chat`) to a webhook: `hooks.slack.com`; the workflows of Teams on `*.environment.api.powerplatform.com` (Power Automate) or `*.logic.azure.com` (Logic Apps); `chat.googleapis.com`. https only, the address checked when the channel is made, 10 s, no redirect, 100 KB at most. `ChatWebhook.of(kind, url)` picks the class. |
| `SlackBot(token, channel, thread_ts=None)` | The same card with the Web API of Slack (`chat.postMessage`), to any channel the bot is in; PNG images and Excel files are uploaded (`files.getUploadURLExternal`, `files.completeUploadExternal`), not linked. |
| `TeamsBot(app_id, app_secret, tenant_id, conversation_id, service_url=)` | The Adaptive Card as a proactive message of a bot of Teams (Bot Framework), with a token of `login.microsoftonline.com`; `TeamsBot.conversation_of(activity)` reads where to post from what Teams sends the bot. |
| `GoogleChatBot(service_account_info, space)` | The card with the Chat API (`spaces.messages.create`), as a Chat app, its token signed with the key of its service account (`pip install "bi-components[google]"`). Subclass `ChatChannel` (`post_card`, `post_files`) for another transport. |
| `SendGridEmail(api_key, sender, to, *, sender_name=None)` | The email with the v3 HTTP API of SendGrid: HTML and text, the images of the charts inline by Content-ID, the attachments. `sender` is a verified sender of the account. |
| `SmtpEmail(host, sender, to, username=, password=)` | The MIME message as rendered (`to_mime`), STARTTLS on 587, or `tls="ssl"` on 465. |
| `EmailChannel(to)` | The base of an email channel: implement `deliver(email, to)` for another provider. An email channel also takes an Excel or PNG output, sent as attachments. |
| `result.send(deliveries)` | Sends the outputs of one render (a `RenderResult`), each to its channel: one `DeliveryResult` (`output`, `channel`, `kind`, `ok`, `message`) per delivery; an output that is missing or a channel that fails does not stop the others. |

</div>

The card is the format, the same for every transport: a webhook or a bot delivers it.

| | Webhook | Bot |
|---|---|---|
| Where | The one channel of its address | Any channel or conversation the bot was added to |
| Setup | None: an address made in the channel | An app to install, and its token or secret |
| Files, threads, edits | No | Uploads, threads, edit and delete |

The playground's server sends with these classes ([`sending.py`](https://github.com/unytics/bi-components/blob/main/docs/examples/server/sending.py)).

## A conversation: the loop and its parts { #agent }
`bi_components.agent` is the loop of a conversation whose model calls the tools of `create_mcp_server`: it asks the model, calls the tools it names through the in-memory client of FastMCP, gives it their results (a refusal too: the model corrects itself), and stops when it answers without a call. Behind the `mcp` extra; no provider SDK.

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/py-turn.svg"
<figcaption>One turn of <code>Agent.stream</code>: each event leaves as soon as it happens; <code>done</code> carries the turn.</figcaption>
</figure>

```python
from bi_components.agent import Agent, Turn

server = create_mcp_server(engine, rights=lambda: None, artifacts=store, artifact_url=lambda saved: f"/artifacts/{saved.id}")
agent = Agent(ask, server)
turn = await agent.turn([*Turn.check_history(history), {"role": "user", "content": question}])
return turn.to_dict()            # {"parts", "history", "title"}
```

<div class="py-api" markdown>

| Argument | `Agent(model, server, *, system=None, hidden=..., max_steps=12)`, then `agent.turn(messages)` |
|---|---|
| `model` | `ask(*, system, messages, tools)`, sync or async: returns a text, or `{"text", "tool_calls": [{"id", "name", "arguments"}]}` (`arguments` as a dict or as JSON text). A model that streams also has `ask.stream`, the same call as an iterable, sync or async, of chunks: `{"thinking": delta}`, `{"text": delta}` (or a bare text), `{"tool_calls": [...]}`; other keys (`usage`) are ignored. |
| `messages` | Given to `turn`: the history, then the question. Each is `{"role": "user", "content"}`, `{"role": "assistant", "content", "tool_calls"}` or `{"role": "tool", "tool_call_id", "name", "content", "is_error"}`. Not changed: the new ones are in `turn.history`. |
| `server` | The server (`create_mcp_server`, a `FastMCP`), or an open `fastmcp.Client`. The model gets each tool as `{"name", "description", "input_schema"}`, all but `hidden` (`run_queries` by default). |
| `system` | What the model is told: the `instructions` of the server by default (`server.instructions`, to put in a text of yours), with the [skills](#skills) of whoever calls, read at each turn, when the server has skills. (`HtmlPrompt` of `bi_components.prompt` is for the other model: one that writes HTML blocks in its text, without tools.) |
| `hidden` | The tools the model never gets: `("run_queries",)`, for the dashboards themselves. |
| `max_steps` | The calls of the model for one question, 12 by default: then a text says it was stopped. |

</div>

`turn` returns a `Turn`: `parts`, `history` and `title` (that of the first visual or artifact, or the question). `agent.turn_sync(messages)` is the same outside an event loop. `Turn.check_history(history)` checks a history a browser sent back (roles, keys, at most 200 messages and 2 MB): it raises `ValueError`. `recorded_model(steps)` of `bi_components.testing` is a model that answers recorded steps, `{"text", "calls": [{"name", "arguments"}]}`, where `"$q1"` is the first result of `query_data` and `"$a1"` the first saved artifact: a demo or a test with no key (`record.py` of the playground records its conversations with it).

**Streaming.** `agent.stream(messages)` gives the turn as events, as they happen; `turn` is its last event. With `model.stream`, the thinking and the text come as the model writes them; without it, its text comes at once. What the model or a tool raises is raised; closing the iterator stops the turn.

<div class="py-api" markdown>

| `type` | Fields | When |
|---|---|---|
| `thinking`, `text` | `text`: a delta | As the model writes it. Consecutive deltas of one kind make one part. |
| `tool_call` | `id`, `name`, `input` (shortened, without the HTML) | A call starts. |
| `part` | `part`: a `tool` part, then its `visual` or `artifact` | The call ended. |
| `done` | `parts`, `history`, `title` | Last: the turn, as `turn` returns it (the texts stripped). |

</div>

`sse(event)` writes one event as Server-Sent Events (`data: <json>`). The endpoint of the kit streams them when asked with `Accept: text/event-stream`, with `STREAM_HEADERS` (`Cache-Control: no-cache` and `X-Accel-Buffering: no`), and answers JSON otherwise; an error once the answer has started is an event `{"type": "error", "message"}`. Check the question and the quotas before the stream starts, so that a refusal stays a plain answer.

```python
from starlette.responses import StreamingResponse
from bi_components.agent import STREAM_HEADERS, Agent, Turn, sse

messages = [*Turn.check_history(history), {"role": "user", "content": question}]   # question: a text

async def events():
    async for event in Agent(ask, server).stream(messages):
        yield sse(event)
return StreamingResponse(events(), media_type="text/event-stream", headers=STREAM_HEADERS)
```

**The parts** are the contract between the loop and any interface: the [chat kit](../guides/chat-kit.md), the playground, or your own chat.

<div class="py-api" markdown>

| `type` | Fields | Shown with |
|---|---|---|
| `text` | `text` | Your text: the kit reads a little Markdown (paragraphs, lists, headings, bold, italic, code). |
| `thinking` | `text` | What the model said of its thinking (a summary, when the model gives one): a block folded under the answer. Never sent back to the model. |
| `tool` | `name`, `input` and `output` (shortened to 600 characters, without the HTML), `error` | A line under the answer; `error` is a refusal the model read. |
| `visual` | `title`, `html` (the figures written in it by `show_dashboard`), `version` (of the library that checked it) | [`mountVisual`](embed-dashboard.md#conversation-parts): a sealed frame that asks nothing. |
| `artifact` | `id`, `version`, `title`, `html` (live: named measures, no figures), `url` | [`mountArtifactPanel`](embed-dashboard.md#conversation-parts): its queries go to your server, with the rights of who looks. |

</div>

### The chat kit, served { #chat }

`python -m bi_components chat` serves the kit on your data, with Starlette: `pip install "bi-components[chat]"` (FastMCP, DuckDB, PyYAML). A starting point, to copy and adapt ([`chat.py`](https://github.com/unytics/bi-components/blob/main/python/src/bi_components/chat.py)).

<div class="py-api" markdown>

| Option | |
|---|---|
| `--model module:function` | The model, as above. Without it, the page says no model is connected. |
| `--measures file.yaml`, `--data [table=]file.csv` | The measures engine on DuckDB, with the files as tables (CSV, Parquet, JSON). Without `--measures`, the measures are guessed from the columns. |
| `--engine module:attribute` | An engine of yours, or a function that returns one, instead. |
| `--artifacts folder` | Where the dashboards the model saves are kept: a temporary folder by default. |
| `--context`, `--title`, `--host`, `--port` | What the model is told of the data, the title of the page, where it listens (127.0.0.1:8000). |

</div>

`create_chat_app(engine, model, *, rights, artifacts=None, skills=None, context="", system=None, title=..., max_steps=12, name=None)` is the ASGI app (`rights(request)`: the rights of whoever sent the Starlette `request`, read at each request, by its session or token; `rights=lambda request: None` reads every row; the engine runs in a thread, never in the event loop): `GET /`, the library under `static/` (`static_dir()`), `POST api/ask`, `POST api/queries` and `GET api/artifacts/{id}`. `artifacts` is the `ArtifactStore` where the model saves dashboards; `None` (the default) saves nothing, as in `create_mcp_server`: the model has no `save_artifact` tool and `api/artifacts` answers 404. `skills`: see [Skills](#skills); its `personal(request)` gives the store of whoever sent the request.

### A model without tools { #html-prompt }
A model that answers with one block of HTML in its text, and calls no tool, gets its prompt from `HtmlPrompt` of `bi_components.prompt`: the instructions, the tags the engine accepts and its names. Its answer is read and corrected with the same object:

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/py-html-prompt.svg"
<figcaption>The same <code>HtmlPrompt</code> writes the prompt, reads the answer and writes the correction.</figcaption>
</figure>

```python
from bi_components import Artifact
from bi_components.prompt import HtmlPrompt

prompt = HtmlPrompt.for_engine(engine, setup="sandbox")      # engine.reference(setup=...) and engine.prompt_text()
reply = ask(system=prompt.system(), messages=messages)
html, text = prompt.extract(reply)                             # the ```html block, and the text a person reads
result = Artifact(html=html).validate(engine, setup="sandbox")
if not result["ok"]:
    messages.append({"role": "user", "content": prompt.correction(result["errors"])})
```

`HtmlPrompt(dictionary="", instructions=DEFAULT_INSTRUCTIONS, reference=None)` takes the parts yourself (`reference=None`: every tag). `MODEL_WARNINGS` names the warnings of the validator that are mistakes when a model writes the page (an unknown tag or attribute, a figure typed in a `<bi-markdown>`). The cases of `tests/fixtures/conversation.json` run against `src/conversation.js` too.

## An MCP server { #mcp }
`bi_components.mcp` is an [MCP server](mcp-server.md) whose answers are dashboards, with [FastMCP](https://gofastmcp.com): the five tools and the `ui://` resource of the example server, by the same names, with the same answers; with `skills`, `get_skill` and `save_skill` ([Skills](#skills)).

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/py-mcp.svg"
<figcaption>The five tools of <code>create_mcp_server</code>, and what each one calls.</figcaption>
</figure>

``` bash
pip install "bi-components[mcp,yaml]"
```

```python
import os
import duckdb
from bi_components import FileSystemArtifactStore, MeasuresEngine
from bi_components.mcp import create_mcp_server

engine = MeasuresEngine("measures.yaml", duckdb.connect("sales.duckdb"))
mcp = create_mcp_server(
    engine,
    rights=lambda: None,                                   # every row; read the token of the session instead
    result_secret=os.environ["RESULT_SECRET"],             # optional: the same key for every instance
    artifacts=FileSystemArtifactStore("artifacts"),
    artifact_url=lambda saved: f"https://example.com/artifacts/{saved.id}",
    context="The orders of the shop, one row per order.",
)

@mcp.tool
def search_sources(text: str) -> str:                      # a tool of your application, next to them
    return "..."

app = mcp.http_app(path="/mcp", stateless_http=True, json_response=True)   # uvicorn app:app
```

<div class="py-api" markdown>

| Argument | `create_mcp_server(engine, *, ...)` |
|---|---|
| `engine` | An `Engine`: one of the package, or yours. With `check_select(sql)` and `select(sql, *, rights)` (optional methods of `Engine`; a `ViewsEngine` has them), `query_data` also takes one `SELECT`. |
| `rights()` | Required: the rights of whoever calls a tool, read at each call ([Rights](#rights): `rights=lambda: None` reads everything). |
| `author()` | Who saves an artifact: the email or subject of the OAuth token by default. |
| `results` | Where the results of `query_data` are kept, a `ResultStore`: a `MemoryResultStore()` by default. A result is kept with the rights it was computed with, and `show_dashboard` gives it only to a caller with the same rights. Another storage (shared by the instances of a server) is a subclass with `save(name, spec, result, *, rights)`, `get(name, *, rights)` and `spec(name)`. |
| `result_secret` | The key that signs the name of each result (`q_` and 8 hexadecimal digits, an HMAC of the query and the rights of the caller): a name another caller cites is refused, and only its own caller computes it again once it is forgotten. Random by default; give the same key (32 characters or more) to every instance that shares `results`. |
| `skills` | The skills the model may read: a `Skills(certified=..., personal=...)`, or a `SkillStore` of certified skills. Adds `get_skill`, and `save_skill` with a personal store; the instructions list the certified skills. None (the default): no tool, no word of them. See [Skills](#skills). |
| `artifacts`, `artifact_url` | Where `save_artifact` saves: an `ArtifactStore`, or a function `save(artifact)` (an `Artifact` with its `title`, `author`, and `id` for a new version) that returns what it saved (`id`, `version`) and raises `ValueError` to refuse (a review, a pull request); `artifact_url(saved)`, the address the tool gives. Without `artifacts`, no `save_artifact`. |
| `script` | The address of `bi-components-host.js` the interface loads: jsDelivr at the version of the package by default, or your server's ([`static_dir()`](#static-dir)). |
| `context` | What the model is told of the data, at the end of the reference. |
| `limits` | `ToolLimits`: the `Limits` of `engine.answer` (`max_rows` also bounds a result of `query_data`), `max_html` (200,000), `max_shown` (120,000), `max_state_bytes` (100,000), `extract_rows` (20). |
| Errors | A `QueryError` of the engine is told to the model (a refusal it can correct); any other exception is logged (logger `bi_components`) and the model reads "the engine could not answer this query". |
| `tools` | The tools to register, among `TOOLS`: all by default. Leave one out to write your own under its name. |
| `clock()` | The time a result of `query_data` is computed at (`computed_at`, `2026-12-13T09:30:00Z`): now by default; your own for fixed times (tests, recordings). |
| `name`, `version`, `instructions`, and the rest | Given to `FastMCP` (`website_url`, `icons`, `auth`...). |

</div>

The server is a `FastMCP`: mount `http_app` in FastAPI, or open it with the in-memory `fastmcp.Client`, as the playground does. FastMCP runs each tool in a thread, so the engine never blocks the event loop. The [example server](https://github.com/unytics/bi-components/blob/main/docs/examples/server/tools.py) wires it on its engine, stores and identity. `import bi_components` needs no FastMCP; `import bi_components.mcp` without it says what to install.

## Keep artifacts and conversations { #store }
An application that saves the dashboards of a model, and the conversations that wrote them, keeps both with `bi_components.store`: a base class each, `ArtifactStore` and `ConversationStore`, and their implementations in a folder and in memory (`MemoryArtifactStore`, `MemoryConversationStore`: tests, demos).

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/py-store.svg"
<figcaption>An artifact keeps every version; a conversation cites the versions it showed.</figcaption>
</figure>

```python
from bi_components import Artifact, Conversation, FileSystemArtifactStore, FileSystemConversationStore

artifacts = FileSystemArtifactStore("data/artifacts")
saved = artifacts.save(Artifact(html=html, title="Sales", author="ana"))                # version 1, a new id
artifacts.save(Artifact(html=html2, title="Sales", author="ana", id=saved.id))         # version 2, by ana too

conversations = FileSystemConversationStore("data/conversations")
conversation = Conversation(title="Sales")
conversation.add_message({"role": "user", "content": "How are sales?"})
conversation.add_artifact(saved)                                    # {"id", "version"}
conversations.save(conversation)
```

<div class="py-sig" markdown>

| | |
|---|---|
| `Artifact` | `id`, `version` (from 1), `title`, `html`, `author`, `created_at`, `metadata`: a version never changes, but for its `metadata`. The store gives it with its `id` and `version`; `Artifact(html=...)` is one not saved, to validate or render. |
| `save(artifact)` | Saves an `Artifact` (its `html`, `title`, `author`, `metadata`) as a new version of `artifact.id` (its first if it has none), or as a new artifact under a random id when `id` is `None`; returns it saved, with its `id`, `version` and `created_at`. Its `metadata` records `library_version`, the version of the library of the package, unless you give one. |
| `get(id, version=None)`, `versions(id)`, `delete(id)` | The latest or one version, every version, and deletion. |
| `list(*, limit=None, cursor=None, author=None)` | A summary of each artifact (with `author`: those whose latest version is by them), the most recently saved first, without its HTML: an `ArtifactSummary` (`id`, `title`, `version`, `author`, `created_at` of its first version, `updated_at` of its latest, `metadata`). `get()` reads the HTML. |
| `update_metadata(id, version, changes)` | A status, a pull request, a review: merged into the `metadata` of a version. |
| `Conversation` | `id`, `title`, `messages` (JSON objects with a `role`, in the format of your model), `artifacts` (`{"id", "version"}`), `metadata`, `created_at`, `updated_at`. |
| `ConversationStore` | `save(conversation)`, `get(id)`, `list(*, limit=None, cursor=None)`, `delete(id)`. `list()` gives a `ConversationSummary` of each, the most recently saved first, without its messages: `id`, `title`, `created_at`, `updated_at`, `message_count`, `artifacts`. |

</div>

`list()` answers a `Page`: a list, and `next_cursor`, which gives the next page (`None` on the last one).

```python
page = artifacts.list(limit=20, author="ana")       # the artifacts whose latest version is by ana
while page:
    for summary in page:
        print(summary.id, summary.title, summary.version)
    page = artifacts.list(limit=20, author="ana", cursor=page.next_cursor) if page.next_cursor else []
```

In the folder, an artifact is a folder of JSON files, one per version (`<id>/1.json`), and a conversation one JSON file (`<id>.json`); `.index.json` holds the summaries, so `list()` reads one file, not every one. It is replaced at once after each save, update and deletion, and rebuilt from the files when it is missing; after copying files into the folder yourself, call `rebuild_index()`. A version is written in a temporary file, then linked to its number only if no other writer took it: two processes that save at once get two versions, and no reader sees half a file. An id is 1 to 64 lowercase letters, digits, `-` and `_`, so never a path: anything else raises `ValueError`. `FileSystemArtifactStore(root, limit=500)` keeps the 500 artifacts saved last (no limit by default). The methods are synchronous: call them from a thread in an async server.

### Write a storage { #write-a-storage }

Another storage, a database or object storage, is a subclass that writes a few primitives, the extension points of its class, and the base class does the rest (new ids, version numbers, `created_at`, `library_version`, the order of `list`, pagination, `limit`):

| Class | The primitives a subclass writes |
|---|---|
| `ArtifactStore` | `read_version(id, version)`, `version_numbers(id)`, `write_version(artifact, *, replace=False)` (False when that version is taken), `summaries()` (`(order, summary)` pairs), `set_summary(id, summary, *, keep_order=False)` and `remove(id)` |
| `ConversationStore` | `read(id)`, `write(conversation)`, `summaries()` and `remove(id)` |
| `ResultStore` | `save(name, spec, result, *, rights)` (raises `PermissionError` when `name` is kept for other rights), `get(name, *, rights)` (None for other rights) and `spec(name)`; compare the rights as `bi_components.store.canonical_rights(rights)` writes them (`None` and `{}` are the same) |

Two more extension points give fixed ids and times, for tests and recordings: `new_id()` (the id of a new artifact, 16 random hexadecimal digits) and `now()` (the time of a save, `2026-12-13T09:30:00Z`) on `ArtifactStore`, `now()` on `ConversationStore`; `create_mcp_server(clock=...)` gives the time of a result of `query_data`. [`record.py`](https://github.com/unytics/bi-components/blob/main/docs/examples/server/record.py) of the example server records its conversations with them.

The [Datastore store](https://github.com/unytics/bi-components/blob/main/docs/examples/server/cloud_store.py) of the example server is one, written with the public API only. `ResultStore` and `MemoryResultStore`, the results of `query_data`, are in `bi_components.store` too: see [An MCP server](#mcp). The example server keeps the artifacts of `save_artifact` and the conversations of the playground with them ([`stores.py`](https://github.com/unytics/bi-components/blob/main/docs/examples/server/stores.py)).

## Skills { #skills }
A skill is a markdown document that teaches the model a specific kind of analysis, as the [Agent Skills](https://agentskills.io) convention writes it: a `SKILL.md` whose YAML front matter gives its `name` (a slug: lowercase letters, digits and single hyphens, 64 characters at most) and its `description` (when to use it, 1024 at most), then its instructions. `bi_components.skills` reads and writes them, and keeps them in stores; the rights on who may read or share a skill stay with your application.

```
skills/                          # the certified skills, kept in Git
  churn-analysis/SKILL.md
  margins/SKILL.md
```

```python
from bi_components import FileSystemSkillStore, MemorySkillStore, Skill, Skills

certified = FileSystemSkillStore("skills", read_only=True)          # skills/<name>/SKILL.md
personal = MemorySkillStore()                                        # or FileSystemSkillStore("data/skills/ana")
personal.save(Skill.write("weekly-review", "Review the week: revenue, orders, and what changed.",
                          "1. Read revenue by day for the last two weeks.\n2. Compare the weeks."))
skills = Skills(certified=certified, personal=personal)
[summary.name for summary in skills.list()]      # the certified ones first, then the personal ones
skills.get("weekly-review").markdown              # the whole SKILL.md, front matter included
```

`Skill.parse(markdown)` reads a SKILL.md and `Skill.write(name, description, body)` writes one (`body`: markdown without front matter); both raise `SkillError` (`bi_components.errors`) with what is wrong: no front matter, a name that is no slug, no description, no instructions. Other keys of the front matter (`license`, `metadata`) stay in the document, unread.

**The MCP server.** `create_mcp_server(..., skills=skills)` adds the tools of the skills, and `create_chat_app(..., skills=skills)` gives them to its server:

<div class="py-api" markdown>

| | |
|---|---|
| `get_skill(name)` | The markdown of the skill. Without a name, the list of the skills of the caller (`name (certified): description`); an unknown name is refused with that list. With a certified skill or a personal store. |
| `save_skill(name, description, markdown)` | Saves one of the caller's skills (it replaces theirs of that name). Only with a personal store. |
| The instructions of the server | The same for every caller (a client such as Claude reads them once): they end with `Skills: ...` and one line per certified skill, `- name: description`, read once when the server is made. With a personal store, a line says that `get_skill` without a name lists them all and that `save_skill` keeps one. |
| The prompt of `Agent` | Without a `system` of yours: the instructions of the server, but its `Skills:` lines are those of whoever calls, read at each turn: every certified skill (a skill added to the folder is in the next turn) and the caller's personal ones, `- name: description`, so the model knows when to call `get_skill`. `caller_instructions(server)` (`bi_components.mcp`) gives that text, for a prompt of yours. |
| No skills | `skills=None`, or no certified skill and no personal store: no tool, and the instructions are those of a server without skills, to the byte. |

</div>

```python
from bi_components.mcp import create_mcp_server

mcp = create_mcp_server(engine, rights=lambda: None, skills=skills)
print(mcp.instructions)          # ends with "Skills: ..." and "- <name>: <description>" per certified skill
```

**Certified and personal.** The certified store is read-only (`read_only=True`: `save` and `delete` raise `SkillError`), the same for everyone; a change goes through your review, in Git. `personal` is a writable store, or a function that gives the store of whoever calls, read at each call and each turn as `rights()` is: `personal=lambda: FileSystemSkillStore(f"data/skills/{user_id()}")`, or `None` for a caller who keeps none. In `create_chat_app`, as its `rights(request)`, the function takes the Starlette request: `personal=lambda request: store_of(request.user)`; the prompt of each question lists the skills of whoever sent it. A certified skill wins its name: `save_skill` refuses it ("choose another name"), and a personal skill of that name, saved before the certified one appeared, is not read or listed. No namespace: a name always says which skill it is. A client that reads only the instructions of the server (Claude, ChatGPT) learns the personal skills with `get_skill`; the `Agent` lists them in its prompt.

**One text per skill.** A store keeps the latest text of each skill, with `updated_at`: the history of a certified skill is that of Git, and a personal one is short enough to be rewritten whole. `list()` gives a `SkillSummary` of each (`name`, `description`, `updated_at`, `certified`), by name, without its body; skills are few, so there is no page.

**A storage of yours** (a database): a subclass of `SkillStore` writes `read(name)`, `write(skill)`, `names()` and `remove(name)`, and may override `summaries()` to read an index; `get`, `save`, `list` and `delete` come with the base class, which checks the names (never a path) and sets `updated_at` (`now()`, to override for fixed times). In a folder, a `SKILL.md` is written to a temporary file then renamed; its `updated_at` is the time of the file. A `SKILL.md` whose name is not that of its folder is refused, with its path: test your certified folder with `FileSystemSkillStore("skills", read_only=True).list()`.

## Streamlit in five lines { #streamlit }

``` bash
pip install "bi-components[streamlit]"
```

``` python
import duckdb
from bi_components import MeasuresEngine
from bi_components.streamlit import dashboard

engine = MeasuresEngine("measures.yaml", duckdb.connect("sales.duckdb"))
rights = {"country": ["France"]}                                   # who is looking
dashboard(html, engine=engine, rights=rights, height=600, key="sales")
```

`html` is a dashboard written by someone else: a user, a model. It runs in a sandboxed frame with no network, created by `embedDashboard`; all it can do is ask queries, which `engine` answers with `rights`. The JavaScript of the components is in the package and served by Streamlit: the browser downloads nothing from a CDN.

<div class="py-api" markdown>

| Argument | |
|---|---|
| `html` | The dashboard. A `<style>` block in it styles the frame. |
| `engine`, `rights` | The engine that answers, and the rights of the viewer (required with an engine; `rights=None` reads every row). The answers are kept per `rights`. |
| `resolve_query` | Advanced, instead of `engine`: your function, one query in, `{"rows": [...], "meta": {...}}` out. It checks the query (`sanitize_spec`) and applies the rights itself (`restrict_filters`). |
| `height` | In pixels (600). |
| `theme` | `"light"` or `"dark"`. |
| `state` | What the dashboard starts with: `{"filters": {...}, "date_range": [start, end], "options": {...}, "variables": {...}}`. When you change one of them later, it is pushed to the running dashboard, without a reload, and its components ask again. |
| `key` | As for any Streamlit element. Give one when a page shows several dashboards. |
| `on_event` | A function called with each event: queries answered or refused, the first figure, runtime errors. No data rows. See [Observability](../reference/evals.md#observability). |

</div>

!!! warning "Say what the answers depend on"
    Whatever changes the answers besides the query and `rights` (a widget of the page; who is looking, with `resolve_query`) goes in `state["variables"]`. The dashboard then asks again when it changes, and an answer computed before is never shown.

A switch inside the dashboard (`<option-filter option="with_tax" type="toggle">`) is an option of the page, not a part of a query. The query gets the options next to it, under `"options"`; `sanitize_spec` drops that key, so read it first, and check it as any input.

### The visuals of a conversation { #visual }

``` python
from bi_components.streamlit import visual

visual(shown_html, title="Revenue by country", key="answer-3")
```

In a conversation, a model reads figures with a tool (`query_data` of an [MCP server](../guides/claude-chatgpt.md)) and draws them with another (`show_dashboard`), which returns HTML with the figures written in it (`table="q_..."` and their `data-bi-state` blocks). `visual` shows it in a sandboxed frame of its own, as Claude and the playground do: one frame per visual, its height that of its content, under a title, with the look of the playground (`conversation.css`, `layout.css` and Inter). The frame asks nothing: Python answers no query for it, and the script never reruns for it.

<div class="py-api" markdown>

| Argument | |
|---|---|
| `html` | What `show_dashboard` returned (`structuredContent.html`). |
| `title` | Shown above the frame. |
| `height` | In pixels; by default, the height of its content. |
| `theme`, `key` | As for `dashboard`. |

</div>

A live dashboard the model saved (`save_artifact`) is a `dashboard`. The [Streamlit example](https://github.com/unytics/bi-components/tree/main/docs/examples/streamlit) is a whole conversation, with the tools of the example server: see [The conversation loop](../reference/generative-ai.md#in-streamlit).

How it works: a Streamlit component has a single value, overwritten by each call, so queries cannot be sent one by one. The component gathers them during a fixed 10 ms window and sends every query still waiting as one value. Python answers those it has not answered yet, and one rerun delivers them. Nothing is lost when Streamlit abandons a run to start a newer one.

### Streamlit alone, or with BI Components { #streamlit-alone-or-with-bi-components }

BI Components is most often used inside [Streamlit](https://streamlit.io), not instead of it: the first application in production is a Streamlit app, where Streamlit draws the app and the chat, and BI Components shows the dashboards the model writes. They build pages from opposite ends. In Streamlit a Python script runs on the server at each interaction and sends what to draw; with BI Components the dashboard is HTML, each tag asks for its data, and a server in any language only answers queries.

- **Streamlit alone** when your team writes Python and nobody wants a frontend; when the application computes (a forecast that reruns with a slider, a model scored on an uploaded file, an approval written back); when you need a chart Altair, Plotly or deck.gl draws; or for an app in Snowflake for colleagues. Forms, file upload, pages, sign-in and a theme come with it.
- **BI Components** for the dashboards a model or a user writes: in Streamlit they would be Python run on your server with the rights of the application, here they are HTML in a sandbox that can only ask for what the viewer may see. Also when the dashboards go in a product that is not a Streamlit app (Streamlit enters another site as an iframe on the whole application), when many people read the same dashboard (a Streamlit server keeps a session per open tab; a page of tags and a stateless endpoint scale like any API), or when a click must filter the page at once, with no run of the script.

Written in December 2026, from Streamlit 1.67.

## Every object, one by one { #every-object }

The signature, a short example, and where to read more. The sections above hold the detail of each argument.

### Engine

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

Every engine of the package is a subclass: subclass one to change a step. Guide: [Your server](../guides/your-server.md); the contract: [Query contract](query-contract.md).

### Limits, Rights

``` python
# None: no limit
Limits(max_rows=2000, max_bytes=262144, max_batch_bytes=1048576, max_queries=100)
Rights = Mapping[str, Any] | None
```

``` python
engine.answer(body, rights=rights, limits=Limits(max_rows=10_000))
```

### Errors: bi_components.errors { #errors }

Every exception of the package is in `bi_components.errors`, and each is a `BIComponentsError`. `QueryError` and `BIComponentsError` are also at the root.

``` python
class BIComponentsError(Exception)
class QueryError(BIComponentsError, ValueError)        # a refused query; its message can be shown
class ViewError(QueryError)                            # a refused <source-view>; .code, one of views.VIEW_ERRORS
class MeasuresError(BIComponentsError, ValueError)     # a refused file of measures; .errors, every problem
class ChannelError(BIComponentsError, ValueError)      # a channel refused before sending; never the address
class RenderError(BIComponentsError, RuntimeError)     # the renderer of the outputs could not run
class SkillError(BIComponentsError, ValueError)        # a refused skill: its front matter, its name, a read-only store
```

``` python
from bi_components import QueryError
from bi_components.errors import MeasuresError

raise QueryError("Unknown measure: profit")  # shown where the chart would be
```

`engine.answer` shows the message of a `QueryError` only: any other exception, a `BIComponentsError` too, is "Query failed", its detail in the log. See [What each function checks](#what-each-function-checks).

### MeasuresEngine, Measures, MeasuresEngine.combine

``` python
MeasuresEngine(measures, connection, *, max_limit=10000, named_queries=None) -> MeasuresEngine
Measures.load(path_or_dict) -> Measures  # dictionary, capabilities(), prompt_text()
# bi_components.measures
MeasuresEngine.combine(*engines) -> CombinedEngine
```

``` python
engine = MeasuresEngine("measures.yaml", duckdb.connect("sales.duckdb"))
```

Guide: [A file of measures](../guides/measures-and-sql.md#a-file-of-measures).

### CubeEngine, MetricFlowEngine, DbtSemanticLayerEngine

``` python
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

The last two are imported when first used: their extras are optional. Reference: [Semantic layers](semantic-layers.md).

### EngineLayer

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

Guide: [Write a connector](write-a-connector.md).

### ViewRegistry, ViewsEngine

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

Guide: [Views written by the model](../guides/measures-and-sql.md#views-written-by-the-model).

### Artifact

``` python
# bi_components
@dataclass(frozen=True)
class Artifact:
    html: str; title: str = ""; id: str | None = None; version: int | None = None
    author: str | None = None; created_at: str = ""
    metadata: Mapping[str, Any] = {}  # read-only: a copy of the dict given
    def validate(self, engine=None, **options) -> dict  # {"ok", "errors", "warnings"}
    outputs: list  # the output tags it declares
    def plan(self, *, outputs=None, today=None, timezone=None) -> Plan
    def render(self, engine, *, rights, outputs=None, today=None, timezone=None, link=None,
               link_hosts=None, allow_errors=False, lang=None, now=None, frozen_by=None,
               computed_at=None) -> RenderResult
```

``` python
artifact = Artifact(html=html)
if artifact.validate(engine, setup="sandbox")["ok"]:
    artifact.render(engine, rights=rights, outputs="email").write("out/")
```

`metadata` is read-only, like the rest: `artifact.metadata["status"] = "draft"` raises `TypeError`. A store changes it with `update_metadata(id, version, changes)`; a new artifact takes another dict, `dataclasses.replace(artifact, metadata={**artifact.metadata, "status": "draft"})`. `to_dict()` gives it as a dict.

See [Check a dashboard](#check-a-dashboard-before-you-show-it) and [Send a dashboard](#outputs). Guide: [Outputs](../guides/outputs.md).

### Plan, RenderResult

``` python
# bi_components.outputs
class Plan:
    queries: list[Query]; selection: list; outputs: list
    def answers(self, engine, *, rights, frozen_by=None, computed_at=None) -> dict
    def answers_from(self, run, *, frozen_by=None, computed_at=None) -> dict
    def answers_from_results(self, results, *, errors=None, frozen_by=None, computed_at=None) -> dict
    def render(self, answers, *, outputs=None, link=None, link_hosts=None, allow_errors=False,
               today=None, timezone=None, lang=None, now=None) -> RenderResult
class RenderResult:
    ok: bool; files: list[File]; report: dict
    query_errors: dict[str, Exception]  # Artifact.render: each failed query, for the host
    email, teams, slack, google_chat, messages  # by name
    def write(self, folder) -> list[Path]
    def send(self, deliveries) -> list[DeliveryResult]
```

``` python
plan = Artifact(html=html).plan(today="2026-12-14", timezone="Europe/Paris")
result = plan.render(plan.answers(engine, rights=rights))
```

Reference: [Outputs, Python](outputs.md#python).

### Channel, Delivery

``` python
# bi_components.channels
class Channel:
    def send(self, output) -> SendResult               # ok, message
Delivery(output, channel)
SlackWebhook(url), TeamsWebhook(url), GoogleChatWebhook(url)
SlackBot(token, channel)
TeamsBot(app_id, app_secret, tenant_id, conversation_id, service_url=)
GoogleChatBot(service_account_info, space)
SendGridEmail(api_key, sender, to, *, sender_name=None), SmtpEmail(host, sender, to, ...)
```

``` python
result.send([Delivery("slack", SlackWebhook(os.environ["SLACK_WEBHOOK"]))])
```

See [Send them: channels](#channels). Guides: [Email](../guides/outputs-email.md), [Slack](../guides/outputs-slack.md), [Teams](../guides/outputs-teams.md), [Google Chat](../guides/outputs-google-chat.md).

### ArtifactStore

``` python
# bi_components; FileSystemArtifactStore(root, *, limit=None), MemoryArtifactStore(*, limit=None)
class ArtifactStore:
    def save(self, artifact: Artifact) -> Artifact
    def get(self, artifact_id, version=None) -> Artifact | None
    def versions(self, artifact_id) -> list[Artifact]
    def list(self, *, limit=None, cursor=None, author=None) -> Page[ArtifactSummary]
    def update_metadata(self, artifact_id, version, changes) -> Artifact
    def delete(self, artifact_id) -> bool
    # the extension points: read_version, version_numbers, write_version, summaries, set_summary, remove;
    # new_id() and now(), for fixed ids and times
```

``` python
saved = FileSystemArtifactStore("data/artifacts").save(Artifact(html=html, title="Sales", author="ana"))
```

See [Keep artifacts and conversations](#store).

### Conversation, ConversationStore

``` python
# bi_components
@dataclass
class Conversation:
    id: str; title: str; messages: list[dict]; artifacts: list[dict]; metadata: dict
    def add_message(self, message) -> dict
    def add_artifact(self, artifact) -> None           # {"id", "version"}
class ConversationStore:  # FileSystemConversationStore(root), MemoryConversationStore()
    def save(self, conversation) -> Conversation
    def get(self, conversation_id) -> Conversation | None
    def list(self, *, limit=None, cursor=None) -> Page[ConversationSummary]
    def delete(self, conversation_id) -> bool
    # the extension points: read, write, summaries, remove; now(), for fixed times
```

``` python
conversation = Conversation(title="Sales")
conversation.add_message({"role": "user", "content": "How are sales?"})
conversations.save(conversation)
```

See [Keep artifacts and conversations](#store).

### ResultStore

``` python
# bi_components; MemoryResultStore() by default
class ResultStore:
    def save(self, name, spec, result, *, rights) -> None  # PermissionError: kept for other rights
    def get(self, name, *, rights) -> dict | None          # None for other rights
    def spec(self, name) -> dict | None
```

``` python
create_mcp_server(engine, rights=rights_of_caller, results=MyRedisResults())  # shared by the instances of a server
```

See [An MCP server](#mcp).

### Skill, SkillStore, Skills

``` python
# bi_components; FileSystemSkillStore(root, *, read_only=False), MemorySkillStore(skills=(), *, read_only=False)
@dataclass(frozen=True)
class Skill:
    name: str; description: str; markdown: str; updated_at: str
    body: str                                          # the markdown after its front matter
    @classmethod
    def parse(cls, markdown, *, updated_at="") -> Skill
    @classmethod
    def write(cls, name, description, body) -> Skill
class SkillStore:
    def get(self, name) -> Skill | None
    def save(self, skill) -> Skill                     # SkillError in a read-only store
    def list(self) -> list[SkillSummary]               # name, description, updated_at, certified
    def delete(self, name) -> bool
    # the extension points: read, write, names, remove; summaries(), read_only, now()
class Skills:
    def __init__(self, *, certified=None, personal=None)   # personal: a store, or a function that gives one
    def list(self) -> list[SkillSummary]
    def get(self, name) -> Skill | None                # the certified one first
    def save(self, skill) -> Skill                     # SkillError: no personal store, or a certified name
    def listing(self) -> str                           # what get_skill gives without a name
    def instructions(self, *, caller=False) -> str     # certified only (the server); caller=True: and the caller's (Agent)
```

``` python
skills = Skills(certified=FileSystemSkillStore("skills", read_only=True), personal=MemorySkillStore())
```

See [Skills](#skills).

### create_mcp_server

``` python
# bi_components.mcp
create_mcp_server(engine, *, rights, author=..., results=None, result_secret=None,
                  artifacts=None, artifact_url=None, skills=None, script=None, context="",
                  limits=None, tools=None, clock=None, name=..., version=..., instructions=...,
                  **server_options) -> FastMCP
```

``` python
store = FileSystemArtifactStore("artifacts")
mcp = create_mcp_server(engine, rights=lambda: None, artifacts=store,
                        artifact_url=lambda saved: f"https://example.com/artifacts/{saved.id}")
app = mcp.http_app(path="/mcp", stateless_http=True, json_response=True)
```

See [An MCP server](#mcp). Guide: [Claude and ChatGPT](../guides/claude-chatgpt.md); reference: [MCP server](mcp-server.md).

### Agent, Turn

``` python
# bi_components.agent
class Agent:
    def __init__(self, model, server, *, system=None, hidden=("run_queries",), max_steps=12)
    async def turn(self, messages) -> Turn
    def stream(self, messages) -> AsyncIterator[dict]
    def turn_sync(self, messages) -> Turn
sse(event) -> str
STREAM_HEADERS: dict
@dataclass
class Turn:
    parts: list; history: list[dict]; title: str
    def to_dict(self) -> dict
    @staticmethod
    def check_history(history, *, max_messages=200, max_bytes=2_000_000) -> list[dict]
```

``` python
messages = [*Turn.check_history(history), {"role": "user", "content": question}]
async for event in Agent(ask, server).stream(messages):
    yield sse(event)
```

See [A conversation](#agent). Guide: [Generative AI](../guides/generative-ai.md).

### HtmlPrompt

``` python
# bi_components.prompt
@dataclass(frozen=True)
class HtmlPrompt:
    dictionary: str = ""
    instructions: str = DEFAULT_INSTRUCTIONS
    reference: str | None = None
    @classmethod
    def for_engine(cls, engine, *, setup=None, instructions=DEFAULT_INSTRUCTIONS) -> HtmlPrompt
    def system(self) -> str
    def extract(self, answer) -> tuple[str | None, str]
    def correction(self, problems) -> str
```

``` python
prompt = HtmlPrompt.for_engine(engine, setup="sandbox")
html, text = prompt.extract(ask(system=prompt.system(), messages=messages))
```

See [A model without tools](#html-prompt).

### create_chat_app

``` python
# bi_components.chat
create_chat_app(engine, model, *, rights, artifacts=None, skills=None, context="", system=None,
                title="BI Components chat", max_steps=12, name=None,
                **server_options) -> Starlette
```

``` python
app = create_chat_app(MeasuresEngine("measures.yaml", connection), ask,
                      rights=lambda request: rights_of(request.session["user"]),
                      artifacts=FileSystemArtifactStore("artifacts"))  # None: no save_artifact tool
```

See [The chat kit, served](#chat). Guide: [Chat kit](../guides/chat-kit.md).

### dashboard, visual

``` python
# bi_components.streamlit
dashboard(html, *, engine=None, rights, resolve_query=None, height=600, theme=None, state=None,
          key=None, on_event=None)
visual(html, *, title=None, height=None, theme=None, key=None)
```

``` python
dashboard(html, engine=engine, rights={"country": ["France"]}, key="sales")
```

See [Streamlit](#streamlit).

### recorded_model

``` python
# bi_components.testing
recorded_model(steps) -> model
```

``` python
ask = recorded_model([
    {"calls": [{"name": "query_data", "arguments": {"measures": ["revenue"]}}]},
    {"text": "Revenue is up."},
])
```

A model with no key, for a demo or a test: see [A conversation](#agent).

### static_dir

``` python
# bi_components
static_dir() -> Path
```

``` python
app.mount("/bi", StaticFiles(directory=static_dir()), name="bi")
```

See [Serve the library from your server](#static-dir).

## Three examples, one engine

All three run on the same [file of measures](../guides/measures-and-sql.md#a-file-of-measures), [`measures.yaml`](https://github.com/unytics/bi-components/blob/main/docs/examples/server/engines/measures.yaml), and the engine of the package: `MeasuresEngine(..., connection)` calls `sanitize_spec` and `restrict_filters`, then looks the names up in the file. [`engines/duckdb.py`](https://github.com/unytics/bi-components/blob/main/docs/examples/server/engines/duckdb.py) wraps it and declares a named query; [`demo_data.py`](https://github.com/unytics/bi-components/blob/main/docs/examples/server/demo_data.py) loads the data. The playground can also answer with [MetricFlow](../reference/semantic-layers.md#metricflow), on a dbt project with the same names: a choice of its account menu, **Measures engine**.

| | What it is | Source |
|---|---|---|
| **[A dashboard on a FastAPI backend](../examples/fastapi-direct.md)** | 1 · B. No frame: the components of a Markdown page of this site call `POST api/queries` through `<source-api>`. | [`fastapi-direct.md`](https://github.com/unytics/bi-components/blob/main/docs/examples/fastapi-direct.md) |
| **The [playground](https://unytics.io/bi-components/examples/playground/), on the example server** | 2 · B. A chat product: a static page and its API, one endpoint for the configuration of the page, one for each batch of queries. The usual shape of a web application. The same FastAPI app is the [MCP server](../guides/claude-chatgpt.md) of the examples. | [`server`](https://github.com/unytics/bi-components/tree/main/docs/examples/server) |
| **[A conversation and a dashboard in a Streamlit app](https://unytics.io/bi-components/examples/streamlit/)** | 2 · B. A conversation with the tools of the MCP server of the example server: each visual a `visual`, each saved dashboard a `dashboard` in a panel. Native widgets (a select box for the viewer, a toggle, tabs) and a fixed `dashboard`. Start here to add dashboards to an existing Streamlit app. | [`streamlit`](https://github.com/unytics/bi-components/tree/main/docs/examples/streamlit) |

The first two share one server: the endpoint that answers the frames of the playground also answers the page without a frame.

Each example has a README with its commands: the [example server](https://github.com/unytics/bi-components/tree/main/docs/examples/server) (the playground and the MCP server: how to plug your engine, store and sign-in, Docker, deployment on Cloud Run) and [`streamlit`](https://github.com/unytics/bi-components/tree/main/docs/examples/streamlit).

## JavaScript and Python names { #js-python }

The Host in JavaScript and the package in Python make the same checks; the Python API is written with objects.

| JavaScript (`bi-components-host.js`, outputs) | Python |
|---|---|
| `validateDashboard(html, options)` | `Artifact(html=html).validate(engine, **options)` |
| `createDuckDBEngine(settings)` (DuckDB-WASM in the Host page, for `<source-table>`) | none: `MeasuresEngine(measures, connection)` is another thing, a file of measures on a DuckDB connection of the server |
| `sanitizeSpec`, `restrictFilters`, `compileSQL` | `sanitize_spec`, `restrict_filters`, `compile_sql` |
| `systemPrompt`, `extractHtml`, `correctionMessage` | `HtmlPrompt.system`, `.extract`, `.correction` |
| `createConversation` (a loop without tools) | `HtmlPrompt`; `Conversation` is a stored record, not a loop |
| `planOutputs`, `renderOutputs` | `Artifact.plan`, `Artifact.render` |
| `mountVisual`, `embedDashboard` | `streamlit.visual`, `streamlit.dashboard` |
