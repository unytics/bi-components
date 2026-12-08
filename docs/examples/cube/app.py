"""The dashboard of the FastAPI example, answered by Cube.

    npm install && npm start                     # Cube, on http://localhost:4000 (or: docker compose up)
    pip install fastapi uvicorn
    uvicorn app:app --app-dir docs/examples/cube --port 8000

then open http://127.0.0.1:8000. The page is the dashboard of docs/examples/fastapi-direct.md, unchanged: its
components name measures and dimensions (`revenue`, `country`), and `POST /api/queries` answers them with
`bi_components.cube`, which turns each query into a query of Cube's REST API.

The viewer chooses a profile, as in the playground. Its countries are applied by the engine
(`row_level_filters`); its name also goes to Cube in the token (`security_context`), where a `query_rewrite`
of Cube could apply rules of its own.

    CUBE_URL             the Cube server (http://localhost:4000)
    CUBEJS_API_SECRET    the secret Cube checks the tokens with (the example's by default)

`npx bi-components test-engine http://127.0.0.1:8000/api/queries` runs the conformance suite against it.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "python" / "src"))  # the package of the repository: no install needed here

from bi_components import QueryError, answer_batch  # noqa: E402
from bi_components.cube import cube_engine  # noqa: E402

engine = cube_engine(
    os.environ.get("CUBE_URL", "http://localhost:4000"),
    api_secret=os.environ.get("CUBEJS_API_SECRET", "dev-secret-for-the-example"),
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

app = FastAPI()
app.mount("/src", StaticFiles(directory=ROOT / "src"), name="src")  # the components, as ES modules


@app.get("/", response_class=HTMLResponse)
def page() -> str:
    return (HERE / "dashboard.html").read_text(encoding="utf-8")


@app.post("/api/queries")
async def queries(request: Request) -> dict:
    body = await request.json()
    profile = body.get("profile", "global_hq") if isinstance(body, dict) else None
    if profile not in PROFILES:
        raise HTTPException(403, "Unknown profile")
    rights = PROFILES[profile]
    try:
        return answer_batch(body, lambda spec: engine.query(spec, rights, security_context={"profile": profile}))
    except QueryError as error:  # not a batch
        raise HTTPException(400, str(error)) from None
