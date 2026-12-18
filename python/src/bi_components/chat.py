"""The chat kit, served: a starting point for a conversational app, to copy and adapt. `pip install "bi-components[chat]"`.

    python -m bi_components chat --model my_models:ask --measures measures.yaml --data orders.csv
    python -m bi_components chat --model my_models:ask --data orders.csv          # measures guessed from the columns
    python -m bi_components chat --model my_models:ask --engine my_engines:engine  # an engine of yours

Or in Python, an ASGI app (Starlette, which FastMCP brings):

    from bi_components.chat import create_chat_app
    app = create_chat_app(engine, ask, caller=lambda request: Caller(rights=rights_of(request.user)))   # uvicorn my_app:app
    # Caller(rights=None) reads every row with the engines of this package

One page and three endpoints, all small: the page of the kit (`createChat` of bi-components-chat.js, chat.css), the
library at the version of this package (`static_dir()`, under static/), and

- POST api/ask {question, history, model?} -> {parts, history, title}: `Agent.turn` of `bi_components.agent`, the
  model calling the tools of `create_chat_server(engine)`: those of `create_mcp_server`, but no run_queries and always
  save_artifact, since there is no Claude artifact here (a saved dashboard opens in the panel); `model`: the name of one of the
  models of the app (the first by default). Asked with `Accept: text/event-stream` (the page does), the events of
  `Agent.stream` as Server-Sent Events, the last one `done` with the same JSON;
- POST api/queries {queries, artifact?} -> {answers}: the queries of a saved dashboard, in the panel (`engine.answer`;
  `artifact`: {id, version} of the dashboard, read by `query_origin()`);
- GET api/artifacts/{id}: a saved dashboard of the store of whoever asks, as JSON (`Caller.artifacts`).

What it leaves to you: who is looking (`caller(request)`, required: a `Caller` with their rights, whatever your
engine reads, opaque here, and the stores of what they see; with a sign-in middleware of yours, from `request.user`
or `request.state`), the tools (`tools=`: those of the data, get_skill, save_skill, and yours, `HostTool`), what the
model must know of the data and the page (`instructions`), the models the page offers, and a sign-in. An example to copy, not a stable API. The playground of the documentation is this kit with
all of these: https://github.com/unytics/bi-components/tree/main/docs/examples/server
"""

from __future__ import annotations

import contextvars
import html
import importlib
import json
import re
import tempfile
from pathlib import Path
from typing import Any, Callable, Iterable

try:
    from fastmcp import FastMCP
    from starlette.applications import Starlette
    from starlette.concurrency import run_in_threadpool
    from starlette.requests import Request
    from starlette.responses import HTMLResponse, JSONResponse, Response, StreamingResponse
    from starlette.routing import Mount, Route
    from starlette.staticfiles import StaticFiles
except ImportError as error:  # pragma: no cover - the extra is not installed
    raise ImportError('bi_components.chat needs Starlette and FastMCP: pip install "bi-components[chat]"') from error

from .caller import Caller
from .contract import CONTRACT
from .agent import STREAM_HEADERS, Agent, Turn, sse
from .errors import Forbidden, NotFound
from .mcp import HostTool, _refuse_gone, _server
from .origin import QueryOrigin, query_origin_set
from .store import ID, FileSystemArtifactStore
from .validate import static_dir

__all__ = ["create_chat_app", "create_chat_server"]

MAX_QUESTION = 2_000
# The caller of the request a tool of the MCP server is called for: read once, at the start of api/ask
_CALLER: contextvars.ContextVar[Caller | None] = contextvars.ContextVar("bi_components.chat.caller", default=None)
NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")


async def _json_body(request: Request) -> Any:
    """The body of a POST, read as JSON: a 400 response, which says so, for a body that is not UTF-8 or not JSON."""
    try:
        return await request.json()
    except ValueError:  # json.JSONDecodeError and UnicodeDecodeError
        return JSONResponse({"detail": "The body is not JSON: send a JSON object, encoded in UTF-8."}, status_code=400)


def _page_html(title: str = "BI Components chat", *, status: str = "", note: str = "", connected: bool = False,
               models: list[str] | None = None) -> str:
    """The page of the kit: chat.css, and createChat on the endpoints next to it. `models`: the names of the models a
    person chooses from (a selector in place of the status), when there are several."""
    settings = {"api": "api", "status": status, "note": note, "connected": connected, "newChatButton": True, **({"models": models} if models else {})}
    settings = json.dumps(settings).replace("<", "\\u003c")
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


def _models(model: Any) -> dict[str, Callable[..., Any]]:
    """The models of the app by name: `{name: ask}` as given, or one function, named by its `__name__`. {} for None.
    Raises TypeError or ValueError for anything else."""
    if model is None:
        return {}
    if callable(model):
        return {getattr(model, "__name__", None) or "model": model}
    if not isinstance(model, dict) or not model:
        raise TypeError('model is a function ask(*, system, messages, tools), or {"Name": ask, ...} for a choice in the page (the first by default), or None')
    for name, ask in model.items():
        if not isinstance(name, str) or not name.strip() or len(name) > 100:
            raise ValueError(f"The name of a model is a text of 1 to 100 characters, not {name!r}")
        if not callable(ask):
            raise TypeError(f"The model {name} is a function ask(*, system, messages, tools)")
    return dict(model)


def create_chat_server(engine: Any, *, caller: Callable[[Any], Caller], artifact_url: Callable[[Any], str],
                       tools: Iterable[str | HostTool] | None = None, instructions: str = "", results: Any = None,
                       result_secret: bytes | str | None = None, script: str | None = None, limits: Any = None,
                       clock: Callable[[], str] | None = None, name: str = "bi-components-dashboards", version: str = "1.0.0",
                       **server_options: Any) -> FastMCP:
    """The MCP server of a chat page that opens the saved dashboards in a panel of its own (`create_chat_app`, or your
    page with `Agent` of `bi_components.agent`): a FastMCP server, with the options of `create_mcp_server`
    (`bi_components.mcp`) but those the entry point decides. There is no Claude artifact in such a page: the server
    never has run_queries (the panel asks the figures of a dashboard itself, as api/queries does) and always has
    save_artifact, after the tools of `tools`, which keeps a live dashboard in the store of the caller and gives
    `artifact_url(saved)` (required), the address the page opens in its panel. The instructions and the description
    of save_artifact say so. `tools` names neither (ValueError, which says so)."""
    if not callable(artifact_url):
        raise TypeError("artifact_url is a function: artifact_url(saved) gives the address of a saved artifact, which the page opens in its panel")
    return _server(engine, "chat", caller=caller, tools=tools, instructions=instructions, results=results, result_secret=result_secret,
                   artifact_url=artifact_url, script=script, limits=limits, clock=clock, name=name, version=version, **server_options)


def create_chat_app(engine: Any, model: Callable[..., Any] | dict[str, Callable[..., Any]] | None, *, caller: Callable[[Request], Caller],
                    tools: Iterable[str | HostTool] | None = None, instructions: str = "", title: str = "BI Components chat",
                    max_steps: int = 12, **server_options: Any) -> Starlette:
    """The app of the kit on `engine` (an `Engine`: one of this package, or yours with `query(spec, *, rights)` and `capabilities()`).

    - `model`: `ask(*, system, messages, tools)` (see `bi_components.agent`), whose name the page shows; or
      `{"Name": ask, ...}`, from which the person chooses in the page, for the conversation (the first by default;
      api/ask takes `model`, a name); None: api/ask answers 404;
    - `caller(request)`: who sends the request (a Starlette `Request`: its `user`, `state`, headers or cookies, as your
      sign-in sets them), a `Caller`: their `rights`, handed to the engine as they are (opaque:
      `Caller(rights=None)` reads every row with the engines of this package), their `user`, and the stores of what
      they see (`artifacts`, `skills`). Called once per request: api/ask hands it to every tool the model calls,
      api/queries reads with its rights, api/artifacts with its store. Required;
    - `tools`: the tools of the server, as `create_mcp_server` takes them: names of `bi_components.mcp.TOOLS` and your
      `HostTool`s, in their order; by default describe_data, bi_components_reference, query_data and show_dashboard.
      Add get_skill and save_skill (the skills of the caller, listed in the prompt at each question): `TOOLS`. After
      them, always save_artifact: a live dashboard is saved in the store of the caller (`Caller.artifacts`) and opens
      in the panel (`artifact_url`, in `server_options`: api/artifacts/{id} by default); never run_queries, since
      the panel asks api/queries. The instructions and the descriptions of the tools say so: no Claude artifact here;
    - `instructions`: what the model must know of the data and of the page, after the instructions the tools write:
      the instructions of the MCP server, which the model reads as its system prompt, with the skills of whoever
      asks when the server has get_skill (`caller_instructions`);
    - `title`: the title of the page;
    - `server_options` go to `create_chat_server` (limits, results...)."""
    _refuse_gone(server_options)
    if "name" in server_options:
        raise TypeError('name= is gone: give model={"Name": ask}, whose name the page shows (several for a choice)')
    if not callable(caller):
        raise TypeError("caller is a function: caller(request) gives the Caller of a request (Caller(rights=None): every row)")
    models = _models(model)

    def caller_of(request: Request) -> Caller:
        found = caller(request)
        if not isinstance(found, Caller):
            raise TypeError(f"caller(request) returns a Caller(rights=..., user=..., artifacts=..., skills=...), not {type(found).__name__}")
        return found

    def tool_caller(_request: Any) -> Caller:
        found = _CALLER.get()
        if found is None:  # a tool called outside a request of this app: nobody to read for
            raise PermissionError("The tools of the chat app are called for a request of the app")
        return found

    # save_artifact opens a saved dashboard in the panel, at api/artifacts/{id}
    server_options.setdefault("artifact_url", lambda saved: f"api/artifacts/{saved.id}")
    server = create_chat_server(engine, caller=tool_caller, tools=tools, instructions=instructions, **server_options)
    agents = {name: Agent(ask, server, max_steps=max_steps) for name, ask in models.items()}
    names = list(models)
    status = f"<i></i>{html.escape(names[0])}" if len(names) == 1 else "<i></i>No model connected" if not names else ""
    page = _page_html(title, status=status, connected=bool(names), models=names if len(names) > 1 else None,
                      note="The model calls the tools of the MCP server: frozen visuals in the thread, live dashboards in the panel.")

    async def index(request: Request) -> HTMLResponse:
        return HTMLResponse(page, headers={"Cache-Control": "no-cache"})

    async def ask(request: Request) -> Response:
        if not agents:
            return JSONResponse({"detail": "No model is connected"}, status_code=404)
        body = await _json_body(request)
        if isinstance(body, Response):
            return body
        chosen_model = body.get("model", names[0]) if isinstance(body, dict) else names[0]
        if chosen_model not in agents:
            shown = json.dumps(chosen_model, ensure_ascii=False, default=str)[:100]
            return JSONResponse({"detail": f"model={shown} is not a model of this app: send one of {', '.join(names)}, or none for {names[0]}"}, status_code=400)
        agent = agents[chosen_model]
        question = body.get("question") if isinstance(body, dict) else None
        try:
            if not isinstance(question, str) or not question.strip() or len(question) > MAX_QUESTION:
                raise ValueError(f"question is a text of at most {MAX_QUESTION} characters")
            history = Turn.check_history(body.get("history", []))
        except ValueError as error:
            return JSONResponse({"detail": str(error)}, status_code=422)
        messages = [*history, {"role": "user", "content": question.strip()}]
        who = await run_in_threadpool(caller_of, request)   # once: the tools of this question get this caller
        _CALLER.set(who)  # the agent opens its client in this context
        if "text/event-stream" in request.headers.get("accept", ""):
            async def events():
                _CALLER.set(who)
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
        try:
            origin = _page_origin(body)
        except ValueError as error:
            return JSONResponse({"detail": str(error)}, status_code=400)
        who = await run_in_threadpool(caller_of, request)

        def answer() -> dict:
            with query_origin_set(origin):
                return engine.answer(body.get("queries") if isinstance(body, dict) else None, rights=who.rights)

        try:
            # The engine and the store are synchronous: in a thread, not in the loop of the server
            answers = await run_in_threadpool(answer)
        except ValueError as error:
            return JSONResponse({"detail": str(error)}, status_code=422)
        return JSONResponse(answers)

    async def artifact(request: Request) -> JSONResponse:
        def read() -> Any:
            store = caller_of(request).artifacts
            return store.get(request.path_params["artifact"]) if store is not None else None

        try:
            saved = await run_in_threadpool(read)
        except Forbidden:
            return JSONResponse({"detail": "This artifact is not yours to read"}, status_code=403)
        except (NotFound, ValueError):   # not found, or not an id (Invalid)
            saved = None
        if saved is None:
            return JSONResponse({"detail": "No such artifact"}, status_code=404)
        return JSONResponse({"id": saved.id, "version": saved.version, "title": saved.title, "html": saved.html,
                             "owner": saved.owner, "author": saved.author})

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

def _page_origin(body: Any) -> QueryOrigin:
    """The origin of a request of api/queries: a page, with the artifact it says it shows (`{"artifact": {"id",
    "version"}}` next to the queries; the chat page sends the one of its panel). Said by the browser: for measures, never
    for access. Raises ValueError when `artifact` is there but not that."""
    given = body.get("artifact") if isinstance(body, dict) else None
    if given is None:
        return QueryOrigin("page")
    artifact, version = (given.get("id"), given.get("version")) if isinstance(given, dict) else (None, None)
    if (not isinstance(artifact, str) or not ID.fullmatch(artifact)
            or not (version is None or (isinstance(version, int) and not isinstance(version, bool) and version >= 1))):
        raise ValueError('artifact is {"id": the id of a saved artifact, "version": its number}, next to the queries')
    return QueryOrigin("page", artifact=artifact, version=version)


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
                                [--engine measures | module:attribute] [--instructions text] [--host 127.0.0.1] [--port 8000]

Serves the chat kit: a thread, a composer, frozen visuals and a panel of live dashboards, the model calling the tools
of the MCP server of dashboards. A starting point, to copy and adapt (bi_components/chat.py)."""


def _main(argv: list[str]) -> int:
    import argparse

    parser = argparse.ArgumentParser(prog="python -m bi_components chat", description=USAGE.split("\n\n", 1)[1])
    parser.add_argument("--model", help="ask(*, system, messages, tools), as module:function")
    parser.add_argument("--engine", default="measures", help='"measures" (default): a file of measures on DuckDB; or module:attribute')
    parser.add_argument("--measures", help="a file of measures (YAML or JSON)")
    parser.add_argument("--data", action="append", default=[], help="a CSV, Parquet or JSON file, as a table (name=path)")
    parser.add_argument("--instructions", default="", help="what the model must know of the data, after the instructions of the tools")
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
    app = create_chat_app(engine, {options.model: model} if model else None, caller=lambda request: Caller(rights=None, artifacts=store),
                          instructions=options.instructions, title=options.title)
    print(f"The chat: http://{options.host}:{options.port}/")
    uvicorn.run(app, host=options.host, port=options.port, log_level="warning")
    return 0
