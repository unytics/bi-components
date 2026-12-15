"""The loop of a conversation whose model calls the tools of an MCP server of dashboards: `pip install "bi-components[mcp]"`.

    from bi_components.agent import run_turn
    from bi_components.mcp import create_mcp_server

    server = create_mcp_server(engine, artifacts=store, artifact_url=lambda saved: f"/artifacts/{saved.id}")
    turn = await run_turn(ask, [{"role": "user", "content": "Revenue by country?"}], server)
    turn.parts      # what a page shows: texts, tool calls, frozen visuals, live artifacts
    turn.history    # the messages to send back with the next question

The model is yours, any provider: `ask(*, system, messages, tools)` returns a text, or `{"text", "tool_calls"}`
(it may be async). No provider SDK here. A model that streams also has `ask.stream(*, system, messages, tools)`, an
iterable (sync or async) of chunks: `{"thinking": delta}`, `{"text": delta}` (or a bare text), `{"tool_calls": [...]}`
and anything else (`{"usage": ...}`) the loop ignores. Without it, the loop asks `ask` and gives its text at once.

    messages: {"role": "user", "content": text}
              {"role": "assistant", "content": text, "tool_calls": [{"id", "name", "arguments": {...}}]}
              {"role": "tool", "tool_call_id": id, "name": name, "content": text, "is_error": bool}
    tools:    [{"name", "description", "input_schema"}], as tools/list of the MCP server gives them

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

`run_turn_stream` gives the same turn as events, as they happen (the parts are the fold of the events: consecutive
deltas of one kind make one part; the texts are stripped at the end and the empty ones dropped):

    {"type": "thinking", "text": delta}     {"type": "text", "text": delta}
    {"type": "tool_call", "id", "name", "input"}                                # a call starts
    {"type": "part", "part": Part}                                              # a call ended: its tool part, then its visual or artifact
    {"type": "done", "parts", "history", "title"}                               # the turn, as run_turn returns it

`sse(event)` writes one event as Server-Sent Events: the endpoint of the kit answers them when asked
`Accept: text/event-stream` (an error during the turn: `{"type": "error", "message"}`, written by the endpoint).

A `visual` is shown with `mountVisual` of `bi-components-host.js` (a sandboxed frame that asks nothing), an
`artifact` with `mountArtifactPanel` (its queries go to your server, with the rights of whoever looks at it).
"""

from __future__ import annotations

import asyncio
import inspect
import json
import re
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any, AsyncIterator, Awaitable, Callable, Literal, TypedDict, Union

try:
    from fastmcp import FastMCP
except ImportError as error:  # pragma: no cover - the extra is not installed
    raise ImportError('bi_components.agent needs FastMCP: pip install "bi-components[mcp]"') from error

if TYPE_CHECKING:
    from fastmcp import Client

from .state import _without_state

__all__ = [
    "run_turn", "run_turn_stream", "run_turn_sync", "sse", "Turn", "reply_of", "checked_history", "recorded_model", "system_prompt",
    "TextPart", "ThinkingPart", "ToolPart", "VisualPart", "ArtifactPart", "Part", "MAX_STEPS", "HIDDEN_TOOLS",
]

MAX_STEPS = 12              # calls of the model for one question
MAX_HISTORY = 200           # messages: the questions, the calls of the model and their results
MAX_HISTORY_BYTES = 2_000_000   # the conversation as JSON: a few dashboards of 200,000 characters
SHOWN = 600                 # the characters of a call and of its result in a `tool` part
HIDDEN_TOOLS = ("run_queries",)   # for the dashboards themselves (a Claude artifact), never the model
DEFAULT_TEMPLATE = "{{instructions}}"


class TextPart(TypedDict):
    type: Literal["text"]
    text: str


class ThinkingPart(TypedDict):
    type: Literal["thinking"]
    text: str


class ToolPart(TypedDict):
    type: Literal["tool"]
    name: str
    input: str
    output: str
    error: bool


class VisualPart(TypedDict):
    type: Literal["visual"]
    title: str | None
    html: str
    version: str | None


class ArtifactPart(TypedDict):
    type: Literal["artifact"]
    id: str
    version: int
    title: str
    html: str
    url: str


Part = Union[TextPart, ThinkingPart, ToolPart, VisualPart, ArtifactPart]
Model = Callable[..., Union[str, dict, Awaitable[Union[str, dict]]]]


@dataclass
class Turn:
    """The answer to one question: `parts` (what a page shows), `history` (every message, the new ones included:
    send it back with the next question) and `title` (of the first visual or artifact, or the question)."""

    parts: list[Part] = field(default_factory=list)
    history: list[dict] = field(default_factory=list)
    title: str = ""

    def as_dict(self) -> dict:
        """`{"parts", "history", "title"}`: the JSON an endpoint answers."""
        return {"parts": self.parts, "history": self.history, "title": self.title}


def reply_of(answer: Any) -> dict:
    """What the model function returned, as `{"text", "tool_calls"}`: a text alone is an answer without a call."""
    if isinstance(answer, str):
        return {"text": answer, "tool_calls": []}
    if not isinstance(answer, dict):
        raise TypeError("the model returns a text, or {'text': ..., 'tool_calls': [...]}")
    calls = []
    for number, call in enumerate(answer.get("tool_calls") or []):
        arguments = call.get("arguments") or {}
        if isinstance(arguments, str):   # some providers give the arguments as JSON text
            arguments = json.loads(arguments or "{}")
        calls.append({"id": str(call.get("id") or f"call_{number}"), "name": str(call.get("name")), "arguments": arguments})
    return {"text": str(answer.get("text") or ""), "tool_calls": calls}


def _shortened(value: Any, size: int = SHOWN) -> str:
    text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    return text if len(text) <= size else text[: size - 1] + "…"


def system_prompt(server: Any = None, *, template: str = DEFAULT_TEMPLATE, instructions: str | None = None) -> str:
    """What a model that calls the tools of an MCP server is told before the conversation: `template`, where
    `{{instructions}}` is replaced by the instructions of the server (`create_mcp_server(..., instructions=...)`), or
    by `instructions`. (A model that answers with one block of HTML, without tools: `conversation.html_system_prompt`.)"""
    if instructions is None:
        instructions = (getattr(server, "instructions", None) or "") if server is not None else ""
    return template.replace("{{instructions}}", instructions)


def checked_history(history: Any, *, max_messages: int = MAX_HISTORY, max_bytes: int = MAX_HISTORY_BYTES) -> list[dict]:
    """The conversation as a page sent it back: it runs in the browser of the visitor, so it is checked. A visitor
    who writes it changes their own conversation only: the tools check every call, with the rights of the viewer.
    Raises ValueError."""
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
        raise ValueError('each message of history is {"role": "user" | "assistant" | "tool", ...}, as run_turn gave it')
    return history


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
        # What save_artifact keeps: the HTML without entries of state, under its title (bi_components.mcp)
        parts.append({"type": "artifact", "id": structured["id"], "version": structured["version"],
                      "title": str(arguments.get("title") or "").strip()[:200], "html": _without_state(arguments.get("html")),
                      "url": structured.get("url", "")})
    return {"role": "tool", "tool_call_id": call["id"], "name": name, "content": text, "is_error": error}


async def run_turn(model: Model, messages: list[dict], tools: Any, *, system: str | None = None,
                   max_steps: int = MAX_STEPS, hidden: tuple[str, ...] = HIDDEN_TOOLS) -> Turn:
    """The answer to the last message of `messages` (a question: `{"role": "user", "content": text}`).

    - `model`: `ask(*, system, messages, tools)`, see above;
    - `messages`: the history (`checked_history` when a browser sent it back), then the question. Not changed;
    - `tools`: the MCP server (`create_mcp_server`, a `FastMCP`), called through the in-memory client of FastMCP,
      or a `fastmcp.Client` already open. The model gets every tool but `hidden`;
    - `system`: what the model is told; the instructions of the server by default, when `tools` is the server
      (`system_prompt`);
    - `max_steps`: the calls of the model, at most, for this question.

    The last event of `run_turn_stream`, with the same arguments."""
    async for event in run_turn_stream(model, messages, tools, system=system, max_steps=max_steps, hidden=hidden):
        if event["type"] == "done":
            return Turn(parts=event["parts"], history=event["history"], title=event["title"])
    raise RuntimeError("the turn ended without its last event")  # pragma: no cover - run_turn_stream always ends with it


async def run_turn_stream(model: Model, messages: list[dict], tools: Any, *, system: str | None = None,
                          max_steps: int = MAX_STEPS, hidden: tuple[str, ...] = HIDDEN_TOOLS) -> AsyncIterator[dict]:
    """`run_turn`, as events, as they happen (see above): the thinking and the text of the model as it writes them
    (with `model.stream`; at once otherwise), each call as it starts and ends, then `done` with the turn. What the
    model or a tool raises is raised. Closing the iterator stops the turn."""
    from fastmcp import Client

    if isinstance(tools, Client):
        async for event in _events(model, list(messages), tools, system, max_steps, hidden):
            yield event
        return
    if not isinstance(tools, FastMCP):
        raise TypeError("tools is the MCP server (create_mcp_server) or an open fastmcp.Client")
    async with Client(tools) as client:
        async for event in _events(model, list(messages), client, system if system is not None else system_prompt(tools), max_steps, hidden):
            yield event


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


async def _events(model: Model, messages: list[dict], client: Client, system: str | None, max_steps: int, hidden: tuple[str, ...]) -> AsyncIterator[dict]:
    parts: list[Part] = []
    listed = [tool for tool in await client.list_tools() if tool.name not in hidden]
    tools = [{"name": tool.name, "description": tool.description, "input_schema": tool.input_schema} for tool in listed]
    offered = [tool["name"] for tool in tools]
    stream = getattr(model, "stream", None)
    for _ in range(max_steps):
        arguments = {"system": system or "", "messages": list(messages), "tools": tools}
        if callable(stream):
            text, calls = [], []
            async for chunk in _chunks(stream(**arguments)):
                chunk = {"text": chunk} if isinstance(chunk, str) else chunk
                if not isinstance(chunk, dict):
                    raise TypeError("model.stream gives texts, or {'thinking' | 'text' | 'tool_calls': ...}")
                for kind in ("thinking", "text"):
                    if chunk.get(kind):
                        _folded(parts, kind, str(chunk[kind]))
                        yield {"type": kind, "text": str(chunk[kind])}
                text.append(str(chunk.get("text") or ""))
                calls.extend(chunk.get("tool_calls") or [])
            reply = reply_of({"text": "".join(text), "tool_calls": calls})
        else:
            answer = model(**arguments)
            reply = reply_of(await answer if inspect.isawaitable(answer) else answer)
            if reply["text"].strip():
                _folded(parts, "text", reply["text"])
                yield {"type": "text", "text": reply["text"]}
        messages.append({"role": "assistant", "content": reply["text"], **({"tool_calls": reply["tool_calls"]} if reply["tool_calls"] else {})})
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
    yield {"type": "done", "parts": parts, "history": messages, "title": titled or question.strip()[:60]}


def sse(event: dict) -> str:
    """One event of `run_turn_stream` (or `{"type": "error", "message"}`) as Server-Sent Events: `data: <json>`."""
    return f"data: {json.dumps(event, ensure_ascii=False, separators=(',', ':'))}\n\n"


def run_turn_sync(model: Model, messages: list[dict], tools: Any, **options: Any) -> Turn:
    """`run_turn` outside an event loop (a script, a Streamlit app, a sync endpoint)."""
    return asyncio.run(run_turn(model, messages, tools, **options))


# --- a recorded conversation: a model that says what was recorded, in the same loop ---

_RESULT = re.compile(r'"id": "(q_[0-9a-f]{8})"')
_SAVED = re.compile(r"\bsaved, version \d+: \S*?([0-9a-f]{16})\b")


def recorded_model(steps: list[dict]) -> Callable[..., dict]:
    """A model that answers with the recorded steps, one per call: `{"text", "calls": [{"name", "arguments"}]}`.
    In the arguments, "$q1" is the name of the first result of query_data in the conversation, "$a1" the id of its
    first saved artifact: read in the results of the tools, as a model reads them. For demos and tests: no key."""
    pending = list(steps)

    def model(*, system, messages, tools):  # noqa: ARG001 - the signature of a model
        step = pending.pop(0)
        found: dict[str, list[str]] = {"q": [], "a": []}
        for message in messages:
            if message["role"] == "tool" and not message["is_error"]:
                for kind, pattern in (("q", _RESULT), ("a", _SAVED)):
                    for name in pattern.findall(message["content"]):
                        if name not in found[kind]:
                            found[kind].append(name)

        def filled(value: Any) -> Any:
            if isinstance(value, str):
                return re.sub(r"\$([qa])(\d+)", lambda match: found[match[1]][int(match[2]) - 1], value)
            if isinstance(value, list):
                return [filled(item) for item in value]
            if isinstance(value, dict):
                return {key: filled(item) for key, item in value.items()}
            return value

        calls = [{"id": f"call_{len(messages)}_{number}", "name": call["name"], "arguments": filled(call["arguments"])} for number, call in enumerate(step.get("calls", []))]
        return {"text": step.get("text", ""), "tool_calls": calls}

    return model
