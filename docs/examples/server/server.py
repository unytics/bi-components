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

import hashlib
import hmac
import json
import mimetypes
import os
import time
from pathlib import Path
from typing import Annotated, Any
from urllib.parse import urlsplit

from fastapi import APIRouter, Body, FastAPI, Header, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, HTMLResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from bi_components import MemoryResultStore, answer_queries, static_dir

from agent import Agent, model_from_env
from artifact_page import HEADERS as ARTIFACT_HEADERS
from artifact_page import artifact_page
from demo_data import contexts, data_dates, file_orders_connection, orders_connection
from engines import Engines
from engines.cube import CubeFromThePage
from engines.dbt_semantic_layer import dbt_semantic_layer_engine
from engines.duckdb import NAMED_QUERIES, ORDERS_MEASURES, DuckDBEngine, measures_engine
from engines.metricflow import metricflow_engine
from identity import DemoIdentity
from origin_auth import OriginAuth
from playground import LIBRARY_FOLDER, SOURCE_FOLDER, Playground
from sending import Destinations, RateLimit, SendError, dashboard_renderer, outputs_of, run_schedules, send_now, send_to, set_schedule
from stores import artifact_json, artifact_store, find_artifact, seeded_artifact_store, seeded_conversation_store
from tools import mcp_server

HERE = Path(__file__).resolve().parent
# The public address of the MCP endpoint: its path is where the endpoint is served, and the interface of the MCP App
# loads PUBLIC_URL/static/bi-components-host.js (the client lets it load from that origin only)
PUBLIC_URL = os.environ.get("PUBLIC_URL", "http://localhost:8080/mcp").rstrip("/")
# The path of the playground page ("" at the root), e.g. bi-components/examples/playground
PLAYGROUND_PATH = os.environ.get("PLAYGROUND_PATH", "").strip("/")
# The files of the library the pages load, from this origin: the copy the Python package carries, at its version
# (dist/ of the repository when the package is used from it, not built). The MCP App, the page of a saved artifact
# and the playground load them from here; only a result of show_dashboard written with another version is shown with
# that version, from jsDelivr (mcp_app_page `version`), and an artifact saved in Claude loads artifact_script().
STATIC = static_dir()
# The modules of src/ the playground imports to ask Cube itself (src/connectors/cube.js): in the repository and the image
SOURCE = HERE.parents[2] / "src"


# ==================================================================================================== Configuration

# 1. What answers the queries (engines/), on one dataset: the sample orders, generated up to yesterday (demo_data.py).
#    The MCP tools and the artifacts read them with the file of measures and the views of the model; the playground
#    page offers a choice of engines on the same orders (the first is its default).
orders = orders_connection()
engine = DuckDBEngine(orders, ORDERS_MEASURES, named_queries=NAMED_QUERIES)

engines = (
    Engines()
    .add("measures", "File of measures", "measures.yaml, compiled to SQL by the Python package", measures_engine(orders))
    .add("metricflow", "MetricFlow", "The semantic layer of dbt, on the dbt project of the examples", *metricflow_engine(orders))
    .add("dbt_sl", "dbt Semantic Layer", "The same dbt project, served by dbt Cloud", *dbt_semantic_layer_engine())
    # The views a model writes come with each query of their dashboard, and are checked again at each run
    .add("explore", "Exploration (views)", "The file of measures, and views the model writes, run on DuckDB",
         DuckDBEngine(orders, ORDERS_MEASURES, named_queries=NAMED_QUERIES, max_rows=10_000))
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
CONTEXT, PLAYGROUND_CONTEXT = contexts(*data_dates(orders), cube.dates)

# 5. The model of the playground (agent.py): BIC_MODEL="module:function", or none. It calls the same tools as the
#    MCP endpoint, on the engine and with the rights the page chooses, and saves its dashboards in playground_artifacts.
agent = Agent(*model_from_env(), engines=engines, identity=identity, artifacts=playground_artifacts, cube=cube,
              context=PLAYGROUND_CONTEXT, public_url=PUBLIC_URL)

# 6. Where the outputs of the playground are sent (sending.py): the destinations named in BIC_DESTINATIONS, their
#    webhook addresses kept here. The schedules of the artifacts run when POST /api/run-schedules is called with the
#    header X-Schedule-Token set to SCHEDULE_TOKEN (off without it); "Send now" in the Schedule dialog runs the same
#    render and send at once.
destinations = Destinations()


# ==================================================================================================== The app

# The type of the file, whatever the system knows: python:3.13-slim has no /etc/mime.types, and Python 3.13 no woff2
mimetypes.add_type("font/woff2", ".woff2")
# The interface files of the playground never change while the server runs: asked by their fingerprint, kept for good
IMMUTABLE = "public, max-age=31536000, immutable"


class Batch(BaseModel):
    """A batch of queries of the playground page (and of pages that call its API: fastapi-direct.md, the sandbox
    apps of React, Vue and Svelte)."""
    profile: str | None = None   # who is looking; a real application reads it from the signed-in session (identity.py)
    engine: str | None = None    # the id of an engine of the page; the default for any other value
    queries: dict[str, Any]      # a query on a view of the dashboard carries its SQL (view), checked at each run


class Delivery(BaseModel):
    """One output of a dashboard (email, teams, slack, chat, xlsx, png) and where it goes: a destination of this server,
    or, for "Send now" only, "@webhook" with the address the viewer pasted in `url` (the public demo)."""
    output: str
    destination: str | None = None
    url: str | None = None


class ScheduleRequest(BaseModel):
    """The schedule of an artifact: how often (None: none), for which viewer and engine, each output to its
    destination of this server."""
    frequency: str | None = None
    deliveries: list[Delivery] = []
    profile: str | None = None
    engine: str | None = None


class SendNowRequest(BaseModel):
    """"Send now" in the Schedule dialog: the artifact rendered once on this server and each output sent at once, as a
    scheduled run. A pasted address is used for this send only."""
    deliveries: list[Delivery] = []
    profile: str | None = None
    engine: str | None = None


class Question(BaseModel):
    question: str
    history: list[Any] = []      # the messages /api/ask gave back: the questions, the calls of the model, their results
    engine: str | None = None    # the engine of the tools: "cube" checks against what Cube declares; "explore" reads views
    profile: str | None = None   # who asks: query_data reads with their rights


def create_app(*, engine: Any, results: Any, artifacts: Any, identity: Any, playground: Playground | None = None,
               public_url: str = PUBLIC_URL, playground_path: str = PLAYGROUND_PATH, context: str = "",
               origin_auth: str | None = None, send: Any = send_to, render: Any = None) -> FastAPI:
    """The ASGI app: the MCP endpoint at the path of `public_url`, the files of the library and the page of the saved
    artifacts under it, and the playground page at `playground_path` (none without `playground`). With `origin_auth`
    (ORIGIN_AUTH by default), only the proxy in front of it, which sends it in X-Origin-Auth, is answered."""
    mcp_path = urlsplit(public_url).path or "/mcp"
    mcp = mcp_server(engine=engine, results=results, artifacts=artifacts, identity=identity, public_url=public_url, context=context)
    mcp_app = mcp.http_app(path=mcp_path, stateless_http=True, json_response=True)
    app = FastAPI(lifespan=mcp_app.lifespan, docs_url=None, redoc_url=None, openapi_url=None)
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

    library_prefix = f"/{playground_path}/{LIBRARY_FOLDER}" if playground_path else f"/{LIBRARY_FOLDER}"

    @app.middleware("http")
    async def library_headers(request, call_next):
        response = await call_next(request)
        # The interface imports bi-components-host.js as a module, from a frame of the client, and the sandboxed frames
        # of every page (their origin is null) load layout.css and Inter with CORS: the files of the library allow it
        path = request.url.path
        if path.startswith(f"{mcp_path}/static/") or (playground is not None and path.startswith(f"{library_prefix}/")):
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
            return {"answers": answer_queries(body.get("queries"), lambda spec: engine.query(spec, rights))}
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

    # --- the playground page and its API ---

    if playground is not None:
        base = f"/{playground_path}" if playground_path else ""
        router = APIRouter(prefix=base)

        def cached_file(content: str, media_type: str, version: str | None) -> Response:
            """Kept for good when asked by its fingerprint; checked again at each visit otherwise."""
            current = hashlib.sha256(content.encode()).hexdigest()[:16]
            return Response(content, media_type=media_type, headers={"Cache-Control": IMMUTABLE if version == current else "no-cache", "ETag": f'"{current}"'})

        @router.get("/", response_class=HTMLResponse)
        def page() -> HTMLResponse:
            return HTMLResponse(playground.page_html, headers={"Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer"})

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

        @router.post("/api/queries")
        def queries(batch: Batch) -> dict:
            """The queries of the page, with the rights of the viewer, by the engine they chose: the same function as
            run_queries. Each query was already checked in the page by embedDashboard; it is checked again here."""
            engine_id, chosen = playground.engines.get(batch.engine)
            rights = identity.rights(batch.profile)
            started = time.perf_counter()
            try:
                answers = answer_queries(batch.queries, lambda spec: chosen.query(spec, rights))
            except ValueError as error:
                raise HTTPException(status_code=422, detail=str(error)) from error
            figures = {"total": len(answers), "engine_ms": round((time.perf_counter() - started) * 1000, 1), "engine": playground.engines.names[engine_id]["name"]}
            return {"answers": answers, "last_batch": figures}

        @router.get("/api/reference")
        def reference(engine: str | None = None) -> dict:
            """What the tool bi_components_reference answers the model with the engine chosen: the Prompt view."""
            return {"engine": playground.agent.engine_id(engine), "reference": playground.agent.reference(engine)}

        @router.get("/api/artifacts/{artifact}")
        def saved_artifact(artifact: str, version: int | None = None) -> dict:
            """A dashboard the model of the playground saved (save_artifact gives its address, ?artifact=...): the page
            shows it in its panel. Its HTML is data, shown in a sandboxed frame only."""
            saved = find_artifact(playground.artifacts, artifact, version)
            if saved is None:
                raise HTTPException(status_code=404, detail="No such artifact")
            return {**artifact_json(saved), "versions": len(playground.artifacts.versions(artifact))}

        sends = RateLimit()
        # How a scheduled run and "Send now" render a dashboard: with the Python package, on this server
        renderer = render or dashboard_renderer(playground.engines, identity)

        @router.post("/api/artifacts/{artifact}/send")
        def send_artifact_now(artifact: str, body: SendNowRequest) -> dict:
            """"Send now": renders the artifact once on this server and sends each output chosen, through the same
            function as a scheduled run (sending.deliver), to a destination of this server or to a webhook the viewer
            pasted (Slack, Teams workflows, Google Chat only). An address is never stored, logged nor returned."""
            if find_artifact(playground.artifacts, artifact) is None:
                raise HTTPException(status_code=404, detail="No such artifact")
            try:
                sends.take()
                status = send_now(playground.artifacts, artifact, deliveries=[item.model_dump() for item in body.deliveries], profile=body.profile,
                                  engine=body.engine, destinations=playground.destinations, render=renderer, send=send)
            except SendError as error:
                return {"ok": False, "message": str(error), "outputs": {}}
            return {"ok": all(one.get("ok") for one in status.values()), "outputs": status}

        @router.get("/api/artifacts/{artifact}/schedule")
        def get_schedule(artifact: str) -> dict:
            """The schedule of an artifact, and the outputs its dashboard declares (one row each in the dialog)."""
            saved = find_artifact(playground.artifacts, artifact)
            if saved is None:
                raise HTTPException(status_code=404, detail="No such artifact")
            return {"schedule": saved.metadata.get("schedule"), "outputs": outputs_of(saved.html)}

        @router.post("/api/artifacts/{artifact}/schedule")
        def schedule(artifact: str, body: ScheduleRequest) -> dict:
            """Keeps the schedule of an artifact in its metadata (update_metadata of the store)."""
            if find_artifact(playground.artifacts, artifact) is None:
                raise HTTPException(status_code=404, detail="No such artifact")
            try:
                return {"schedule": set_schedule(playground.artifacts, artifact, frequency=body.frequency, deliveries=[item.model_dump() for item in body.deliveries],
                                                 destinations=playground.destinations, profile=body.profile, engine=body.engine)}
            except SendError as error:
                raise HTTPException(status_code=422, detail=str(error)) from None

        @router.post("/api/run-schedules")
        def run_due_schedules(x_schedule_token: Annotated[str | None, Header()] = None) -> dict:
            """Renders the artifacts whose schedule is due and sends them (called by a scheduler: Cloud Scheduler,
            cron), with the shared token of SCHEDULE_TOKEN in X-Schedule-Token. Off when SCHEDULE_TOKEN is unset."""
            token = os.environ.get("SCHEDULE_TOKEN", "")
            if not token:
                raise HTTPException(status_code=503, detail="Schedules are off: SCHEDULE_TOKEN is not set")
            if not x_schedule_token or not hmac.compare_digest(x_schedule_token.encode(), token.encode()):
                raise HTTPException(status_code=401, detail="Wrong or missing X-Schedule-Token")
            return {"runs": run_schedules(playground.artifacts, render=renderer, destinations=playground.destinations, send=send)}

        @router.post("/api/ask")
        def ask(body: Question) -> dict:
            """The loop of agent.py: the model calls the tools of the MCP server (query_data, show_dashboard,
            save_artifact), whose refusals it reads and corrects, until it answers."""
            try:
                return playground.agent.ask(body.question, body.history, engine_id=body.engine, profile=body.profile)
            except LookupError as error:
                raise HTTPException(status_code=404, detail=str(error)) from error
            except ValueError as error:
                raise HTTPException(status_code=422, detail=str(error)) from error

        app.include_router(router)
        # The library of the package and the modules of src/, under the page (playground.py names them relatively)
        app.mount(f"{base}/{LIBRARY_FOLDER}", StaticFiles(directory=STATIC), name="playground-library")
        app.mount(f"{base}/{SOURCE_FOLDER}", StaticFiles(directory=SOURCE, check_dir=False), name="playground-src")
        if base:
            @app.get(base, include_in_schema=False)
            def with_trailing_slash() -> RedirectResponse:
                return RedirectResponse(f"{base}/", status_code=308)  # the page uses relative addresses

    # Last: the MCP endpoint (its app answers at mcp_path only)
    app.mount("/", mcp_app)
    # Outermost: when ORIGIN_AUTH is set, only the proxy that sends it is answered, the health check excepted
    # (origin_auth.py; on unytics.io, the Cloudflare Worker: the address of Cloud Run serves nothing)
    app.add_middleware(OriginAuth, secret=origin_auth, open_paths=["/health"])
    return app


playground = Playground(engines=engines, identity=identity, agent=agent, cube=cube, last_day=data_dates(orders)[1],
                        conversations=playground_conversations, destinations=destinations)
app = create_app(engine=engine, results=results, artifacts=artifacts, identity=identity, playground=playground, context=CONTEXT)
