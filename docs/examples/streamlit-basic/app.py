"""BI Components in a Streamlit app: a sandboxed dashboard among native widgets.

    streamlit run docs/examples/streamlit-basic/app.py

The dashboard is HTML (what an application would store, or a model would generate). `dashboard`, from the
Python package (`pip install "bi-components[streamlit]"`), shows it in a sandboxed iframe and gives each of
its queries to `resolve_query`, which a DuckDB semantic engine answers here.

Streamlit page (trusted)                         Sandboxed iframe (untrusted dashboard HTML + JS)
  bi_components.streamlit.dashboard  -------------> BI Components / custom scripts
        |  the queries, one batch                           ^
        v                                                   |  the answers
  resolve_query: validate, row-level security, DuckDB ------+

The third tab is a conversation: a question, a dashboard written by a model, checked by the validator and corrected
before it is shown (`bi_components.streamlit.conversation`). The model is `toy_model.py`, which needs no key; set
BIC_MODEL to "module:function" to use your own (see the README).

Every event (the dashboard loaded, each query answered or refused, the first figure, each question and correction
of the conversation...) is printed as one line of JSON, and appended to the file named by BIC_EVENTS_FILE when it is
set. `events_to_cases.py`, next to this file, turns that file into evaluation cases. See the guide "Observability".
"""

from __future__ import annotations

import importlib
import json
import os
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path

import streamlit as st
from bi_components import Conversation
from bi_components.streamlit import conversation, dashboard

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "server"))  # the engine and the data are those of the example server

from demo_data import orders_connection  # noqa: E402
from engines.duckdb import ORDERS_MEASURES as MODEL  # noqa: E402
from engines.duckdb import measures_engine  # noqa: E402
from toy_model import toy_model  # noqa: E402

EXAMPLES = HERE.parent
st.set_page_config(page_title="BI Components in Streamlit", layout="wide")

# A dashboard as plain HTML. Measures and dimensions are names of the engine's dictionary.
DASHBOARD = """
<div class="toolbar">
  <period-filter presets="all,30d,90d,365d,ytd"></period-filter>
  <value-filter dimension="channel" type="segmented" label="Channel"></value-filter>
  <option-filter option="exclude_discounts" type="toggle" label="Exclude discounted orders"></option-filter>
</div>
<div class="grid cards">
  <div class="card"><score-card measure="revenue" compare="year"></score-card></div>
  <div class="card"><score-card measure="orders" compare="year"></score-card></div>
  <div class="card"><score-card measure="avg_order_value" compare="year"></score-card></div>
</div>
<div class="grid">
  <div class="card">
    <h2>Monthly revenue vs last year</h2>
    <line-chart measure="revenue" time="month" compare="year" height="300px"></line-chart>
  </div>
  <div class="card">
    <h2>Revenue by country and channel</h2>
    <bar-chart measure="revenue" by="country" breakdown-by="channel" horizontal stacked height="300px"></bar-chart>
  </div>
  <div class="card wide">
    <h2>Countries</h2>
    <data-table by="country" measure="revenue,orders,avg_order_value,discount_rate" sort-by="revenue"></data-table>
  </div>
</div>
"""

# The question this dashboard answers. In an application where a model writes the dashboard, it is what the
# user typed; it is logged with the dashboard, so that the pair can become an evaluation case.
QUESTION = "How are revenue, orders and basket doing this half-year compared with last year, by country and channel?"

# Who is looking, and what they may see. Decided here, on the server.
PROFILES = {
    "Global HQ": {},
    "Western Europe (France, Germany, Spain)": {"country": ["France", "Germany", "Spain"]},
    "Unprovisioned (no country granted)": {"country": []},
}


@st.cache_resource
def orders_engine():
    """The measures of server/engines/measures.yaml, on the orders of the documentation."""
    return measures_engine(orders_connection(EXAMPLES / "data" / "orders.csv"))


@st.cache_resource
def dashboard_html() -> str:
    """The dashboard with its stylesheet: a <style> block is part of the HTML the frame gets."""
    return f"<style>{(EXAMPLES / 'examples.css').read_text(encoding='utf-8')}</style>\n{DASHBOARD}"


engine = orders_engine()


def language_model():
    """BIC_MODEL="my_models:ask" names your function model(system=..., messages=...) -> text; without it, the toy model."""
    if not os.environ.get("BIC_MODEL"):
        return toy_model, "a toy model (no key needed)"
    module, _, function = os.environ["BIC_MODEL"].partition(":")
    return getattr(importlib.import_module(module), function), os.environ["BIC_MODEL"]


def log_event(event: dict) -> None:
    """One line of JSON per event: on the console, and in BIC_EVENTS_FILE when it is set. The events hold no
    data row: names of measures and dimensions, counts, durations, errors."""
    line = json.dumps({"time": datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"), **event}, ensure_ascii=False)
    print(line, flush=True)
    if os.environ.get("BIC_EVENTS_FILE"):
        with open(os.environ["BIC_EVENTS_FILE"], "a", encoding="utf-8") as file:
            file.write(line + "\n")


# ------------------------------------------------------------------ native widgets
st.title("Sales")
st.caption(
    "A [BI Components](https://unytics.io/bi-components/) dashboard among native Streamlit widgets. "
    "[Source](https://github.com/unytics/bi-components/tree/main/docs/examples/streamlit-basic) · "
    "[Playground](https://unytics.io/bi-components/examples/playground/)"
)
left, right = st.columns([3, 1])
profile = left.selectbox("Viewer (row-level security)", list(PROFILES))
dark = right.toggle("Dark dashboard")


def resolve_query(spec) -> dict:
    """One query of the dashboard. The engine validates it, applies the rights of the viewer and runs it;
    what it refuses (a ValueError) is shown where the chart would be. The toggle of the dashboard is an
    option of the page: it comes next to the query, and the engine applies it as the param of the same name."""
    return engine.query(spec, PROFILES[profile])


# ------------------------------------------------------------------ the dashboard, one element among others
key = f"dashboard-{list(PROFILES).index(profile)}"
# A visit: the events of one session go together (the same key is used by every visitor)
session = st.session_state.setdefault("session", uuid.uuid4().hex[:12])
# The question and the dashboard shown for it, once per session and viewer: with the queries logged for the same
# `dashboard`, what an evaluation case needs (the dictionary is what a model would have been given)
if st.session_state.get("logged") != key:
    st.session_state["logged"] = key
    log_event({"type": "dashboard", "session": session, "dashboard": key, "question": QUESTION, "html": DASHBOARD, "dictionary": engine.dictionary})

dashboard_tab, source_tab, ask_tab = st.tabs(["Dashboard", "Its HTML", "Ask a question"])
with source_tab:
    st.code(DASHBOARD, language="html")
with dashboard_tab:
    # --8<-- [start:dashboard] (a part shown by docs/examples/assemble.md)
    dashboard(
        dashboard_html(),
        resolve_query=resolve_query,
        height=720,
        theme="dark" if dark else "light",
        state={
            "date_range": ["2026-06-01", "2026-11-29"],
            # What the answers depend on besides the queries. When one changes, the dashboard asks again,
            # and answers computed before are never shown.
            "variables": {"profile": profile, "locale": "en-GB"},
        },
        # A dashboard per viewer: another viewer starts with no filter (one they could not see would refuse everything)
        key=key,
        # Each event, with `dashboard` set to the key: the queries from Python, the rest from the browser
        on_event=lambda event: log_event({**event, "session": session}),
    )
    # --8<-- [end:dashboard]

with ask_tab:
    model, model_name = language_model()
    st.caption(f"The model is {model_name}. Its dashboards are checked before they are shown, and corrected by the model when they are wrong.")

    def log_conversation(event: dict) -> None:
        # The answer, with the dictionary the model was given: with the queries of its dashboard, an evaluation case
        log_event({**event, "session": session, **({"dictionary": engine.dictionary} if event["type"] == "answer" else {})})

    conversation(
        # Created at each run: the conversation itself is kept in the session. `id`: the events of one visit together
        Conversation(model, measures=MODEL, on_event=log_conversation, id=f"{session}-{key}"),
        resolve_query=resolve_query,
        height=560,
        theme="dark" if dark else "light",
        state={"date_range": ["2026-06-01", "2026-11-29"], "variables": {"profile": profile, "locale": "en-GB"}},
        key=f"conversation-{key}",  # a conversation per viewer, as the dashboard
        on_event=lambda event: log_event({**event, "session": session}),
        placeholder="Revenue by country compared with last year, orders by month...",
        show_html=True,
    )
