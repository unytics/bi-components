"""The model of the playground (POST /api/ask): a question in, an answer out, written with the tools of the MCP server.

The model of the playground calls the same tools as a model in Claude or ChatGPT, with the same descriptions and the
same reference: bi_components_reference, query_data, show_dashboard and save_artifact (tools.py). There is no second
set of tools. Each engine of the page gets its own server of tools (`mcp_server`, on that engine, with the rights of
the viewer the page names), called through the in-memory client of FastMCP:

- query_data reads figures, with the rights of the viewer;
- show_dashboard draws them in the conversation, frozen: the page shows each visual in a sandboxed frame of its own,
  under the text of the answer, as Claude does;
- save_artifact keeps a live dashboard, which the page shows in its panel: its queries go to /api/queries, with the
  rights of whoever looks at it, by the engine they chose.

BIC_MODEL names a function that calls the model of your choice, as `module:function`. Without it, the playground
shows its recorded conversations only (conversations.py, replayed through the same loop), and /api/ask answers 404.

    # my_models.py, on PYTHONPATH
    def ask(*, system, messages, tools):
        # messages: {"role": "user", "content": text}
        #           {"role": "assistant", "content": text, "tool_calls": [{"id", "name", "arguments": {...}}]}
        #           {"role": "tool", "tool_call_id": id, "name": name, "content": text, "is_error": bool}
        # tools:    [{"name", "description", "input_schema"}], as tools/list of the MCP server gives them
        reply = my_client.complete(system=system, messages=..., tools=...)   # your provider, your SDK
        return {"text": reply.text, "tool_calls": [{"id": ..., "name": ..., "arguments": {...}}]}

The function may return a text alone: an answer without a tool call. Delete this file (and /api/ask in server.py) if
you do not want a model in your page.
"""

from __future__ import annotations

import asyncio
import importlib
import json
import os
import re
from pathlib import Path
from typing import Any, Callable

from fastmcp import Client

from engines.cube import CubeForTheTools
from stores import MemoryResultStore
from tools import mcp_server

# The tools a model calls: run_queries is for the dashboards themselves (a Claude artifact), not for the model
MODEL_TOOLS = ("bi_components_reference", "query_data", "show_dashboard", "save_artifact")
MAX_STEPS = 12            # calls to the model for one question
MAX_QUESTION = 2_000
MAX_HISTORY = 200         # messages: a question, the calls of the model and their results
MAX_HISTORY_BYTES = 2_000_000   # the conversation the page sends back, as JSON: a few dashboards of 200,000 characters
SHOWN = 600               # the characters of a call and of its result the page shows under an answer
PROMPT = Path(__file__).with_name("system_prompt.md")


def model_from_env() -> tuple[Callable[..., Any] | None, str | None]:
    """(the function named by BIC_MODEL, its name), or (None, None) when no model is connected."""
    name = os.environ.get("BIC_MODEL", "").strip()
    if not name:
        return None, None
    module, _, function = name.partition(":")
    return getattr(importlib.import_module(module), function), name


class Viewer:
    """The identity of the tools of one question: the rights of the viewer the page names (its account menu), where
    the MCP server reads those of its session. A real application reads the signed-in user instead (identity.py)."""

    def __init__(self, identity: Any, profile: Any):
        self.identity = identity
        self.profile = profile

    def rights(self, profile: Any) -> dict:
        return self.identity.rights(profile)

    def session_rights(self) -> dict | None:
        return self.identity.rights(self.profile)

    def author(self) -> str | None:
        return self.profile if isinstance(self.profile, str) else None


def reply_of(answer: Any) -> dict:
    """What the model function returned, as {"text", "tool_calls"}: a text alone is an answer without a call."""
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


def shortened(value: Any, size: int = SHOWN) -> str:
    text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    return text if len(text) <= size else text[: size - 1] + "…"


class Agent:
    """The prompt of the playground, and the loop that asks the model and calls the tools.

    `model`: the function that calls it (None: no model). `engines`: the engines of the page; `cube`: Cube, which the
    page asks itself (its tools check against what Cube declares, and read the rows of the default engine);
    `identity`: the rights of each viewer; `artifacts`: where save_artifact keeps the dashboards of the panel (an
    ArtifactStore of bi_components);
    `context`: what the model is told of the data; `artifact_url(saved)`: the address of a saved dashboard."""

    def __init__(self, model: Callable[..., Any] | None = None, name: str | None = None, *, engines: Any, identity: Any,
                 artifacts: Any, cube: Any = None, context: str = "", public_url: str = "http://localhost:8080/mcp",
                 artifact_url: Callable[[Any], str] | None = None, template: Path = PROMPT):
        self.model = model
        self.name = name if model else None   # shown in the page: the reply box then asks the model
        self.engines = engines
        self.identity = identity
        self.artifacts = artifacts
        self.cube = cube
        self.context = context
        self.public_url = public_url
        self.artifact_url = artifact_url or (lambda saved: f"?artifact={saved.id}")
        self.template = template.read_text(encoding="utf-8")
        self.results: dict[str, MemoryResultStore] = {}   # one store per engine and rights: the same query, other rows
        self._references: dict[str, str] = {}

    # --- the tools ---

    def engine_id(self, engine_id: Any) -> str:
        """The engine the tools use: the one the page names, Cube, or the default."""
        return "cube" if engine_id == "cube" and self.cube is not None else self.engines.get(engine_id)[0]

    def tools(self, engine_id: Any = None, profile: Any = None):
        """The MCP server of the tools, on the engine chosen, with the rights of `profile`: the same function as the
        endpoint /mcp, given another engine, store and identity."""
        engine_id = self.engine_id(engine_id)
        if engine_id == "cube":
            # The rows of Cube's own copy of the orders when the server has them, those of the default engine otherwise
            rows = getattr(self.cube, "rows", None)
            engine = CubeForTheTools(self.cube, rows if rows is not None else self.engines.running[self.engines.default])
        else:
            engine = self.engines.running[engine_id]
        # One store per engine and rights: the name of a result is a hash of its query, and the same query gives other
        # rows to a viewer with other rights. A store they shared would let show_dashboard draw the rows another read.
        # By rights, not by profile: an unknown profile has the rights of no access, so the stores stay few.
        rights = json.dumps(self.identity.rights(profile), sort_keys=True, default=str)
        results = self.results.setdefault(f"{engine_id}:{rights}", MemoryResultStore())
        return mcp_server(engine=engine, results=results, artifacts=self.artifacts, identity=Viewer(self.identity, profile),
                          public_url=self.public_url, context=self.context, artifact_url=self.artifact_url)

    def system_prompt(self) -> str:
        """What a model is told before the conversation: the instructions of the MCP server, and the page."""
        if not hasattr(self, "_instructions"):
            self._instructions = self.tools().instructions or ""
        return self.template.replace("{{instructions}}", self._instructions)

    def reference(self, engine_id: Any = None) -> str:
        """What bi_components_reference answers with the engine chosen: the tags, the names, the rules."""
        engine_id = self.engine_id(engine_id)
        if engine_id not in self._references:
            async def read() -> str:
                async with Client(self.tools(engine_id)) as client:
                    result = await client.call_tool("bi_components_reference", {})
                    return result.content[0].text
            self._references[engine_id] = asyncio.run(read())
        return self._references[engine_id]

    # --- the loop ---

    def ask(self, question: Any, history: Any = (), engine_id: Any = None, profile: Any = None) -> dict:
        """One question to the model, which calls the tools until it answers. Returns the parts the page shows (texts,
        calls, visuals, artifacts), the history to send with the next question, and a title.
        Raises LookupError when no model is connected, ValueError for what the page should not have sent."""
        if self.model is None:
            raise LookupError("No model is connected: set BIC_MODEL")
        if not isinstance(question, str) or not question.strip() or len(question) > MAX_QUESTION:
            raise ValueError(f"question is a text of at most {MAX_QUESTION} characters")
        messages = [*checked_history(list(history) if isinstance(history, (list, tuple)) else history), {"role": "user", "content": question.strip()}]
        return asyncio.run(self.turn(self.model, messages, engine_id, profile))

    async def turn(self, model: Callable[..., Any], messages: list[dict], engine_id: Any = None, profile: Any = None) -> dict:
        """The answer to the last message of `messages`: the model writes or calls a tool, the tool answers, at most
        MAX_STEPS times. A refusal of a tool goes back to the model, which corrects itself, as in Claude."""
        system = self.system_prompt()
        parts: list[dict] = []
        async with Client(self.tools(engine_id, profile)) as client:
            tools = [{"name": tool.name, "description": tool.description, "input_schema": tool.input_schema}
                     for tool in await client.list_tools() if tool.name in MODEL_TOOLS]
            for _ in range(MAX_STEPS):
                reply = reply_of(model(system=system, messages=list(messages), tools=tools))
                messages.append({"role": "assistant", "content": reply["text"], **({"tool_calls": reply["tool_calls"]} if reply["tool_calls"] else {})})
                if reply["text"].strip():
                    parts.append({"type": "text", "text": reply["text"].strip()})
                if not reply["tool_calls"]:
                    break
                for call in reply["tool_calls"]:
                    messages.append(await self.call(client, call, parts))
            else:
                parts.append({"type": "text", "text": f"The model called tools {MAX_STEPS} times without answering: it was stopped."})
        question = next(message["content"] for message in reversed(messages) if message["role"] == "user")
        titled = next((part["title"] for part in parts if part["type"] in ("visual", "artifact") and part.get("title")), None)
        return {"parts": parts, "history": messages, "title": titled or question.strip()[:60]}

    async def call(self, client: Client, call: dict, parts: list[dict]) -> dict:
        """Calls one tool for the model: the message of its result, and what the page shows of it in `parts`."""
        name, arguments = call["name"], call["arguments"]
        if name not in MODEL_TOOLS or not isinstance(arguments, dict):
            text, error, structured = f"There is no tool {name!r} here: call one of {', '.join(MODEL_TOOLS)}.", True, None
        else:
            result = await client.call_tool(name, arguments, raise_on_error=False)
            text = "\n".join(item.text for item in result.content if getattr(item, "type", "") == "text")
            error, structured = bool(result.is_error), result.structured_content
        shown_input = {key: value for key, value in arguments.items() if key != "html"} if isinstance(arguments, dict) else {}
        parts.append({"type": "tool", "name": name, "input": shortened(shown_input) if shown_input else "", "output": shortened(text), "error": error})
        if not error and name == "show_dashboard":
            parts.append({"type": "visual", "title": str(arguments.get("title") or "").strip()[:200] or None, "html": structured["html"], "version": structured.get("version")})
        if not error and name == "save_artifact":
            saved = self.artifacts.get(structured["id"], structured["version"])
            parts.append({"type": "artifact", "id": saved.id, "version": saved.version, "title": saved.title, "html": saved.html})
        return {"role": "tool", "tool_call_id": call["id"], "name": name, "content": text, "is_error": error}


def checked_history(history: Any) -> list[dict]:
    """The conversation as the page sent it: it runs in the browser of the visitor, so it is checked. A visitor who
    writes it changes their own conversation only: the tools check every call, with the rights of the viewer."""
    if not isinstance(history, list) or len(history) > MAX_HISTORY or len(json.dumps(history, ensure_ascii=False)) > MAX_HISTORY_BYTES:
        raise ValueError(f"history is a list of at most {MAX_HISTORY} messages")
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
        raise ValueError('each message of history is {"role": "user" | "assistant" | "tool", ...}, as /api/ask gave it')
    return history


# --- the recorded conversations: a model that says what was recorded, in the same loop ---

RESULT = re.compile(r'"id": "(q_[0-9a-f]{8})"')
SAVED = re.compile(r"\bsaved, version \d+: \S*?([0-9a-f]{16})\b")


def recorded_model(steps: list[dict]) -> Callable[..., dict]:
    """A model that answers with the recorded steps, one per call. In their arguments, "$q1" is the name of the first
    result of query_data in the conversation, "$a1" the id of its first saved artifact: read in the results of the
    tools, as a model reads them."""
    pending = list(steps)

    def model(*, system, messages, tools):  # noqa: ARG001 - the signature of a model
        step = pending.pop(0)
        found = {"q": [], "a": []}
        for message in messages:
            if message["role"] == "tool" and not message["is_error"]:
                for kind, pattern in (("q", RESULT), ("a", SAVED)):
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
