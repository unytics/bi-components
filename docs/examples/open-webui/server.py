"""A tool server for Open WebUI whose answers are BI Components dashboards.

Open WebUI calls two tools of this server, described by its OpenAPI document (/openapi.json):

- `bi_components_reference`: the tags a model may write, and the measures of the data;
- `show_dashboard(html)`: the dashboard the model wrote. It is checked with `validate_dashboard`. Refused, the
  problems go back to the model, which calls the tool again. Accepted, the answer is a page of HTML with
  `Content-Disposition: inline`: Open WebUI shows it in the conversation, in a sandboxed frame.

That page (dashboard.html) is written by this server, never by the model. It shows the dashboard of the model in
a second frame, `<iframe sandbox="allow-scripts">` with no network access (embedDashboard), and sends the
queries of that frame here, to `POST /queries`. The queries name measures of the file of measures; the engine
of the package checks each one and applies the rights of the user. The model never writes SQL.

    pip install -r requirements.txt
    uvicorn server:app --port 8765

Settings, all optional:

- PUBLIC_URL: the address of this server for the browser of the user (http://localhost:8765). The page in the
  conversation loads the components and sends its queries there. Over HTTPS when Open WebUI is.
- TOOL_KEY: when set, the two tools need `Authorization: Bearer <TOOL_KEY>`, the key of the connection in Open
  WebUI. Set it whenever this server is reachable by others than Open WebUI.
- SECRET: signs the tokens of the queries. Random at each start by default: dashboards of a previous start stop
  answering.
- TOKEN_TTL: how long a dashboard keeps answering, in seconds (8 hours).
- DATA: the folder of orders.csv and measures.json (../data).
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import threading
import time
from pathlib import Path

import duckdb
from bi_components import QueryError, answer_batch, components_reference, load_measures, validate_dashboard
from bi_components.conversation import MODEL_WARNINGS
from bi_components.validate import built_file
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse, PlainTextResponse, Response
from pydantic import BaseModel, Field

HERE = Path(__file__).resolve().parent
DATA = Path(os.environ.get("DATA", HERE.parent / "data"))
PUBLIC_URL = os.environ.get("PUBLIC_URL", "http://localhost:8765").rstrip("/")
TOOL_KEY = os.environ.get("TOOL_KEY", "")
SECRET = os.environ.get("SECRET") or secrets.token_hex(32)
TOKEN_TTL = int(os.environ.get("TOKEN_TTL", 8 * 3600))
MAX_HTML = 100_000

# The files of the library the page loads: those the Python package carries (its Streamlit component uses them),
# or dist/ in a clone of the repository. No CDN.
STATIC_FILES = ("bi-components-host.js", "bi-components.js", "echarts.js", "ssf.js", "bi-components-outputs.js", "layout.css")

# The data of the examples: 3,836 orders, and the measures that answer on them
_connection = duckdb.connect(":memory:")
_connection.execute("create table orders as select * from read_csv(?, header = true)", [str(DATA / "orders.csv")])
MODEL = load_measures({**json.loads((DATA / "measures.json").read_text(encoding="utf-8")), "table": "orders"})
ENGINE = MODEL.duckdb(_connection)
_engine_lock = threading.Lock()  # one DuckDB connection, queries from several threads of FastAPI


def rights_for(email: str | None) -> dict[str, list[str]]:
    """What a user may see. Open WebUI sends the email of the user in X-OpenWebUI-User-Email when it runs with
    ENABLE_FORWARD_USER_INFO_HEADERS=true. Here everyone sees four countries: Belgium, which is in the data,
    never appears. A real server looks the user up."""
    return {"country": ["France", "Germany", "Italy", "Spain"]}


# --- tokens: the page in the conversation holds one, the frame of the dashboard never sees it ---


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def sign(rights: dict, ttl: int = TOKEN_TTL, now: float | None = None) -> str:
    """A token for the queries of one dashboard: the rights of the user who asked for it, and when it ends."""
    payload = _b64(json.dumps({"rights": rights, "exp": int((now or time.time()) + ttl)}, sort_keys=True).encode())
    return f"{payload}.{_b64(hmac.new(SECRET.encode(), payload.encode(), hashlib.sha256).digest())}"


def verify(token: object, now: float | None = None) -> dict:
    """The rights of a token, or HTTPException 401."""
    if isinstance(token, str) and token.count(".") == 1:
        payload, signature = token.split(".")
        expected = _b64(hmac.new(SECRET.encode(), payload.encode(), hashlib.sha256).digest())
        if hmac.compare_digest(signature, expected):
            data = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
            if data["exp"] < (now or time.time()):
                raise HTTPException(401, "This dashboard has expired: ask for it again.")
            return data["rights"]
    raise HTTPException(401, "Invalid token")


def check_key(authorization: str | None) -> None:
    if TOOL_KEY and not hmac.compare_digest(authorization or "", f"Bearer {TOOL_KEY}"):
        raise HTTPException(401, "Invalid key")


# --- what the model reads ---

INSTRUCTIONS = """You answer questions about the data with dashboards of BI Components.

- Call show_dashboard with the HTML of a dashboard. The user sees it in the conversation, and its charts query the data themselves: never write figures you have not seen.
- The HTML is a fragment: no <html>, <head> or <body>. It runs in a sandboxed frame that loads nothing: no script, style, image or font from elsewhere.
- Use only the names of the data dictionary below. Any other measure or dimension is refused.
- Keep each chart to one or two measures.
- When show_dashboard answers with problems, fix them and call it again with the whole dashboard.
- Once it is shown, say in one or two sentences what the dashboard shows."""


def reference_text(rights: dict) -> str:
    scope = "\n".join(f"- {dimension}: {', '.join(values)}" for dimension, values in rights.items())
    return "\n\n".join([
        INSTRUCTIONS,
        components_reference(capabilities=MODEL.capabilities(), setup="sandbox").strip(),
        f"## Data dictionary\n\n{MODEL.prompt_text().strip()}",
        f"The user only sees these values (any other is filtered out):\n{scope}",
    ])


def check(html: str) -> list[dict]:
    """The problems of a dashboard: the errors of the validator, and the warnings that are mistakes when a model
    writes the page (a tag or an attribute that does not exist): `MODEL_WARNINGS` of the package."""
    result = validate_dashboard(html, setup="sandbox", measures=MODEL)
    return result["errors"] + [warning for warning in result["warnings"] if warning["code"] in MODEL_WARNINGS]


def dashboard_page(html: str, token: str) -> str:
    """The page Open WebUI shows: dashboard.html, with its settings as JSON. `<` is written \\u003c, so that no
    text of the dashboard can close the <script> element it sits in."""
    config = json.dumps({
        "html": html,
        "token": token,
        "queries": f"{PUBLIC_URL}/queries",
        "host": f"{PUBLIC_URL}/static/bi-components-host.js",
    }).replace("<", "\\u003c")
    return (HERE / "dashboard.html").read_text(encoding="utf-8").replace("__CONFIG__", config, 1)


# --- the server ---

app = FastAPI(
    title="BI Components dashboards",
    version="1.0.0",
    description="Dashboards in the conversation, answered by a file of measures.",
)


class Dashboard(BaseModel):
    html: str = Field(
        max_length=MAX_HTML,
        description="A fragment of BI Components HTML: read bi_components_reference before the first dashboard.",
    )


@app.get(
    "/reference",
    operation_id="bi_components_reference",
    summary="Read this before the first dashboard: the tags of BI Components and the measures of the data.",
    response_class=PlainTextResponse,
)
def reference(x_openwebui_user_email: str | None = Header(None), authorization: str | None = Header(None)):
    check_key(authorization)
    return reference_text(rights_for(x_openwebui_user_email))


# --8<-- [start:show_dashboard]
@app.post(
    "/show_dashboard",
    operation_id="show_dashboard",
    summary="Shows a live, cross-filtering dashboard in the conversation. When it answers with problems, fix them and call it again.",
)
def show_dashboard(
    dashboard: Dashboard,
    x_openwebui_user_email: str | None = Header(None),
    authorization: str | None = Header(None),
):
    check_key(authorization)
    problems = check(dashboard.html)
    if problems:
        # JSON, for the model: Open WebUI gives it the answer of the tool as it is
        return JSONResponse({
            "shown": False,
            "message": "The dashboard was not shown. Fix these problems and call show_dashboard again with the whole dashboard.",
            "problems": [{key: problem.get(key) for key in ("line", "code", "message")} for problem in problems],
        })
    token = sign(rights_for(x_openwebui_user_email))
    # inline + text/html: Open WebUI shows the page in the conversation, and tells the model it is visible
    return HTMLResponse(dashboard_page(dashboard.html, token), headers={"Content-Disposition": "inline"})
# --8<-- [end:show_dashboard]


# The page runs in a frame with an opaque origin (Origin: null): any origin may call /queries, with a token.
CORS = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "600"}


@app.options("/queries", include_in_schema=False)
def queries_preflight():
    return Response(status_code=204, headers=CORS)


# --8<-- [start:queries]
@app.post("/queries", include_in_schema=False)
async def queries(request: Request):
    """The queries of a dashboard on screen, from the page in the conversation: `{token, queries, options}`.
    Each query passes the checks of the engine (validate_spec, the names of the file, restrict_filters with the
    rights in the token); one refused query does not refuse the others."""
    try:
        body = await request.json()
        rights = verify(body.get("token") if isinstance(body, dict) else None)
        options = body.get("options") if isinstance(body.get("options"), dict) else None
        with _engine_lock:
            answers = answer_batch(body, lambda spec: ENGINE.query(spec, rights, options=options))
        return JSONResponse(answers, headers=CORS)
    except HTTPException as error:
        return JSONResponse({"detail": error.detail}, status_code=error.status_code, headers=CORS)
    except (QueryError, ValueError) as error:
        return JSONResponse({"detail": str(error)}, status_code=400, headers=CORS)
# --8<-- [end:queries]


@app.get("/static/{name}", include_in_schema=False)
def static(name: str):
    if name not in STATIC_FILES:
        raise HTTPException(404)
    path = built_file(name)
    media = "text/css" if name.endswith(".css") else "text/javascript"
    # A module script from a frame with an opaque origin is a CORS request
    return Response(path.read_bytes(), media_type=media, headers={"Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=3600"})
