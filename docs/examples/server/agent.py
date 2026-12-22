"""The model of the playground (POST /api/ask): a question in, an answer out, written with the tools of the MCP server.

The loop is the one of the Python package (`bi_components.agent.Agent`): the model calls the tools of the package,
as the server of its chat app (`create_chat_app`) has them: describe_data, bi_components_reference, query_data,
show_dashboard and save_artifact (bi_components.mcp, wired in tools.py), with the descriptions and the reference of a
page that has no Claude artifact: a live dashboard is saved, then opened in the panel. There is no second set of tools.
This file adds what is the playground's own: each engine of the page gets its own server of tools (`tools`, on that
engine, with the rights of the viewer the page names), the instructions of the page (system_prompt.md) and of its data,
which the server adds after those of its tools (the model reads them as its system prompt, as a client of the MCP
endpoint reads its instructions). The app of the chat kit is built with the same (`server_options`): its GET
api/model-input shows « How it works » what the model receives.

- query_data reads figures, with the rights of the viewer;
- show_dashboard draws them in the conversation, frozen: a `visual` part, shown in a sandboxed frame of its own;
- save_artifact keeps a live dashboard: an `artifact` part, which the page shows in its panel: its queries go to
  /api/queries, with the rights of whoever looks at it, by the engine they chose.

BIC_MODEL names a function that calls the model of your choice, as `module:function`. Without it, the playground
shows its recorded conversations only (data/conversations, which record.py wrote through the same loop), and
/api/ask answers 404.

    # my_models.py, on PYTHONPATH
    def ask(*, system, messages, tools):
        reply = my_client.complete(system=system, messages=..., tools=...)   # your provider, your SDK
        return {"text": reply.text, "tool_calls": [{"id": ..., "name": ..., "arguments": {...}}]}

The messages and tools it gets are described in bi_components/agent.py. Delete this file (and /api/ask in server.py)
if you do not want a model in your page.
"""

from __future__ import annotations

import asyncio
import importlib
import os
import queue
import secrets
import threading
from pathlib import Path
from typing import Any, Callable, Iterator

from bi_components import Caller, MemoryResultStore
from bi_components.agent import MAX_STEPS, Turn
from bi_components.agent import Agent as Loop  # the loop of the package; Agent, below, is the playground's
from bi_components.mcp import TOOLS

from engines.cube import CubeForTheTools
from stores import OwnSpace, skills_of
from tools import mcp_server

MAX_QUESTION = 2_000
# The title of a conversation the user keeps: asked of the model once, after its first answer (one short call, counted
# in the spend of the user); the question cut on a word when the model gives nothing usable
TITLE_PROMPT = ("Write a title of at most 6 words for this conversation about data: its subject, in the language of the "
                "question. Only the title: no quotes, no final period.")
TITLE_WORDS = 6


def short_question(question: str, size: int = 40) -> str:
    """The question as a title: cut on a word boundary near `size` characters."""
    text = " ".join(str(question).split())
    if len(text) <= size:
        return text
    cut = text[:size + 1].rsplit(" ", 1)[0].rstrip(",;:.-") or text[:size]
    return f"{cut}…"


def cleaned_title(text: Any) -> str:
    """What the model wrote, as a title: its first line, without quotes nor final period, 6 words and 60 characters
    at most; "" when there is nothing usable."""
    line = next((line for line in str(text or "").splitlines() if line.strip()), "")
    line = line.strip().strip("*#").strip().strip("\"'«»“”").strip().rstrip(".")
    line = line.removeprefix("Title:").removeprefix("title:").strip()
    words = line.split()
    return " ".join(words[:TITLE_WORDS])[:60].strip() if words else ""
PROMPT = Path(__file__).with_name("system_prompt.md")


def model_from_env() -> tuple[Callable[..., Any] | None, str | None]:
    """(the function named by BIC_MODEL, the name the page shows), or (None, None) when no model is connected. The name
    is the `label()` of its module when it has one (gemini_vertex: « Gemini 3.8 Flash »), BIC_MODEL otherwise."""
    name = os.environ.get("BIC_MODEL", "").strip()
    if not name:
        return None, None
    module_name, _, function = name.partition(":")
    module = importlib.import_module(module_name)
    label = getattr(module, "label", None)
    return getattr(module, function), (label() if callable(label) else None) or name


STOP_SECONDS = 5   # how long close() waits for a turn it stops


class Events:
    """The events of a turn, one after the other, and `close()`, which stops it: unlike that of a generator, it may be
    called from another thread than the one that waits for the next event."""

    def __init__(self, events: Iterator[dict], stop: Callable[[], None]):
        self._events, self.close = events, stop

    def __iter__(self) -> Iterator[dict]:
        return self

    def __next__(self) -> dict:
        return next(self._events)


class Agent:
    """The prompt of the playground, and the loop that asks the model and calls the tools.

    `model`: the function that calls it (None: no model). `engines`: the engines of the page; `cube`: Cube, which the
    page asks itself (its tools check against what Cube declares, and read the rows of the default engine);
    `identity`: the rights of each viewer; `artifacts`: where save_artifact keeps the dashboards of the panel (an
    ArtifactStore of bi_components);
    `instructions`: what the model is told of the data, after the page (`template`, system_prompt.md), in the
    instructions of the MCP server; `artifact_url(saved)`: the address of a saved dashboard;
    `clock()`: the time a result of query_data is computed at, now by default (record.py fixes it);
    `result_secret`: the key that signs the names of the results (q_...), random by default (record.py fixes it).
    The skills (bi_components.skills): `certified_skills`, the certified store, read-only, everyone's; `demo_skills`,
    the demo ones, read-only, read by every signed-in user as personal ones of theirs; and, at each question, the
    personal store of whoever asks (`skills=`), where save_skill writes. None of them: no tool of the skills."""

    def __init__(self, model: Callable[..., Any] | None = None, name: str | None = None, *, engines: Any, identity: Any,
                 artifacts: Any, cube: Any = None, instructions: str = "", public_url: str = "http://localhost:8080/mcp",
                 artifact_url: Callable[[Any], str] | None = None, template: Path = PROMPT, clock: Callable[[], str] | None = None,
                 certified_skills: Any = None, demo_skills: Any = None, result_secret: bytes | None = None):
        self.model = model
        self.name = name if model else None   # shown in the page: the reply box then asks the model
        self.engines = engines
        self.identity = identity
        self.artifacts = artifacts
        self.cube = cube
        self.public_url = public_url
        self.artifact_url = artifact_url or (lambda saved: f"artifact/{saved.id}")   # its address under the playground
        # The instructions of the page and of its data: those of each server of tools, after the instructions of its tools
        self.instructions = "\n\n".join(part for part in (template.read_text(encoding="utf-8").strip(), instructions.strip()) if part)
        self.clock = clock
        self.certified_skills = certified_skills
        self.demo_skills = demo_skills
        # One store per engine, the results of every viewer in it: a result is kept with the rights it was computed
        # with, and its name signs the query and the rights with one key, that of every server tools() gives
        self.results: dict[str, MemoryResultStore] = {}
        self.result_secret = result_secret or secrets.token_bytes(32)

    # --- the tools ---

    def engine_id(self, engine_id: Any) -> str:
        """The engine the tools use: the one the page names, Cube, or the default."""
        return "cube" if engine_id == "cube" and self.cube is not None else self.engines.get(engine_id)[0]

    def skills(self, own: Any = None) -> Any:
        """The skills of one question (a SkillStore): the certified ones and, signed in, the demo ones and their own,
        `own` (their store, where save_skill writes). Without `own` (no one signed in), the certified ones only."""
        return skills_of(self.certified_skills, self.demo_skills, own)

    def caller(self, profile: Any = None, artifacts: Any = None, skills: Any = None) -> Caller:
        """Who asks one question, as the tools read them (bi_components.Caller): the rights of the viewer the page
        names (its account menu), where the MCP server reads those of its session; the store of their dashboards and
        their skills. A real application reads the signed-in user instead (identity.py)."""
        return Caller(rights=self.identity.rights(profile), user=profile if isinstance(profile, str) else None, policy=OwnSpace(),
                      artifacts=artifacts if artifacts is not None else self.artifacts, skills=self.skills(skills))

    def tools(self, engine_id: Any = None, profile: Any = None, artifacts: Any = None, skills: Any = None):
        """The MCP server of the tools, on the engine chosen, with the rights of `profile`: the same function as the
        endpoint /mcp, given another engine, store and identity. `artifacts`: where save_artifact keeps the
        dashboards (the store of the signed-in user; the shared one by default). `skills`: the personal skills of
        whoever asks (a SkillStore): get_skill reads them, save_skill writes in it."""
        engine_id = self.engine_id(engine_id)
        if engine_id == "cube":
            # The rows of Cube's own copy of the orders when the server has them, those of the default engine otherwise
            rows = getattr(self.cube, "rows", None)
            engine = CubeForTheTools(self.cube, rows if rows is not None else self.engines.running[self.engines.default])
        else:
            engine = self.engines.running[engine_id]
        results = self.results.setdefault(engine_id, MemoryResultStore())
        who = self.caller(profile, artifacts, skills)   # one question: one caller, for every tool it calls
        # The server of a chat page: save_artifact opens a dashboard in the panel, no run_queries; the skills with a store
        return mcp_server(engine=engine, results=results, caller=lambda request: who, public_url=self.public_url,
                          result_secret=self.result_secret, clock=self.clock, chat=True, **self.server_options(skills))

    def server_options(self, skills: Any = None) -> dict:
        """The options of the server of tools that decide what the model is given (`create_chat_server`): the tools,
        those of the skills when there are skills (certified, demo, or `skills`, the store of whoever asks), and the
        instructions of the page. The server of each question has them, and so has the app of the chat kit (server.py),
        whose GET api/model-input shows « How it works » what the model receives."""
        has_skills = self.certified_skills is not None or self.demo_skills is not None or skills is not None
        return {"tools": TOOLS if has_skills else None, "instructions": self.instructions, "artifact_url": self.artifact_url}

    # --- the loop ---

    def messages(self, question: Any, history: Any) -> list[dict]:
        """The history the page sent back, checked, then the question. Raises LookupError when no model is
        connected, ValueError for what the page should not have sent."""
        if self.model is None:
            raise LookupError("No model is connected: set BIC_MODEL")
        if not isinstance(question, str) or not question.strip() or len(question) > MAX_QUESTION:
            raise ValueError(f"question is a text of at most {MAX_QUESTION} characters")
        return [*Turn.check_history(list(history) if isinstance(history, (list, tuple)) else history), {"role": "user", "content": question.strip()}]

    def stream(self, question: Any, history: Any = (), engine_id: Any = None, profile: Any = None, *, model: Callable[..., Any] | None = None,
               artifacts: Any = None, skills: Any = None) -> Events:
        """`ask`, as the events of Agent.stream, as they happen: checked at once (LookupError, ValueError, before
        anything is sent), then run in a thread of its own, with its own event loop, as `ask` runs (the tools may
        block). `close()` of what it returns stops the turn, from any thread, while the next event is waited for too: the
        page went away, or pressed Stop."""
        messages = self.messages(question, history)
        tools = self.tools(engine_id, profile, artifacts, skills)
        events: queue.Queue = queue.Queue()
        END = object()
        state: dict[str, Any] = {}
        stopped = threading.Event()

        async def run() -> None:
            state["task"] = asyncio.current_task()
            if stopped.is_set():
                return
            # The prompt of this question: the instructions of its server, with the skills of whoever asks, read by the
            # loop in this thread (a database, files)
            async for event in Loop(model or self.model, tools, max_steps=MAX_STEPS).stream(messages):
                events.put(event)

        def thread() -> None:
            loop = state["loop"] = asyncio.new_event_loop()
            try:
                loop.run_until_complete(run())
            except BaseException as error:  # noqa: BLE001 - given to the reader, which raises it
                events.put(error)
            finally:
                loop.close()
                events.put(END)

        worker = threading.Thread(target=thread, name="bic-turn", daemon=True)

        def read() -> Iterator[dict]:
            worker.start()
            while (event := events.get()) is not END:
                if isinstance(event, asyncio.CancelledError):
                    return
                if isinstance(event, BaseException):
                    raise event
                yield event

        def stop() -> None:
            stopped.set()
            task, loop = state.get("task"), state.get("loop")
            if worker.is_alive() and task is not None and loop is not None:
                try:
                    loop.call_soon_threadsafe(task.cancel)
                except RuntimeError:   # the loop closed meanwhile: the turn had ended
                    pass
            if worker.is_alive():
                worker.join(STOP_SECONDS)   # what the model cost is counted once its call has ended

        return Events(read(), stop)

    def ask(self, question: Any, history: Any = (), engine_id: Any = None, profile: Any = None, *, model: Callable[..., Any] | None = None,
            artifacts: Any = None, skills: Any = None) -> dict:
        """One question to the model, which calls the tools until it answers. Returns the parts the page shows (texts,
        calls, visuals, artifacts), the history to send with the next question, and a title.
        `model`: the model, wrapped (counted: usage.py); `artifacts`: the store of the signed-in user, for
        save_artifact; `skills`: their personal skills, for get_skill and save_skill.
        Raises LookupError when no model is connected, ValueError for what the page should not have sent."""
        messages = self.messages(question, history)
        return asyncio.run(self.turn(model or self.model, messages, engine_id, profile, artifacts=artifacts, skills=skills))

    def title(self, question: str, answer: dict, *, model: Callable[..., Any] | None = None) -> str:
        """A short title for a conversation, from its first question and answer: one call of the model, without tools;
        the question cut short when the call fails or gives nothing usable."""
        said = " ".join(part.get("text", "") for part in answer.get("parts", []) if part.get("type") == "text")[:800]

        async def ask() -> str:
            reply = (model or self.model)(system=TITLE_PROMPT, tools=[],
                                          messages=[{"role": "user", "content": f"Question: {question.strip()}\n\nAnswer: {said}"}])
            if asyncio.iscoroutine(reply) or hasattr(reply, "__await__"):
                reply = await reply
            return cleaned_title(reply if isinstance(reply, str) else str((reply or {}).get("text") or ""))

        try:
            return asyncio.run(ask()) or short_question(question)
        except Exception:  # noqa: BLE001 - a title is never worth an error: the question cut short
            return short_question(question)

    async def turn(self, model: Callable[..., Any], messages: list[dict], engine_id: Any = None, profile: Any = None, *,
                   artifacts: Any = None, skills: Any = None) -> dict:
        """The answer to the last message of `messages` (Agent.turn of the package), with the tools of the engine and the
        rights of `profile`: `{"parts", "history", "title"}`."""
        tools = self.tools(engine_id, profile, artifacts, skills)
        turn = await Loop(model, tools, max_steps=MAX_STEPS).turn(messages)
        return turn.to_dict()
