"""The playground served by Streamlit. One of two interchangeable servers (the other is servers/fastapi).

    streamlit run docs/examples/playground/servers/streamlit/app.py

The whole interface is one component (st.components.v2). A component has a single value, not a message
queue, so the page sends every query still waiting as one value, `pending_queries`; this script answers
the ones it has not answered yet, and one rerun delivers them as `settled_queries`. A question to the model
(when one is connected, BIC_MODEL) travels the same way: `ask` out, `answers` back.
"""

from __future__ import annotations

import html
import logging
import sys
from pathlib import Path

import streamlit as st

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))  # the playground folder: core/ and frontend/

from core import playground  # noqa: E402

st.set_page_config(page_title="BI Components playground", page_icon=":material/dashboard:", layout="wide")
# The component covers the whole page: nothing of Streamlit's own chrome is shown
st.html("""<style>
  header[data-testid="stHeader"], [data-testid="stToolbar"], [data-testid="stStatusWidget"], .stAppDeployButton, #MainMenu { display: none !important; }
  .stApp, html, body { background: #faf9f5; }
  .stMainBlockContainer { padding: 0; max-width: none; }
  [data-testid="stElementContainer"][data-stale="true"] { opacity: 1 !important; }
</style>""")


@st.cache_resource
def interface():
    """Registered once per server process: the component code holds the interface and what the frame is told to load."""
    return st.components.v2.component(
        "bi_components_playground",
        # The look of the thread and of the panel: conversation.css of the library, linked from the same build as the
        # components; then the playground's own
        html="".join(f'<link rel="stylesheet" href="{html.escape(url)}">\n' for url in playground.stylesheets()) + '<div class="pg"></div>\n',
        css=playground.interface_css(),
        js=playground.interface_js(),  # inline ES module; its default export is the component
    )


@st.cache_data
def static_data() -> dict:
    return playground.static_data(server="Streamlit")


_INTERFACE = interface()
state = st.session_state
state.setdefault("settled_cache", {})   # query id -> {"spec", "outcome"}: answers of the batch being served
state.setdefault("pending", {})         # batch seen during the previous run
state.setdefault("last_batch", None)
state.setdefault("profile_id", None)    # profile the cached answers were computed for
state.setdefault("engine_id", None)     # and the engine that computed them
state.setdefault("views", None)         # and the views of the dashboard (the token the server gave it)
state.setdefault("answers", {})         # question id -> what the model answered (the last one only)

# Answers for the batch seen during the previous run (an entry only counts for the exact query it answered).
settled = {
    query_id: state.settled_cache[query_id]["outcome"]
    for query_id, spec in state.pending.items()
    if state.settled_cache.get(query_id, {}).get("spec") == spec
}

result = _INTERFACE(
    key="playground",
    data={**static_data(), "settled_queries": settled, "last_batch": state.last_batch, "answers": state.answers},
    on_pending_queries_change=lambda: None,
    on_ask_change=lambda: None,
)

# A question to the model: answered once, delivered by one rerun
question = result.ask if isinstance(result.ask, dict) else None
if question and isinstance(question.get("id"), str) and question["id"] not in state.answers:
    try:
        answer = playground.ask(question.get("question"), question.get("history") or [], engine_id=question.get("engine"))
    except LookupError:
        answer = {"error": "No model is connected."}
    except ValueError as error:
        answer = {"error": str(error)}
    except Exception:  # noqa: BLE001 - the error of the model is logged here, never shown to the visitor
        logging.getLogger(__name__).exception("The model could not answer")
        answer = {"error": "The model could not answer. Try again in a moment."}
    state.answers = {question["id"]: answer}
    st.rerun()

# Only the queries not answered yet are executed; one rerun then delivers the whole batch, and the loop stops.
batch = result.pending_queries or {}
pending = batch.get("queries", {})
profile_id = batch.get("profile")
engine_id = batch.get("engine")
views = batch.get("views")
if state.profile_id != profile_id or state.engine_id != engine_id or state.views != views:
    # Answers computed for another viewer must never be served again (nor those of another engine, or other views)
    state.settled_cache = {}
    state.profile_id = profile_id
    state.engine_id = engine_id
    state.views = views
state.pending = pending
missing = {query_id: spec for query_id, spec in pending.items() if state.settled_cache.get(query_id, {}).get("spec") != spec}
if missing:
    try:
        answers, figures = playground.answer_batch(missing, profile_id, engine_id, views)
    except ValueError as error:  # what the page should not have sent: each query gets the reason
        answers, figures = {query_id: {"error": str(error)} for query_id in missing}, {"engine_ms": 0, "engine": ""}
    for query_id, spec in missing.items():
        state.settled_cache[query_id] = {"spec": spec, "outcome": answers[query_id]}
    state.settled_cache = {query_id: state.settled_cache[query_id] for query_id in pending}  # bounded: the current batch only
    state.last_batch = {**figures, "total": len(pending)}
    st.rerun()
