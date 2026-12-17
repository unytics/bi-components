"""The chat kit, served: a starting point for a conversational app, to copy and adapt. `pip install "bi-components[chat]"`.

    python -m bi_components chat --model my_models:ask --measures measures.yaml --data orders.csv
    python -m bi_components chat --model my_models:ask --data orders.csv          # measures guessed from the columns
    python -m bi_components chat --model my_models:ask --engine my_engines:engine  # an engine of yours

Or in Python, an ASGI app (Starlette, which FastMCP brings):

    from bi_components.chat import create_chat_app
    app = create_chat_app(engine, ask, rights=lambda request: rights_of(request.user))   # uvicorn my_app:app
    # lambda request: None reads every row

One page and three endpoints, all small: the page of the kit (`createChat` of bi-components-chat.js, chat.css), the
library at the version of this package (`static_dir()`, under static/), and

- POST api/ask {question, history} -> {parts, history, title}: `Agent.turn` of `bi_components.agent`, the model
  calling the tools of `create_mcp_server(engine)` (`bi_components.mcp`). Asked with `Accept: text/event-stream` (the
  page does), the events of `Agent.stream` as Server-Sent Events, the last one `done` with the same JSON;
- POST api/queries {queries} -> {answers}: the queries of a saved dashboard, in the panel (`engine.answer`);
- GET api/artifacts/{id}: a saved dashboard, as JSON (with `artifacts=` a store only).

What it leaves to you: who is looking (`rights(request)`, required, whatever your engine reads: `lambda request:
None` reads every row with the engines of this package; with a sign-in middleware of yours, `request.user` or
`request.state`), where artifacts are kept
(`artifacts=` an ArtifactStore; none by default: the model cannot save a dashboard), the prompt (`system`), and a sign-in. An example to copy, not a
stable API. The playground of the
documentation is this kit with all of these: https://github.com/unytics/bi-components/tree/main/docs/examples/server
"""

from __future__ import annotations

import contextvars
import html
import importlib
import json
import re
import tempfile
from pathlib import Path
from typing import Any, Callable

try:
    from starlette.applications import Starlette
    from starlette.concurrency import run_in_threadpool
    from starlette.requests import Request
    from starlette.responses import HTMLResponse, JSONResponse, Response, StreamingResponse
    from starlette.routing import Mount, Route
    from starlette.staticfiles import StaticFiles
except ImportError as error:  # pragma: no cover - the extra is not installed
    raise ImportError('bi_components.chat needs Starlette and FastMCP: pip install "bi-components[chat]"') from error

from ._rights import Rights
from .contract import CONTRACT
from .agent import STREAM_HEADERS, Agent, Turn, sse
from .mcp import create_mcp_server
from .skills import Skills, SkillStore
from .store import ArtifactStore, FileSystemArtifactStore
from .validate import static_dir

__all__ = ["create_chat_app"]

MAX_QUESTION = 2_000
# The request a tool of the MCP server is called for: its rights are those of whoever sent it
_REQUEST: contextvars.ContextVar[Request | None] = contextvars.ContextVar("bi_components.chat.request", default=None)
NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")


async def _json_body(request: Request) -> Any:
    """The body of a POST, read as JSON: a 400 response, which says so, for a body that is not UTF-8 or not JSON."""
    try:
        return await request.json()
    except ValueError:  # json.JSONDecodeError and UnicodeDecodeError
        return JSONResponse({"detail": "The body is not JSON: send a JSON object, encoded in UTF-8."}, status_code=400)


def _page_html(title: str = "BI Components chat", *, status: str = "", note: str = "", connected: bool = False) -> str:
    """The page of the kit: chat.css, and createChat on the endpoints next to it."""
    settings = json.dumps({"api": "api", "status": status, "note": note, "connected": connected, "newChatButton": True}).replace("<", "\\u003c")
    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{html.escape(title)}</title>
  <link rel="stylesheet" href="static/chat.css">
  <style>html, body {{ height: 100%; margin: 0; }} #chat {{ position: fixed; inset: 0; }}</style>
</head>
<body>
  <div id="chat"></div>
  <script type="module">
    import {{ createChat }} from "./static/bi-components-chat.js";
    createChat(document.getElementById("chat"), {settings});
  </script>
</body>
</html>
"""


def create_chat_app(engine: Any, model: Callable[..., Any] | None, *, rights: Callable[[Request], Rights], artifacts: ArtifactStore | None = None,
                    skills: Skills | SkillStore | None = None, context: str = "", system: str | None = None, title: str = "BI Components chat", max_steps: int = 12, name: str | None = None,
                    **server_options: Any) -> Starlette:
    """The app of the kit on `engine` (an `Engine`: one of this package, or yours with `query(spec, *, rights)` and `capabilities()`).

    - `model`: `ask(*, system, messages, tools)` (see `bi_components.agent`); None: api/ask answers 404;
    - `artifacts`: where save_artifact keeps the dashboards (an `ArtifactStore`), and where api/artifacts reads them.
      None (the default): nothing is saved: the model has no save_artifact tool, and api/artifacts answers 404;
    - `rights(request)`: the rights of whoever sent the request (a Starlette `Request`: its `user`, `state`,
      headers or cookies, as your sign-in sets them), for the tools of api/ask and for api/queries, handed to the
      engine as they are: `{dimension: [values]}` for the engines of this package (`rights=lambda request: None`
      reads every row), or what your engine reads (a user object, a token), with its `rights_key`. Required;
    - `skills`: the skills the model may read (`bi_components.skills`): a `Skills`, or a `SkillStore` of certified
      skills. As `rights`, a function `personal(request)` gives the personal store of whoever sent the request (a
      store alone is everyone's). The prompt lists the certified skills and the personal ones of whoever asks, at
      each question;
    - `context`: what the model is told of the data; `system`: the whole prompt (the instructions of the server by default);
    - `name`: the name of the model the page shows; `title`: the title of the page;
    - `server_options` go to `create_mcp_server` (limits, tools...)."""
    if artifacts is not None and not isinstance(artifacts, ArtifactStore):
        raise TypeError("artifacts is an ArtifactStore (FileSystemArtifactStore(folder), MemoryArtifactStore()), or None: nothing saved")
    if not callable(rights):
        raise TypeError("rights is a function: rights(request) gives the rights of whoever asks (lambda request: None: every row)")

    def tool_rights() -> Rights:
        request = _REQUEST.get()
        if request is None:  # a tool called outside a request of this app: no rights to read with
            raise PermissionError("The tools of the chat app are called for a request of the app")
        return rights(request)

    if isinstance(skills, SkillStore):
        skills = Skills(certified=skills)
    elif skills is not None and not isinstance(skills, Skills):
        raise TypeError("skills is a Skills(certified=..., personal=...), or a SkillStore of certified skills")
    if skills is not None and skills.personal is not None and not isinstance(skills.personal, SkillStore):
        personal_of = skills.personal

        def personal_store() -> SkillStore | None:
            request = _REQUEST.get()
            if request is None:  # outside a request of this app: no caller, no personal store
                raise PermissionError("The skills of the chat app are read for a request of the app")
            return personal_of(request)

        skills = Skills(certified=skills.certified, personal=personal_store)
    if skills is not None:
        server_options["skills"] = skills
    saving = {"artifacts": artifacts, "artifact_url": lambda saved: f"api/artifacts/{saved.id}"} if artifacts is not None else {}
    server = create_mcp_server(engine, rights=tool_rights, context=context, **saving, **server_options)
    agent = Agent(model, server, system=system, max_steps=max_steps) if model is not None else None
    status = f"<i></i>{html.escape(name or getattr(model, '__name__', 'model'))}" if model else "<i></i>No model connected"
    page = _page_html(title, status=status, connected=model is not None, note="The model calls the tools of the MCP server: frozen visuals in the thread, live dashboards in the panel.")

    async def index(request: Request) -> HTMLResponse:
        return HTMLResponse(page, headers={"Cache-Control": "no-cache"})

    async def ask(request: Request) -> Response:
        if model is None:
            return JSONResponse({"detail": "No model is connected"}, status_code=404)
        body = await _json_body(request)
        if isinstance(body, Response):
            return body
        question = body.get("question") if isinstance(body, dict) else None
        try:
            if not isinstance(question, str) or not question.strip() or len(question) > MAX_QUESTION:
                raise ValueError(f"question is a text of at most {MAX_QUESTION} characters")
            history = Turn.check_history(body.get("history", []))
        except ValueError as error:
            return JSONResponse({"detail": str(error)}, status_code=422)
        messages = [*history, {"role": "user", "content": question.strip()}]
        _REQUEST.set(request)  # the tools read the rights of this request (the agent opens its client in this context)
        if "text/event-stream" in request.headers.get("accept", ""):
            async def events():
                _REQUEST.set(request)
                try:
                    async for event in agent.stream(messages):
                        yield sse(event)
                except Exception:  # noqa: BLE001 - the answer has started: the page is told in the stream
                    yield sse({"type": "error", "message": "The model could not answer. Try again in a moment."})
            return StreamingResponse(events(), media_type="text/event-stream", headers=STREAM_HEADERS)
        turn = await agent.turn(messages)
        return JSONResponse(turn.to_dict())

    async def queries_endpoint(request: Request) -> Response:
        body = await _json_body(request)
        if isinstance(body, Response):
            return body
        caller = rights(request)
        try:
            # The engine and the store are synchronous: in a thread, not in the loop of the server
            answers = await run_in_threadpool(engine.answer, body.get("queries") if isinstance(body, dict) else None, rights=caller)
        except ValueError as error:
            return JSONResponse({"detail": str(error)}, status_code=422)
        return JSONResponse(answers)

    async def artifact(request: Request) -> JSONResponse:
        if artifacts is None:
            return JSONResponse({"detail": "No such artifact"}, status_code=404)
        try:
            saved = await run_in_threadpool(artifacts.get, request.path_params["artifact"])
        except ValueError:
            saved = None
        if saved is None:
            return JSONResponse({"detail": "No such artifact"}, status_code=404)
        return JSONResponse({"id": saved.id, "version": saved.version, "title": saved.title, "html": saved.html})

    class Library(StaticFiles):
        """The library at the version of this package. The sandboxed frames have no origin: they read layout.css and
        Inter with CORS."""

        async def get_response(self, path: str, scope: Any):
            response = await super().get_response(path, scope)
            response.headers["Access-Control-Allow-Origin"] = "*"
            return response

    app = Starlette(routes=[
        Route("/", index),
        Route("/api/ask", ask, methods=["POST"]),
        Route("/api/queries", queries_endpoint, methods=["POST"]),
        Route("/api/artifacts/{artifact}", artifact),
        Mount("/static", Library(directory=static_dir()), name="static"),
    ])
    app.state.mcp = server
    return app


# --- the command: python -m bi_components chat ---

def _named(value: str) -> Any:
    module, _, attribute = value.partition(":")
    if not module or not attribute:
        raise ValueError(f"{value!r} is not module:attribute")
    return getattr(importlib.import_module(module), attribute)


def _guess_measures(connection: Any, table: str) -> dict:
    """A file of measures for a table whose measures were not written: one measure per number column (its sum) and
    the rows, one dimension per text column, the first date as the time column. A start: write yours."""
    columns = connection.execute(f'describe "{table}"').fetchall()
    dimensions, measures, time_column = [], [{"name": "rows", "sql": "count(*)", "label": "Rows", "format": "int"}], None
    for name, kind, *_ in columns:
        if not NAME.fullmatch(name) or name == "rows":
            continue
        kind = str(kind).upper()
        if kind in ("DATE", "TIMESTAMP", "TIMESTAMP WITH TIME ZONE") and time_column is None:
            time_column = name
        elif kind in ("VARCHAR", "BOOLEAN"):
            dimensions.append({"name": name, "label": name.replace("_", " ").capitalize()})
        elif any(kind.startswith(number) for number in ("INT", "BIGINT", "SMALLINT", "TINYINT", "HUGEINT", "DOUBLE", "FLOAT", "DECIMAL", "REAL", "UBIGINT", "UINTEGER")):
            measures.append({"name": name, "sql": f'sum("{name}")', "label": name.replace("_", " ").capitalize()})
    return {"contract": CONTRACT, "table": table, **({"time_column": time_column} if time_column else {}), "dimensions": dimensions, "measures": measures}


def _load_engine(*, engine: str = "measures", measures: str | None = None, data: list[str] = ()) -> Any:
    """The engine of the command: `module:attribute` (an engine, or a function that returns one), or the measures
    engine of this package on DuckDB, with the files of `data` as tables (`name=path`, or a path: the table is the
    one the file of measures names, or the name of the file)."""
    if engine != "measures":
        found = _named(engine)
        return found() if callable(found) and not hasattr(found, "query") else found
    import duckdb  # the extra chat

    from .measures import MeasuresEngine, Measures

    model = Measures.load(measures).data if measures else None
    connection = duckdb.connect(":memory:")
    tables = []
    for item in data:
        name, _, path = item.rpartition("=") if "=" in item and not Path(item).exists() else ("", "", item)
        name = name or (model.get("table") if model and len(data) == 1 and model.get("table") else re.sub(r"\W", "_", Path(path).stem))
        reader = {".parquet": "read_parquet", ".json": "read_json_auto"}.get(Path(path).suffix.lower(), "read_csv_auto")
        connection.execute(f'create table "{name}" as select * from {reader}(?)', [str(path)])
        tables.append(name)
    if model is None:
        if len(tables) != 1:
            raise ValueError("Give --measures, or one --data file whose measures are guessed")
        model = _guess_measures(connection, tables[0])
    return MeasuresEngine(Measures.load(model), connection)


USAGE = """Usage: python -m bi_components chat [--model module:function] [--measures file.yaml] [--data [table=]file.csv ...]
                                [--engine measures | module:attribute] [--context text] [--host 127.0.0.1] [--port 8000]

Serves the chat kit: a thread, a composer, frozen visuals and a panel of live dashboards, the model calling the tools
of the MCP server of dashboards. A starting point, to copy and adapt (bi_components/chat.py)."""


def _main(argv: list[str]) -> int:
    import argparse

    parser = argparse.ArgumentParser(prog="python -m bi_components chat", description=USAGE.split("\n\n", 1)[1])
    parser.add_argument("--model", help="ask(*, system, messages, tools), as module:function")
    parser.add_argument("--engine", default="measures", help='"measures" (default): a file of measures on DuckDB; or module:attribute')
    parser.add_argument("--measures", help="a file of measures (YAML or JSON)")
    parser.add_argument("--data", action="append", default=[], help="a CSV, Parquet or JSON file, as a table (name=path)")
    parser.add_argument("--context", default="", help="what the model is told of the data")
    parser.add_argument("--title", default="BI Components chat")
    parser.add_argument("--artifacts", help="the folder where the dashboards the model saves are kept (a temporary folder by default)")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    options = parser.parse_args(argv)
    try:
        model = _named(options.model) if options.model else None
        engine = _load_engine(engine=options.engine, measures=options.measures, data=options.data)
    except (ImportError, OSError, ValueError, AttributeError) as error:
        print(error, file=__import__("sys").stderr)
        return 1
    import uvicorn

    # The command serves one person, on their own machine: every row
    store = FileSystemArtifactStore(options.artifacts or tempfile.mkdtemp(prefix="bi-components-chat-"))
    app = create_chat_app(engine, model, rights=lambda request: None, artifacts=store, context=options.context, title=options.title, name=options.model)
    print(f"The chat: http://{options.host}:{options.port}/")
    uvicorn.run(app, host=options.host, port=options.port, log_level="warning")
    return 0
