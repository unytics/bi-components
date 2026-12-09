"""The playground, without a web framework: what the interface shows, and how a batch of queries is answered.

Two servers use this module (servers/fastapi and servers/streamlit). They serve the same interface
(frontend/) and give the same answers; only the way the page talks to Python differs.
"""

from __future__ import annotations

import base64
import importlib
import json
import os
import re
import time
from functools import lru_cache
from typing import Any, Callable

from bi_components import Conversation, QueryError
from bi_components.cube import cube_engine
from bi_components.views import extract_views

from .bundler import FRONTEND, REPO_ROOT, build_host_component_js, components_url, stylesheet_address
from .conversations import CONVERSATIONS
from .exploration import exploration_engine, views_prompt
from .semantic_engine import MODEL, dbt_semantic_layer_engine, metricflow_engine, orders_connection, semantic_engine

DOCS_URL = "https://unytics.io/bi-components/"
REPO_URL = "https://github.com/unytics/bi-components"
MAX_QUERIES_PER_BATCH = 100

# What every dashboard gets besides the components and their layout.css (embedDashboard gives it to each frame):
# nothing more. A model writes the tags in reading order and no CSS, and the colours are the default theme of the
# library. Stylesheets (.css) or classic scripts (.js) listed here would be downloaded by the frame, and by no
# one else. See docs/guides/sandbox.md.
DASHBOARD_RESOURCES: list[str] = []

# Who is looking, and what they may see. In a real application this comes from the signed-in user;
# here the visitor picks a profile in the account menu, and the rules are applied on the server.
#
# With Cube, the rules are Cube's: each profile has a token carrying its countries, which Cube adds to every query
# (queryRewrite in docs/examples/cube/cube.js). These tokens are public, signed with the public secret of the
# example (dev-secret-for-the-example), and only because the data is the public sample orders: the first two are
# the tokens of docs/examples/cube.md. With your data, your backend signs a short token for the signed-in viewer.
PROFILES = {
    "global_hq": {
        "name": "Global HQ", "initials": "HQ", "description": "Sees every country", "row_level_filters": {},
        "cube_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJwcm9maWxlIjoiZ2xvYmFsX2hxIiwiaWF0IjoxNzk2NzYyODk4LCJleHAiOjE5NTQ0NDI4OTh9.R5bpsUpUD2J-3ScFBEAy5g9XXKtUn-r2Yt-ZzrT6PAM",
    },
    "western_europe": {
        "name": "Western Europe", "initials": "WE", "description": "France, Germany and Spain only", "row_level_filters": {"country": ["France", "Germany", "Spain"]},
        "cube_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJwcm9maWxlIjoid2VzdGVybl9ldXJvcGUiLCJjb3VudHJpZXMiOlsiRnJhbmNlIiwiR2VybWFueSIsIlNwYWluIl0sImlhdCI6MTc5Njc2Mjg5OCwiZXhwIjoxOTU0NDQyODk4fQ.hG05DRURgXk3mk2o1-a8ktymbHtibmpALehZ8NhXDTQ",
    },
    "unprovisioned": {
        "name": "Unprovisioned", "initials": "?", "description": "No country granted: refused everywhere", "row_level_filters": {"country": []},
        "cube_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJwcm9maWxlIjoidW5wcm92aXNpb25lZCIsImNvdW50cmllcyI6W10sImlhdCI6MTc5Njc2Mjg5OCwiZXhwIjoxOTU0NDQyODk4fQ.fLlEODFMkuaN1c6M1AmDCof_sWerJ6IGp4yfwTUXDMI",
    },
}
NO_ACCESS = {"country": []}  # an unknown profile sees nothing


ORDERS_CSV = REPO_ROOT / "docs" / "examples" / "data" / "orders.csv"
# The engines a visitor can choose in the account menu: the same names, the same rows. The first is the default.
ENGINES = {
    "measures": {"name": "File of measures", "description": "measures.yaml, compiled to SQL by the Python package"},
    "metricflow": {"name": "MetricFlow", "description": "The semantic layer of dbt, on the dbt project of the examples"},
    "dbt_sl": {"name": "dbt Semantic Layer", "description": "The same dbt project, served by dbt Cloud"},
    "explore": {"name": "Exploration (views)", "description": "The file of measures, and views the model writes, run on DuckDB"},
    "cube": {"name": "Cube", "description": "Asked by this page, with the token of the viewer"},
}

# Cube, the semantic layer, on the same orders (docs/examples/cube): the Cube of https://unytics.io/bi-components/examples/cube/.
# It is not an engine of this server: the page asks it from the visitor's browser, as a Host with DuckDB-WASM does.
# Each query of the frame is checked by embedDashboard, then sent to Cube with the token of the viewer
# (createCubeEngine); the frame keeps no network access and never sees a token. CUBE_URL gives another Cube, e.g. http://localhost:4000/cubejs-api/v1 (docs/examples/cube/README.md).
CUBE_URL = os.environ.get("CUBE_URL", "https://unytics.io/bi-components/examples/cube-api/v1").rstrip("/")
# Its data model, as its /meta answers it (the one of tests/fixtures/cube_answers.json: test_playground.py checks
# they match): what a model is told it may use. After a change of docs/examples/cube/model, record it again.
CUBE_META = FRONTEND.parent / "core" / "cube_meta.json"


@lru_cache(maxsize=1)
def _engines() -> tuple[dict, dict]:
    """({id: engine} for the engines that can run here, {id: why not} for the others). The file of measures and
    MetricFlow share one DuckDB database; MetricFlow only when it is installed and the semantic manifest of
    docs/examples/metricflow is there. The dbt Semantic Layer only when the server has its token. Exploration: the
    file of measures, and the views of the dashboards on the same database, when sqlglot is installed."""
    connection = orders_connection(ORDERS_CSV)
    dbt_sl, why_not = dbt_semantic_layer_engine()
    measures = semantic_engine(ORDERS_CSV, connection)
    explore, why_no_views = exploration_engine(connection, measures)
    found = {"measures": measures, "metricflow": metricflow_engine(ORDERS_CSV, connection), "dbt_sl": dbt_sl, "explore": explore}
    off = {**({"dbt_sl": why_not} if dbt_sl is None else {}), **({"explore": why_no_views} if explore is None else {})}
    return {engine_id: engine for engine_id, engine in found.items() if engine is not None}, off


def engines() -> dict:
    """The engines that can run here: `{id: engine}`."""
    return _engines()[0]


def engine_choices(asked_by_the_page: list[dict] = ()) -> list[dict]:
    """What the account menu offers: the engines that run here, those the page asks itself (Cube), then those that
    cannot run here, disabled with the reason."""
    running, off = _engines()
    return [{"id": engine_id, **ENGINES[engine_id]} for engine_id in running] + list(asked_by_the_page) + [
        {"id": engine_id, **ENGINES[engine_id], "disabled": reason} for engine_id, reason in off.items()]


@lru_cache(maxsize=1)
def cube():
    """The engine of the Python package on the /meta of Cube: never called, it only reads the data model, for the
    prompt and the validator. The queries of the dashboards go to Cube from the page, in the browser."""
    meta = json.loads(CUBE_META.read_text(encoding="utf-8"))
    return cube_engine(CUBE_URL, transport=lambda path, query, headers: meta if path == "meta" else {"error": "Asked by the browser"})


def cube_capabilities() -> dict:
    """What Cube answers to {"mode": "capabilities"}: its measures and dimensions, and the comparison methods it
    declares (prev_period, yoy, mom, yoy_364). A model is told these, and the validator checks against them."""
    return cube().capabilities


def engine(engine_id: str | None = None):
    """The engine chosen by the visitor; the measures engine for any other value."""
    return engines().get(engine_id) or engines()["measures"]


@lru_cache(maxsize=1)
def interface_js() -> str:
    """The interface as one ES module. It imports `embedDashboard` from `bi-components-host.js`, whose frames
    load the `bi-components.js` next to it, and gives every dashboard `DASHBOARD_RESOURCES`.

    Both files come from the documentation site, which publishes the build of the main branch.
    `BI_COMPONENTS_URL` gives the address of another `bi-components.js`, for instance a released version
    (https://cdn.jsdelivr.net/npm/bi-components@1.11.0/dist/bi-components.js), or your own build served
    locally (http://localhost:8000/dist/bi-components.js)."""
    return build_host_component_js(resources=DASHBOARD_RESOURCES, url=components_url())


def stylesheets() -> list[str]:
    """The stylesheets of the library the page links to, by their address: `conversation.css` of the same build as
    `bi-components.js` (`BI_COMPONENTS_URL`, or the build of the main branch). The thread, the cards of the
    dashboards and the panel that shows one look as in any page with BI Components."""
    return [stylesheet_address(components_url())]


def interface_css() -> str:
    """The look of what is the playground's own (frontend/playground_ui.css): the sidebar, the composer, the account
    menu, the dialog. It comes after the stylesheets of the library (`stylesheets()`), and may override them."""
    return (FRONTEND / "playground_ui.css").read_text(encoding="utf-8")


@lru_cache(maxsize=4)
def system_prompt(engine_id: str | None = None) -> str:
    """The instructions a model would receive: the grammar of the components and the data dictionary, written
    from measures.yaml; with Cube, from the data model of Cube and the comparisons it declares; with exploration,
    the views it may write too."""
    template = (FRONTEND.parent / "core" / "system_prompt.md").read_text(encoding="utf-8")
    if engine_id == "explore" and "explore" in engines():
        return template.replace("{{dictionary}}", MODEL.prompt_text()) + "\n" + views_prompt(engines()["explore"])
    if engine_id != "cube":
        return template.replace("{{dictionary}}", MODEL.prompt_text())
    comparisons = cube_capabilities()["comparisons"]
    dictionary = "\n\n".join([
        cube().prompt_text(),
        "Comparisons Cube answers (compare=\"NAME\", or a choice of option-filter option=\"period_comparison_method\"):\n"
        + "\n".join(f"- {item['name']}: {item['label']}" for item in comparisons)
        + "\nNo other comparison. year, month and previous are yoy, mom and prev_period.",
        "No params: no option-filter other than period_comparison_method and date_granularity.",
    ])
    # The switch of the template is a param of the file of measures; Cube's switch is its comparisons
    switch = re.search(r"^Business switch .*$", template, re.MULTILINE)[0]
    template = template.replace(switch, 'Comparison switch     <option-filter option="period_comparison_method" type="segmented" choices="yoy_364:Same weekdays, yoy:Same dates"></option-filter>')
    return template.replace("{{dictionary}}", dictionary)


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


def conversation(model: Callable[..., str], on_event: Callable[[dict], Any] | None = None, engine_id: str | None = None) -> Conversation:
    """The loop of the package with the prompt of the playground: the answers are checked against measures.yaml
    (with Cube, against what Cube declares: its names and its comparisons), and the problems go back to the model
    before anything is shown."""
    if engine_id == "cube":
        return Conversation(model, capabilities=cube_capabilities(), system=system_prompt("cube"), on_event=on_event)
    if engine_id == "explore" and "explore" in engines():
        # The views of the answer are checked as the server runs them, and come back as a token for its queries
        return Conversation(model, measures=MODEL, system=system_prompt("explore"), on_event=on_event, views=engines()["explore"].registry)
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


def ask(question: Any, history: Any = (), on_event: Callable[[dict], Any] | None = None, engine_id: Any = None) -> dict:
    """One question to the connected model. What the page shows: the reply, the dashboard when it passed the
    validator, the problems when it did not, and the history to send with the next question.
    Raises LookupError when no model is connected, ValueError for what the page should not have sent."""
    found = language_model()
    if found is None:
        raise LookupError("No model is connected: set BIC_MODEL")
    if not isinstance(question, str) or not question.strip() or len(question) > MAX_QUESTION:
        raise ValueError(f"question is a text of at most {MAX_QUESTION} characters")
    engine_id = engine_id if engine_id in ("cube", "explore") else None
    answer = conversation(found[0], on_event, engine_id).ask(question.strip(), _history(list(history) if isinstance(history, (list, tuple)) else history))
    title = re.search(r"<h1[^>]*>([^<]{1,120})</h1>", answer["html"] or "")
    return {
        "ok": answer["ok"],
        "reply": answer["reply"],
        "html": answer["html"] if answer["ok"] else None,
        "title": title[1].strip() if title else question.strip()[:60],
        "problems": [problem["message"] for problem in answer["problems"]],
        "corrections": answer["corrections"],
        "history": answer["history"],
        "views": answer.get("views"),  # the token of its views, sent back with each batch of its queries
    }


def logo() -> str:
    svg = (REPO_ROOT / "docs" / "assets" / "bi_components_logo.svg").read_bytes()
    return f"data:image/svg+xml;base64,{base64.b64encode(svg).decode()}"


def static_data(server: str) -> dict:
    """What the interface shows and never changes during a visit. `server` is named in the page."""
    # Where "set this up at my company" leads. Given by the deployment; without it, the repository.
    contact_url = os.environ.get("CONTACT_URL")
    model = language_model()
    return {
        "server": server,
        "model": model[1] if model else None,  # the name of the connected model: the reply box then asks it
        "conversations": recorded_conversations(),
        "system_prompt": system_prompt(),
        "logo": logo(),
        "links": {"docs": DOCS_URL, "guide": f"{DOCS_URL}guides/generative-ai/", "source": f"{REPO_URL}/tree/main/docs/examples/playground"},
        "contact": {
            "url": contact_url or f"{REPO_URL}/issues",
            "label": os.environ.get("CONTACT_LABEL", "Get in touch") if contact_url else "Open an issue on GitHub",
        },
        # The token of each profile for Cube: public tokens of public data (see PROFILES). The rules stay on the server.
        "profiles": [{"id": profile_id, **{key: profile[key] for key in ("name", "initials", "description", "cube_token")}} for profile_id, profile in PROFILES.items()],
        # Cube is asked by the page: its address, and the prompt a model gets for it
        # With exploration, the prompt also tells the model how to write a view
        "engines": [{**choice, "system_prompt": system_prompt("explore")} if choice["id"] == "explore" and not choice.get("disabled") else choice
                    for choice in engine_choices([{"id": "cube", **ENGINES["cube"], "url": CUBE_URL, "system_prompt": system_prompt("cube")}])],
        "date_range": ["2026-06-01", "2026-11-29"],  # whole weeks, up to the last day of data
    }


def views_token(html: str) -> str | None:
    """The token of the views of a dashboard, checked by the exploration engine; None without views (or without the
    engine)."""
    views = extract_views(html)[1]
    if not views or "explore" not in engines():
        return None
    return engines()["explore"].registry.register(views)


@lru_cache(maxsize=1)
def recorded_conversations() -> list[dict]:
    """The recorded conversations, each dashboard with the token of its views: the page sends it with its queries."""
    found = []
    for conversation in CONVERSATIONS:
        messages = []
        for message in conversation["messages"]:
            dashboard = message.get("dashboard")
            token = views_token(dashboard["html"]) if dashboard else None
            messages.append({**message, "dashboard": {**dashboard, "views": token}} if token else message)
        found.append({**conversation, "messages": messages})
    return found


def row_level_filters(profile_id) -> dict:
    return PROFILES[profile_id]["row_level_filters"] if profile_id in PROFILES else NO_ACCESS


def run_query(payload, profile_id, engine_id=None, views=None) -> dict:
    """One answer. Errors go back to the component that asked. `views`: the token of the views of the dashboard."""
    try:
        if engine_id == "explore" and "explore" in engines():
            return engines()["explore"].query(payload, row_level_filters(profile_id), views=views)
        return engine(engine_id).query(payload, row_level_filters(profile_id))
    except QueryError as error:  # refused by the package: its message is written for the dashboard
        return {"error": str(error)}
    except Exception as error:  # noqa: BLE001 - shown in the component, like any refused query
        return {"error": f"Invalid query: {error}"}


def answer_batch(queries: dict, profile_id, engine_id=None, views=None) -> tuple[dict, dict]:
    """Answers `{id: query}` for one viewer, with the engine they chose. Returns `({id: answer}, figures about
    the batch)`. `views`: the token the server gave the dashboard with its views (exploration only)."""
    if not isinstance(queries, dict) or len(queries) > MAX_QUERIES_PER_BATCH:
        raise ValueError(f"A batch is at most {MAX_QUERIES_PER_BATCH} queries")
    if views is not None and not isinstance(views, str):
        raise ValueError("views is the token the server gave with the dashboard")
    engine_id = engine_id if engine_id in engines() else "measures"
    started = time.perf_counter()
    answers = {str(query_id): run_query(payload, profile_id, engine_id, views) for query_id, payload in queries.items()}
    figures = {"total": len(answers), "engine_ms": round((time.perf_counter() - started) * 1000, 1), "engine": ENGINES[engine_id]["name"]}
    return answers, figures
