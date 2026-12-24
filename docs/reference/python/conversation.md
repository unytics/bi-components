# MCP server, agent and chat

`bi_components.mcp`, `.agent`, `.chat`, `.prompt` and `.testing`: the tools of a model on your engine, the loop of a conversation, the chat kit served, and a model without tools. Guides: [Claude and ChatGPT](../../guides/claude-chatgpt.md), [Generative AI](../../guides/generative-ai.md), [A conversational app](../../guides/chat-kit.md). The other pages of the [Python library](index.md): its layers, its objects and the [rights](index.md#rights) every path takes.

## An MCP server { #mcp }
`bi_components.mcp` is an [MCP server](../mcp-server.md) whose answers are dashboards, with [FastMCP](https://gofastmcp.com): the tools and the `ui://` resource of the example server, by the same names, with the same answers: one list, `tools`, names those of the package and the tools of your application, in the order they are registered. By default the four that read data; `get_skill` and `save_skill` ([Skills](skills.md)) when `tools` names them. After them, the entry point decides how a live dashboard is shown: `create_mcp_server` always has `run_queries` (a Claude artifact loads its figures through it), and `save_artifact` with `artifact_url`; the [chat kit](#chat) never has `run_queries` and always has `save_artifact`. Every tool gets the [`Caller`](#caller) of the request.

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/py-mcp.svg"
<figcaption>The tools of <code>create_mcp_server</code> that read and save data, and what each one calls.</figcaption>
</figure>

``` python
# bi_components.mcp
create_mcp_server(engine, *, caller, tools=None, instructions="", results=None, result_secret=None,
                  artifact_url=None, script=None, limits=None, clock=None, components=None,
                  bundle_url=None, name=..., version=..., **server_options) -> FastMCP
@dataclass(frozen=True)
class ToolLimits(Limits):
    max_html: int = 200_000; max_shown: int = 120_000; max_state_bytes: int = 100_000; extract_rows: int = 20
caller_instructions(server) -> str | None
TOOLS: tuple[str, ...]          # what tools= names: describe_data, bi_components_reference, query_data, show_dashboard, get_skill, save_skill
SKILL_TOOLS: tuple[str, ...]    # get_skill, save_skill
ROLES: tuple[str, ...]          # ("describe_data",): the roles a HostTool may play
TOOL_WARNINGS: tuple[str, ...]
```

``` bash
pip install "bi-components[mcp,yaml]"
```

```python
import os
import duckdb
from bi_components import Caller, FileSystemArtifactStore, MeasuresEngine
from bi_components.mcp import HostTool, create_mcp_server

engine = MeasuresEngine("measures.yaml", duckdb.connect("sales.duckdb"))
store = FileSystemArtifactStore("artifacts")

def caller(request):                                       # the HTTP request of the tool call; None in stdio
    return Caller(rights=None, artifacts=store)            # every row; read the token of the session instead

def search_sources(arguments, *, caller):                  # a tool of your application, next to them
    return "..."

mcp = create_mcp_server(
    engine,
    caller=caller,
    tools=["describe_data", "bi_components_reference", "query_data", "show_dashboard",
           HostTool("search_sources", "Find the sources of a topic.",
                    {"type": "object", "properties": {"text": {"type": "string"}}, "required": ["text"]},
                    search_sources, read_only=True)],
    artifact_url=lambda saved: f"https://example.com/artifacts/{saved.id}",
    result_secret=os.environ["RESULT_SECRET"],             # optional: the same key for every instance
    instructions="The orders of the shop, one row per order.",
)

app = mcp.http_app(path="/mcp", stateless_http=True, json_response=True)   # uvicorn app:app
```

<div class="py-api" markdown>

| Argument | `create_mcp_server(engine, *, ...)` |
|---|---|
| `engine` | An `Engine`: one of the package, or yours. With `check_select(sql)` and `select(sql, *, rights)` (optional methods of `Engine`; a `ViewsEngine` has them), `query_data` also takes one `SELECT`. The comparisons of its `capabilities()` are what `query_data(compare=...)` takes: `year`, `month`, `previous` for `yoy`, `mom`, `prev_period`, and the name of any other, as the `compare` attribute ([A comparison](../mcp-server.md#a-comparison)). |
| `caller(request)` | Required: who calls a tool, a [`Caller`](#caller), read once per tool call from the HTTP request of the call (a Starlette `Request`, via FastMCP's `get_http_request()`; `None` in stdio or with the in-memory client of `Agent`). Its `rights` are handed to the engine as they are ([Rights](engines.md#rights)): with the engines of the package, `{dimension: [values]}`, and `Caller(rights=None)` reads everything; with an engine of yours, what it reads (a user object, a token), and the engine defines `rights_key`. Each tool that reads data (`query_data`, `show_dashboard`, `run_queries`) calls `engine.rights_key(rights)` first: an engine without the key it needs fails on the first call. Its `artifacts`, `skills` and `user` are the stores and the author of `save_artifact`, `get_skill` and `save_skill`. |
| `results` | Where the results of `query_data` are kept, a [`ResultStore`](artifacts.md#resultstore): a `MemoryResultStore()` by default. A result is kept with the key of the rights it was computed with (`engine.rights_key(rights)`, never the rights), and `show_dashboard` gives it only to a caller with the same key. Another storage (shared by the instances of a server) is a subclass with `save(name, spec, result, *, rights_key)`, `get(name, *, rights_key)` and `spec(name)`. |
| `result_secret` | The key that signs the name of each result (`q_` and 8 hexadecimal digits, an HMAC of the query and the key of the rights of the caller): a name another caller cites is refused, and only its own caller computes it again once it is forgotten. Random by default; give the same key (32 characters or more) to every instance that shares `results`. |
| `artifact_url(saved)` | The address `save_artifact` gives of a saved artifact: given, the server has `save_artifact`. The tool saves in `caller.artifacts` (an [`ArtifactStore`](artifacts.md#artifactstore)) an `Artifact` with its `title`, `author=caller.user`, and `id` for a new version. A caller without a store: the model is told the dashboard stays in the conversation. What the store refuses (`Forbidden`, `NotFound`, `Invalid`, a `ValueError`) is told to the model: a review, a pull request; `Forbidden` on a new version, it is told to save a copy of its own. |
| `script` | The address of `bi-components-host.js` the interface loads: jsDelivr at the version of the package by default, or your server's ([`static_dir()`](index.md#static-dir)). |
| `limits` | `ToolLimits`: the [`Limits`](engines.md#limits) of `engine.answer` (`max_rows` also bounds a result of `query_data`), and those of the tools: `max_html` (200,000), the characters of the HTML given to `show_dashboard` and `save_artifact`; `max_shown` (120,000), the characters of a result of `show_dashboard` (Claude shows no widget whose result is more than about 150,000); `max_state_bytes` (100,000), the characters of one result of `query_data` written in a dashboard; `extract_rows` (20), the rows of a result the model reads. |
| Errors | A `QueryError` of the engine is told to the model (a refusal it can correct); any other exception is logged (logger `bi_components`) and the model reads "the engine could not answer this query". |
| `tools` | The tools of the server, in their order: names among `TOOLS` and your [`HostTool`](#caller)s. By default the four that read data, which need no store; `tools=[*TOOLS, HostTool(...)]` with the skills; `tools=[]` for none of them (a host with its own tools of data: the server has `run_queries`, and `save_artifact` with `artifact_url`). Then `run_queries`, always, and `save_artifact` with `artifact_url`. Checked at creation (`ValueError`): an unknown name (the message lists those of the package), `run_queries` or `save_artifact` (decided by the entry point: the message says what to write), a name twice, a `HostTool` with the name of a tool of the package, `show_dashboard` without `query_data`, `save_skill` without `get_skill`, two tools for one role. A server that lists its tools gets a new tool of the package only when it adds it. |
| `instructions` | What the model is told besides the tools: the data, the habits of your company. Read after the instructions the package writes from `tools` (which never name a tool the server does not have: the data tool by its name, `describe_data` or the `HostTool` that replaces it), then a word of the skills with `get_skill`. `Agent` and `create_chat_app` give the model the same text. |
| `components` | [Components of your own](../define.md#the-validator-and-the-reference): the file `bi-components manifest --components` writes. The reference the model reads lists them, and `save_artifact` checks them. Or the manifest of a [bundle of your own](../bundle.md), with `bundle_url`. |
| `bundle_url` | The https address of a [bundle of your own](../bundle.md#in-a-conversation), `bi-components-acme.js`, its manifest in `components` (both or neither: `ValueError`). Every frame of the interface loads it in place of `bi-components.js` (its origin is added to the policy of the resource, and a result carries no version), `show_dashboard` checks a visual with its components, and the reference tells the model to write it as the script line of a Claude artifact: on claude.ai, an address of jsDelivr (a public npm package). |
| `clock()` | The time a result of `query_data` is computed at (`computed_at`, `2026-12-13T09:30:00Z`): now by default; your own for fixed times (tests, recordings). |
| `name`, `version`, and the rest | Given to `FastMCP` (`website_url`, `icons`, `auth`...). `host_tools=`, `context=` and `system=` are gone: they raise `TypeError`, which says to write `tools=` or `instructions=`. |

</div>

The names of the module: `TOOLS`, the six tools of the package `tools` chooses from; `SKILL_TOOLS`, the two of the skills; `ROLES`, the tools of the package a `HostTool` may replace; `TOOL_WARNINGS`, the warnings of the validator for which `show_dashboard` and `save_artifact` refuse a dashboard (`MODEL_WARNINGS` of [`bi_components.prompt`](#html-prompt), with `external-resource` and `no-component`); [`caller_instructions(server)`](skills.md#skills), the instructions with the skills of whoever calls.

The server is a `FastMCP`: mount `http_app` in FastAPI, or open it with the in-memory `fastmcp.Client`, as the playground does. FastMCP runs each tool in a thread, so the engine never blocks the event loop. The [example server](https://github.com/unytics/bi-components/blob/main/docs/examples/server/tools.py) wires it on its engine, stores and identity.

**What the model reads first.** `describe_data` answers the measures, dimensions, tables and comparisons of the engine (`engine.capabilities()`): the model calls it before any `query_data`. `bi_components_reference` answers the tags and their rules, without the names: the model calls it only before writing a visual or a dashboard.

### Caller and HostTool { #caller }

``` python
# bi_components
@dataclass(frozen=True)
class Caller:
    rights: Rights                       # required: handed to engine.query as they are (None: every row)
    user: str | None = None              # the author of what they save, the owner of what they create
    artifacts: ArtifactStore | None = None
    skills: SkillStore | None = None
    conversations: ConversationStore | None = None   # the chat app: the sidebar of the page
    groups: tuple[str, ...] = ()         # an artifact is shared with a person or with one of their groups
    policy: Policy = Policy()            # what they may do with each artifact, skill and destination
    destinations: DestinationStore | None = None     # the webhooks people add and share
    personal_destinations: tuple[PersonalDestination, ...] = ()      # « My email », « Me on Teams »
    sends: SendLog | None = None         # what was sent
    schedules: ScheduleStore | None = None           # what is sent by itself, and when
    email_list: Callable[[list[str]], Channel] | None = None         # the email to addresses typed by the person
    usage: UsageLog | None = None        # what the model consumed
    rights_of: str | None = None         # whose rights, when not those of user: written in what they send
    context: Any = None                  # anything of yours, for your tools: the library never reads it
# bi_components.mcp
@dataclass(frozen=True)
class HostTool:
    name: str; description: str; input_schema: dict
    run: Callable                        # run(arguments, *, caller) -> str | dict
    title: str | None = None; read_only: bool = False
    replaces: str | None = None          # "describe_data": this tool gives the names of the data
```

```python
from bi_components import Caller, FileSystemArtifactStore, FileSystemSkillStore, LayeredSkillStore

reviewed = FileSystemSkillStore("skills", read_only=True, metadata={"label": "Certified"})

def caller(request) -> Caller:                       # once per request
    user = request.user                              # as your sign-in, or the OAuth token of the session, sets it
    return Caller(rights=rights_of(user), user=user.email,
                  artifacts=FileSystemArtifactStore(f"data/artifacts/{user.id}"),
                  skills=LayeredSkillStore(reviewed, FileSystemSkillStore(f"data/skills/{user.id}", owner=user.email)))
```

`Caller` is who sends a request, as the host knows them: the one function `caller(request)` the host gives `create_mcp_server` and `create_chat_app` makes it, once per request, and the library reads the request through it and nothing else. The engine gets `caller.rights`; `save_artifact`, `get_skill` and `save_skill` use `caller.artifacts` and `caller.skills` (`None`: no artifact, no skill, and the tool says so to the model) and write `caller.user` as author and owner; the chat app lists, opens, saves, renames and deletes the conversations of `caller.conversations` (`None`: the page keeps them in the browser); the tools of the host get the whole caller. What a person may see and do with each artifact and skill is decided by `caller.policy`, from their `user` and their `groups`: see [Policy](artifacts.md#policy). A `Caller` checks its types (`user` a text, the stores an `ArtifactStore`, a `SkillStore` and a `ConversationStore`); `caller(request)` that returns anything else raises `TypeError`.

`HostTool` is a tool of your application, in `tools=` next to those of the package: `name` (1 to 64 letters, digits, `_` and `-`, not one of `TOOLS`), `description` (what the model reads to choose it), `input_schema` (the JSON Schema of an object, checked when the `HostTool` is made: `ValueError` otherwise), `run(arguments, *, caller)`, synchronous, run in a thread, with the `Caller` of the request. The arguments of the model are checked against `input_schema` first (`jsonschema`, in the `mcp` extra): wrong, `run` is not called and the model reads `{name} refused: {path}: {message}`. `replaces="describe_data"`: your tool gives the names of the data in place of `describe_data` (which `tools` then leaves out: both is a `ValueError`), and the instructions name it. It returns a text, or a dict (read as JSON by the model, and the `structuredContent` of the result). `title`, and `read_only=True` when it changes nothing. An exception of the package (`BIComponentsError`: `Forbidden`, `NotFound`, `QueryError`...) or a `ValueError` is told to the model, its message as it is; any other is logged (logger `bi_components`) and the model reads that the tool failed. `import bi_components` needs no FastMCP; `import bi_components.mcp` without it says what to install.

## A conversation: the loop and its parts { #agent }
`bi_components.agent` is the loop of a conversation whose model calls the tools of `create_mcp_server`: it asks the model, calls the tools it names through the in-memory client of FastMCP, gives it their results (a refusal too: the model corrects itself), and stops when it answers without a call. Behind the `mcp` extra; no provider SDK.

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/py-turn.svg"
<figcaption>One turn of <code>Agent.stream</code>: each event leaves as soon as it happens; <code>done</code> carries the turn.</figcaption>
</figure>

``` python
# bi_components.agent
class Agent:
    def __init__(self, model, server, *, hidden=("run_queries",), max_steps=12)
    async def turn(self, messages) -> Turn
    def stream(self, messages) -> AsyncIterator[dict]
    def turn_sync(self, messages) -> Turn
async def model_input(server, *, hidden=("run_queries",)) -> dict   # {contract, system, tools}
sse(event) -> str
STREAM_HEADERS: dict
@dataclass
class Turn:
    parts: list; history: list[dict]; title: str
    def to_dict(self) -> dict                  # {"contract", "parts", "history", "title"}
    @staticmethod
    def check_contract(question) -> None
    @staticmethod
    def check_history(history, *, max_messages=200, max_bytes=2_000_000) -> list[dict]
# The parts, typed dicts: what turn.parts holds
TextPart(type="text", text); ThinkingPart(type="thinking", text)
ToolPart(type="tool", name, input, output, error); VisualPart(type="visual", title, html, version)
ArtifactPart(type="artifact", id, version, title, html, url)
Part = TextPart | ThinkingPart | ToolPart | VisualPart | ArtifactPart
```

```python
from bi_components.agent import Agent, Turn

server = create_mcp_server(engine, caller=lambda request: Caller(rights=None, artifacts=store),
                           artifact_url=lambda saved: f"/artifacts/{saved.id}")
agent = Agent(ask, server)
turn = await agent.turn([*Turn.check_history(history), {"role": "user", "content": question}])
return turn.to_dict()            # {"contract", "parts", "history", "title"}
```

<div class="py-api" markdown>

| Argument | `Agent(model, server, *, hidden=..., max_steps=12)`, then `agent.turn(messages)` |
|---|---|
| `model` | `ask(*, system, messages, tools)`, sync or async: returns a text, or `{"text", "tool_calls": [{"id", "name", "arguments"}], "provider_data"}` (`arguments` as a dict or as JSON text; `provider_data` optional). A model that streams also has `ask.stream`, the same call as an iterable, sync or async, of chunks: `{"thinking": delta}`, `{"text": delta}` (or a bare text), `{"tool_calls": [...]}`, `{"provider_data": ...}`; other keys (`usage`) are ignored. |
| `messages` | Given to `turn`: the history, then the question. Each is `{"role": "user", "content"}`, `{"role": "assistant", "content", "tool_calls"}` or `{"role": "tool", "tool_call_id", "name", "content", "is_error"}`. Not changed: the new ones are in `turn.history`. |
| `server` | The server (`create_mcp_server`, a `FastMCP`), or an open `fastmcp.Client`. The model gets each tool as `{"name", "description", "input_schema"}`, all but `hidden` (`run_queries` by default). |
| `system` | Given to the model: the `instructions` of the server (those the package writes from its tools, then yours), with the [skills](skills.md) of whoever calls (`Caller.skills`), read at each turn, when the server has `get_skill`. To change it, give `instructions=` to the server: `Agent(system=...)` raises `TypeError`. ([`HtmlPrompt`](#html-prompt) of `bi_components.prompt` is for the other model: one that writes HTML blocks in its text, without tools.) |
| `hidden` | The tools the model never gets: `("run_queries",)`, for the dashboards themselves. |
| `max_steps` | The calls of the model for one question, 12 by default: then a text says it was stopped. |

</div>

**What a provider keeps.** `provider_data` is what your adapter needs again on the next call of the same question (the signed thinking blocks of Claude, the reasoning items of another provider): the loop keeps it on the assistant message and gives it back to the model until the answer, then drops it: `turn.history` never holds it, and `Turn.check_history` refuses a history that does. To show the reasoning, stream `{"thinking": delta}`; with Claude, the adapter asks for summarized thinking (`thinking: {"type": "adaptive", "display": "summarized"}`): its text is omitted by default. Give the model 16,000 `max_tokens` or more: `save_artifact` gets a whole dashboard in its arguments, cut at 4,096.

`turn` returns a `Turn`: `parts`, `history` and `title` (that of the first visual or artifact, or the question); `to_dict()` adds `contract`. `agent.turn_sync(messages)` is the same outside an event loop. `await model_input(server)` gives what the model receives with each question, `{contract, system, tools}`: the prompt (with the skills of the caller of `_CALLER`, as a turn reads them) and the tools without the hidden ones, `{name, description, input_schema}`, read by the same code as the loop; no model needed (it serves [`api/model-input`](#routes)). `Turn.check_history(history)` checks a history a browser sent back (roles, keys, at most 200 messages and 2 MB), `Turn.check_contract(question)` the `contract` of a question (the body of [`api/ask`](#routes)): both raise `ValueError`, with what to send.

**Streaming.** `agent.stream(messages)` gives the turn as events, as they happen; `turn` is its last event. With `model.stream`, the thinking and the text come as the model writes them; without it, its text comes at once. What the model or a tool raises is raised; closing the iterator stops the turn.

<div class="py-api" markdown>

| `type` | Fields | When |
|---|---|---|
| `thinking`, `text` | `text`: a delta | As the model writes it. Consecutive deltas of one kind make one part. |
| `tool_call` | `id`, `name`, `input` (shortened, without the HTML) | A call starts. |
| `part` | `part`: a `tool` part, then its `visual` or `artifact` | The call ended. |
| `done` | `parts`, `history`, `title` | Last: the turn, as `turn` returns it (the texts stripped). |

</div>

`sse(event)` writes one event as Server-Sent Events (`data: <json>`), with `contract`. The endpoint of the kit streams them when asked with `Accept: text/event-stream`, with `STREAM_HEADERS` (`Cache-Control: no-cache` and `X-Accel-Buffering: no`), and answers JSON otherwise; an error once the answer has started is an event `{"type": "error", "message"}`. Check the question and the quotas before the stream starts, so that a refusal stays a plain answer.

```python
from starlette.responses import StreamingResponse
from bi_components.agent import STREAM_HEADERS, Agent, Turn, sse

Turn.check_contract(body)                                    # body: the question of the page
messages = [*Turn.check_history(body["history"]), {"role": "user", "content": body["question"]}]

async def events():
    async for event in Agent(ask, server).stream(messages):
        yield sse(event)
return StreamingResponse(events(), media_type="text/event-stream", headers=STREAM_HEADERS)
```

**The parts** are the contract between the loop and any interface: the [chat kit](../generative-ai.md#createchat), the playground, or your own chat. Each is a typed dict of the module (`TextPart`, `ThinkingPart`, `ToolPart`, `VisualPart`, `ArtifactPart`; `Part` is any of them), a plain `dict` at run time.

<div class="py-api" markdown>

| `type` | Fields | Shown with |
|---|---|---|
| `text` | `text` | Your text: the kit reads a little Markdown (paragraphs, lists, headings, bold, italic, code). |
| `thinking` | `text` | What the model said of its thinking (a summary, when the model gives one): a block folded under the answer. Never sent back to the model. |
| `tool` | `name`, `input` and `output` (shortened to 600 characters, without the HTML), `error` | A line under the answer; `error` is a refusal the model read. |
| `visual` | `title`, `html` (the figures written in it by `show_dashboard`), `version` (of the library that checked it) | [`mountVisual`](../embed-dashboard.md#conversation-parts): a sealed frame that asks nothing. |
| `artifact` | `id`, `version`, `title`, `html` (live: named measures, no figures), `url` | [`mountArtifactPanel`](../embed-dashboard.md#conversation-parts): its queries go to your server, with the rights of who looks. |

</div>

### recorded_model { #recorded-model }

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

A model that answers recorded steps, `{"text", "calls": [{"name", "arguments"}]}`, where `"$q1"` is the first result of `query_data` and `"$a1"` the first saved artifact: a demo or a test with no key (`record.py` of the playground records its conversations with it).

## The chat kit, served { #chat }

``` python
# bi_components.chat
create_chat_app(engine, model, *, caller, tools=None, instructions="",
                title="BI Components chat", lang="en", max_steps=12, bundle=None,
                page=None, render_options=None, **server_options) -> Starlette
create_chat_server(engine, *, caller, artifact_url, tools=None, instructions="", results=None, result_secret=None,
                   script=None, limits=None, clock=None, name=..., version=..., **server_options) -> FastMCP
```

``` python
store = FileSystemArtifactStore("artifacts")
app = create_chat_app(MeasuresEngine("measures.yaml", connection), {"Fast": ask_fast, "Deep": ask_deep},
                      caller=lambda request: Caller(rights=rights_of(request.session["user"]), artifacts=store),
                      instructions="The orders of the shop, one row per order.")
```

`create_chat_app` is the ASGI app: a page (the thread, the panel and a list of conversations) at `/`, `new`, `chat/{id}`, `artifact/{id}` and `skill/{id}`, the [addresses](../generative-ai.md#createchat-history) the kit gives each conversation, each artifact and each skill (`lang`: the language of that page, of its visuals and of its dashboards), `GET api/settings`, `POST api/ask`, `POST api/queries`, the conversations, artifacts and skills, the library under `static/<version>/` (`static_dir()`, `bi_components.__version__`: kept for good by the browser, a new version, a new address) and the bundle under `bundle/`: [the routes](#routes). `caller(request)` (required) gives the [`Caller`](#caller) of whoever sent the Starlette `request`, by its session or token, once per request: `api/ask` hands it to every tool the model calls for that question, `api/queries` reads with its `rights` (with the engines of the package `Caller(rights=None)` reads every row; the engine runs in a thread, never in the event loop), and `api/artifacts/{id}` reads its `artifacts` (404 without a store or such an artifact, 403 when the store raises `Forbidden`). `tools` and `instructions` are those of `create_mcp_server`, the four tools that read data by default: add `SKILL_TOOLS` (`tools=TOOLS`; [Skills](skills.md): the prompt of each question lists the skills of whoever sent it) and your `HostTool`s. There is no Claude artifact in this page: its server never has `run_queries` (the panel asks `api/queries`) and always has `save_artifact`, after the tools of `tools` (its `artifact_url` is `api/artifacts/{id}` by default), with which a dashboard to filter, explore or keep is saved, then opened in the panel; the instructions the package writes and the description of `save_artifact` say so. Naming either in `tools` is a `ValueError`. `model` is a model (`ask`, as `Agent` takes it), or a dict of them by name, `{"Fast": ask_fast, "Deep": ask_deep}`: the page shows a choice of models, the first by default; the choice stays with its conversation and goes in each question (`"model": "Deep"` in the body of `api/ask`; another name is a 400 that names those of the app). `bundle` is the path of a [bundle of your own](../bundle.md#in-a-conversation), `bi-components-acme.js` as `bi-components bundle` writes it: the app serves it and the files it loads under `bundle/` (nothing else of its folder), the visuals of the thread and the panel load it in place of `bi-components.js`, and the server reads its manifest, `bi-components-acme.manifest.json` beside it. `components=` too is a `TypeError`; `components=` the manifest of a bundle without `bundle` is a `ValueError`: its components would be accepted and never drawn. `server_options` go to `create_chat_server` (`limits`...). `context=`, `system=` and `name=` are gone: `TypeError`, which says what to write.

`create_chat_server` is that server alone, for a chat page of yours that opens the saved dashboards in its own panel (with [`Agent`](#agent)): the options of `create_mcp_server`, `artifact_url(saved)` required (the address your panel opens), no `run_queries`, always `save_artifact`, and instructions that say there is no Claude artifact in the page. With a bundle, your page gives it to `mountVisual` and `mountArtifactPanel` (`visual` and `dashboard` of `createChat`), and the server takes its manifest in `components`: `show_dashboard` then checks a visual with its components. No `bundle_url`: `TypeError`.

### The routes { #routes }

Each route is a contract: a page of yours, or a route of yours in place of one of them, keeps it, and the thread works with either. `caller(request)` runs once per request; the stores are those of its `Caller`, so who owns what is the store's. On `api/ask` and `api/queries` it reads the JSON body too, `request.state.body`: what `body()` of `createChat` sends with each question and each query (the engine the person chose, the viewer a demo lets them pick). The browser says it: a choice of the page, checked like any input, never a proof of who is asking.

**`POST api/ask`**, a question. The body is `{contract, question, history, model}` (`model` optional: a name of the app, its first by default), with the fields of `body()` of `createChat`. `question` is a text of at most 2,000 characters, `history` the `history` of the previous answer (`[]` first). With `Accept: text/event-stream` the answer streams the [events of `Agent.stream`](#agent), each with `contract`: `thinking` and `text` deltas, `tool_call`, `part`, then `done` with `parts`, `history` and `title`, or `{"type": "error", "message"}` once the answer has started. Otherwise it is JSON, `{contract, parts, history, title}`. Refused before the stream starts, as JSON `{detail}`: 404 without a model; 400 for a body that is not JSON, another `contract` or none (`Turn.check_contract`), or a `model` the app does not have; 422 for a question or a history that is not one (`Turn.check_history`). The page refuses an answer or an event of another `contract`, or of none. A route of your own in place of this one checks the question with `Turn.check_contract` and `Turn.check_history`, and writes its answer with `sse` or `Turn.to_dict`.

<div class="py-api" markdown>

| Route | Body | Answer |
|---|---|---|
| `GET /`, `GET new`, `GET chat/{id}`, `GET artifact/{id}`, `GET skill/{id}` | | The page (yours with `page=`), the same at each and at any other address a browser opens (`Accept: text/html`), `api/`, `static/` and `bundle/` excepted: the kit reads its address. Every address in it starts at the path of the app (Starlette's `root_path`: mounted at `/chat`, or behind a proxy with `uvicorn --root-path /chat`), never at the address of the page. |
| `GET api/settings` | | `{contract, title, models, note, history, visual, dashboard}`: what the page of the kit gives `createChat` (`history`: `{base}`, the path of the app with its trailing slash, `"/"` at the root; `visual` and `dashboard` only with a bundle: `{components, bundle}`, its address from `base` and its manifest). `createClient().settings()` reads it. |
| `POST api/queries` | `{queries, artifact}`, as the panel sends them (`artifact`: `{id, version}` of the dashboard it shows, optional) | The answers of the engine, [`answer`](engines.md#answer), read with the `rights` of the caller; 422 with what is wrong. |
| `GET api/conversations?limit=50&cursor=` | | `{conversations: [ConversationSummary], next_cursor}`, the most recent first, as the store pages them (`limit` 1 to 200); each summary has the `metadata` of the host |
| `GET api/conversations/{id}` | | `{contract, id, title, messages, history, model, metadata, created_at, updated_at}` |
| `PUT api/conversations/{id}` | `{contract, title, messages, history, model, metadata}`, as the page holds it, at each question and after its answer (`metadata` optional, `{}` by default) | `{id, title, updated_at}`: the same id replaces it, its artifacts linked from their parts |
| `PATCH api/conversations/{id}` | `{title}`, `{metadata}` or both | `{id, title, updated_at}` |
| `DELETE api/conversations/{id}` | | `{deleted: true}` |
| `GET api/artifacts?limit=&cursor=&output=&destination=` | | Those with an output (`teams`), those scheduled to a destination (its id): `{artifacts: [ArtifactSummary and conversation: {id, title} or null], next_cursor}`: each with its `outline` and `outputs`, and the conversation of the caller that holds it |
| `GET api/artifacts/{id}?version=` | | `{id, version, title, html, owner, author, created_at, versions, actions, schedules, conversation}`: its last version or the one asked; `versions`, who saved each and when, the first first (`[{version, author, created_at}]`), its `version` what `?version=` takes; `actions`, what the caller may do with it ([policy](artifacts.md#policy)); `schedules`, whether the caller has a store of schedules; `conversation`, the most recent conversation of the caller that holds it (`{id, title}`, or null): **Show conversation** of the artifact alone |
| `GET api/artifacts/{id}/versions` | | `{id, versions, actions, schedules}`, as above, without its HTML |
| `POST api/artifacts/{id}/versions` | `{version, expected_version}` | That version saved again, as a new one (**Restore**): the same answer. 409 when `expected_version` is not the latest, `{detail, latest: {version, author, created_at}}` |
| `GET api/artifacts/{id}/sharing`, `GET api/skills/{id}/sharing`, `GET api/destinations/{id}/sharing` | | `{owner, shares: [{principal, level, label, kind}], levels: [{id, label}], directory, actions}`; `directory`: true when the policy has one. 403 without the action `share` |
| `POST`, `DELETE` and `PUT` of the same | `{principal, level}`; `?principal=`; `{owner}` | Shared at that level, not any more, transferred: the same answer (only `actions` when the caller may no longer share it). 400 with the message of the policy |
| `GET api/artifacts/{id}/send?version=` | | `{outputs: [{name, kind}], destinations, sends, person, actions, directory, schedules, editors, may_add, kinds}`: what may be sent and where, and what was (`sends`, those of the caller, or all with `manage_schedules`; null without a log); `editors`, who else writes its versions. 403 without the action `send` or `manage_schedules` |
| `POST api/artifacts/{id}/send` | `{version, deliveries: [{output, destination} or {output, emails}]}`, and the `body` of the page | `{ok, sends: [SendRecord]}`, sent now with the rights of the caller, rendered with `render_options`. 400 with what is refused, 429 with the message of `Policy.check_quota` |
| `GET api/artifacts/{id}/schedules` | | `{schedules: [{id, version, author, every, weekdays, day, time, timezone, deliveries, on, suspended_by, next, last, actions}]}`, those of the caller, or all with `manage_schedules`: `version`, the one sent, null for the latest; `next`, in UTC; `actions`, among `edit`, `turn` and `delete` |
| `POST api/artifacts/{id}/schedules` | `{version, every, weekdays, day, time, timezone, deliveries}`, with `id` to change one, and the `body` of the page | The schedule, of the caller; `version` null for the latest at each run. 400 with what is refused, 429 with the message of `Policy.check_quota` |
| `PATCH`, `DELETE api/schedules/{id}` | `{on}` to suspend it or enable it again | The schedule, or `{deleted: true}` |
| `GET api/quota` | | `{contract, quotas: [{label, percent, exceeded, resets_at}]}` of the caller, `[]` without one |
| `GET api/destinations` | | `{destinations: [{id, name, kind, label, address, owner, level, actions, outputs, personal, off}], may_add, kinds: [{id, label}]}`, empty when the host keeps none; `kinds`: those of `Policy.destination_kinds`; `address` masked |
| `POST api/destinations`, `PATCH`, `DELETE api/destinations/{id}` | `{name, kind, url}`; `{name}`, `{url}` or both | The destination, as above, or `{deleted: true}`. 400 with the message of `Policy.validate_destination` |
| `POST api/destinations/{id}/test` | | `{ok, message}`: a sample sent to it |
| `GET api/directory?q=` | | `{entries: [{id, label, kind}]}`: the people and the groups of `Policy.directory`, 20 at most |
| `GET api/skills`, `GET api/skills/{id}` | | `{skills: [SkillSummary]}`; a skill with its `metadata`, its `actions` (what the caller may do with it: `view`, `edit`, `delete`, `share`, `transfer`), its `markdown` and `body` |
| `DELETE api/skills/{id}` | | `{deleted: true}`, in the store of the caller: 403 when the caller may not delete it, or its store is read-only (`Forbidden`), 404 when the caller has no such skill |
| `GET api/model-input` | | `{contract, system, tools}`: what the model receives with each question of this caller, computed by the code of `api/ask` (`system` the prompt, with the skills of the caller; `tools`, `[{name, description, input_schema}]`). No model needed. |
| `GET bundle/{file}` | | The bundle given to `create_chat_app` and the files it loads |

</div>

**`metadata` of a conversation** is the host's: a JSON object (`{}` for none) the page writes, saved as it is (`Conversation.metadata` of the [store](artifacts.md#conversationstore)) and given back in the list and when the conversation is opened, so a page shows and restores what it chose with it (an account, a scope). The kit never reads it. At most 16 KB as compact UTF-8 JSON: a page of the list holds up to 200 summaries, so 3.2 MB at worst; keep ids in it, and what is large in the conversation or a store of yours. Another value, or a larger one, is a 400 that says so. The browser writes it: never a right. What the page chose with it reaches the server in the body of each question and query, and `caller(request)` checks it there, as any input.

**`api/model-input`** shows the system prompt and the tools to whoever may ask a question (a « How it works » page). A host that keeps them to itself declares its own `api/model-input` (a 404) before it mounts the app, as a shell of its own does for `/`. `model_input(server)` of `bi_components.agent` gives the same outside the app.

A caller without the store: 404, which says so (the page then hides the artifacts or the skills, and keeps the conversations in the browser). An id that is not one (1 to 128 lowercase letters, digits, `.`, `-` and `_`, never `/`), a version that is not a number, a body that is not what the table says, or a saved conversation of another `contract`: 400 with what to send or do. `Forbidden` of the store: 403; no such object: 404; a conversation over 2 MB: 413.

### Quota of questions { #quota }

`Policy.chat_quota(person)` says what a person used and their limit, in the unit you count: a `Quota`, or several, each with its `label`. A question asked once nothing is left of one of them is refused (429), with its `message` in the conversation (of several, that of the last to start again). It is checked before a question, never during an answer: the last one may go over.

``` python
from datetime import datetime, timedelta, timezone

from bi_components import Caller, FileSystemUsageLog, Policy, Quota

usage = FileSystemUsageLog("data/usage")          # a file per month; or a UsageLog of yours: write(record)

class CompanyPolicy(Policy):
    def chat_quota(self, person):
        today = datetime.now(timezone.utc).date()
        mine = [one for one in usage.list(f"{today:%Y-%m}") if one.person == person.user]
        spent = lambda since: sum(one.usage.get("cost_eur", 0) for one in mine if one.at >= since)
        next_month = (today.replace(day=1) + timedelta(days=32)).replace(day=1)
        return [Quota(spent(f"{today}"), limit=2, resets_at=today + timedelta(days=1), label="Today"),
                Quota(spent(""), limit=20, resets_at=next_month, label="This month", message="Your 20 € of the month are used")]

Caller(rights=..., user=user.email, policy=CompanyPolicy(), usage=usage)
```

The log gets a `ModelUsage` per call of the model: `at`, `person`, `model`, `question` (the calls of one question share it) and `usage`, the dict your model function gave, as it is: `{"text", "tool_calls", "usage": {"input_tokens": 1200, "cost_eur": 0.01}}`, or `{"usage": {...}}` chunks of `ask.stream` (the last value of each key; the input tokens first, so that a stopped answer counts them). Without it, the call is logged with `{}` and nothing counts. A log that fails is said in the logs of the server, and the answer goes on.

Under the composer, the page shows the most used one, « Today: 42% used » (`texts.quotaOf`; `texts.quota` without a label), never the amounts. `quota: false` in `createChat` hides it; `quotaHtml(await chat.client.quota())` draws them all, a round gauge and a bar each, where you want: the account menu. An `api/ask` of yours calls `check_chat_quota(person)` (raises `QuotaExceeded`) and gives `on_usage=` to `agent.stream`.

**A shell of your own.** `page=` is your page, its HTML or `page(request)` (which returns the HTML or a Starlette `Response`), served wherever the kit serves its own, your pages (`onRoute`) included. Every other route stays; to replace `api/ask`, declare yours before mounting the app, keeping its contract. The page reads `api/settings` with [`createClient`](../generative-ai.md#createclient) and gives them to `createChat` (`history` with them). Write the addresses of your page from the path of the app, never relative to the page: `chat/{id}` would read `static/` under `chat/`. The library is at `static/<version>/` (`f"{base}static/{bi_components.__version__}/bi-components-chat.js"`); an address without the version is refused. A page opened before an update still loads its files, those of the new version, not kept.

```python
app = create_chat_app(engine, ask, caller=caller_of, page=Path("shell.html").read_text())
```

[`python -m bi_components chat`](../cli.md#python-chat) serves the kit on your data, with Starlette: `pip install "bi-components[chat]"` (FastMCP, DuckDB, PyYAML). A starting point, to copy and adapt ([`chat.py`](https://github.com/unytics/bi-components/blob/main/python/src/bi_components/chat.py)).

## A model without tools { #html-prompt }
A model that answers with one block of HTML in its text, and calls no tool, gets its prompt from `HtmlPrompt` of `bi_components.prompt`: the instructions, the tags the engine accepts and its names. Its answer is read and corrected with the same object:

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/py-html-prompt.svg"
<figcaption>The same <code>HtmlPrompt</code> writes the prompt, reads the answer and writes the correction.</figcaption>
</figure>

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
