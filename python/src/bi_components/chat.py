"""The chat kit, served: a starting point for a conversational app, to copy and adapt. `pip install "bi-components[chat]"`.

    python -m bi_components chat --model my_models:ask --measures measures.yaml --data orders.csv
    python -m bi_components chat --model my_models:ask --data orders.csv          # measures guessed from the columns
    python -m bi_components chat --model my_models:ask --engine my_engines:engine  # an engine of yours

Or in Python, an ASGI app (Starlette, which FastMCP brings):

    from bi_components.chat import create_chat_app
    app = create_chat_app(engine, ask, caller=lambda request: Caller(rights=rights_of(request.user)))   # uvicorn my_app:app
    # Caller(rights=None) reads every row with the engines of this package

A page and the routes of the kit: the page (`createChat` of bi-components-chat.js, chat.css, with the settings of
api/settings), served at /, new, chat/{id}, artifact/{id} and skill/{id}, the address the kit gives each new conversation, each
conversation, each artifact and each skill (`/` opens a new one, under `new`), the library (`static_dir()`, under static/<version>/), and the routes below.
Their contract, each in detail, `api/ask` first: docs/reference/python/conversation.md#routes.

- GET api/settings -> {contract, title, models, note, history, visual?, dashboard?}: the settings of `createChat` the
  page of the kit reads (the names of the models; `history`: {base}, the path the app is served at; with a bundle, `visual` and `dashboard`: the address the app serves it at
  and its manifest), for the page of a host too;
- POST api/ask {contract, question, history, model?} -> {contract, parts, history, title}: `Agent.turn` of
  `bi_components.agent`, the model calling the tools of `create_chat_server(engine)`: those of `create_mcp_server`,
  but no run_queries and always save_artifact, since there is no Claude artifact here (a saved dashboard opens in the
  panel); `model`: the name of one of the models of the app (the first by default). A question of another contract,
  or of none: 400. Asked with `Accept: text/event-stream` (the page does), the events of `Agent.stream` as
  Server-Sent Events, each with `contract`, the last one `done` with the same JSON;
- POST api/queries {queries, artifact?} -> {answers}: the queries of a saved dashboard, in the panel (`engine.answer`;
  `artifact`: {id, version} of the dashboard, read by `query_origin()`);
- GET api/artifacts/{id}?version=: a saved dashboard of the store of whoever asks, as JSON, with `versions`, the
  numbers of its versions, each what ?version= takes, and `conversation`, the most recent conversation of the caller
  that holds it ({id, title}, or null) (`Caller.artifacts`);
- the conversations, the artifacts and the skills of whoever asks, each on their store (404 when the caller has none:
  the page then keeps the conversations in the browser, and hides the artifacts or the skills):
  GET api/conversations?limit=&cursor= -> {conversations: [summaries, with their metadata], next_cursor}, GET
  api/conversations/{id} -> {contract, id, title, messages, history, model, metadata, created_at, updated_at}, PUT
  api/conversations/{id} {contract, title, messages, history, model, metadata} (the page saves the conversation after
  each answer; `metadata`: a JSON object of the host, 16 KB at most, kept as it is), PATCH api/conversations/{id}
  {title, metadata}, DELETE api/conversations/{id} (`Caller.conversations`); GET api/artifacts?limit=&cursor= ->
  {artifacts: [summaries, each with its outline, its outputs and the conversation that holds it], next_cursor}
  (`Caller.artifacts`); GET api/skills -> {skills: [summaries]}, GET api/skills/{id} -> the skill with its markdown
  and its actions, DELETE api/skills/{id} (in a store the caller may write: 403 otherwise) (`Caller.skills`);
- GET api/model-input -> {contract, system, tools}: what the model receives with each question of whoever asks (the
  system prompt, the tools with their descriptions and input schemas), read as api/ask reads it;
- GET bundle/{file}, with `bundle=` (a bundle of your own): the bundle and the files it loads from its folder.

A host with a shell of its own (its sidebar, its pages, its account menu) declares its own page at /, new, chat/{id}
and artifact/{id} (its other pages beside them, given to it by `onRoute`) (and, if it wants,
its own `api/ask`, which keeps the contract of the route) before it mounts this app, and keeps every other route,
bundle/ included: its page is made of the bricks of `bi-components/chat` (`createChat` with `sidebar: false`,
`createClient`). The same for a route it does not want to serve: api/model-input shows the system prompt to whoever
may ask, so a host that keeps it to itself declares its own api/model-input (a 404) before it mounts this app. What it leaves to you: who is looking (`caller(request)`, required: a `Caller` with their rights,
whatever your engine reads, opaque here, and the stores of what they see; with a sign-in middleware of yours, from
`request.user` or `request.state`), the tools (`tools=`: those of the data, get_skill, save_skill, and yours,
`HostTool`), what the model must know of the data and the page (`instructions`), the models, and a sign-in. The
playground of the documentation is a host with a page of its own:
https://github.com/unytics/bi-components/tree/main/docs/examples/server
"""

from __future__ import annotations

import contextvars
import html
import importlib
import inspect
import json
import re
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Iterable

try:
    from fastmcp import FastMCP
    from starlette.applications import Starlette
    from starlette.concurrency import run_in_threadpool
    from starlette.exceptions import HTTPException
    from starlette.requests import Request
    from starlette.responses import FileResponse, HTMLResponse, JSONResponse, Response, StreamingResponse
    from starlette.routing import Mount, Route
    from starlette.staticfiles import StaticFiles
except ImportError as error:  # pragma: no cover - the extra is not installed
    raise ImportError('bi_components.chat needs Starlette and FastMCP: pip install "bi-components[chat]"') from error

from . import __version__
from ._components import read_components
from .caller import Caller
from .contract import CONTRACT, _is_contract, _show_contract
from .agent import STREAM_HEADERS, Agent, Turn, model_input, sse
from .destinations import LABELS, OUTPUTS_OF, Destination, DestinationAccess, send_artifact
from .schedules import Schedule, ScheduleAccess
from .errors import Conflict, Forbidden, NotFound, QuotaExceeded
from .mcp import HostTool, _refuse_gone, _server
from .origin import QueryOrigin, query_origin_set
from .policy import ArtifactAccess, Policy, SkillAccess
from .store import ID, Conversation, FileSystemArtifactStore, _check_id
from .usage import _quotas_of, _recorder, check_chat_quota
from .validate import LIBRARY_SCRIPT, static_dir

__all__ = ["create_chat_app", "create_chat_server"]

MAX_QUESTION = 2_000
MAX_CONVERSATION = 2 * 1024 * 1024   # bytes of a conversation the page saves (PUT api/conversations/{id})
# Bytes of the `metadata` of a conversation, as compact JSON in UTF-8: every summary of a list carries it (200 at most
# per page: 3.2 MB at worst), and what a host restores with a conversation (an account, a scope, an engine) is a few
# ids, far below
MAX_METADATA = 16 * 1024
MAX_TITLE = 200
PAGE_SIZE = 50                       # the summaries of a list, by default (?limit=, at most MAX_PAGE)
MAX_PAGE = 200
# What the sidebar lists, by the store of the caller that keeps it
STORES = {"conversations": "conversation", "artifacts": "artifact", "skills": "skill", "destinations": "destination", "schedules": "schedule"}
# The caller of the request a tool of the MCP server is called for: read once, at the start of api/ask
_CALLER: contextvars.ContextVar[Caller | None] = contextvars.ContextVar("bi_components.chat.caller", default=None)
NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")


async def _json_body(request: Request) -> Any:
    """The body of a POST, read as JSON: a 400 response, which says so, for a body that is not UTF-8 or not JSON."""
    try:
        return await request.json()
    except ValueError:  # json.JSONDecodeError and UnicodeDecodeError
        return JSONResponse({"detail": "The body is not JSON: send a JSON object, encoded in UTF-8."}, status_code=400)


def _base_of(request: Request) -> str:
    """The path the app is served at, with its trailing slash: "/" at the root, "/chat/" mounted at /chat (Starlette's
    `root_path`, which a proxy that strips a prefix sets too: `uvicorn --root-path`)."""
    return request.scope.get("root_path", "").rstrip("/") + "/"


def _page_html(title: str, base: str, lang: str = "en") -> str:
    """The page of the kit, the same at /, new, chat/{id}, artifact/{id} and skill/{id}: chat.css, and createChat on the routes of
    the app, with the settings of GET api/settings (read by the page, as the page of a host reads them): the page is
    the first reader of that route. Every address in it starts at `base`, never at the address of the page, which
    changes with the conversation and the artifact shown."""
    script = json.dumps(base).replace("<", "\\u003c")
    return f"""<!doctype html>
<html lang="{html.escape(lang)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{html.escape(title)}</title>
  <link rel="stylesheet" href="{html.escape(base)}static/{__version__}/chat.css">
  <style>html, body {{ height: 100%; margin: 0; }} #chat {{ position: fixed; inset: 0; }}</style>
</head>
<body>
  <div id="chat"></div>
  <script type="module">
    const base = {script};
    const {{ createChat, createClient }} = await import(`${{base}}static/{__version__}/bi-components-chat.js`);
    const root = document.getElementById("chat");
    try {{
      const {{ title, ...settings }} = await createClient({{ api: `${{base}}api` }}).settings();
      createChat(root, {{ api: `${{base}}api`, sidebar: true, ...settings }});
    }} catch (error) {{
      root.textContent = error.message;
    }}
  </script>
</body>
</html>
"""


def _settings(title: str, names: list[str], served: Any, base: str) -> dict:
    """What GET api/settings answers: the settings of `createChat` the page of the kit computes, for it and for the
    page of a host. `models`: the names of the models (a selector with several, the name of the one as the status);
    `history`: {base}, the path the app is served at, under which the kit gives each conversation and each artifact
    its address (new, chat/{id}, artifact/{id}: the routes of the page); `quota`: the page reads GET api/quota; `visual` and `dashboard`: the options of the
    frames, `{components, bundle}` (the address of the bundle the app serves, from the base, and its manifest), with a
    bundle only."""
    drawn = {"components": f"{base}bundle/{served.path.name}", "bundle": served.manifest} if served is not None else None
    return {"contract": CONTRACT, "title": title, "models": names, "history": {"base": base}, "quota": True,
            "note": "The model calls the tools of the MCP server: frozen visuals in the thread, live dashboards in the panel.",
            **({"visual": drawn, "dashboard": drawn} if drawn else {})}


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
                       components: Any = None, **server_options: Any) -> FastMCP:
    """The MCP server of a chat page that opens the saved dashboards in a panel of its own (`create_chat_app`, or your
    page with `Agent` of `bi_components.agent`): a FastMCP server, with the options of `create_mcp_server`
    (`bi_components.mcp`) but those the entry point decides. There is no Claude artifact in such a page: the server
    never has run_queries (the panel asks the figures of a dashboard itself, as api/queries does) and always has
    save_artifact, after the tools of `tools`, which keeps a live dashboard in the store of the caller and gives
    `artifact_url(saved)` (required), the address the page opens in its panel. The instructions and the description
    of save_artifact say so. `tools` names neither (ValueError, which says so). `components`: as `create_mcp_server`
    takes it; the manifest of a bundle of your own when your page draws with it (`visual` and `dashboard` of
    `createChat`): show_dashboard then checks a visual with its components."""
    if "bundle_url" in server_options:
        raise TypeError("bundle_url is for the interface of create_mcp_server: the chat page loads the bundle itself (create_chat_app(bundle=...), "
                        "or the visual and dashboard settings of createChat), give its manifest in components=")
    if not callable(artifact_url):
        raise TypeError("artifact_url is a function: artifact_url(saved) gives the address of a saved artifact, which the page opens in its panel")
    return _server(engine, "chat", caller=caller, tools=tools, instructions=instructions, results=results, result_secret=result_secret,
                   artifact_url=artifact_url, script=script, limits=limits, clock=clock, name=name, version=version, components=components,
                   **server_options)


def create_chat_app(engine: Any, model: Callable[..., Any] | dict[str, Callable[..., Any]] | None, *, caller: Callable[[Request], Caller],
                    tools: Iterable[str | HostTool] | None = None, instructions: str = "", title: str = "BI Components chat",
                    max_steps: int = 12, bundle: str | Path | None = None, page: str | Callable[[Request], Any] | None = None,
                    lang: str = "en", render_options: dict | Callable[[Caller, Any], dict] | None = None, **server_options: Any) -> Starlette:
    """The app of the kit on `engine` (an `Engine`: one of this package, or yours with `query(spec, *, rights)` and `capabilities()`).

    - `model`: `ask(*, system, messages, tools)` (see `bi_components.agent`), whose name the page shows; or
      `{"Name": ask, ...}`, from which the person chooses in the page, for the conversation (the first by default;
      api/ask takes `model`, a name); None: api/ask answers 404;
    - `caller(request)`: who sends the request (a Starlette `Request`: its `user`, `state`, headers or cookies, as your
      sign-in sets them), a `Caller`: their `rights`, handed to the engine as they are (opaque:
      `Caller(rights=None)` reads every row with the engines of this package), their `user`, and the stores of what
      they see (`artifacts`, `skills`, `conversations`: the sidebar of the page). Called once per request: api/ask
      hands it to every tool the model calls, api/queries reads with its rights, api/artifacts, api/skills and
      api/conversations with its stores. On api/ask and api/queries, the JSON body is `request.state.body` when it
      runs: what `body()` of `createChat` sends with each question and each query (the engine, the viewer a demo lets
      the person choose...), said by the browser. Required;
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
    - `lang`: the language of the kit's page (`<html lang>`), "en" by default: that of the visuals and of the
      dashboards too (createChat reads it). The words of the kit are its `texts`, in a page of yours (`page`);
    - `bundle`: the path of a bundle of your own, `bi-components-acme.js` as `bi-components bundle` writes it, its
      manifest beside it (`bi-components-acme.manifest.json`). The app serves it and the files it loads from its
      folder (bundle/), the visuals of the thread and the dashboards of the panel load it in place of
      bi-components.js, and the server reads its manifest (`components`: not given too);
    - `page`: the page of your own shell in place of the kit's, served wherever the kit serves its own (`/`, `new`,
      `chat/{id}`, `artifact/{id}`, `skill/{id}`, and any other address a browser opens under the app, your own pages included:
      `onRoute` of `createChat`): its HTML, or `page(request)` (async or not), which returns the HTML or a Starlette
      `Response`. Write its addresses from the path of the app (`request.scope["root_path"]`), never relative;
    - `render_options`: how the outputs a person sends are rendered (`Artifact.render`: `link`, `link_hosts`, `timezone`,
      `lang`, `components`...), or `render_options(caller, artifact)`, which returns them (the link to that artifact);
      `lang` by default;
    - `server_options` go to `create_chat_server` (limits, results...)."""
    _refuse_gone(server_options)
    if "name" in server_options:
        raise TypeError('name= is gone: give model={"Name": ask}, whose name the page shows (several for a choice)')
    if not callable(caller):
        raise TypeError("caller is a function: caller(request) gives the Caller of a request (Caller(rights=None): every row)")
    if page is not None and not callable(page) and not (isinstance(page, str) and "<" in page):
        raise TypeError("page is the HTML of your page (a text), or a function: page(request) returns the HTML or a Response "
                        f"(a file: page=Path(...).read_text()), not {page!r:.80}")
    if not isinstance(lang, str) or not re.fullmatch(r"[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*", lang):
        raise TypeError(f'lang is the language of the page, as <html lang> takes it ("en", "fr", "fr-CA"), not {lang!r:.80}')
    if render_options is not None and not isinstance(render_options, dict) and not callable(render_options):
        raise TypeError("render_options is a dict of options of Artifact.render, or a function render_options(caller, artifact) that returns one")
    models = _models(model)
    served = _bundle(bundle, server_options) if bundle is not None else None
    if served is not None:
        server_options["components"] = served.manifest
    elif server_options.get("components") is not None:
        components = server_options["components"] = read_components(server_options["components"])
        if "builtins" in components:
            raise ValueError("components= is the manifest of a bundle (it has builtins): give the bundle itself, bundle=\"bi/bi-components-acme.js\", "
                             "which the page loads; its manifest is read beside it")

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
    async def index(request: Request) -> Response:
        content: Any = _page_html(title, _base_of(request), lang) if page is None else page
        if callable(content):
            content = await content(request) if inspect.iscoroutinefunction(content) else await run_in_threadpool(content, request)
        if isinstance(content, Response):
            return content
        if not isinstance(content, str):
            raise TypeError(f"page(request) returns the HTML of the page or a Response, not {type(content).__name__}")
        return HTMLResponse(content, headers={"Cache-Control": "no-cache"})

    async def other(request: Request) -> Response:
        """Any other address a browser opens (`Accept: text/html`): the page, which shows a page of the host
        (`onRoute`) or a new conversation. An unknown address of the API or of a file stays not found."""
        path = request.path_params["path"]
        if path.split("/", 1)[0] in ("api", "static", "bundle") or "text/html" not in request.headers.get("accept", ""):
            return JSONResponse({"detail": "Not Found"}, status_code=404)
        return await index(request)

    async def settings_endpoint(request: Request) -> JSONResponse:
        return JSONResponse(_settings(title, names, served, _base_of(request)), headers={"Cache-Control": "no-cache"})

    async def ask(request: Request) -> Response:
        if not agents:
            return JSONResponse({"detail": "No model is connected"}, status_code=404)
        body = await _json_body(request)
        if isinstance(body, Response):
            return body
        try:
            Turn.check_contract(body)
        except ValueError as error:
            return JSONResponse({"detail": str(error)}, status_code=400)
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
        request.state.body = body   # what the page sent with the question (body() of createChat), for caller(request)
        who = await run_in_threadpool(caller_of, request)   # once: the tools of this question get this caller
        try:
            await run_in_threadpool(check_chat_quota, who)
        except QuotaExceeded as error:
            return JSONResponse({"detail": str(error)}, status_code=429)
        on_usage = _recorder(who, chosen_model)
        _CALLER.set(who)  # the agent opens its client in this context
        if "text/event-stream" in request.headers.get("accept", ""):
            async def events():
                _CALLER.set(who)
                try:
                    async for event in agent.stream(messages, on_usage=on_usage):
                        yield sse(event)
                except Exception:  # noqa: BLE001 - the answer has started: the page is told in the stream
                    yield sse({"type": "error", "message": "The model could not answer. Try again in a moment."})   # with contract
            return StreamingResponse(events(), media_type="text/event-stream", headers=STREAM_HEADERS)
        turn = await agent.turn(messages, on_usage=on_usage)
        return JSONResponse(turn.to_dict())

    async def quota_endpoint(request: Request) -> JSONResponse:
        """GET: `{contract, quotas: [{label, percent, exceeded, resets_at}]}` of the caller, [] without one."""
        quotas = await run_in_threadpool(lambda: _quotas_of(caller_of(request)))
        return JSONResponse({"contract": CONTRACT, "quotas": [quota.to_dict() for quota in quotas]}, headers={"Cache-Control": "no-store"})

    async def queries_endpoint(request: Request) -> Response:
        body = await _json_body(request)
        if isinstance(body, Response):
            return body
        try:
            origin = _page_origin(body)
        except ValueError as error:
            return JSONResponse({"detail": str(error)}, status_code=400)
        request.state.body = body   # what the page sent with the queries (body() of createChat), for caller(request)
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

    async def on_store(request: Request, kind: str, work: Callable[[Any, Caller], Any]) -> Response:
        """`work(store, caller)` on the store `kind` of whoever sends the request (`caller(request)`, read once), in a
        thread: its answer as JSON, or the error of the store as the library maps it (Forbidden 403, NotFound 404,
        Invalid and any other ValueError 400); 404 when the caller has no such store (the page hides that section)."""
        who = await run_in_threadpool(caller_of, request)
        store = getattr(who, kind)
        if kind in ACCESS and (store is not None or (kind == "destinations" and (who.personal_destinations or who.email_list))):
            store = ACCESS[kind](who)   # as this person sees it: their policy decides
        if store is None:
            return JSONResponse({"detail": f"No {STORES[kind]} store: the host keeps no {kind} for this person (Caller.{kind} is None)"}, status_code=404)
        try:
            answer = await run_in_threadpool(work, store, who)
        except Conflict as error:
            return JSONResponse({"detail": str(error), "latest": {"version": error.version, "author": error.author, "created_at": error.created_at}}, status_code=409)
        except QuotaExceeded as error:
            return JSONResponse({"detail": str(error)}, status_code=429)
        except Forbidden as error:
            return JSONResponse({"detail": str(error) or f"This {STORES[kind]} is not yours"}, status_code=403)
        except NotFound as error:
            return JSONResponse({"detail": str(error) or f"No such {STORES[kind]}"}, status_code=404)
        except ValueError as error:   # Invalid: an id that is not one, a conversation of another contract; a cursor
            return JSONResponse({"detail": str(error)}, status_code=400)
        return JSONResponse(answer)

    def found(value: Any, what: str) -> Any:
        if value is None:
            raise NotFound(f"No such {what}")
        return value

    def holders(who: Caller) -> dict[str, dict]:
        """The most recent conversation of the caller that holds each artifact: {artifact id: {id, title}}."""
        held: dict[str, dict] = {}
        for summary in who.conversations.list(limit=MAX_PAGE) if who.conversations is not None else []:
            for link in summary.artifacts:
                if isinstance(link, dict) and isinstance(link.get("id"), str):
                    held.setdefault(link["id"], {"id": summary.id, "title": summary.title})
        return held

    async def artifact(request: Request) -> Response:
        def read(store: Any, who: Caller) -> dict:
            artifact_id = _check_id(request.path_params["artifact"])
            saved = store.get(artifact_id, _version_of(request))
            # The conversation that holds it: its Show conversation, on the page of the artifact alone
            return {"id": saved.id, "version": saved.version, "title": saved.title, "html": saved.html, "owner": saved.owner, "author": saved.author,
                    "created_at": saved.created_at, "conversation": holders(who).get(saved.id), **about(store, artifact_id)}

        return await on_store(request, "artifacts", read)

    def about(store: ArtifactAccess, artifact_id: str) -> dict:
        """What the frame of an artifact shows around it: its versions, the first first, what the person may do, and
        `schedules`: whether they make schedules here, or only send."""
        versions, actions = store.history(artifact_id), list(store.summary(artifact_id).actions)
        return {"versions": versions, "actions": actions, "schedules": _schedules(store.person)}

    async def artifact_versions(request: Request) -> Response:
        """GET: the versions of an artifact (who, when) and what the caller may do with it. POST `{version,
        expected_version}`: that version again, as a new one (restore)."""
        body = await _json_body(request) if request.method == "POST" else {}
        if isinstance(body, Response):
            return body

        def work(store: ArtifactAccess, _who: Caller) -> dict:
            artifact_id = _check_id(request.path_params["artifact"])
            if request.method == "POST":
                fields = _fields(body, version=int, expected_version=int)
                store.restore(artifact_id, fields["version"], expected_version=fields["expected_version"])
            return {"id": artifact_id, **about(store, artifact_id)}

        return await on_store(request, "artifacts", work)

    async def sharing(request: Request) -> Response:
        """GET api/{artifacts|skills|destinations}/{id}/sharing: `{owner, shares, levels, directory, actions}`; POST `{principal,
        level}`: shared at that level; DELETE ?principal=: not any more; PUT `{owner}`: transferred."""
        kind = request.url.path.rsplit("/", 3)[1]   # artifacts, skills or destinations: the three routes
        body = await _json_body(request) if request.method in ("POST", "PUT") else {}
        if isinstance(body, Response):
            return body

        def work(store: Any, who: Caller) -> dict:
            object_id = _check_id(request.path_params["id"])
            if request.method == "POST":
                kept = store.share(object_id, **_fields(body, principal=str, level=str))
            elif request.method == "DELETE":
                kept = store.unshare(object_id, request.query_params.get("principal", ""))
            elif request.method == "PUT":
                kept = store.transfer(object_id, **_fields(body, owner=str))
            else:
                kept = store.sharing(object_id)
            try:
                summary = store.summary(object_id)
            except NotFound:   # transferred by an admin whose policy gives nothing any more
                return {"actions": []}
            if "share" not in summary.actions:   # transferred: the shares are the new owner's to see
                return {"actions": list(summary.actions)}
            return {**{key: value for key, value in kept.to_dict().items() if key != "contract"}, "actions": list(summary.actions),
                    "levels": [{"id": level.id, "label": level.label} for level in who.policy.levels(summary)],
                    "directory": type(who.policy).directory is not Policy.directory}

        return await on_store(request, kind, work)

    def told(access: DestinationAccess, one: Destination) -> dict:
        """A destination as a page reads it: its address masked, what it takes, what the person may do."""
        return {"id": one.id, "name": one.name, "kind": one.kind, "label": LABELS[one.kind], "address": one.address, "owner": one.owner, "level": access.level(one), "created_at": one.created_at,
                "actions": list(one.actions), "outputs": list(OUTPUTS_OF[one.kind]), "personal": access.is_personal(one.id), "off": access.off(one.id)}

    async def destinations(request: Request) -> Response:
        """GET: `{destinations, may_add, kinds}`, empty when the host keeps none. POST `{name, kind, url}`: a webhook
        added, whose address is never given back."""
        if request.method == "GET":
            who = await run_in_threadpool(caller_of, request)
            if who.destinations is None and not who.personal_destinations:
                return JSONResponse({"destinations": [], "may_add": False, "kinds": []})

            def read() -> dict:
                access = DestinationAccess(who)
                return {"destinations": [told(access, one) for one in access.list()], "may_add": access.may_add(),
                        "kinds": [{"id": kind, "label": LABELS[kind]} for kind in access.kinds()]}

            return JSONResponse(await run_in_threadpool(read))
        body = await _json_body(request)
        if isinstance(body, Response):
            return body
        return await on_store(request, "destinations", lambda access, _who: told(access, access.add(**_fields(body, name=str, kind=str, url=str))))

    async def destination(request: Request) -> Response:
        """PATCH `{name}`, `{url}` or both: changed. DELETE: deleted."""
        body = await _json_body(request) if request.method == "PATCH" else {}
        if isinstance(body, Response):
            return body

        def work(access: DestinationAccess, _who: Caller) -> dict:
            destination_id = _check_id(request.path_params["id"])
            if request.method == "DELETE":
                access.delete(destination_id)
                return {"deleted": True}
            given = {name: str for name in ("name", "url") if isinstance(body, dict) and name in body}
            return told(access, access.update(destination_id, **_fields(body, **(given or {"name": str}))))

        return await on_store(request, "destinations", work)

    async def destination_test(request: Request) -> Response:
        """A sample sent to a destination: `{ok, message}`."""
        def work(access: DestinationAccess, _who: Caller) -> dict:
            record = access.test(_check_id(request.path_params["id"]))
            return {"ok": record.ok, "message": record.message}

        return await on_store(request, "destinations", work)

    async def send(request: Request) -> Response:
        """GET ?version=: what the window of a send shows, `{outputs, destinations, may_add, kinds,
        sends, person, schedules, editors}`: `sends`, those of the person, or all with `manage_schedules`. POST `{version, deliveries: [{output, destination}]}`: sent now, with the rights of the
        caller, `{ok, sends}`."""
        body = await _json_body(request) if request.method == "POST" else {}
        if isinstance(body, Response):
            return body
        if request.method == "POST":
            request.state.body = body   # what the page sent with it (body() of createChat), for caller(request)

        def work(store: ArtifactAccess, who: Caller) -> dict:
            artifact_id = _check_id(request.path_params["id"])
            if request.method == "GET":
                actions = store.summary(artifact_id).actions
                if "manage_schedules" not in actions:   # the same window has the schedules
                    store.summary(artifact_id, "send")
                access = DestinationAccess(who)
                return {"outputs": [{"name": one["name"], "kind": one["kind"]} for one in store.get(artifact_id, _version_of(request)).outputs],
                        "destinations": [told(access, one) for one in access.list() if "use" in one.actions], "person": who.user, "actions": list(actions),
                        "may_add": access.may_add(), "kinds": [{"id": kind, "label": LABELS[kind]} for kind in access.kinds()],
                        "schedules": _schedules(who), "editors": _editors(who, store.summary(artifact_id)),
                        "directory": type(who.policy).directory is not Policy.directory,
                        "sends": _sends_seen(who, artifact_id, "manage_schedules" in actions)}
            store.summary(artifact_id, "send")
            fields = body if isinstance(body, dict) else {}
            if "test" in fields:
                raise ValueError("There is no test: it is sent to the deliveries, whoever they are")
            version = fields.get("version")
            if version is not None and type(version) is not int:
                raise ValueError("version is the number of a version of the artifact, from 1")
            saved = store.get(artifact_id, version)
            options = render_options(who, saved) if callable(render_options) else render_options or {}
            sent = send_artifact(who, engine, artifact_id, fields.get("deliveries"), version=saved.version, **{"lang": lang, **options})
            return {"ok": all(one.ok for one in sent), "sends": [_logged(one) for one in sent]}

        return await on_store(request, "artifacts", work)

    def planned(access: ScheduleAccess, one: Schedule) -> dict:
        """A schedule as a page reads it: its recurrence, where it goes, whose rights, the version it sends (None: the
        latest), what the person may do with it."""
        return {**{name: getattr(one, name) for name in ("id", "every", "day", "time", "timezone", "on", "author", "last", "version", "suspended_by")}, "weekdays": list(one.weekdays),
                "deliveries": list(one.deliveries), "next": one.next(), "actions": list(access.actions(one))}

    async def artifact_schedules(request: Request) -> Response:
        """GET: `{schedules, time_step}` of an artifact. POST `{version, every, weekdays, day, time, timezone, deliveries, id}`: a new
        one of the caller, or `id`, one of theirs, changed; `version`: the one sent, null for the latest at each run."""
        body = await _json_body(request) if request.method == "POST" else {}
        if isinstance(body, Response):
            return body
        if request.method == "POST":
            request.state.body = body

        def work(access: ScheduleAccess, _who: Caller) -> dict:
            artifact_id = _check_id(request.path_params["id"])
            if request.method == "GET":
                return {"schedules": [planned(access, one) for one in access.list(artifact_id)], "time_step": access.time_step()}
            fields = body if isinstance(body, dict) else {}
            given = {name: fields[name] for name in ("version", "every", "weekdays", "day", "time", "timezone", "deliveries") if name in fields}
            if "version" not in given or type(given["version"]) not in (int, type(None)):
                raise ValueError("version is the number of the version to send, from 1, or null for the latest at each run")
            return planned(access, access.save(artifact_id, schedule_id=fields.get("id"), **{"deliveries": None, **given}))

        return await on_store(request, "schedules", work)

    async def one_schedule(request: Request) -> Response:
        """PATCH `{on}`: suspended, or enabled again. DELETE: deleted."""
        body = await _json_body(request) if request.method == "PATCH" else {}
        if isinstance(body, Response):
            return body
        if request.method == "PATCH":
            request.state.body = body

        def work(access: ScheduleAccess, _who: Caller) -> dict:
            schedule_id = _check_id(request.path_params["id"])
            if request.method == "DELETE":
                access.delete(schedule_id)
                return {"deleted": True}
            fields = body if isinstance(body, dict) else {}
            if type(fields.get("on")) is bool:
                return planned(access, access.turn(schedule_id, fields["on"]))
            raise ValueError('The body is {"on": true or false}; its author changes its version with POST api/artifacts/{id}/schedules')

        return await on_store(request, "schedules", work)

    async def directory(request: Request) -> Response:
        """The people and groups whose name matches `?q=`, as the policy of the caller gives them (`Policy.directory`)."""
        who = await run_in_threadpool(caller_of, request)
        query = request.query_params.get("q", "").strip()[:200]
        entries = await run_in_threadpool(who.policy.directory, who, query) if query else []
        return JSONResponse({"entries": [{key: str(entry.get(key) or "") for key in ("id", "label", "kind")} for entry in entries or []][:20]})

    async def artifacts(request: Request) -> Response:
        """The artifacts of the caller, the most recent first, each with its outline and the kinds of its outputs (read
        by the store when it was saved: `ArtifactSummary`) and the most recent conversation of theirs that holds it
        (its {id, title}, or None: the sidebar then opens it alone)."""
        def read(store: Any, who: Caller) -> dict:
            filters = {name: request.query_params.get(name) for name in ("output", "destination")}
            page = store.list(**_page_of(request), **{name: value for name, value in filters.items() if value})
            held = holders(who)
            return {"artifacts": [{**_shown(item), "conversation": held.get(item.id)} for item in page], "next_cursor": page.next_cursor}

        return await on_store(request, "artifacts", read)

    async def conversations_list(request: Request) -> Response:
        def read(store: Any, _who: Caller) -> dict:
            page = store.list(**_page_of(request))
            return {"conversations": [item.to_dict() for item in page], "next_cursor": page.next_cursor}

        return await on_store(request, "conversations", read)

    async def conversation(request: Request) -> Response:
        conversation_id = request.path_params["conversation"]
        raw = await request.body()
        if len(raw) > MAX_CONVERSATION:
            return JSONResponse({"detail": f"This conversation is longer than {MAX_CONVERSATION // 1024 // 1024} MB: start a new one"}, status_code=413)

        def work(store: Any, _who: Caller) -> dict:
            checked = _check_id(conversation_id)
            if request.method == "GET":
                return _conversation_json(found(store.get(checked), "conversation"))
            if request.method == "DELETE":
                if not store.delete(checked):
                    raise NotFound("No such conversation")
                return {"deleted": True}
            body = _json_of(raw)
            previous = store.get(checked)
            if request.method == "PATCH":   # renamed, or its metadata replaced: nothing else changes
                kept = found(previous, "conversation")
                _changed(kept, body)
            else:                           # PUT: as the page holds it, after an answer
                kept = _conversation_of(checked, body, created_at=previous.created_at if previous is not None else None)
            kept = store.save(kept)
            return {"id": kept.id, "title": kept.title, "updated_at": kept.updated_at}

        return await on_store(request, "conversations", work)

    async def skills(request: Request) -> Response:
        return await on_store(request, "skills", lambda store, _who: {"skills": [_shown(item) for item in store.list()]})

    async def skill(request: Request) -> Response:
        def read(store: Any, _who: Caller) -> dict:
            if request.method == "DELETE":   # only in a layer the caller may write (Forbidden: 403), else 404
                if not store.delete(_check_id(request.path_params["skill"])):
                    raise NotFound("No such skill")
                return {"deleted": True}
            found_skill = store.get(_check_id(request.path_params["skill"]))
            return {"id": found_skill.id, "name": found_skill.name, "description": found_skill.description, "updated_at": found_skill.updated_at,
                    "owner": found_skill.owner, "metadata": found_skill.metadata, "actions": list(store.summary(found_skill.id).actions),
                    "markdown": found_skill.markdown, "body": found_skill.body}

        return await on_store(request, "skills", read)

    async def model_input_endpoint(request: Request) -> Response:
        """What the model receives with each question of this caller: the system prompt (with their skills, when the
        server has get_skill) and the tools, read as api/ask reads them (`model_input` of bi_components.agent)."""
        who = await run_in_threadpool(caller_of, request)
        _CALLER.set(who)   # the prompt reads the skills of this caller
        return JSONResponse(await model_input(server), headers={"Cache-Control": "no-cache"})

    class Library(StaticFiles):
        """The library, under its version: static/<version>/chat.css, and what its files load next to them. Kept for
        good by the browser: another version has another address. A page opened before the server was updated still asks
        its own version: it gets the file of this one, not kept. The sandboxed frames have no origin: they read
        layout.css and Inter with CORS."""

        async def get_response(self, path: str, scope: Any):
            version, _, name = path.replace("\\", "/").partition("/")
            if not re.match(r"\d+\.\d+\.\d+", version):
                raise HTTPException(404, f"The library is under its version: static/{__version__}/{path} (bi_components.__version__)")
            response = await super().get_response(name, scope)
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable" if version == __version__ else "no-store"
            response.headers["Access-Control-Allow-Origin"] = "*"
            return response

    async def bundle_file(request: Request) -> Response:
        """The bundle and the files it loads from its folder, and nothing else of that folder. With CORS, as the
        library: the sandboxed frames have no origin."""
        name = request.path_params["file"]
        path = served.path.parent / name if served is not None and name in served.files else None
        if path is None or not path.is_file():
            return JSONResponse({"detail": "No such file of the bundle"}, status_code=404)
        return FileResponse(path, headers={"Access-Control-Allow-Origin": "*", "Cache-Control": "no-cache"})

    app = Starlette(routes=[
        # The page, at each address the kit gives (history: {base}): a conversation, an artifact, a skill, a new conversation
        Route("/", index),
        Route("/new", index),
        Route("/chat/{conversation}", index),
        Route("/artifact/{artifact}", index),
        Route("/skill/{skill}", index),
        Route("/api/settings", settings_endpoint),
        Route("/api/ask", ask, methods=["POST"]),
        Route("/api/queries", queries_endpoint, methods=["POST"]),
        Route("/api/artifacts", artifacts),
        Route("/api/artifacts/{artifact}", artifact),
        Route("/api/artifacts/{artifact}/versions", artifact_versions, methods=["GET", "POST"]),
        Route("/api/artifacts/{id}/sharing", sharing, methods=["GET", "POST", "PUT", "DELETE"]),
        Route("/api/skills/{id}/sharing", sharing, methods=["GET", "POST", "PUT", "DELETE"]),
        Route("/api/destinations/{id}/sharing", sharing, methods=["GET", "POST", "PUT", "DELETE"]),
        Route("/api/artifacts/{id}/send", send, methods=["GET", "POST"]),
        Route("/api/quota", quota_endpoint),
        Route("/api/artifacts/{id}/schedules", artifact_schedules, methods=["GET", "POST"]),
        Route("/api/schedules/{id}", one_schedule, methods=["PATCH", "DELETE"]),
        Route("/api/destinations", destinations, methods=["GET", "POST"]),
        Route("/api/destinations/{id}", destination, methods=["PATCH", "DELETE"]),
        Route("/api/destinations/{id}/test", destination_test, methods=["POST"]),
        Route("/api/directory", directory),
        Route("/api/conversations", conversations_list),
        Route("/api/conversations/{conversation}", conversation, methods=["GET", "PUT", "PATCH", "DELETE"]),
        Route("/api/skills", skills),
        Route("/api/skills/{skill}", skill, methods=["GET", "DELETE"]),
        Route("/api/model-input", model_input_endpoint),
        Mount("/static", Library(directory=static_dir()), name="static"),
        *([Route("/bundle/{file}", bundle_file)] if served is not None else []),
        Route("/{path:path}", other),
    ])
    app.state.mcp = server
    return app


# --- a bundle of your own (bundle=) ---

# What a bundle loads from its own folder, which `bi-components bundle` copies beside it (BESIDE of bin/bundle.mjs)
BUNDLE_FILES = ("echarts.js", "ssf.js", "bi-components-outputs.js", "layout.css", "inter.woff2", "inter-LICENSE.txt")


@dataclass(frozen=True)
class _Bundle:
    path: Path        # the bundle
    manifest: dict    # its manifest, read (read_components)
    files: frozenset  # the names the app serves under bundle/: the bundle and the files it loads


def _bundle(bundle: Any, server_options: dict) -> _Bundle:
    """The bundle of `create_chat_app(bundle=...)`: its file, and its manifest beside it, read. Raises TypeError for
    components= given too, ValueError, which says what to build, for a file that is not a bundle."""
    if server_options.get("components") is not None:
        raise TypeError("Give bundle= or components=, not both: the manifest of the bundle, read beside it, gives its components")
    if not isinstance(bundle, (str, Path)):
        raise TypeError("bundle is the path of a bundle of your own: bi-components bundle entry.js -o bi/bi-components-acme.js")
    path = Path(bundle).resolve()
    if not LIBRARY_SCRIPT.search(path.name):
        raise ValueError(f"bundle={str(bundle)!r}: the file bi-components bundle wrote, named bi-components-<name>.js")
    if not path.is_file():
        raise ValueError(f"bundle={str(bundle)!r}: no such file. Build it: npx bi-components bundle entry.js -o {path.name}")
    manifest_file = path.with_name(path.name[:-len(".js")] + ".manifest.json")
    if not manifest_file.is_file():
        raise ValueError(f"bundle={str(bundle)!r}: its manifest, {manifest_file.name}, is not beside it. Build it again with bi-components bundle, which writes both")
    manifest = read_components(manifest_file)
    if "builtins" not in manifest:
        raise ValueError(f"{manifest_file.name} is not the manifest of a bundle (no builtins): build it again with bi-components bundle")
    return _Bundle(path=path, manifest=manifest, files=frozenset({path.name, *BUNDLE_FILES}))


# --- the conversations of the page (api/conversations) ---

def _page_of(request: Request) -> dict:
    """`limit` and `cursor` of a list, from the query string (?limit=50&cursor=...): PAGE_SIZE summaries by default, at
    most MAX_PAGE. Raises ValueError."""
    limit, cursor = request.query_params.get("limit"), request.query_params.get("cursor")
    if limit is not None and (not limit.isdigit() or not 1 <= int(limit) <= MAX_PAGE):
        raise ValueError(f"limit is a number of summaries, from 1 to {MAX_PAGE}")
    return {"limit": int(limit) if limit is not None else PAGE_SIZE, "cursor": cursor or None}


def _schedules(who: Caller) -> bool:
    return who.schedules is not None and who.user is not None


def _editors(who: Caller, summary: Any) -> list[str]:
    """Who else writes its versions, by name: its owner, and whoever it is shared with at a level that may `edit`."""
    write = {level.id for level in who.policy.levels(summary) if "edit" in level.actions}
    others = [(summary.owner, summary.owner), *((share.principal, share.label or share.principal) for share in summary.shares if share.level in write)]
    return list(dict.fromkeys(label for principal, label in others if principal and principal != who.user))


ACCESS = {"artifacts": ArtifactAccess, "skills": SkillAccess, "destinations": DestinationAccess, "schedules": ScheduleAccess}


def _shown(summary: Any) -> dict:
    """A summary as a page reads it: with what the person may do, without whom it is shared with (GET .../sharing)."""
    return {key: value for key, value in summary.to_dict().items() if key != "shares"}


def _sends_seen(who: Caller, artifact_id: str, every: bool) -> list[dict] | None:
    """The last sends of an artifact: all of them, or those of the person; None without a log."""
    if who.sends is None:
        return None
    found = who.sends.list(artifact_id) if every else [one for one in who.sends.list(artifact_id, limit=1000) if one.person == who.user][:50]
    return [_logged(one) for one in found]


def _logged(record: Any) -> dict:
    """A send as a page reads it."""
    return {name: value for name, value in record.to_dict().items() if name not in ("contract", "artifact")}


def _fields(body: Any, **types: type) -> dict:
    """The fields of a body, each of its type, and no other. Raises ValueError."""
    if not isinstance(body, dict) or set(body) != set(types) or any(type(body[name]) is not kind for name, kind in types.items()):
        raise ValueError("The body is {%s}" % ", ".join(f'"{name}": {"a number" if kind is int else "a text"}' for name, kind in types.items()))
    return body


def _version_of(request: Request) -> int | None:
    """`?version=` of GET api/artifacts/{id}: a number from 1, or None (the latest). Raises ValueError."""
    version = request.query_params.get("version")
    if version is None:
        return None
    if not version.isdigit() or int(version) < 1:
        raise ValueError("version is the number of a version of the artifact, from 1")
    return int(version)


def _json_of(raw: bytes) -> Any:
    try:
        return json.loads(raw)
    except ValueError:  # json.JSONDecodeError and UnicodeDecodeError
        raise ValueError("The body is not JSON: send a JSON object, encoded in UTF-8.") from None


def _title_of(value: Any, *, required: bool = False) -> str:
    """A title on one line, at most MAX_TITLE characters. Raises ValueError."""
    if not isinstance(value, str):
        raise ValueError("title is a text")
    title = " ".join(value.split())[:MAX_TITLE]
    if required and not title:
        raise ValueError("A title cannot be empty")
    return title


def _conversation_of(conversation_id: str, body: Any, *, created_at: str | None = None) -> Conversation:
    """The conversation a page saves (PUT api/conversations/{id}): `{contract, title, messages, history, model,
    metadata}`, as `createChat` holds it. The messages are the page's (`{role, text}` and `{role, parts}`), kept as
    they are; the artifacts saved in it are linked (`Conversation.artifacts`) from their parts; `metadata`, the host's,
    is kept as it is (`Conversation.metadata`). Raises ValueError."""
    if not isinstance(body, dict):
        raise ValueError('The body is {"contract": %d, "title", "messages", "history", "model", "metadata"}' % CONTRACT)
    if not _is_contract(body.get("contract")):
        raise ValueError(f"This conversation is sent with contract {_show_contract(body.get('contract'))[:50]}: this server reads contract "
                         f"{CONTRACT}. Load the page of the version of BI Components of the server.")
    unknown = set(body) - {"contract", "title", "messages", "history", "model", "metadata"}
    if unknown:
        raise ValueError(f"A conversation has contract, title, messages, history, model and metadata, not {', '.join(sorted(unknown))[:200]}")
    messages = body.get("messages", [])
    if not isinstance(messages, list) or not all(isinstance(message, dict) and isinstance(message.get("role"), str) for message in messages):
        raise ValueError('messages is a list of JSON objects with a "role", as the page holds them')
    history = Turn.check_history(body.get("history", []), max_bytes=MAX_CONVERSATION)
    model = body.get("model")
    if model is not None and (not isinstance(model, str) or len(model) > 100):
        raise ValueError("model is the name of a model of the app, or null")
    links: list[dict] = []
    for message in messages:
        for part in message.get("parts") or [] if isinstance(message.get("parts"), list) else []:
            if isinstance(part, dict) and part.get("type") == "artifact" and isinstance(part.get("id"), str) and ID.fullmatch(part["id"]) \
                    and type(part.get("version")) is int and {"id": part["id"], "version": part["version"]} not in links:
                links.append({"id": part["id"], "version": part["version"]})
    return Conversation(id=conversation_id, title=_title_of(body.get("title", "")), messages=messages, artifacts=links,
                        history=history, model=model, metadata=_metadata_of(body.get("metadata", {})),
                        **({"created_at": created_at} if created_at else {}))


def _metadata_of(value: Any) -> dict:
    """The `metadata` of a conversation, the host's: a JSON object of at most MAX_METADATA bytes (compact JSON, UTF-8),
    kept as it is and never read here. Raises ValueError."""
    if not isinstance(value, dict):
        raise ValueError("metadata is a JSON object of the host ({} for none), not " + type(value).__name__)
    size = len(json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode())
    if size > MAX_METADATA:
        raise ValueError(f"metadata is {size:,} bytes: at most {MAX_METADATA // 1024} KB, as JSON. Keep ids in it (an account, a scope), "
                         "and what is large in the conversation or in a store of yours")
    return value


def _changed(conversation: Conversation, body: Any) -> None:
    """PATCH api/conversations/{id}: `{title}`, `{metadata}` or both, the rest of the conversation unchanged. Raises
    ValueError."""
    if not isinstance(body, dict) or not body or set(body) - {"title", "metadata"}:
        raise ValueError('The body is {"title": ..., "metadata": {...}}: one of them or both')
    if "title" in body:
        conversation.title = _title_of(body["title"], required=True)
    if "metadata" in body:
        conversation.metadata = _metadata_of(body["metadata"])


def _conversation_json(conversation: Conversation) -> dict:
    """A saved conversation, as the page opens it (GET api/conversations/{id}): what it saved, with `contract`."""
    return {"contract": CONTRACT, "id": conversation.id, "title": conversation.title, "messages": conversation.messages,
            "history": conversation.history, "model": conversation.model, "metadata": conversation.metadata, "created_at": conversation.created_at, "updated_at": conversation.updated_at}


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
                                [--engine measures | module:attribute] [--instructions text] [--bundle bi/bi-components-acme.js]
                                [--host 127.0.0.1] [--port 8000]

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
    parser.add_argument("--bundle", help="a bundle of your own (bi-components bundle), its manifest beside it: the visuals and the panel load it")
    parser.add_argument("--artifacts", help="the folder where the dashboards the model saves are kept (a temporary folder by default)")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    options = parser.parse_args(argv)
    # The command serves one person, on their own machine: every row (the store, made once the app is)
    try:
        model = _named(options.model) if options.model else None
        engine = _load_engine(engine=options.engine, measures=options.measures, data=options.data)
        app = create_chat_app(engine, {options.model: model} if model else None, caller=lambda request: Caller(rights=None, artifacts=store),
                              instructions=options.instructions, title=options.title, bundle=options.bundle)
    except (ImportError, OSError, ValueError, AttributeError) as error:
        print(error, file=__import__("sys").stderr)
        return 1
    import uvicorn

    store = FileSystemArtifactStore(options.artifacts or tempfile.mkdtemp(prefix="bi-components-chat-"))
    print(f"The chat: http://{options.host}:{options.port}/")
    uvicorn.run(app, host=options.host, port=options.port, log_level="warning")
    return 0
