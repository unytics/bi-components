"""The loop of a conversation whose model calls the tools of an MCP server of dashboards: `pip install "bi-components[mcp]"`.

    from bi_components.agent import Agent
    from bi_components.mcp import create_mcp_server

    server = create_mcp_server(engine, caller=lambda request: Caller(rights=None, artifacts=store),
                               artifact_url=lambda saved: f"/artifacts/{saved.id}")
    agent = Agent(ask, server)
    turn = await agent.turn([{"role": "user", "content": "Revenue by country?"}])   # or agent.turn_sync(...)
    turn.parts      # what a page shows: texts, tool calls, frozen visuals, live artifacts
    turn.history    # the messages to send back with the next question

The model is yours, any provider: `ask(*, system, messages, tools)` returns a text, or `{"text", "tool_calls"}`, or
`{"text", "tool_calls", "provider_data"}` (it may be async). No provider SDK here: the adapter to each provider is
yours. A model that streams also has `ask.stream(*, system, messages, tools)`, an iterable (sync or async) of chunks:
`{"thinking": delta}`, `{"text": delta}` (or a bare text), `{"tool_calls": [...]}`, `{"provider_data": ...}`,
`{"usage": {...}}` and anything else the loop ignores. Without it, the loop asks `ask` and gives its text at once.

`usage`: what the call consumed, a dict of yours (`{"input_tokens": 1200, "output_tokens": 80}`), beside the text of
`ask` or as chunks of `ask.stream` (several: the last value of each key; give the input tokens as soon as they are known,
an answer that is stopped counts them). The loop gives it to `on_usage`, once per call of the model, and never reads it: the chat
app writes it in `Caller.usage` (bi_components.usage).

    system:   the instructions of the MCP server (`create_mcp_server(..., instructions=...)`), with the skills of
              whoever asks when it has get_skill (`caller_instructions`): the same text for every client of the server
    messages: {"role": "user", "content": text}
              {"role": "assistant", "content": text, "tool_calls": [{"id", "name", "arguments": {...}}], "provider_data": ...}
              {"role": "tool", "tool_call_id": id, "name": name, "content": text, "is_error": bool}
    tools:    [{"name", "description", "input_schema"}], as tools/list of the MCP server gives them

`provider_data`: what the model needs again within one question and the loop never reads (the signed thinking blocks
of Claude, the thought signatures of Gemini, the reasoning items of OpenAI). The loop keeps it on that assistant
message and gives it back unchanged, in `messages`, to the next calls of the model for the same question (after its
tool calls); with several `{"provider_data": ...}` chunks, the last one. It does not survive the question: it is not
in `Turn.history` (the APIs of the providers drop the reasoning of the questions before; its raw blocks never travel to
the browser), and a history sent back with it is refused (`Turn.check_history`).

To show the reasoning of the model while it thinks, give its deltas as `{"thinking": delta}` chunks of `ask.stream`:
with Claude, the adapter asks for summarized thinking (`thinking: {"type": "adaptive", "display": "summarized"}`): the
text of the thinking is omitted by default. Ask the model for 16,000 output tokens at
least (`max_tokens`): save_artifact receives the HTML of a whole dashboard in one argument, cut at 4,096.

The loop asks the model, calls the tools it names through the in-memory client of FastMCP, gives it their results
(a refusal too: the model corrects itself, as in Claude), and stops when it answers without a call, or after
`max_steps` calls of the model.

The parts are the contract between the loop and any interface (the chat kit of `bi-components/chat`, the playground,
your own React page): a list of dicts, in the order of the answer.

    {"type": "text", "text": str}
    {"type": "tool", "name": str, "input": str, "output": str, "error": bool}   # a call, shortened, without its HTML
    {"type": "visual", "title": str | None, "html": str, "version": str | None} # show_dashboard: frozen figures
    {"type": "artifact", "id": str, "version": int, "title": str, "html": str, "url": str}   # save_artifact: live

    {"type": "thinking", "text": str}                                          # what the model thought, when it says it

`Agent.stream` gives the same turn as events, as they happen (the parts are the fold of the events: consecutive
deltas of one kind make one part; the texts are stripped at the end and the empty ones dropped):

    {"type": "thinking", "text": delta}     {"type": "text", "text": delta}
    {"type": "tool_call", "id", "name", "input"}                                # a call starts
    {"type": "part", "part": Part}                                              # a call ended: its tool part, then its visual or artifact
    {"type": "done", "parts", "history", "title"}                               # the turn, as Agent.turn returns it

`sse(event)` writes one event as Server-Sent Events, with `contract`, to answer with `STREAM_HEADERS`: the endpoint of
the kit answers them when asked `Accept: text/event-stream` (an error during the turn: `{"type": "error", "message"}`,
written by the endpoint); `Turn.to_dict()` is the JSON answer, with `contract` too. `Turn.check_contract(body)` checks
the `contract` of the question a page sends (createChat sends it): an endpoint of yours checks it first, with a 400.

A `visual` is shown with `mountVisual` of `bi-components-host.js` (a sandboxed frame that asks nothing), an
`artifact` with `mountArtifactPanel` (its queries go to your server, with the rights of whoever looks at it).
"""

from __future__ import annotations

import asyncio
import contextlib
import inspect
import json
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any, AsyncIterator, Awaitable, Callable, Literal, TypedDict, Union

try:
    from fastmcp import FastMCP
except ImportError as error:  # pragma: no cover - the extra is not installed
    raise ImportError('bi_components.agent needs FastMCP: pip install "bi-components[mcp]"') from error

if TYPE_CHECKING:
    from fastmcp import Client

from ._state import _without_state
from .usage import _usage_in, _written
from .validate import _without_page_tags
from .contract import CONTRACT, _is_contract, _show_contract

__all__ = [
    "Agent", "Turn", "model_input", "sse", "STREAM_HEADERS",
    "TextPart", "ThinkingPart", "ToolPart", "VisualPart", "ArtifactPart", "Part",
]

# What an answer of Server-Sent Events goes with: kept by no cache, buffered by no proxy (nginx reads X-Accel-Buffering)
STREAM_HEADERS = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}

MAX_STEPS = 12              # calls of the model for one question
MAX_HISTORY = 200           # messages: the questions, the calls of the model and their results
MAX_HISTORY_BYTES = 2_000_000   # the conversation as JSON: a few dashboards of 200,000 characters
SHOWN = 600                 # the characters of a call and of its result in a `tool` part
HIDDEN_TOOLS = ("run_queries",)   # for the dashboards themselves (a Claude artifact: create_mcp_server), never the model


class TextPart(TypedDict):
    """Extension points: none (a value)."""
    type: Literal["text"]
    text: str


class ThinkingPart(TypedDict):
    """Extension points: none (a value)."""
    type: Literal["thinking"]
    text: str


class ToolPart(TypedDict):
    """Extension points: none (a value)."""
    type: Literal["tool"]
    name: str
    input: str
    output: str
    error: bool


class VisualPart(TypedDict):
    """Extension points: none (a value)."""
    type: Literal["visual"]
    title: str | None
    html: str
    version: str | None


class ArtifactPart(TypedDict):
    """Extension points: none (a value)."""
    type: Literal["artifact"]
    id: str
    version: int
    title: str
    html: str
    url: str


Part = Union[TextPart, ThinkingPart, ToolPart, VisualPart, ArtifactPart]
_Ask = Callable[..., Union[str, dict, Awaitable[Union[str, dict]]]]


@dataclass
class Turn:
    """The answer to one question: `parts` (what a page shows), `history` (every message, the new ones included,
    without their `provider_data`: send it back with the next question) and `title` (of the first visual or artifact,
    or the question).
    Extension points: none (a value)."""

    parts: list[Part] = field(default_factory=list)
    history: list[dict] = field(default_factory=list)
    title: str = ""

    def to_dict(self) -> dict:
        """`{"contract", "parts", "history", "title"}`: the JSON an endpoint answers (`readAnswer` of the chat kit
        refuses an answer without `contract`, or with another)."""
        return {"contract": CONTRACT, "parts": self.parts, "history": self.history, "title": self.title}

    @staticmethod
    def check_contract(question: Any) -> None:
        """The body of a question sent to an endpoint (`{"contract", "question", "history", ...}`, as `createChat`
        sends it), checked first: raises ValueError, naming both contracts and what to load, when its `contract` is
        another or none (a page of another version of BI Components). Answer it with a 400."""
        value = question.get("contract") if isinstance(question, dict) else None
        if value is None:
            raise ValueError(f'This question has no contract: this server reads contract {CONTRACT}. Load the page of the version of BI Components of '
                             f'the server, or send "contract": {CONTRACT} with the question (createChat does).')
        if not _is_contract(value):
            raise ValueError(f"This question is of contract {_show_contract(value)[:50]}: this server reads contract {CONTRACT}. Load the page of "
                             "the version of BI Components of the server.")

    @staticmethod
    def check_history(history: Any, *, max_messages: int = MAX_HISTORY, max_bytes: int = MAX_HISTORY_BYTES) -> list[dict]:
        """`history` as a page sent it back (the `history` of the turn before): it runs in the browser of the
        visitor, so it is checked. A visitor who writes it changes their own conversation only: the tools check every
        call, with the rights of the viewer. Returns it; raises ValueError."""
        if not isinstance(history, list) or len(history) > max_messages or len(json.dumps(history, ensure_ascii=False)) > max_bytes:
            raise ValueError(f"history is a list of at most {max_messages} messages")
        for message in history:
            if not isinstance(message, dict) or not isinstance(message.get("content"), str):
                raise ValueError("each message of history has a role and a text content")
            role, keys = message.get("role"), set(message)
            if role == "user" and keys == {"role", "content"}:
                continue
            if role == "assistant" and keys <= {"role", "content", "tool_calls"} and all(
                    isinstance(call, dict) and set(call) == {"id", "name", "arguments"} and isinstance(call["id"], str)
                    and isinstance(call["name"], str) and isinstance(call["arguments"], dict) for call in message.get("tool_calls", [])):
                continue
            if role == "tool" and keys == {"role", "tool_call_id", "name", "content", "is_error"} and isinstance(message["tool_call_id"], str) \
                    and isinstance(message["name"], str) and isinstance(message["is_error"], bool):
                continue
            raise ValueError('each message of history is {"role": "user" | "assistant" | "tool", ...}, as Agent.turn gave it')
        return history


def _reply_of(answer: Any) -> dict:
    """What the model function returned, as `{"text", "tool_calls"}`, and `provider_data` when the model gave it (kept
    as it is, never read): a text alone is an answer without a call."""
    if isinstance(answer, str):
        return {"text": answer, "tool_calls": []}
    if not isinstance(answer, dict):
        raise TypeError("the model returns a text, or {'text': ..., 'tool_calls': [...], 'provider_data': ...}")
    calls = []
    for number, call in enumerate(answer.get("tool_calls") or []):
        arguments = call.get("arguments") or {}
        if isinstance(arguments, str):   # some providers give the arguments as JSON text
            arguments = json.loads(arguments or "{}")
        calls.append({"id": str(call.get("id") or f"call_{number}"), "name": str(call.get("name")), "arguments": arguments})
    reply = {"text": str(answer.get("text") or ""), "tool_calls": calls}
    if answer.get("provider_data") is not None:
        reply["provider_data"] = answer["provider_data"]
    return reply


def _shortened(value: Any, size: int = SHOWN) -> str:
    text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    return text if len(text) <= size else text[: size - 1] + "…"


def _system_prompt(server: Any) -> str:
    """What the model is told: the instructions of the MCP server (`create_mcp_server(..., instructions=...)`); with
    get_skill, the skills of whoever calls, read at each turn (the store of skills of the caller of this turn). For an
    open `fastmcp.Client`, the instructions its server gave when the client connected."""
    if server is None:
        return ""
    if isinstance(server, FastMCP):
        from .mcp import caller_instructions   # imported late: the module needs the extra mcp too

        return caller_instructions(server) or ""
    initialized = getattr(server, "initialize_result", None)
    return getattr(initialized, "instructions", None) or getattr(server, "instructions", None) or ""


def _has_skills(server: Any) -> bool:
    from .mcp import _SERVERS

    found = _SERVERS.get(server)
    return bool(found and found[2])


async def _called(client: Client, call: dict, offered: list[str], parts: list[Part]) -> dict:
    """Calls one tool for the model: the message of its result, and its parts."""
    name, arguments = call["name"], call["arguments"]
    if name not in offered or not isinstance(arguments, dict):
        text, error, structured = f"There is no tool {name!r} here: call one of {', '.join(offered)}.", True, None
    else:
        result = await client.call_tool(name, arguments, raise_on_error=False)
        text = "\n".join(item.text for item in result.content if getattr(item, "type", "") == "text")
        error, structured = bool(result.is_error), result.structured_content
    shown_input = {key: value for key, value in arguments.items() if key != "html"} if isinstance(arguments, dict) else {}
    parts.append({"type": "tool", "name": name, "input": _shortened(shown_input) if shown_input else "", "output": _shortened(text), "error": error})
    if not error and structured and name == "show_dashboard":
        parts.append({"type": "visual", "title": str(arguments.get("title") or "").strip()[:200] or None,
                      "html": structured["html"], "version": structured.get("version")})
    if not error and structured and name == "save_artifact":
        # What save_artifact keeps: the HTML without entries of state nor the line that loads the library, under its title (bi_components.mcp)
        parts.append({"type": "artifact", "id": structured["id"], "version": structured["version"],
                      "title": str(arguments.get("title") or "").strip()[:200], "html": _without_page_tags(_without_state(arguments.get("html"))),
                      "url": structured.get("url", "")})
    return {"role": "tool", "tool_call_id": call["id"], "name": name, "content": text, "is_error": error}


class Agent:
    """A model and the MCP server whose tools it calls: the loop of a conversation, one question at a time.

    - `model`: `ask(*, system, messages, tools)`, see above (and `ask.stream` for a model that streams);
    - `server`: the MCP server (`create_mcp_server`, a `FastMCP`), called through the in-memory client of FastMCP,
      or a `fastmcp.Client` already open;
    The model is told the instructions of the server (`create_mcp_server(..., instructions=...)`), with the skills of
    whoever calls (their `Caller.skills`, read at each turn) when it has get_skill: the same text as any client of the
    server reads, never another one. Write the prompt there.
    - `hidden`: the tools the model never gets (`run_queries`: for the dashboards themselves);
    - `max_steps`: the calls of the model, at most, for one question.

    `turn(messages)` answers the last message of `messages` (a question, `{"role": "user", "content": text}`, after
    the history: `Turn.check_history` when a browser sent it back), `stream(messages)` gives the same turn as
    events, `turn_sync(messages)` outside an event loop. `messages` is not changed. `on_usage(usage)`, in the three:
    called in a thread after each call of the model, with the `usage` it gave ({}: none).
    Extension points: none; the model and the server are yours."""

    def __init__(self, model: _Ask, server: Any, *, hidden: tuple[str, ...] = HIDDEN_TOOLS, max_steps: int = MAX_STEPS,
                 **options: Any) -> None:
        from fastmcp import Client

        if "system" in options:
            raise TypeError("system= is gone: the model reads the instructions of the server. Write the prompt in "
                            "create_mcp_server(..., instructions=...) (create_chat_app(..., instructions=...))")
        if options:
            raise TypeError(f"Agent takes no {', '.join(sorted(options))}")
        if not callable(model):
            raise TypeError("model is a function ask(*, system, messages, tools)")
        if not isinstance(server, (FastMCP, Client)):
            raise TypeError("server is the MCP server (create_mcp_server) or an open fastmcp.Client")
        self.model = model
        self.server = server
        self.hidden = tuple(hidden)
        self.max_steps = max_steps

    async def turn(self, messages: list[dict], *, on_usage: Callable[[dict], Any] | None = None) -> Turn:
        """The answer to the last message of `messages`: the last event of `stream`, as a `Turn`."""
        async for event in self.stream(messages, on_usage=on_usage):
            if event["type"] == "done":
                return Turn(parts=event["parts"], history=event["history"], title=event["title"])
        raise RuntimeError("the turn ended without its last event")  # pragma: no cover - stream always ends with it

    async def stream(self, messages: list[dict], *, on_usage: Callable[[dict], Any] | None = None) -> AsyncIterator[dict]:
        """The turn as events, as they happen (see above): the thinking and the text of the model as it writes them
        (with `model.stream`; at once otherwise), each call as it starts and ends, then `done` with the turn. What the
        model or a tool raises is raised. Closing the iterator stops the turn."""
        async with _opened(self.server) as client:
            system, tools = await _inputs(self.server, client, self.hidden)
            async for event in _events(self.model, list(messages), client, system, tools, self.max_steps, on_usage):
                yield event

    def turn_sync(self, messages: list[dict], *, on_usage: Callable[[dict], Any] | None = None) -> Turn:
        """`turn` outside an event loop (a script, a Streamlit app, a sync endpoint)."""
        return asyncio.run(self.turn(messages, on_usage=on_usage))


@contextlib.asynccontextmanager
async def _opened(server: Any) -> AsyncIterator[Client]:
    """The client of `server`: the in-memory client of FastMCP on a server, opened for the turn; a client already open
    as it is."""
    from fastmcp import Client

    if isinstance(server, Client):
        yield server
        return
    async with Client(server) as client:
        yield client


async def _inputs(server: Any, client: Client, hidden: tuple[str, ...]) -> tuple[str, list[dict]]:
    """What the model is given with each question, for whoever calls now: the system prompt (`_system_prompt`) and
    the tools of `tools/list` but `hidden`, `{"name", "description", "input_schema"}`. The one assembly of both: the
    loop (`Agent.stream`) and `model_input` read them here."""
    # In a thread: the store of skills of the caller may read files or a database. The thread keeps the context (the
    # caller of the request of create_chat_app), so the store is that of whoever asks
    system = await asyncio.to_thread(_system_prompt, server) if isinstance(server, FastMCP) and _has_skills(server) else _system_prompt(server)
    listed = [tool for tool in await client.list_tools() if tool.name not in hidden]
    return system or "", [{"name": tool.name, "description": tool.description, "input_schema": tool.input_schema} for tool in listed]


async def model_input(server: Any, *, hidden: tuple[str, ...] = HIDDEN_TOOLS) -> dict:
    """What a model of `Agent(ask, server)` is given with each question, for whoever calls now (the skills of their
    `Caller` in the prompt, when the server has get_skill): `{"contract", "system", "tools"}`, `system` and `tools` as
    `ask(*, system, messages, tools)` receives them, read by the same code as the loop. GET api/model-input of the chat
    kit answers it; a page that says how it works shows it."""
    async with _opened(server) as client:
        system, tools = await _inputs(server, client, tuple(hidden))
    return {"contract": CONTRACT, "system": system, "tools": tools}


async def _chunks(chunks: Any) -> AsyncIterator[Any]:
    """The chunks of `model.stream`, an async iterable or a plain one (a generator)."""
    if inspect.isawaitable(chunks):
        chunks = await chunks
    if hasattr(chunks, "__aiter__"):
        async for chunk in chunks:
            yield chunk
    else:
        for chunk in chunks:
            yield chunk


def _folded(parts: list[Part], kind: str, text: str) -> None:
    """A delta of thinking or of text: the end of the part of that kind just before, or a new part."""
    if parts and parts[-1]["type"] == kind:
        parts[-1]["text"] += text
    else:
        parts.append({"type": kind, "text": text})


async def _events(model: _Ask, messages: list[dict], client: Client, system: str, tools: list[dict], max_steps: int,
                  on_usage: Callable[[dict], Any] | None = None) -> AsyncIterator[dict]:
    parts: list[Part] = []
    offered = [tool["name"] for tool in tools]
    stream = getattr(model, "stream", None)
    for _ in range(max_steps):
        arguments = {"system": system, "messages": list(messages), "tools": tools}
        usage: dict = {}
        try:
            if callable(stream):
                text, calls, kept = [], [], None
                async for chunk in _chunks(stream(**arguments)):
                    chunk = {"text": chunk} if isinstance(chunk, str) else chunk
                    if not isinstance(chunk, dict):
                        raise TypeError("model.stream gives texts, or {'thinking' | 'text' | 'tool_calls' | 'provider_data' | 'usage': ...}")
                    usage.update(_usage_in(chunk))
                    for kind in ("thinking", "text"):
                        if chunk.get(kind):
                            _folded(parts, kind, str(chunk[kind]))
                            yield {"type": kind, "text": str(chunk[kind])}
                    text.append(str(chunk.get("text") or ""))
                    calls.extend(chunk.get("tool_calls") or [])
                    if chunk.get("provider_data") is not None:
                        kept = chunk["provider_data"]
                reply = _reply_of({"text": "".join(text), "tool_calls": calls, "provider_data": kept})
            else:
                answer = model(**arguments)
                answer = await answer if inspect.isawaitable(answer) else answer
                usage.update(_usage_in(answer) if isinstance(answer, dict) else {})
                reply = _reply_of(answer)
        except BaseException:   # stopped by the person, or the model failed: what was consumed so far counts
            if on_usage is not None and usage:
                asyncio.get_running_loop().run_in_executor(None, _written, on_usage, usage)   # nothing can be awaited here
            raise
        if on_usage is not None:
            await asyncio.to_thread(_written, on_usage, usage)
        if not callable(stream) and reply["text"].strip():
            _folded(parts, "text", reply["text"])
            yield {"type": "text", "text": reply["text"]}
        # provider_data: given back to the next calls of this question as it is, never read
        messages.append({"role": "assistant", "content": reply["text"], **({"tool_calls": reply["tool_calls"]} if reply["tool_calls"] else {}),
                         **({"provider_data": reply["provider_data"]} if "provider_data" in reply else {})})
        if not reply["tool_calls"]:
            break
        for call in reply["tool_calls"]:
            shown = {key: value for key, value in call["arguments"].items() if key != "html"} if isinstance(call["arguments"], dict) else {}
            yield {"type": "tool_call", "id": call["id"], "name": call["name"], "input": _shortened(shown) if shown else ""}
            ended: list[Part] = []
            messages.append(await _called(client, call, offered, ended))
            for part in ended:
                parts.append(part)
                yield {"type": "part", "part": part}
    else:
        stopped = f"The model called tools {max_steps} times without answering: it was stopped."
        parts.append({"type": "text", "text": stopped})
        yield {"type": "text", "text": stopped}
    parts = [{**part, "text": part["text"].strip()} if part["type"] in ("text", "thinking") else part for part in parts]
    parts = [part for part in parts if part["type"] not in ("text", "thinking") or part["text"]]
    question = next((message["content"] for message in reversed(messages) if message["role"] == "user"), "")
    titled = next((part["title"] for part in parts if part["type"] in ("visual", "artifact") and part.get("title")), None)
    # The history leaves the provider_data of the question: it does not survive it, nor travel to the browser
    history = [{key: value for key, value in message.items() if key != "provider_data"} for message in messages]
    yield {"type": "done", "parts": parts, "history": history, "title": titled or question.strip()[:60]}


def sse(event: dict) -> str:
    """One event of `Agent.stream` (or `{"type": "error", "message"}`) as Server-Sent Events: `data: <json>`, with
    `contract` (the chat kit refuses an event without it, or with another)."""
    return f"data: {json.dumps({'contract': CONTRACT, **event}, ensure_ascii=False, separators=(',', ':'))}\n\n"
