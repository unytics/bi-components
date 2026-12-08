"""The playground, without a web framework: what the interface shows, and how a batch of queries is answered.

Two servers use this module (servers/fastapi and servers/streamlit). They serve the same interface
(frontend/) and give the same answers; only the way the page talks to Python differs.
"""

from __future__ import annotations

import base64
import importlib
import os
import re
import time
from functools import lru_cache
from typing import Any, Callable

from bi_components import Conversation, QueryError

from .bundler import FRONTEND, REPO_ROOT, build_host_component_js, components_url
from .conversations import CONVERSATIONS
from .semantic_engine import MODEL, dbt_semantic_layer_engine, metricflow_engine, orders_connection, semantic_engine

DOCS_URL = "https://unytics.io/bi-components/"
REPO_URL = "https://github.com/unytics/bi-components"
MAX_QUERIES_PER_BATCH = 100

# What every dashboard gets besides the components and their layout.css (embedDashboard gives it to each frame):
# nothing more. A model writes the tags in reading order and no CSS; core/dashboard.css sets the colours of the
# product. Stylesheets (.css) or classic scripts (.js) listed here would be downloaded by the frame, and by no
# one else. See docs/guides/sandbox.md.
DASHBOARD_RESOURCES: list[str] = []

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
    "dbt_sl": {"name": "dbt Semantic Layer", "description": "The same dbt project, served by dbt Cloud"},
}


@lru_cache(maxsize=1)
def _engines() -> tuple[dict, dict]:
    """({id: engine} for the engines that can run here, {id: why not} for the others). The file of measures and
    MetricFlow share one DuckDB database; MetricFlow only when it is installed and the semantic manifest of
    docs/examples/metricflow is there. The dbt Semantic Layer only when the server has its token."""
    connection = orders_connection(ORDERS_CSV)
    dbt_sl, why_not = dbt_semantic_layer_engine()
    found = {"measures": semantic_engine(ORDERS_CSV, connection), "metricflow": metricflow_engine(ORDERS_CSV, connection), "dbt_sl": dbt_sl}
    off = {"dbt_sl": why_not} if dbt_sl is None else {}
    return {engine_id: engine for engine_id, engine in found.items() if engine is not None}, off


def engines() -> dict:
    """The engines that can run here: `{id: engine}`."""
    return _engines()[0]


def engine_choices() -> list[dict]:
    """What the account menu offers: the engines that run here, then those that do not, disabled with the reason."""
    running, off = _engines()
    return [{"id": engine_id, **ENGINES[engine_id]} for engine_id in running] + [
        {"id": engine_id, **ENGINES[engine_id], "disabled": reason} for engine_id, reason in off.items()]


def engine(engine_id: str | None = None):
    """The engine chosen by the visitor; the measures engine for any other value."""
    return engines().get(engine_id) or engines()["measures"]


@lru_cache(maxsize=1)
def interface_js() -> str:
    """The interface as one ES module. It imports `embedDashboard` from `bi-components-host.js`, whose frames
    load the `bi-components.js` next to it, and gives every dashboard `DASHBOARD_RESOURCES`.

    Both files come from the documentation site, which publishes the build of the main branch.
    `BI_COMPONENTS_URL` gives the address of another `bi-components.js`, for instance a released version
    (https://cdn.jsdelivr.net/npm/bi-components@1.9.0/dist/bi-components.js), or your own build served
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


# ---------------------------------------------------------------- a model, when one is connected
# BIC_MODEL="my_models:ask" names a function model(system=..., messages=...) -> text, which calls the model of your
# choice. Without it, the playground shows its recorded conversations only.
MAX_QUESTION = 2_000
MAX_HISTORY = 40          # messages
MAX_MESSAGE = 40_000      # characters: a dashboard written by a model, with its sentences


def language_model() -> tuple[Callable[..., str], str] | None:
    """(the function, the name shown in the page), or None when no model is connected."""
    name = os.environ.get("BIC_MODEL", "").strip()
    if not name:
        return None
    module, _, function = name.partition(":")
    return getattr(importlib.import_module(module), function), name


def conversation(model: Callable[..., str], on_event: Callable[[dict], Any] | None = None) -> Conversation:
    """The loop of the package with the prompt of the playground: the answers are checked against measures.yaml,
    and the problems go back to the model before anything is shown."""
    return Conversation(model, measures=MODEL, system=system_prompt(), on_event=on_event)


def _history(history: Any) -> list[dict]:
    """The conversation as the page sent it: it runs in the browser of the visitor, so it is checked."""
    if not isinstance(history, list) or len(history) > MAX_HISTORY:
        raise ValueError(f"history is a list of at most {MAX_HISTORY} messages")
    for message in history:
        if not (isinstance(message, dict) and set(message) == {"role", "content"} and message["role"] in ("user", "assistant")
                and isinstance(message["content"], str) and len(message["content"]) <= MAX_MESSAGE):
            raise ValueError('each message of history is {"role": "user" | "assistant", "content": text}')
    return history


def ask(question: Any, history: Any = (), on_event: Callable[[dict], Any] | None = None) -> dict:
    """One question to the connected model. What the page shows: the reply, the dashboard when it passed the
    validator, the problems when it did not, and the history to send with the next question.
    Raises LookupError when no model is connected, ValueError for what the page should not have sent."""
    found = language_model()
    if found is None:
        raise LookupError("No model is connected: set BIC_MODEL")
    if not isinstance(question, str) or not question.strip() or len(question) > MAX_QUESTION:
        raise ValueError(f"question is a text of at most {MAX_QUESTION} characters")
    answer = conversation(found[0], on_event).ask(question.strip(), _history(list(history) if isinstance(history, (list, tuple)) else history))
    title = re.search(r"<h1[^>]*>([^<]{1,120})</h1>", answer["html"] or "")
    return {
        "ok": answer["ok"],
        "reply": answer["reply"],
        "html": answer["html"] if answer["ok"] else None,
        "title": title[1].strip() if title else question.strip()[:60],
        "problems": [problem["message"] for problem in answer["problems"]],
        "corrections": answer["corrections"],
        "history": answer["history"],
    }


def logo() -> str:
    svg = (REPO_ROOT / "docs" / "assets" / "bi_components_logo.svg").read_bytes()
    return f"data:image/svg+xml;base64,{base64.b64encode(svg).decode()}"


def static_data(server: str) -> dict:
    """What the interface shows and never changes during a visit. `server` is named in the page."""
    # Where "set this up at my company" leads. Given by the deployment; without it, the repository.
    contact_url = os.environ.get("CONTACT_URL")
    model = language_model()
    dashboard_css = (FRONTEND.parent / "core" / "dashboard.css").read_text(encoding="utf-8")
    return {
        "server": server,
        "model": model[1] if model else None,  # the name of the connected model: the reply box then asks it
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
        "engines": engine_choices(),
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
