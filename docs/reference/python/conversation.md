# MCP server, agent and chat

`bi_components.mcp`, `.agent`, `.chat`, `.prompt` and `.testing`: the tools of a model on your engine, the loop of a conversation, the chat kit served, and a model without tools. Guides: [Claude and ChatGPT](../../guides/claude-chatgpt.md), [Generative AI](../../guides/generative-ai.md), [A conversational app](../../guides/chat-kit.md). The other pages of the [Python library](index.md): its layers, its objects and the [rights](index.md#rights) every path takes.

## An MCP server { #mcp }
`bi_components.mcp` is an [MCP server](../mcp-server.md) whose answers are dashboards, with [FastMCP](https://gofastmcp.com): the five tools and the `ui://` resource of the example server, by the same names, with the same answers; with `skills`, `get_skill` and `save_skill` ([Skills](skills.md)).

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/py-mcp.svg"
<figcaption>The five tools of <code>create_mcp_server</code>, and what each one calls.</figcaption>
</figure>

``` python
# bi_components.mcp
create_mcp_server(engine, *, rights, author=..., results=None, result_secret=None,
                  artifacts=None, artifact_url=None, skills=None, script=None, context="",
                  limits=None, tools=None, clock=None, name=..., version=..., instructions=...,
                  **server_options) -> FastMCP
@dataclass(frozen=True)
class ToolLimits(Limits):
    max_html: int = 200_000; max_shown: int = 120_000; max_state_bytes: int = 100_000; extract_rows: int = 20
caller_instructions(server) -> str | None
TOOLS: tuple[str, ...]          # bi_components_reference, query_data, show_dashboard, run_queries, save_artifact
SKILL_TOOLS: tuple[str, ...]    # get_skill, save_skill
INSTRUCTIONS: str
TOOL_WARNINGS: tuple[str, ...]
```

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
| `engine` | An `Engine`: one of the package, or yours. With `check_select(sql)` and `select(sql, *, rights)` (optional methods of `Engine`; a `ViewsEngine` has them), `query_data` also takes one `SELECT`. The comparisons of its `capabilities()` are what `query_data(compare=...)` takes: `year`, `month`, `previous` for `yoy`, `mom`, `prev_period`, and the name of any other, as the `compare` attribute ([A comparison](../mcp-server.md#a-comparison)). |
| `rights()` | Required: the rights of whoever calls a tool, read at each call and handed to the engine as they are ([Rights](engines.md#rights)): with the engines of the package, `{dimension: [values]}`, and `rights=lambda: None` reads everything; with an engine of yours, what it reads (a user object, a token), and the engine defines `rights_key`. Each tool that reads data (`query_data`, `show_dashboard`, `run_queries`) calls `engine.rights_key(rights)` first: an engine without the key it needs fails on the first call. |
| `author()` | Who saves an artifact: the email or subject of the OAuth token by default. |
| `results` | Where the results of `query_data` are kept, a [`ResultStore`](artifacts.md#resultstore): a `MemoryResultStore()` by default. A result is kept with the key of the rights it was computed with (`engine.rights_key(rights)`, never the rights), and `show_dashboard` gives it only to a caller with the same key. Another storage (shared by the instances of a server) is a subclass with `save(name, spec, result, *, rights_key)`, `get(name, *, rights_key)` and `spec(name)`. |
| `result_secret` | The key that signs the name of each result (`q_` and 8 hexadecimal digits, an HMAC of the query and the key of the rights of the caller): a name another caller cites is refused, and only its own caller computes it again once it is forgotten. Random by default; give the same key (32 characters or more) to every instance that shares `results`. |
| `skills` | The skills the model may read: a `Skills(certified=..., personal=...)`, or a `SkillStore` of certified skills. Adds `get_skill`, and `save_skill` with a personal store; the instructions list the certified skills. None (the default): no tool, no word of them. See [Skills](skills.md). |
| `artifacts`, `artifact_url` | Where `save_artifact` saves: an [`ArtifactStore`](artifacts.md#artifactstore), or a function `save(artifact)` (an `Artifact` with its `title`, `author`, and `id` for a new version) that returns what it saved (`id`, `version`) and raises `ValueError` to refuse (a review, a pull request); `artifact_url(saved)`, the address the tool gives. Without `artifacts`, no `save_artifact`. |
| `script` | The address of `bi-components-host.js` the interface loads: jsDelivr at the version of the package by default, or your server's ([`static_dir()`](index.md#static-dir)). |
| `context` | What the model is told of the data, at the end of the reference. |
| `limits` | `ToolLimits`: the [`Limits`](engines.md#limits) of `engine.answer` (`max_rows` also bounds a result of `query_data`), and those of the tools: `max_html` (200,000), the characters of the HTML given to `show_dashboard` and `save_artifact`; `max_shown` (120,000), the characters of a result of `show_dashboard` (Claude shows no widget whose result is more than about 150,000); `max_state_bytes` (100,000), the characters of one result of `query_data` written in a dashboard; `extract_rows` (20), the rows of a result the model reads. |
| Errors | A `QueryError` of the engine is told to the model (a refusal it can correct); any other exception is logged (logger `bi_components`) and the model reads "the engine could not answer this query". |
| `tools` | The tools to register, among `TOOLS`: all by default. Leave one out to write your own under its name. |
| `clock()` | The time a result of `query_data` is computed at (`computed_at`, `2026-12-13T09:30:00Z`): now by default; your own for fixed times (tests, recordings). |
| `name`, `version`, `instructions`, and the rest | Given to `FastMCP` (`website_url`, `icons`, `auth`...). `instructions` is `INSTRUCTIONS` by default, followed by the skills when there are some. |

</div>

The names of the module: `TOOLS`, the five tools `tools` chooses from; `SKILL_TOOLS`, the two that `skills` adds; `INSTRUCTIONS`, what the model is told by default; `TOOL_WARNINGS`, the warnings of the validator for which `show_dashboard` and `save_artifact` refuse a dashboard (`MODEL_WARNINGS` of [`bi_components.prompt`](#html-prompt), with `external-resource` and `no-component`); [`caller_instructions(server)`](skills.md#skills), the instructions with the skills of whoever calls.

The server is a `FastMCP`: mount `http_app` in FastAPI, or open it with the in-memory `fastmcp.Client`, as the playground does. FastMCP runs each tool in a thread, so the engine never blocks the event loop. The [example server](https://github.com/unytics/bi-components/blob/main/docs/examples/server/tools.py) wires it on its engine, stores and identity. `import bi_components` needs no FastMCP; `import bi_components.mcp` without it says what to install.

## A conversation: the loop and its parts { #agent }
`bi_components.agent` is the loop of a conversation whose model calls the tools of `create_mcp_server`: it asks the model, calls the tools it names through the in-memory client of FastMCP, gives it their results (a refusal too: the model corrects itself), and stops when it answers without a call. Behind the `mcp` extra; no provider SDK.

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/py-turn.svg"
<figcaption>One turn of <code>Agent.stream</code>: each event leaves as soon as it happens; <code>done</code> carries the turn.</figcaption>
</figure>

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
# The parts, typed dicts: what turn.parts holds
TextPart(type="text", text); ThinkingPart(type="thinking", text)
ToolPart(type="tool", name, input, output, error); VisualPart(type="visual", title, html, version)
ArtifactPart(type="artifact", id, version, title, html, url)
Part = TextPart | ThinkingPart | ToolPart | VisualPart | ArtifactPart
```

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
| `system` | What the model is told: the `instructions` of the server by default (`server.instructions`, to put in a text of yours), with the [skills](skills.md) of whoever calls, read at each turn, when the server has skills. ([`HtmlPrompt`](#html-prompt) of `bi_components.prompt` is for the other model: one that writes HTML blocks in its text, without tools.) |
| `hidden` | The tools the model never gets: `("run_queries",)`, for the dashboards themselves. |
| `max_steps` | The calls of the model for one question, 12 by default: then a text says it was stopped. |

</div>

`turn` returns a `Turn`: `parts`, `history` and `title` (that of the first visual or artifact, or the question). `agent.turn_sync(messages)` is the same outside an event loop. `Turn.check_history(history)` checks a history a browser sent back (roles, keys, at most 200 messages and 2 MB): it raises `ValueError`.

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
create_chat_app(engine, model, *, rights, artifacts=None, skills=None, context="", system=None,
                title="BI Components chat", max_steps=12, name=None,
                **server_options) -> Starlette
```

``` python
app = create_chat_app(MeasuresEngine("measures.yaml", connection), ask,
                      rights=lambda request: rights_of(request.session["user"]),
                      artifacts=FileSystemArtifactStore("artifacts"))  # None: no save_artifact tool
```

`create_chat_app` is the ASGI app (`rights(request)`: the rights of whoever sent the Starlette `request`, read at each request, by its session or token, handed to the engine as they are, as in `create_mcp_server`; with the engines of the package `rights=lambda request: None` reads every row; the engine runs in a thread, never in the event loop): `GET /`, the library under `static/` (`static_dir()`), `POST api/ask`, `POST api/queries` and `GET api/artifacts/{id}`. `artifacts` is the `ArtifactStore` where the model saves dashboards; `None` (the default) saves nothing, as in `create_mcp_server`: the model has no `save_artifact` tool and `api/artifacts` answers 404. `skills`: see [Skills](skills.md); its `personal(request)` gives the store of whoever sent the request.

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
