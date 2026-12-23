# Python library

The guide: [In your app](../../guides/in-your-app.md). This page is the overview: the package in layers, its objects and the rights every path takes. Each public name is documented once, on the page of its module: [Engines and queries](engines.md), [Artifacts and stores](artifacts.md), [Outputs and channels](outputs.md), [MCP server, agent and chat](conversation.md), [Skills](skills.md), [Streamlit](streamlit.md) and [Errors](errors.md).

BI Components run in the browser. A Python application answers their queries, and the Python package does the part every application repeats: it checks each query, applies the rights of the user, compiles SQL expressions, renders the outputs of a dashboard, serves its tools to a model, and shows sandboxed dashboards in Streamlit.

``` bash
pip install bi-components
```

It has no dependency, and needs Python 3.10 or later (3.11 for the extras `mcp` and `chat`, which FastMCP needs). Each engine and integration has its extra (`pip install "bi-components[duckdb]"`, `[mcp]`, `[chat]`, `[sqlglot]`...): without it, the import says what to install. The package is typed (`py.typed`).

The wheel of each platform carries the renderer of the outputs, so that no Node is needed: Linux x64 and arm64 (glibc 2.28 or later), macOS 11 or later (arm64 and x64), Windows x64 and arm64. Elsewhere pip installs the pure wheel, which renders with the system's Node.js (18 or later).

On Alpine (musl): the pure wheel is installed; install Node (`apk add nodejs`) to render outputs.

## Hello world { #hello-world }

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

A page with `<source-api url="/api/queries">` sends the queries of its components in one request. With FastAPI, the endpoint is four lines; `rights_of` is yours, the rights of the signed-in user:

```python
@app.post("/api/queries")
def queries(body: dict):
    return engine.answer(body, rights=rights_of(current_user()))
```

Both server-side setups use the package:

| Setup | In Python you write | Example |
|---|---|---|
| [B · Your server](../../guides/your-server.md) | One endpoint that answers batches of queries | [A dashboard on a FastAPI backend](../../examples/fastapi-direct.md) |
| [2 · A model in your app](../../guides/model-in-your-app.md) | The same endpoint and a page that calls `embedDashboard`, or one call in a Streamlit app | The [playground](https://unytics.io/bi-components/examples/playground/), on FastAPI, or one call in the [Streamlit example](https://unytics.io/bi-components/examples/streamlit/) |

## The package, in layers { #layers }

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/py-layers.svg"
<figcaption>Your engine, in the tint, is the one piece every path goes through.</figcaption>
</figure>

| Layer | Modules | What it gives | Guide | Reference |
|---|---|---|---|---|
| Integrations | `bi_components.streamlit`, `.chat`, `.testing` | `dashboard` and `visual` in Streamlit, `create_chat_app` (the chat kit, served), `recorded_model` (a model with no key) | [In your app](../../guides/in-your-app.md), [Chat kit](../../guides/chat-kit.md) | [Streamlit](streamlit.md), [chat kit](conversation.md#chat), [`recorded_model`](conversation.md#recorded-model) |
| Conversation and agent | `bi_components.agent`, `.prompt` | `Agent` (the loop: `turn`, `stream` as events, `turn_sync`), `Turn`, `sse`; `HtmlPrompt`, for a model without tools | [Generative AI](../../guides/generative-ai.md) | [Agent](conversation.md#agent), [HtmlPrompt](conversation.md#html-prompt) |
| MCP server | `bi_components.mcp` | `create_mcp_server(engine, caller=...)`: the tools of a model, the `ui://` resource; `Caller`, `HostTool` | [Claude and ChatGPT](../../guides/claude-chatgpt.md) | [MCP server](conversation.md#mcp), [Skills](skills.md) |
| Artifacts and outputs | `bi_components` (`Artifact`), `.outputs`, `.channels` | `Artifact.validate`, `.plan`, `.render`; `Plan`, `RenderResult` and its `send`; the channels, an optional brick | [Outputs](../../guides/outputs.md) | [Artifact](artifacts.md#artifact), [Outputs and channels](outputs.md) |
| Storage | `bi_components.store` | `ArtifactStore`, `ConversationStore`, `ResultStore` and their implementations, on files or in memory | [Claude and ChatGPT](../../guides/claude-chatgpt.md) | [Artifacts and stores](artifacts.md#store) |
| Engines | `bi_components`, `.measures`, `.cube`, `.metricflow`, `.dbt_semantic_layer`, `.engine_layer`, `.views`, `.errors` | `Engine` and its classes (`MeasuresEngine`, `CubeEngine`...), `Measures`, `Limits`, `QueryError` and the other exceptions, `Rights`, `EngineLayer`, `ViewRegistry` | [Your server](../../guides/your-server.md), [Semantic layers](../../guides/semantic-layers.md) | [Engines and queries](engines.md), [Errors](errors.md) |
| Checks | `bi_components.spec`, `.sql`, `.contract` | `sanitize_spec`, `restrict_filters`, `compile_sql`, `build_capabilities`: stateless functions | [Measures and SQL](../../guides/measures-and-sql.md) | [What each function checks](engines.md#what-each-function-checks) |

## The objects { #objects }

A method lives on the object it acts on: a dashboard is checked with `artifact.validate(engine)`, an engine answers with `engine.answer(batch, rights=...)`, a registry of views makes its engine with `registry.engine(...)`. An engine is made by its class, one way each (`MeasuresEngine(...)`, `CubeEngine(...)`); a function of a module either makes an object (`create_mcp_server`) or is a stateless check (`sanitize_spec`, `compile_sql`). Everything else is private: it is not in the `__all__` of its module, or its name starts with `_` (the modules `_state`, `_mcp_app` and `_syntax_tree` too), and it may change in any version. The docstring of each public class ends with its extension points: what to subclass or override, all public names (`Engine.query`, `ArtifactStore.write_version`, `ChatChannel.post_card`...).

### Rights { #rights }

``` python
# bi_components
Rights = Any   # whatever the host and its engine agree on
```

Every path that reads data takes `rights`, a required keyword: `engine.answer`, `engine.query`, `engine.select`, `plan.answers`, `artifact.render`, `streamlit.dashboard`, and, for `create_mcp_server` and `create_chat_app`, the `rights` of the [`Caller`](conversation.md#caller) their function `caller(request)` gives for each request. The library carries them to the engine without reading them, and binds what it keeps to their key, `engine.rights_key(rights)`. The engines of the package read `{dimension: [allowed values]}`, `rights=None` every row: written, never implied by a forgotten argument. An engine of yours may receive a user object or a token, and defines `rights_key`. The whole contract, whose rights a query runs with and the key: [Rights](engines.md#rights).

| Object | What it is for | The typical call |
|---|---|---|
| [`Engine`](engines.md#engine) | Answers the queries of the components, with the rights of the viewer. | `engine.answer(body, rights=...)` |
| [`Measures`](engines.md#measuresengine) | A file of measures, read and checked. | `Measures.load("measures.yaml")` |
| [`Artifact`](artifacts.md#artifact) | A dashboard (HTML): check it, render it into an email, cards, Excel or PNG. | `Artifact(html=h).validate(engine)`, `.render(engine, rights=...)` |
| [`Plan`, `RenderResult`](outputs.md#plan) | The steps of a render, when you run the queries yourself. | `plan = artifact.plan(); plan.render(plan.answers(engine, rights=...))` |
| [`Channel`, `Delivery`](outputs.md#channels) | Optional: sends a `RenderResult` to Slack, Teams, Google Chat or email. Stateless, no scheduling. | `result.send([Delivery("slack", SlackWebhook(url))])` |
| [`ArtifactStore`, `ConversationStore`, `ResultStore`](artifacts.md#store) | Where the versions, the conversations and the results of `query_data` live. | `store.save(Artifact(html=h, title="Sales"))`, `store.get(id)` |
| [`create_mcp_server`](conversation.md#mcp) | The engine as MCP tools, for a model. | `create_mcp_server(engine, caller=lambda request: Caller(rights=None))` |
| [`Caller`, `HostTool`](conversation.md#caller) | Who sends a request (rights, user, stores), made once per request by the host; a tool of the host next to those of the package. | `Caller(rights=rights_of(user), user=user.email, artifacts=store)` |
| [`Agent`](conversation.md#agent) | The loop of a model that calls these tools. | `await Agent(ask, server).turn(messages)` |
| [`HtmlPrompt`](conversation.md#html-prompt) | For a model without tools: the prompt, the HTML of its answer, the correction. | `HtmlPrompt.for_engine(engine).system()` |
| [`streamlit.dashboard`, `streamlit.visual`](streamlit.md) | A sandboxed dashboard, or a frozen visual, in Streamlit. | `dashboard(html, engine=engine, rights=rights)` |

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/py-objects-report.svg"
<figcaption>A dashboard, its report and the engine. Cyan arrows: what a method returns. Grey arrows: what it calls.</figcaption>
</figure>

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/py-objects-chat.svg"
<figcaption>A conversation: the loop calls the tools of the MCP server, which call the engine and the stores.</figcaption>
</figure>

## The root of the package { #root }

`from bi_components import ...` gives what a server uses; the rest is public in its module. Each name is documented once, on the page of its module:

| Names | Documented in |
|---|---|
| `Engine`, `Limits`, `MeasuresEngine`, `Measures`, `CubeEngine`, `MetricFlowEngine`, `DbtSemanticLayerEngine` | [Engines and queries](engines.md) |
| `Artifact`, `ArtifactSummary`, `ConversationSummary`, `Page`, `ArtifactStore`, `FileSystemArtifactStore`, `MemoryArtifactStore`, `Conversation`, `ConversationStore`, `FileSystemConversationStore`, `MemoryConversationStore`, `ResultStore`, `MemoryResultStore` | [Artifacts and stores](artifacts.md) |
| `Skill`, `SkillSummary`, `SkillStore`, `FileSystemSkillStore`, `MemorySkillStore`, `LayeredSkillStore` | [Skills](skills.md) |
| `Caller` | [Caller and HostTool](conversation.md#caller) |
| `DestinationStore`, `PersonalDestination`, `DestinationAccess`, `send_artifact`, `SendLog`, `SendRecord`, `FernetVault` | [Destinations and sends](artifacts.md#destinations) |
| `ScheduleStore`, `Schedule`, `ScheduleAccess`, `run_schedule`, `run_due_schedules` | [Schedules](artifacts.md#schedules) |
| `Quota`, `check_chat_quota`, `UsageLog`, `ModelUsage`, `FileSystemUsageLog`, `MemoryUsageLog` | [Quota of questions](conversation.md#quota) |
| `Policy`, `Level`, `Share`, `Sharing`, `ArtifactAccess`, `SkillAccess` | [Policy](artifacts.md#policy) |
| `QueryOrigin`, `query_origin`, `query_origin_set` | [Where a query comes from](engines.md#query-origin) |
| `QueryError`, `BIComponentsError` (and in `bi_components.errors`: `Forbidden`, `NotFound`, `Invalid`...) | [Errors](errors.md) |
| `Rights` | [Rights](#rights) |
| `static_dir` | [Below](#static-dir) |
| `__version__` | The version of the package (`"1.48.0"`), the version of the JavaScript library it carries; `"0.0.0"` when it is not installed. |

## Serve the library from your server { #static-dir }

``` python
# bi_components
static_dir() -> Path
```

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

## Three examples, one engine

All three run on the same [file of measures](../../guides/measures-and-sql.md#a-file-of-measures), [`measures.yaml`](https://github.com/unytics/bi-components/blob/main/docs/examples/server/engines/measures.yaml), and the engine of the package: `MeasuresEngine(..., connection)` calls `sanitize_spec` and `restrict_filters`, then looks the names up in the file. [`engines/duckdb.py`](https://github.com/unytics/bi-components/blob/main/docs/examples/server/engines/duckdb.py) wraps it and declares a named query; [`demo_data.py`](https://github.com/unytics/bi-components/blob/main/docs/examples/server/demo_data.py) loads the data. The playground can also answer with [MetricFlow](../semantic-layers.md#metricflow), on a dbt project with the same names: a choice of its account menu, **Measures engine**.

| | What it is | Source |
|---|---|---|
| **[A dashboard on a FastAPI backend](../../examples/fastapi-direct.md)** | 1 · B. No frame: the components of a Markdown page of this site call `POST api/queries` through `<source-api>`. | [`fastapi-direct.md`](https://github.com/unytics/bi-components/blob/main/docs/examples/fastapi-direct.md) |
| **The [playground](https://unytics.io/bi-components/examples/playground/), on the example server** | 2 · B. A chat product: a static page and its API, one endpoint for the configuration of the page, one for each batch of queries. The usual shape of a web application. The same FastAPI app is the [MCP server](../../guides/claude-chatgpt.md) of the examples. | [`server`](https://github.com/unytics/bi-components/tree/main/docs/examples/server) |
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

## Former sections of this page { #moved }

This reference was one page. Its sections are now on the page of their module, and their former addresses lead there: [Answer the queries of a page](engines.md#answer){ #answer .moved }, [Your own engine](engines.md#fastapi-in-ten-lines){ #fastapi-in-ten-lines .moved }, [What each function checks](engines.md#what-each-function-checks){ #what-each-function-checks .moved }, [Another database than DuckDB](engines.md#another-database-than-duckdb){ #another-database-than-duckdb .moved }, [The same rules as the JavaScript](engines.md#the-same-rules-as-the-javascript){ #the-same-rules-as-the-javascript .moved }, [Check a dashboard before you show it](artifacts.md#check-a-dashboard-before-you-show-it){ #check-a-dashboard-before-you-show-it .moved }, [Keep artifacts and conversations](artifacts.md#store){ #store .moved }, [Write a storage](artifacts.md#write-a-storage){ #write-a-storage .moved }, [Send a dashboard](outputs.md#outputs){ #outputs .moved }, [Channels](outputs.md#channels){ #channels .moved }, [A conversation](conversation.md#agent){ #agent .moved }, [The chat kit, served](conversation.md#chat){ #chat .moved }, [A model without tools](conversation.md#html-prompt){ #html-prompt .moved }, [An MCP server](conversation.md#mcp){ #mcp .moved }, [Skills](skills.md#skills){ #skills .moved }, [Streamlit](streamlit.md#streamlit){ #streamlit .moved }, [The visuals of a conversation](streamlit.md#visual){ #visual .moved }, [Streamlit alone, or with BI Components](../../compare/bi-tools.md#streamlit){ #streamlit-alone-or-with-bi-components .moved }, [Errors](errors.md#errors){ #errors .moved }. [Every object, one by one](#root){ #every-object .moved } is now the entry of each name on the page of its module.
