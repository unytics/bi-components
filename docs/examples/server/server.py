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
import json
import mimetypes
import os
import time
from pathlib import Path
from typing import Annotated, Any
from urllib.parse import urlsplit

from bi_components import load_measures
from fastapi import APIRouter, Body, FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, HTMLResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from agent import Agent, model_from_env
from artifact_page import HEADERS as ARTIFACT_HEADERS
from artifact_page import artifact_page
from demo_data import SALES_MEASURES, orders_connection, sales_connection, today
from engines import Engines
from engines.cube import CubeFromThePage
from engines.dbt_semantic_layer import dbt_semantic_layer_engine
from engines.duckdb import NAMED_QUERIES, ORDERS_MEASURES, DuckDBEngine, measures_engine
from engines.metricflow import metricflow_engine
from identity import DemoIdentity
from playground import Playground
from stores import MemoryArtifactStore, MemoryResultStore
from tools import answer_queries, mcp_server

HERE = Path(__file__).resolve().parent
# The public address of the MCP endpoint: its path is where the endpoint is served, and the interface of the MCP App
# loads PUBLIC_URL/static/bi-components-host.js (the client lets it load from that origin only)
PUBLIC_URL = os.environ.get("PUBLIC_URL", "http://localhost:8080/mcp").rstrip("/")
# The path of the playground page ("" at the root), e.g. bi-components/examples/playground
PLAYGROUND_PATH = os.environ.get("PLAYGROUND_PATH", "").strip("/")
# The files of the library the interface of the MCP App loads: dist/ of the repository, or of the image
STATIC = Path(os.environ.get("STATIC_DIR", HERE.parents[2] / "dist"))
# Inter (SIL Open Font License), the font of the dashboards of the MCP App: the file of the npm package
# @fontsource-variable/inter (a devDependency of the repository, copied in the image). Latin: French, the euro sign.
FONTS = Path(os.environ.get("FONTS_DIR", HERE.parents[2] / "node_modules" / "@fontsource-variable" / "inter" / "files"))


# ==================================================================================================== Configuration

# 1. What answers the queries (engines/). The MCP tools and the artifacts read the sales; the playground page offers
#    a choice of engines on the orders (the first is its default).
sales = sales_connection()
engine = DuckDBEngine(sales, load_measures(SALES_MEASURES))

orders = orders_connection()
engines = (
    Engines()
    .add("measures", "File of measures", "measures.yaml, compiled to SQL by the Python package", measures_engine(orders))
    .add("metricflow", "MetricFlow", "The semantic layer of dbt, on the dbt project of the examples", *metricflow_engine(orders))
    .add("dbt_sl", "dbt Semantic Layer", "The same dbt project, served by dbt Cloud", *dbt_semantic_layer_engine())
    # The views a model writes are signed by the server with BIC_VIEWS_SECRET (the same for every instance). Without
    # it, a key derived from a public text: the views of a token are checked again whenever it is read, so a token
    # written by someone else runs no more than a model could write, on the public sample orders.
    .add("explore", "Exploration (views)", "The file of measures, and views the model writes, run on DuckDB",
         DuckDBEngine(orders, ORDERS_MEASURES, named_queries=NAMED_QUERIES, max_rows=10_000,
                      secret=os.environ.get("BIC_VIEWS_SECRET") or hashlib.sha256(b"bi-components playground: public sample orders").hexdigest()))
)
cube = CubeFromThePage()   # asked by the playground page itself, from the browser

# 2. Where results and saved artifacts are kept (stores.py). In memory: one instance at most.
results = MemoryResultStore()
artifacts = MemoryArtifactStore()

# 3. Who is looking, and their rights (identity.py). The demo has no sign-in.
identity = DemoIdentity()

# 4. The model of the playground (agent.py): BIC_MODEL="module:function", or none.
agent = Agent(*model_from_env(), measures=ORDERS_MEASURES, engines=engines, cube=cube)

# 5. What the model is told of the data of the MCP tools
months = [row[0] for row in sales.execute("select distinct strftime(date, '%Y-%m') from sales order by 1").fetchall()]
last_day = sales.execute("select max(date) from sales").fetchone()[0].isoformat()
CONTEXT = (f"## The data\n\nFake sales of twelve stores, one row per store and per day, for the months {', '.join(months)}. "
           f"Today is {today().isoformat()}: the data end yesterday, {last_day}.")


# ==================================================================================================== The app

# The type of the file, whatever the system knows: python:3.13-slim has no /etc/mime.types, and Python 3.13 no woff2
mimetypes.add_type("font/woff2", ".woff2")
FONT_CSS = (
    '@font-face { font-family: "Inter"; font-style: normal; font-weight: 100 900; font-display: swap; '
    'src: url("inter-latin-wght-normal.woff2") format("woff2"); }\n'
    ':root { --bic-font: "Inter", system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }\n'
)
# The interface files of the playground never change while the server runs: asked by their fingerprint, kept for good
IMMUTABLE = "public, max-age=31536000, immutable"


class Batch(BaseModel):
    """A batch of queries of the playground page (and of pages that call its API: fastapi-direct.md, the sandbox
    apps of React, Vue and Svelte)."""
    profile: str | None = None   # who is looking; a real application reads it from the signed-in session (identity.py)
    engine: str | None = None    # the id of an engine of the page; the default for any other value
    views: str | None = None     # "explore": the token of the views of the dashboard, which the server checked and signed
    queries: dict[str, Any]


class Question(BaseModel):
    question: str
    history: list[Any] = []
    engine: str | None = None    # "cube": the model is told the data model of Cube; "explore": it may write views


def create_app(*, engine: Any, results: Any, artifacts: Any, identity: Any, playground: Playground | None = None,
               public_url: str = PUBLIC_URL, playground_path: str = PLAYGROUND_PATH, context: str = "") -> FastAPI:
    """The ASGI app: the MCP endpoint at the path of `public_url`, the files of the library and the page of the saved
    artifacts under it, and the playground page at `playground_path` (none without `playground`)."""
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

    @app.middleware("http")
    async def library_headers(request, call_next):
        response = await call_next(request)
        # The interface imports bi-components-host.js as a module, from a frame of the client: it needs CORS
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
            return {"answers": answer_queries(body.get("queries"), lambda spec: engine.query(spec, rights))}
        except ValueError as error:
            raise HTTPException(status_code=400, detail=str(error)) from None

    @app.get(f"{mcp_path}/artifacts/{{artifact}}")
    def artifact_route(artifact: str, version: int | None = None) -> HTMLResponse:
        saved = artifacts.get(artifact, version)
        if saved is None:
            raise HTTPException(status_code=404, detail="No such artifact")
        return HTMLResponse(artifact_page(saved, len(artifacts.versions(artifact)), mcp_path), headers=ARTIFACT_HEADERS)

    @app.get(f"{mcp_path}/artifact.js")
    def artifact_script() -> FileResponse:
        return FileResponse(HERE / "static" / "artifact.js", media_type="text/javascript", headers={"Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff"})

    @app.get(f"{mcp_path}/static/fonts/inter.css")
    def font_stylesheet() -> Response:
        return Response(FONT_CSS, media_type="text/css", headers={"Cache-Control": "public, max-age=3600"})

    app.mount(f"{mcp_path}/static/fonts", StaticFiles(directory=FONTS, check_dir=False), name="fonts")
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
            # The views of the dashboard travel as the token the server signed (explore only)
            resolve = (lambda spec: chosen.query(spec, rights, views=batch.views)) if engine_id == "explore" else (lambda spec: chosen.query(spec, rights))
            started = time.perf_counter()
            try:
                answers = answer_queries(batch.queries, resolve)
            except ValueError as error:
                raise HTTPException(status_code=422, detail=str(error)) from error
            figures = {"total": len(answers), "engine_ms": round((time.perf_counter() - started) * 1000, 1), "engine": playground.engines.names[engine_id]["name"]}
            return {"answers": answers, "last_batch": figures}

        @router.post("/api/ask")
        def ask(body: Question) -> dict:
            """The conversation loop of the package: the model writes, the validator checks, the model corrects."""
            try:
                return playground.agent.ask(body.question, body.history, engine_id=body.engine)
            except LookupError as error:
                raise HTTPException(status_code=404, detail=str(error)) from error
            except ValueError as error:
                raise HTTPException(status_code=422, detail=str(error)) from error

        app.include_router(router)
        if base:
            @app.get(base, include_in_schema=False)
            def with_trailing_slash() -> RedirectResponse:
                return RedirectResponse(f"{base}/", status_code=308)  # the page uses relative addresses

    # Last: the MCP endpoint (its app answers at mcp_path only)
    app.mount("/", mcp_app)
    return app


playground = Playground(engines=engines, identity=identity, agent=agent, cube=cube)
app = create_app(engine=engine, results=results, artifacts=artifacts, identity=identity, playground=playground, context=CONTEXT)
