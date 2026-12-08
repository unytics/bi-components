"""The playground, without a web framework: what the interface shows, and how a batch of queries is answered.

Two servers use this module (servers/fastapi and servers/streamlit). They serve the same interface
(frontend/) and give the same answers; only the way the page talks to Python differs.
"""

from __future__ import annotations

import base64
import os
import time
from functools import lru_cache

from bi_components import QueryError

from .bundler import FRONTEND, REPO_ROOT, build_host_component_js, components_url
from .conversations import CONVERSATIONS
from .semantic_engine import MODEL, metricflow_engine, orders_connection, semantic_engine

DOCS_URL = "https://unytics.io/bi-components/"
REPO_URL = "https://github.com/unytics/bi-components"
MAX_QUERIES_PER_BATCH = 100

# What every dashboard gets besides the components: daisyUI (the look) and the Tailwind runtime (layout
# classes), so that a model writes class names and no CSS. Versions are exact: the frame may load these
# files and no other. See docs/guides/sandbox.md.
DASHBOARD_RESOURCES = [
    "https://cdn.jsdelivr.net/npm/daisyui@5.8.3/daisyui.css",
    "https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4.3.5/dist/index.global.js",
]

# Who is looking, and what they may see. In a real application this comes from the signed-in user;
# here the visitor picks a profile in the account menu, and the rules are applied on the server.
PROFILES = {
    "global_hq": {"name": "Global HQ", "initials": "HQ", "description": "Sees every country", "row_level_filters": {}},
    "western_europe": {"name": "Western Europe", "initials": "WE", "description": "France, Germany and Spain only", "row_level_filters": {"country": ["France", "Germany", "Spain"]}},
    "unprovisioned": {"name": "Unprovisioned", "initials": "?", "description": "No country granted: refused everywhere", "row_level_filters": {"country": []}},
}
NO_ACCESS = {"country": []}  # an unknown profile sees nothing


ORDERS_CSV = REPO_ROOT / "docs" / "examples" / "data" / "orders.csv"
# The engines a visitor can choose in the account menu: the same names, the same rows. The first is the default.
ENGINES = {
    "measures": {"name": "File of measures", "description": "measures.yaml, compiled to SQL by the Python package"},
    "metricflow": {"name": "MetricFlow", "description": "The semantic layer of dbt, on the dbt project of the examples"},
}


@lru_cache(maxsize=1)
def engines() -> dict:
    """The engines that can run here, on one DuckDB database: MetricFlow only when it is installed and the
    semantic manifest of docs/examples/metricflow is there."""
    connection = orders_connection(ORDERS_CSV)
    found = {"measures": semantic_engine(ORDERS_CSV, connection), "metricflow": metricflow_engine(ORDERS_CSV, connection)}
    return {engine_id: engine for engine_id, engine in found.items() if engine is not None}


def engine(engine_id: str | None = None):
    """The engine chosen by the visitor; the measures engine for any other value."""
    return engines().get(engine_id) or engines()["measures"]


@lru_cache(maxsize=1)
def interface_js() -> str:
    """The interface as one ES module. It imports `embedDashboard` from `bi-components-host.js`, whose frames
    load the `bi-components.js` next to it, and gives every dashboard `DASHBOARD_RESOURCES`.

    Both files come from the documentation site, which publishes the build of the main branch.
    `BI_COMPONENTS_URL` gives the address of another `bi-components.js`, for instance a released version
    (https://cdn.jsdelivr.net/npm/bi-components@1.7.0/dist/bi-components.js), or your own build served
    locally (http://localhost:8000/dist/bi-components.js)."""
    return build_host_component_js(resources=DASHBOARD_RESOURCES, url=components_url())


def interface_css() -> str:
    return (FRONTEND / "playground_ui.css").read_text(encoding="utf-8")


@lru_cache(maxsize=1)
def system_prompt() -> str:
    """The instructions a model would receive: the grammar of the components and the data dictionary,
    written from measures.yaml."""
    template = (FRONTEND.parent / "core" / "system_prompt.md").read_text(encoding="utf-8")
    return template.replace("{{dictionary}}", MODEL.prompt_text())


def logo() -> str:
    svg = (REPO_ROOT / "docs" / "assets" / "bi_components_logo.svg").read_bytes()
    return f"data:image/svg+xml;base64,{base64.b64encode(svg).decode()}"


def static_data(server: str) -> dict:
    """What the interface shows and never changes during a visit. `server` is named in the page."""
    # Where "set this up at my company" leads. Given by the deployment; without it, the repository.
    contact_url = os.environ.get("CONTACT_URL")
    dashboard_css = (FRONTEND.parent / "core" / "dashboard.css").read_text(encoding="utf-8")
    return {
        "server": server,
        "conversations": CONVERSATIONS,
        "system_prompt": system_prompt(),
        "dashboard_css": dashboard_css,
        "logo": logo(),
        "links": {"docs": DOCS_URL, "guide": f"{DOCS_URL}guides/generative-ai/", "source": f"{REPO_URL}/tree/main/docs/examples/playground"},
        "contact": {
            "url": contact_url or f"{REPO_URL}/issues",
            "label": os.environ.get("CONTACT_LABEL", "Get in touch") if contact_url else "Open an issue on GitHub",
        },
        "profiles": [{"id": profile_id, **{key: profile[key] for key in ("name", "initials", "description")}} for profile_id, profile in PROFILES.items()],
        "engines": [{"id": engine_id, **ENGINES[engine_id]} for engine_id in engines()],
        "date_range": ["2026-06-01", "2026-11-29"],  # whole weeks, up to the last day of data
    }


def row_level_filters(profile_id) -> dict:
    return PROFILES[profile_id]["row_level_filters"] if profile_id in PROFILES else NO_ACCESS


def run_query(payload, profile_id, engine_id=None) -> dict:
    """One answer. Errors go back to the component that asked."""
    try:
        return engine(engine_id).query(payload, row_level_filters(profile_id))
    except QueryError as error:  # refused by the package: its message is written for the dashboard
        return {"error": str(error)}
    except Exception as error:  # noqa: BLE001 - shown in the component, like any refused query
        return {"error": f"Invalid query: {error}"}


def answer_batch(queries: dict, profile_id, engine_id=None) -> tuple[dict, dict]:
    """Answers `{id: query}` for one viewer, with the engine they chose. Returns `({id: answer}, figures about
    the batch)`."""
    if not isinstance(queries, dict) or len(queries) > MAX_QUERIES_PER_BATCH:
        raise ValueError(f"A batch is at most {MAX_QUERIES_PER_BATCH} queries")
    engine_id = engine_id if engine_id in engines() else "measures"
    started = time.perf_counter()
    answers = {str(query_id): run_query(payload, profile_id, engine_id) for query_id, payload in queries.items()}
    figures = {"total": len(answers), "engine_ms": round((time.perf_counter() - started) * 1000, 1), "engine": ENGINES[engine_id]["name"]}
    return answers, figures
