"""The dashboard of the FastAPI example, answered by Cube.

    npm install && npm start                     # Cube, on http://localhost:4000 (or: docker compose up)
    pip install fastapi uvicorn
    uvicorn app:app --app-dir docs/examples/cube --port 8000

then open http://127.0.0.1:8000. The page is the dashboard of docs/examples/fastapi-direct.md, unchanged: its
components name measures and dimensions (`revenue`, `country`), and `POST /api/queries` answers them with
`bi_components.cube`, which turns each query into a query of Cube's REST API.

http://127.0.0.1:8000/static is the same dashboard without this server between the page and Cube: its
source-cube element sends the queries to Cube itself, with a token that `GET /cube-token` signs for the viewer. Cube
applies the countries of the token (`queryRewrite` in cube.js).

The viewer chooses a profile, as in the playground. Its countries are applied by the engine (`user`, the rights of
the viewer); they also go to Cube in the token (`security_context(user)`), where a `query_rewrite` of Cube could
apply rules of its own.

    CUBE_URL             the Cube server (http://localhost:4000)
    CUBEJS_API_SECRET    the secret Cube checks the tokens with (the example's by default)
    CUBE_PUBLIC_URL      the REST API of Cube as the browser reaches it, for /static (http://localhost:4000/cubejs-api/v1)
    BASE_URL_PATH        the path the app is served under ('' by default; a path such as cube/app behind a proxy).
                         The pages use relative addresses.

`npx bi-components test-engine http://127.0.0.1:8000/api/queries` runs the conformance suite against it.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "python" / "src"))  # the package of the repository: no install needed here

from bi_components import QueryError  # noqa: E402
from bi_components.cube import CubeEngine  # noqa: E402

# The secret of Cube: on this server only, never in a page
API_SECRET = os.environ.get("CUBEJS_API_SECRET", "dev-secret-for-the-example")

engine = CubeEngine(
    os.environ.get("CUBE_URL", "http://localhost:4000"),
    api_secret=API_SECRET,
    # The claims of the token of each query, from the rights of its viewer: what a query_rewrite of Cube could read
    security_context=lambda rights: {"rights": rights or {}},
    # The param of the playground's measures, as a Cube filter: the toggle "Without discounts" of the page
    params={"exclude_discounts": {"type": "boolean", "label": "Without discounts",
                                  "filters": [{"member": "orders.has_discount", "operator": "equals", "values": ["false"]}]}},
)

# Who may see what. A real application reads the viewer from its session, never from the request body.
PROFILES = {
    "global_hq": None,
    "western_europe": {"country": ["France", "Germany", "Spain"]},
    "unprovisioned": {"country": []},
}

# Where the browser reaches Cube's REST API, written in static.html
CUBE_PUBLIC_URL = os.environ.get("CUBE_PUBLIC_URL", "http://localhost:4000/cubejs-api/v1")

app = FastAPI()
app.mount("/src", StaticFiles(directory=ROOT / "src"), name="src")  # the components, as ES modules


@app.get("/", response_class=HTMLResponse)
def page() -> str:
    return (HERE / "dashboard.html").read_text(encoding="utf-8")


@app.get("/static", response_class=HTMLResponse)
def static_page() -> str:
    """The dashboard answered by Cube itself, from the browser: this server only gives the token."""
    return (HERE / "static.html").read_text(encoding="utf-8").replace("http://localhost:4000/cubejs-api/v1", CUBE_PUBLIC_URL)


@app.get("/cube-token")
def token(profile: str = "global_hq") -> dict:
    """A token for the token-url of the source-cube element: Cube checks its signature and applies its countries.
    Asked once per page, then again before it expires (15 minutes): the queries go from the browser to Cube.

    A real application reads the viewer from its session (a cookie of this site), never from the address."""
    if profile not in PROFILES:
        raise HTTPException(403, "Unknown profile")
    rights = PROFILES[profile]
    # No `countries`: every country (queryRewrite in cube.js); an empty list: Cube refuses every query
    return engine.page_token({"profile": profile, **({"countries": rights["country"]} if rights is not None else {})})


@app.post("/api/queries")
async def queries(request: Request) -> dict:
    try:
        body = await request.json()
    except ValueError:  # not UTF-8, or not JSON
        raise HTTPException(400, "The body is not JSON: send a JSON object, encoded in UTF-8.") from None
    profile = body.get("profile", "global_hq") if isinstance(body, dict) else None
    if profile not in PROFILES:
        raise HTTPException(403, "Unknown profile")
    rights = PROFILES[profile]
    try:
        # A sync engine, called from an async endpoint: in a thread, never in the event loop
        return await run_in_threadpool(engine.answer, body, rights=rights)
    except QueryError as error:  # not a batch
        raise HTTPException(400, str(error)) from None


# Served under a path (https://example.com/cube/app/, behind a proxy): the app is mounted there, and
# the path without its final slash leads to the page, whose relative addresses need it
BASE_URL_PATH = os.environ.get("BASE_URL_PATH", "").strip("/")
if BASE_URL_PATH:
    inner, app = app, FastAPI()
    app.add_api_route(f"/{BASE_URL_PATH}", lambda: RedirectResponse(f"/{BASE_URL_PATH}/", 308), include_in_schema=False)
    app.mount(f"/{BASE_URL_PATH}", inner)
