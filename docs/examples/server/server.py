"""One Python server for BI Components: an MCP server whose answers are dashboards (Claude, ChatGPT...), the page of
the artifacts it saves, the playground page (a chat whose answers are dashboards), and their HTTP API.

    pip install -r docs/examples/server/requirements.txt       # at the root of the repository, after npm run build
    uvicorn server:app --app-dir docs/examples/server --port 8080
    # http://localhost:8080/       the playground
    # http://localhost:8080/mcp    the MCP endpoint

This file is the wiring. Each part is chosen in the block "Configuration" below, by instantiating a class: change a
line to plug your engine, your store or your sign-in, and delete the files of the parts you do not use (README.md).
"""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import logging
import mimetypes
import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Any, AsyncIterator, Callable, Iterator
from urllib.parse import urlsplit

import anyio
from fastapi import APIRouter, Body, Depends, FastAPI, Header, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from bi_components import Artifact, MemoryResultStore, static_dir
from bi_components.agent import STREAM_HEADERS, Turn, sse
from bi_components.chat import create_chat_app

from agent import Agent, model_from_env
from artifact_page import HEADERS as ARTIFACT_HEADERS
from artifact_page import artifact_page
from demo_data import data_dates, data_instructions, file_orders_connection, orders_connection
from engines import Engines, PageEngine, warm_up
from engines.cube import CubeFromThePage
from engines.dbt_semantic_layer import load_dbt_semantic_layer
from engines.duckdb import NAMED_QUERIES, ORDERS_MEASURES, PlaygroundEngine, measures_engine
from engines.metricflow import load_metricflow
from account_api import account_router, http_error, user_dependency
from accounts import Vault
from auth import Auth
from identity import SETTINGS, DemoIdentity
from origin_auth import OriginAuth
from playground import SOURCE_FOLDER, Playground
from sending import RateLimit, SendError, check_deliveries, dashboard_renderer, deliver, destinations_of, email_sender, outputs_of, run_schedules, send_to, set_schedule
from stores import (artifact_json, artifact_store, certified_skills, demo_skills, find_artifact, seeded_artifact_store, seeded_conversation_store, usage_log,
                    user_spaces)
from tools import mcp_server
from usage import QuotaError

HERE = Path(__file__).resolve().parent
# The public address of the MCP endpoint: its path is where the endpoint is served, and the interface of the MCP App
# loads PUBLIC_URL/static/bi-components-host.js (the client lets it load from that origin only)
PUBLIC_URL = os.environ.get("PUBLIC_URL", "http://localhost:8080/mcp").rstrip("/")
# The path of the playground page ("" at the root), e.g. bi-components/examples/playground
PLAYGROUND_PATH = os.environ.get("PLAYGROUND_PATH", "").strip("/")
# The files of the library the pages load, from this origin: the copy the Python package carries, at its version
# (dist/ of the repository when the package is used from it, not built). The MCP App, the page of a saved artifact
# and the playground load them from here; only a result of show_dashboard written with another version is shown with
# that version, from jsDelivr (the `version` of its result), and an artifact saved in Claude loads the library from jsDelivr.
STATIC = static_dir()
# The modules of src/ the playground imports to ask Cube itself (src/connectors/cube.js): in the repository and the image
SOURCE = HERE.parents[2] / "src"


# ==================================================================================================== Configuration

# 1. What answers the queries (engines/), on one dataset: the sample orders, generated up to yesterday (demo_data.py).
#    The MCP tools and the artifacts read them with the file of measures and the views of the model; the playground
#    page offers a choice of engines on the same orders (the first is its default).
orders = orders_connection()
engine = PlaygroundEngine(orders, ORDERS_MEASURES, named_queries=NAMED_QUERIES)

engines = (
    Engines()
    .add("measures", "File of measures", "measures.yaml, compiled to SQL", measures_engine(orders))
    .add("metricflow", "MetricFlow", "dbt's semantic layer", *load_metricflow(orders))
    .add("dbt_sl", "dbt Semantic Layer", "dbt's semantic layer, served by dbt Cloud", *load_dbt_semantic_layer())
    # The views a model writes come with each query of their dashboard, and are checked again at each run
    .add("explore", "Exploration (views)", "Measures plus views the model writes",
         PlaygroundEngine(orders, ORDERS_MEASURES, named_queries=NAMED_QUERIES, max_rows=10_000))
)
# Asked by the playground page itself, from the browser. Cube keeps its own copy of the orders, docs/examples/data/
# orders.csv with its dates: the tools of its model read the same rows (measures_engine on the file), not the generated ones.
file_orders = file_orders_connection()
cube = CubeFromThePage(rows=measures_engine(file_orders), dates=data_dates(file_orders))

# 2. Where results, saved artifacts and conversations are kept (stores.py): the results in memory, the artifacts and
#    the conversations in a folder (FileSystemArtifactStore, FileSystemConversationStore of bi_components), in the
#    memory of the instance on Cloud Run: one instance at most. The dashboards the model of the playground saves are
#    kept apart: their queries go to the engines of the playground. Its stores start with the recorded conversations
#    and their artifacts, the files of data/ (record.py writes them).
results = MemoryResultStore()
artifacts = artifact_store("artifacts")
playground_artifacts = seeded_artifact_store("playground-artifacts")
playground_conversations = seeded_conversation_store("playground-conversations")

# 3. Who is looking, and their rights (identity.py). The demo has no sign-in.
identity = DemoIdentity()

# 4. What the model is told of the data: the same for the MCP tools and the playground
INSTRUCTIONS, PLAYGROUND_INSTRUCTIONS = data_instructions(*data_dates(orders), cube.dates)

# 5. The model of the playground (agent.py): BIC_MODEL="module:function", or none. It calls the same tools as the
#    MCP endpoint, on the engine and with the rights the page chooses, and saves its dashboards in playground_artifacts.
#    Its skills (stores.py): the certified ones of skills/ (kept in Git, reviewed in a pull request, read-only), the
#    demo ones of data/skills, and those each signed-in user saves with save_skill (their space, accounts.py).
agent = Agent(*model_from_env(), engines=engines, identity=identity, artifacts=playground_artifacts, cube=cube,
              instructions=PLAYGROUND_INSTRUCTIONS, public_url=PUBLIC_URL, certified_skills=certified_skills(), demo_skills=demo_skills())

# 6. The accounts (auth.py, accounts.py, usage.py): the demo is open; asking the model, Send now, the schedules and
#    Destinations need a sign-in (Firebase: FIREBASE_PROJECT_ID, FIREBASE_API_KEY, FIREBASE_AUTH_DOMAIN; off
#    without them). Each user has a folder of their own (STORE_DIR/users), their webhooks encrypted with
#    BIC_DESTINATIONS_KEY; their quotas and the logs of the Admin view are in STORE_DIR/admin (settings.yaml).
#    A user sends only to themselves: their verified address (SendGrid: SENDGRID_API_KEY, SENDGRID_FROM) and their
#    own webhooks (sending.py). The schedules run when POST /api/run-schedules is called with the header
#    X-Schedule-Token set to SCHEDULE_TOKEN (off without it). With DATASTORE_PROJECT (and DATASTORE_DATABASE), the
#    users' data, the quotas and the logs are kept in that database instead (Firestore in Datastore mode,
#    cloud_store.py): they outlive the instance.
auth = Auth.from_env()
spaces = user_spaces(Vault.from_env(), max_destinations=int(SETTINGS["quotas"].get("destinations_per_user") or 10))
usage = usage_log(limits=SETTINGS["quotas"], prices=SETTINGS.get("prices"))


# ==================================================================================================== The app

# The type of the file, whatever the system knows: python:3.13-slim has no /etc/mime.types, and Python 3.13 no woff2
mimetypes.add_type("font/woff2", ".woff2")
# The interface files of the playground never change while the server runs: asked by their fingerprint, kept for good
IMMUTABLE = "public, max-age=31536000, immutable"


class Delivery(BaseModel):
    """One output of a dashboard (email, teams, slack, google_chat, xlsx, png) and where it goes: the id of a destination of
    the signed-in user (« email »: their own address)."""
    output: str
    destination: str | None = None


class ScheduleRequest(BaseModel):
    """The schedule of an artifact: how often (None: none), for which viewer and engine, each output to a destination
    of the user."""
    frequency: str | None = None
    deliveries: list[Delivery] = []
    profile: str | None = None
    engine: str | None = None


class SendNowRequest(BaseModel):
    """"Send now" in the Schedule dialog: the artifact rendered once on this server and each output sent at once, as a
    scheduled run, to destinations of the user."""
    deliveries: list[Delivery] = []
    profile: str | None = None
    engine: str | None = None


class Question(BaseModel):
    contract: Any = None         # the contract of the page: checked first (Turn.check_contract), a 400 for another or none
    question: str
    history: list[Any] = []      # the messages /api/ask gave back: the questions, the calls of the model, their results
    engine: str | None = None    # the engine of the tools: "cube" checks against what Cube declares; "explore" reads views
    profile: str | None = None   # who asks: query_data reads with their rights
    title: bool = False          # the first question of a conversation the user keeps: a short title is asked too


def by_path(path: str, first: Any, rest: Any) -> Any:
    """An ASGI app that sends the requests of `path` to `first`, and every other to `rest`: the MCP endpoint and the
    app of the chat kit, when the playground is at the root."""
    async def app(scope: dict, receive: Any, send: Any) -> None:
        await (first if scope.get("path") == path else rest)(scope, receive, send)
    return app


async def until_closed(chunks: Iterator[str], events: Any) -> AsyncIterator[str]:
    """The chunks of a synchronous generator that reads `events` (Agent.stream), each waited for in a thread. When the
    page goes away (a reload, Stop), the wait is left at once and the turn stopped: a synchronous generator given to
    StreamingResponse would go on, and the model with it, until its answer ends."""
    END = object()

    def finish() -> None:
        events.close()
        try:
            chunks.close()    # cut between two events: what it does last is done now
        except ValueError:
            pass              # cut while it waited for one, in its thread: it ends there, now that the turn has

    try:
        while (chunk := await anyio.to_thread.run_sync(next, chunks, END, abandon_on_cancel=True)) is not END:
            yield chunk
    finally:
        asyncio.get_running_loop().run_in_executor(None, finish)


def create_app(*, engine: Any, results: Any, artifacts: Any, identity: Any, playground: Playground | None = None,
               public_url: str = PUBLIC_URL, playground_path: str = PLAYGROUND_PATH, instructions: str = "",
               origin_auth: str | None = None, send: Any = send_to, render: Any = None,
               on_start: Callable[[], Any] | None = None) -> FastAPI:
    """The ASGI app: the MCP endpoint at the path of `public_url`, the files of the library and the page of the saved
    artifacts under it, and the playground page at `playground_path` (none without `playground`): its own routes,
    then the app of the chat kit (`create_chat_app`) for every other, as a host mounts it. With `origin_auth`
    (ORIGIN_AUTH by default), only the proxy in front of it, which sends it in X-Origin-Auth, is answered.
    `on_start()` is called as the server starts, before it listens: it must return at once (warm_up starts a thread)."""
    mcp_path = urlsplit(public_url).path or "/mcp"
    mcp = mcp_server(engine=engine, results=results, caller=lambda request: identity.caller(request, artifacts=artifacts),
                     public_url=public_url, instructions=instructions)
    mcp_app = mcp.http_app(path=mcp_path, stateless_http=True, json_response=True)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        async with mcp_app.lifespan(app):
            if on_start is not None:
                on_start()
            yield

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.mcp = mcp
    app.state.playground = playground
    app.add_middleware(GZipMiddleware, minimum_size=1024)
    # Pages of other origins allowed to call the API (none by default): "http://localhost:8000,https://example.com"
    origins = [origin.strip() for origin in os.environ.get("CORS_ORIGINS", "").split(",") if origin.strip()]
    if origins:
        app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["GET", "POST"], allow_headers=["content-type"])

    @app.middleware("http")
    async def no_trailing_slash(request, call_next):
        # The address of the endpoint with a slash at the end is the endpoint too: no redirect, whose address a proxy
        # in front of the server would get wrong
        if request.scope["path"] == f"{mcp_path}/":
            request.scope["path"] = mcp_path
        return await call_next(request)

    @app.middleware("http")
    async def library_headers(request, call_next):
        response = await call_next(request)
        # The interface imports bi-components-host.js as a module, from a frame of the client, and the sandboxed frames
        # of every page (their origin is null) load layout.css and Inter with CORS: the files of the library allow it
        # (those of the playground are served by the app of the chat kit, which allows it too)
        if request.url.path.startswith(f"{mcp_path}/static/"):
            response.headers["Access-Control-Allow-Origin"] = "*"
        return response

    @app.get("/health")
    def health() -> dict:
        return {"ok": True}

    # --- under the MCP endpoint: the page of a saved artifact, its queries, and the files of the library ---

    @app.post(f"{mcp_path}/api/queries")
    def artifact_queries(body: Annotated[dict[str, Any], Body()]) -> dict:
        """The queries of the page of a saved artifact (artifact.js), with the protocol of the source-api tag: the same
        function, engine and rights as run_queries."""
        rights = identity.session_rights()
        try:
            return engine.answer(body.get("queries"), rights=rights)
        except ValueError as error:
            raise HTTPException(status_code=400, detail=str(error)) from None

    @app.get(f"{mcp_path}/artifacts/{{artifact}}")
    def artifact_route(artifact: str, version: int | None = None) -> HTMLResponse:
        saved = find_artifact(artifacts, artifact, version)
        if saved is None:
            raise HTTPException(status_code=404, detail="No such artifact")
        return HTMLResponse(artifact_page(artifact_json(saved), len(artifacts.versions(artifact)), mcp_path), headers=ARTIFACT_HEADERS)

    @app.get(f"{mcp_path}/artifact.js")
    def artifact_script() -> FileResponse:
        return FileResponse(HERE / "static" / "artifact.js", media_type="text/javascript", headers={"Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff"})

    app.mount(f"{mcp_path}/static", StaticFiles(directory=STATIC, check_dir=False), name="static")

    # --- the playground page and its API: its own routes, then those of the chat kit ---

    kit = None
    if playground is not None:
        base = f"/{playground_path}" if playground_path else ""
        router = APIRouter(prefix=base)
        # The routes of the chat kit, as any host mounts them, after its own (below): api/settings, api/queries (the
        # dashboards of the panel, on the engine and with the viewer the page sends: PageEngine, Playground.caller),
        # api/conversations (those of a signed-in user, the engine and the example they went on from in their
        # metadata), api/artifacts (their dashboards, and the one the panel opens), api/skills (the Skills view, the
        # deletion of one of theirs), api/model-input (« How it works »: what the model of the playground receives,
        # the kit's server built with the same tools and instructions as agent.py's), and the library under static/.
        # The kit's page (page=) and its api/ask are replaced by the playground's (sign-in, quotas, the engine of the page)
        agent_model = playground.agent.model

        def page_response(request: Request) -> HTMLResponse:
            # The page of the playground, wherever the kit serves its page: the addresses of the kit (history: {base})
            # and any other a browser opens under it, its own pages included (Artifacts, Skills: onRoute). Every
            # address in it starts at the path of the kit, never at its own address, which changes with what is shown
            at = f"{request.scope.get('root_path', '').rstrip('/')}/"
            return HTMLResponse(playground.page_html(at), headers={"Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer"})

        kit = create_chat_app(PageEngine(playground.engines), {playground.agent.name or "Model": agent_model} if agent_model is not None else None,
                              caller=playground.caller, title="BI Components playground", page=page_response, **playground.agent.server_options())

        def cached_file(content: str, media_type: str, version: str | None) -> Response:
            """Kept for good when asked by its fingerprint; checked again at each visit otherwise."""
            current = hashlib.sha256(content.encode()).hexdigest()[:16]
            return Response(content, media_type=media_type, headers={"Cache-Control": IMMUTABLE if version == current else "no-cache", "ETag": f'"{current}"'})

        @router.get("/playground.js")
        def interface_js(v: str | None = None) -> Response:
            return cached_file(playground.interface_js, "text/javascript", v)

        @router.get("/playground.css")
        def interface_css(v: str | None = None) -> Response:
            return cached_file(playground.interface_css, "text/css", v)

        config_body = json.dumps(playground.config()).encode()   # once: it never changes while the server runs
        config_etag = f'"{hashlib.sha256(config_body).hexdigest()[:16]}"'

        @router.get("/api/config")
        def config(request: Request) -> Response:
            """What the interface shows. A returning visitor is told "unchanged" instead of receiving it again."""
            headers = {"Cache-Control": "no-cache", "ETag": config_etag}
            if request.headers.get("if-none-match") == config_etag:
                return Response(status_code=304, headers=headers)
            return Response(config_body, media_type="application/json", headers=headers)

        kit_artifact = next(route.endpoint for route in kit.routes if getattr(route, "path", "") == "/api/artifacts/{artifact}" and "GET" in route.methods)

        @router.get("/api/artifacts/{artifact}")
        async def artifact_opened(artifact: str, request: Request) -> Response:
            """The route of the kit, with the example a recorded dashboard comes from (its Show conversation): the
            examples are in the page, not among the conversations of the user, where the kit looks."""
            answer = await kit_artifact(request)
            example = playground.example_of(artifact)
            if answer.status_code != 200 or example is None:
                return answer
            opened = json.loads(answer.body)
            return JSONResponse({**opened, "conversation": opened["conversation"] or example})

        sends = RateLimit()
        # How a scheduled run and "Send now" render a dashboard: with the Python package, on this server
        renderer = render or dashboard_renderer(playground.engines, identity)
        signed_in = user_dependency(playground.auth, playground.spaces)
        router.include_router(account_router(auth=playground.auth, spaces=playground.spaces, usage=playground.usage, identity=identity,
                                             email=playground.email is not None))

        def mine(user: Any, space: Any) -> Any:
            return destinations_of(space, user.verified_email, playground.email)

        def logger(user_name: str, uid: str, saved: Any, *, scheduled: bool = False) -> Any:
            def log(output: str, target: Any, status: dict) -> None:
                playground.usage.log_send(uid=uid, user=user_name, artifact=saved.id, title=saved.title, output=output,
                                          destination=target.name, kind=target.kind, ok=bool(status.get("ok")), message=str(status.get("message", "")),
                                          scheduled=scheduled)
            return log

        def find_mine(space: Any, artifact: str) -> Any:
            """An artifact for a signed-in user: their copy first, then the shared ones (the recordings)."""
            return find_artifact(space.artifacts, artifact) or find_artifact(playground.artifacts, artifact)

        @router.post("/api/artifacts/{artifact}/send")
        def send_artifact_now(artifact: str, body: SendNowRequest, account: tuple = Depends(signed_in)) -> dict:
            """"Send now": renders the artifact once on this server and sends each output chosen, through the same
            function as a scheduled run (sending.deliver), to destinations of the signed-in user. Counted in their
            quota, logged for the Admin view; an address is never logged nor returned."""
            user, space = account
            saved = find_mine(space, artifact)
            if saved is None:
                raise HTTPException(status_code=404, detail="No such artifact")
            try:
                checked = check_deliveries([item.model_dump() for item in body.deliveries], mine(user, space))
                playground.usage.check_send(user.uid, len(checked))
                sends.take()
            except (SendError, QuotaError) as error:
                return {"ok": False, "message": str(error), "outputs": {}}
            status = deliver(saved.html, {"profile": body.profile, "engine": body.engine}, checked, render=renderer, send=send,
                             log=logger(user.email or user.uid, user.uid, saved))
            return {"ok": all(one.get("ok") for one in status.values()), "outputs": status}

        @router.get("/api/artifacts/{artifact}/schedule")
        def get_schedule(artifact: str, account: tuple = Depends(signed_in)) -> dict:
            """The schedule of the user on an artifact, the outputs its dashboard declares (one row each in the
            dialog), and their destinations."""
            user, space = account
            saved = find_mine(space, artifact)
            if saved is None:
                raise HTTPException(status_code=404, detail="No such artifact")
            own = find_artifact(space.artifacts, artifact)
            return {"schedule": own.metadata.get("schedule") if own else None, "outputs": outputs_of(saved.html),
                    "destinations": [{"id": item.id, "name": item.name, "kind": item.kind, **({"off": item.off} if item.off else {})}
                                     for item in mine(user, space).entries.values()]}

        @router.post("/api/artifacts/{artifact}/schedule")
        def schedule(artifact: str, body: ScheduleRequest, account: tuple = Depends(signed_in)) -> dict:
            """Keeps the schedule in the metadata of the user's copy of the artifact (a recorded one is copied into
            their store first): it runs with their destinations."""
            user, space = account
            saved = find_mine(space, artifact)
            if saved is None:
                raise HTTPException(status_code=404, detail="No such artifact")
            if find_artifact(space.artifacts, artifact) is None:
                if body.frequency is None:
                    return {"schedule": None}
                limit = int(playground.usage.limits.get("schedules_per_user") or 0)
                scheduled = sum(1 for item in space.artifacts.list(limit=500) if item.metadata.get("schedule"))
                if limit and scheduled >= limit:
                    raise HTTPException(status_code=429, detail=f"{limit} schedules at most: turn one off first")
                space.artifacts.save(Artifact(html=saved.html, title=saved.title, id=saved.id, author=user.email))
            try:
                return {"schedule": set_schedule(space.artifacts, artifact, frequency=body.frequency, deliveries=[item.model_dump() for item in body.deliveries],
                                                 destinations=mine(user, space), profile=body.profile, engine=body.engine)}
            except SendError as error:
                raise HTTPException(status_code=422, detail=str(error)) from None

        @router.post("/api/run-schedules")
        def run_due_schedules(x_schedule_token: Annotated[str | None, Header()] = None) -> dict:
            """Runs the schedules that are due, of every user, to their destinations (called by a scheduler: Cloud
            Scheduler, cron), with the shared token of SCHEDULE_TOKEN in X-Schedule-Token. Off when it is unset."""
            token = os.environ.get("SCHEDULE_TOKEN", "")
            if not token:
                raise HTTPException(status_code=503, detail="Schedules are off: SCHEDULE_TOKEN is not set")
            if not x_schedule_token or not hmac.compare_digest(x_schedule_token.encode(), token.encode()):
                raise HTTPException(status_code=401, detail="Wrong or missing X-Schedule-Token")

            def destinations(space: Any) -> Any:
                return destinations_of(space, space.account.get("email"), playground.email)

            def log(space: Any, saved: Any, output: str, target: Any, status: dict) -> None:
                logger(space.account.get("email") or "?", f"key:{space.key}", saved, scheduled=True)(output, target, status)

            return {"runs": run_schedules(playground.spaces, render=renderer, destinations=destinations, send=send, log=log)}

        @router.post("/api/ask", response_model=None)
        def ask(body: Question, request: Request, account: tuple = Depends(signed_in)) -> Any:
            """The loop of agent.py, for a signed-in user: the model calls the tools of the MCP server (query_data,
            show_dashboard, save_artifact), whose refusals it reads and corrects, until it answers. Their quota of
            questions and the spend of the day are checked first; the dashboards it saves go to their store.

            Asked with `Accept: text/event-stream` (the page does), the answer is streamed as it is written: the events
            of Agent.stream (bi_components.agent) as Server-Sent Events (the thinking, the text, each call as it starts and ends), the last
            one `done` with the JSON of the answer (and its title). The refusals (401, 404, 422, 429) come before, as
            plain answers; an error once it has started is an event `error`. Nothing buffers it: GZipMiddleware leaves
            text/event-stream alone, Cloud Run streams HTTP/1.1, the Worker passes the body on as it comes."""
            user, space = account
            try:
                Turn.check_contract(body.model_dump())
            except ValueError as error:
                raise HTTPException(status_code=400, detail=str(error)) from None
            if playground.agent.model is None:
                raise HTTPException(status_code=404, detail="No model is connected to this playground")
            try:
                playground.usage.check_question(user.uid)
            except QuotaError as error:
                raise http_error(error) from None
            counted, meter = playground.usage.metered(playground.agent.model)
            # Their dashboards and their skills: save_artifact and save_skill write in their space, from any conversation
            options = {"engine_id": body.engine, "profile": body.profile, "model": counted, "artifacts": space.artifacts, "skills": space.skills}

            def log(ok: bool) -> None:
                if meter["calls"]:
                    playground.usage.log_question(uid=user.uid, user=user.email or user.uid, calls=meter["calls"], cost=meter["cost"], ok=ok)

            if "text/event-stream" in request.headers.get("accept", ""):
                try:
                    events = playground.agent.stream(body.question, body.history, **options)
                except LookupError as error:
                    raise HTTPException(status_code=404, detail=str(error)) from error
                except ValueError as error:
                    raise HTTPException(status_code=422, detail=str(error)) from error

                def streamed():
                    ok = False
                    try:
                        for event in events:
                            if event["type"] == "done":
                                if body.title:
                                    event = {**event, "title": playground.agent.title(body.question, event, model=counted)}
                                ok = True
                            yield sse(event)
                    except Exception as error:  # noqa: BLE001 - never the details of an error to the page...
                        # ...but the words of a model that is off or busy (ModelUnavailable of gemini_vertex, a LookupError)
                        said = isinstance(error, LookupError) and not isinstance(error, (KeyError, IndexError))
                        if not said:
                            logging.getLogger("uvicorn.error").exception("POST /api/ask failed while it streamed")
                        yield sse({"type": "error", "message": str(error) if said else "The model could not answer. Try again in a moment."})
                    finally:
                        events.close()
                        log(ok)
                return StreamingResponse(until_closed(streamed(), events), media_type="text/event-stream", headers=STREAM_HEADERS)

            ok = False
            try:
                answer = playground.agent.ask(body.question, body.history, **options)
                if body.title:
                    answer["title"] = playground.agent.title(body.question, answer, model=counted)
                ok = True
                return answer
            except LookupError as error:
                raise HTTPException(status_code=404, detail=str(error)) from error
            except ValueError as error:
                raise HTTPException(status_code=422, detail=str(error)) from error
            finally:
                log(ok)

        app.include_router(router)
        # The modules of src/, under the page (playground.py names them relatively)
        app.mount(f"{base}/{SOURCE_FOLDER}", StaticFiles(directory=SOURCE, check_dir=False), name="playground-src")
        if base:
            @app.get(base, include_in_schema=False)
            def with_trailing_slash() -> RedirectResponse:
                return RedirectResponse(f"{base}/", status_code=308)  # the kit reads its addresses under base/
            # Then the app of the chat kit, under the page: every route the playground did not declare
            app.mount(base, kit, name="chat-kit")
            kit = None

    # Last: the MCP endpoint (its app answers at mcp_path only); the app of the chat kit beside it, when the playground
    # is at the root
    app.mount("/", mcp_app if kit is None else by_path(mcp_path, mcp_app, kit))
    # Outermost: when ORIGIN_AUTH is set, only the proxy that sends it is answered, the health check excepted
    # (origin_auth.py; on unytics.io, the Cloudflare Worker: the address of Cloud Run serves nothing)
    app.add_middleware(OriginAuth, secret=origin_auth, open_paths=["/health"])
    return app


playground = Playground(engines=engines, identity=identity, agent=agent, cube=cube, last_day=data_dates(orders)[1],
                        conversations=playground_conversations, auth=auth, spaces=spaces, usage=usage, email=email_sender(), settings=SETTINGS)
# The lazy engines (MetricFlow, dbt Semantic Layer) are built in a thread as the server starts: it listens at once, and
# the first query of MetricFlow on a new instance rarely waits for its import (a query during the build waits for it)
app = create_app(engine=engine, results=results, artifacts=artifacts, identity=identity, playground=playground, instructions=INSTRUCTIONS,
                 on_start=lambda: warm_up(engines))
