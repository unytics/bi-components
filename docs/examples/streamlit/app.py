"""BI Components in a Streamlit app: a conversation with the tools of an MCP server, and a live dashboard.

    streamlit run docs/examples/streamlit/app.py

The first tab is a conversation, in the way of the playground and of Claude. The model calls the tools of the MCP
server of the example (docs/examples/server/tools.py, imported, never copied), through the loop of the playground
(server/agent.py): bi_components_reference, query_data, show_dashboard and save_artifact.

- query_data reads the figures, with the rights of the viewer chosen above;
- each visual of show_dashboard is a `visual` of the Python package: a sandboxed frame of its own, its figures frozen;
- a dashboard saved with save_artifact is an artifact: a card in the conversation, which opens it in a panel, a
  `dashboard` whose queries ask the engine, with the rights of whoever looks at it.

Streamlit page (trusted)                                  Sandboxed iframes (untrusted HTML)
  Agent (server/agent.py) -- tools of the MCP server --+
     | parts: texts, tool calls, visuals, artifacts    |
     v                                                 |
  bi_components.streamlit.visual(html) ------------------> a frozen visual: asks nothing
  bi_components.streamlit.dashboard(html, resolve) ------> a live dashboard: its queries
     ^                                                          |
     +-- resolve_query: the engine, with the rights of the viewer

The model is `toy_model.py`, which needs no key: it calls the tools as a real model does. BIC_MODEL="module:function"
names your own, with the signature of the playground's: `ask(*, system, messages, tools)` (see the README).

The second tab is a fixed dashboard among native widgets: `dashboard`, and nothing else.

Every event (each question and its answer, each query_data, the dashboard loaded, each query answered or refused,
the first figure...) is printed as one line of JSON, and appended to the file named by BIC_EVENTS_FILE when it is
set. `events_to_cases.py`, next to this file, turns that file into evaluation cases. See the guide "Observability".
"""

from __future__ import annotations

import json
import os
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path

import streamlit as st
import bi_components.streamlit
from bi_components.streamlit import dashboard, visual
from bi_components.views import extract_views

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "server"))  # the tools, the engine and the data are those of the example server

from agent import Agent, model_from_env  # noqa: E402
from demo_data import data_dates, orders_connection, today  # noqa: E402
from engines import Engines  # noqa: E402
from engines.duckdb import NAMED_QUERIES, ORDERS_MEASURES, DuckDBEngine  # noqa: E402
from identity import PROFILES, DemoIdentity  # noqa: E402
from origin_auth import allowed  # noqa: E402
from playground import components_url, host_address, opening_range  # noqa: E402
from stores import artifact_store  # noqa: E402
from toy_model import toy_model  # noqa: E402

EXAMPLES = HERE.parent
# The library every dashboard and visual of the page imports. An application of your own needs nothing here: jsDelivr,
# at the version of the package. This example runs the build of the main branch, published with the documentation
# (https://unytics.io/bi-components/dist/), as the playground does; BI_COMPONENTS_URL gives another bi-components.js
# (your own build: `http://localhost:8000/dist/bi-components.js`), whose bi-components-host.js is next to it.
bi_components.streamlit.LIBRARY_URL = host_address(components_url())
st.set_page_config(page_title="BI Components in Streamlit", layout="wide")

# Optional (server/origin_auth.py): with ORIGIN_AUTH, only sessions opened through the proxy that sends it in
# X-Origin-Auth run the app. On unytics.io the Cloudflare Worker sends it, with the WebSocket of the session: the
# address of Cloud Run (*.run.app) shows this line only. Without ORIGIN_AUTH (locally, in the tests), nothing is checked.
if os.environ.get("ORIGIN_AUTH") and not allowed(st.context.headers.get("X-Origin-Auth")):
    st.error("Open this example on https://unytics.io/bi-components/examples/streamlit/")
    st.stop()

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

# The question this dashboard answers, logged with it: with its queries, an evaluation case
QUESTION = "How are revenue, orders and basket doing this half-year compared with last year, by country and channel?"


@st.cache_resource
def server():
    """What the example server gives its playground: the engine on the sample orders, whose dates end yesterday,
    the rights of each viewer, the store of the saved dashboards, and the loop of the model on the tools."""
    orders = orders_connection(day=today())
    engine = DuckDBEngine(orders, ORDERS_MEASURES, named_queries=NAMED_QUERIES)
    first_day, last_day = data_dates(orders)
    context = (f"## The data\n\nThe sample orders of an online optician, one row per order, from {first_day.isoformat()} to "
               f"{last_day.isoformat()}, in five countries. Today is {today().isoformat()}: the data end yesterday, "
               f"{last_day.isoformat()}. A period-filter of a live dashboard: presets and no default (the page opens on "
               "the last 26 weeks of the data).")
    model, name = model_from_env()
    agent = Agent(model or toy_model, name or "a toy model (no key needed)", engines=Engines().add("duckdb", "DuckDB", "The sample orders", engine),
                  identity=DemoIdentity(), artifacts=artifact_store("streamlit-artifacts"), context=context)
    return engine, agent, opening_range(last_day)


@st.cache_resource
def dashboard_html() -> str:
    """The dashboard with its stylesheet: a <style> block is part of the HTML the frame gets."""
    return f"<style>{(EXAMPLES / 'examples.css').read_text(encoding='utf-8')}</style>\n{DASHBOARD}"


engine, agent, date_range = server()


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
    "[BI Components](https://unytics.io/bi-components/) in a Streamlit app: a conversation with the tools of an MCP server, "
    "and a live dashboard. Streamlit · 2 · B. "
    "[How it works](https://unytics.io/bi-components/examples/code/streamlit/#how-it-works) · "
    "[Code](https://unytics.io/bi-components/examples/code/streamlit/) · "
    "[GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/streamlit) · "
    "[All examples](https://unytics.io/bi-components/examples/)"
)
left, right = st.columns([3, 1])
# Who is looking, and what they may see: decided here, on the server (identity.py of the example server)
profile = left.selectbox("Viewer (row-level security)", list(PROFILES), format_func=lambda name: f"{PROFILES[name]['name']} ({PROFILES[name]['description']})")
theme = "dark" if right.toggle("Dark dashboards") else "light"
rights = agent.identity.rights(profile)
session = st.session_state.setdefault("session", uuid.uuid4().hex[:12])   # the events of one visit go together


def resolve_query(spec, views: dict | None = None) -> dict:
    """One query of a live dashboard. The engine validates it, applies the rights of the viewer and runs it; what it
    refuses (a ValueError) is shown where the chart would be. A query of a view of the dashboard (a source-view) gets
    its SELECT, which the engine checks again before it runs, as the playground does."""
    if views and isinstance(spec, dict) and spec.get("mode") == "table" and spec.get("table") in views:
        spec = {**spec, "view": views[spec["table"]]}
    return engine.query(spec, rights)


ask_tab, dashboard_tab, source_tab = st.tabs(["Ask a question", "Dashboard", "Its HTML"])

# ------------------------------------------------------------------ the conversation, in the playground's way
# One conversation per viewer: another viewer starts again (what the first one saw is not theirs to see)
chat = st.session_state.setdefault(f"chat-{profile}", {"history": [], "turns": [], "open": None})


def query_events(messages: list[dict], turn: str) -> list[dict]:
    """The queries of a turn, as events: each query_data the model called and the server answered, with the names it
    asked (never a row). With the question, what an evaluation case expects."""
    answered = {message["tool_call_id"] for message in messages if message["role"] == "tool" and not message["is_error"]}
    events = []
    for message in messages:
        for call in message.get("tool_calls", []):
            arguments = call["arguments"]
            if call["name"] != "query_data":
                continue
            event = {"type": "query" if call["id"] in answered else "tool_refused", "session": session, "dashboard": turn, "tool": "query_data"}
            event.update({"measures": arguments.get("measures") or [], "dimensions": arguments.get("by") or [], "granularity": arguments.get("time"),
                          **({"date_range": arguments["period"]} if arguments.get("period") else {}),
                          **({"filters": sorted(arguments["filters"])} if isinstance(arguments.get("filters"), dict) else {}),
                          **({"sql": True} if arguments.get("sql") else {})})
            events.append(event)
    return events


def ask(question: str) -> None:
    turn = f"{session}-{profile}-{len(chat['turns']) + 1}"
    before = len(chat["history"])
    try:
        answer = agent.ask(question, chat["history"], profile=profile)
    except Exception as error:  # noqa: BLE001 - the model of your choice can fail: the page says so, and keeps the conversation
        log_event({"type": "answer", "session": session, "dashboard": turn, "question": question, "ok": False, "error": type(error).__name__})
        chat["turns"].append({"question": question, "parts": [{"type": "text", "text": f"The model failed ({type(error).__name__}). Ask again."}], "key": turn})
        return
    chat["history"] = answer["history"]
    chat["turns"].append({"question": question, "parts": answer["parts"], "key": turn})
    log_event({"type": "answer", "session": session, "dashboard": turn, "question": question, "ok": True, "dictionary": engine.dictionary,
               "tools": [part["name"] for part in answer["parts"] if part["type"] == "tool"]})
    for event in query_events(answer["history"][before:], turn):
        log_event(event)
    # A dashboard the model saved opens in the panel, as in the playground
    saved = [part for part in answer["parts"] if part["type"] == "artifact"]
    if saved:
        chat["open"] = {"id": saved[-1]["id"], "version": saved[-1]["version"]}


def show_tool_calls(calls: list[dict]) -> None:
    """The calls of the model, folded as in Claude: the name, what it asked, what the tool answered."""
    refused = sum(call["error"] for call in calls)
    label = f"{len(calls)} tool call{'s' if len(calls) > 1 else ''}" + (f" ({refused} refused)" if refused else "")
    with st.expander(label):
        for call in calls:
            st.markdown(f"**{call['name']}**" + (" · refused" if call["error"] else ""))
            if call["input"]:
                st.code(call["input"], language="json", wrap_lines=True)
            st.code(call["output"], language=None, wrap_lines=True)


def show_turn(turn: dict) -> None:
    with st.chat_message("user"):
        st.markdown(turn["question"])
    with st.chat_message("assistant"):
        calls: list[dict] = []
        for number, part in enumerate(turn["parts"]):
            if part["type"] == "tool":
                calls.append(part)
                continue
            if calls:
                show_tool_calls(calls)
                calls = []
            if part["type"] == "text":
                st.markdown(part["text"])
            elif part["type"] == "visual":
                # A frame of its own per visual, its figures frozen: what show_dashboard returned
                visual(part["html"], title=part["title"], theme=theme, key=f"visual-{turn['key']}-{number}")
            elif part["type"] == "artifact":
                with st.container(border=True):
                    text, button = st.columns([4, 1], vertical_alignment="center")
                    text.markdown(f"**{part['title']}**  \nDashboard · Version {part['version']}")
                    opened = chat["open"] == {"id": part["id"], "version": part["version"]}
                    if button.button("Shown" if opened else "Open", key=f"open-{turn['key']}-{number}", disabled=opened):
                        chat["open"] = {"id": part["id"], "version": part["version"]}
                        st.rerun()
        if calls:
            show_tool_calls(calls)


def show_panel(opened: dict) -> None:
    """The saved dashboard: live, its queries asked with the rights of the viewer, its filters working."""
    saved = agent.artifacts.get(opened["id"], opened["version"])
    if saved is None:
        chat["open"] = None
        return
    header, close = st.columns([5, 1], vertical_alignment="center")
    header.markdown(f"#### {saved.title}  \nVersion {saved.version} of {len(agent.artifacts.versions(saved.id))}")
    if close.button("Close", key="close-panel"):
        chat["open"] = None
        st.rerun()
    # Its views (source-view elements) stay in Python: the frame gets the dashboard without them, and its queries name them
    views = {view["name"]: {"sql": view["sql"], **({"date_column": view["date_column"]} if view.get("date_column") else {})}
             for view in extract_views(saved.html)[1]}
    preview, code = st.tabs(["Preview", "Code"])
    with preview:
        dashboard(
            saved.html,
            resolve_query=lambda spec: resolve_query(spec, views),
            height=760,
            theme=theme,
            state={"date_range": date_range, "variables": {"profile": profile}},
            key=f"artifact-{saved.id}-{saved.version}-{profile}",
            on_event=lambda event: log_event({**event, "session": session}),
        )
    with code:
        st.code(saved.html.strip(), language="html", wrap_lines=True)


with ask_tab:
    st.caption(f"The model is {agent.name}. It calls the tools of the MCP server of the example, with the rights of the viewer.")
    thread, panel = st.columns([1, 1], gap="large") if chat["open"] else (st.container(), None)
    with thread:
        for turn in chat["turns"]:
            show_turn(turn)
        if not chat["turns"]:
            st.markdown("Ask about the sales: *Turnover by country compared with last year*, *Units and aov by month*, "
                        "then *Make it a dashboard I can explore*.")
    if panel is not None:
        with panel:
            show_panel(chat["open"])
    question = st.chat_input("Revenue by country compared with last year, orders by month...", max_chars=2000)
    if question:
        with thread, st.spinner("The model is answering…"):
            ask(question)
        st.rerun()

# ------------------------------------------------------------------ a fixed dashboard, one element among others
with source_tab:
    st.code(DASHBOARD, language="html")
with dashboard_tab:
    key = f"dashboard-{profile}"
    # The question and the dashboard shown for it, once per session and viewer: with the queries logged for the same
    # `dashboard`, what an evaluation case needs (the dictionary is what a model would have been given)
    if st.session_state.get("logged") != key:
        st.session_state["logged"] = key
        log_event({"type": "dashboard", "session": session, "dashboard": key, "question": QUESTION, "html": DASHBOARD, "dictionary": engine.dictionary})
    # --8<-- [start:dashboard] (a part shown by docs/examples/assemble.md)
    dashboard(
        dashboard_html(),
        resolve_query=resolve_query,
        height=720,
        theme=theme,
        state={
            "date_range": date_range,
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
