"""A sandboxed dashboard in a Streamlit app, and a conversation whose answers are dashboards.

    import streamlit as st
    from bi_components.streamlit import conversation, dashboard

    dashboard(html, resolve_query=resolve, height=600, key="sales")
    conversation(Conversation(model, measures=measures), resolve_query=resolve)   # a chat, built on dashboard

Needs Streamlit: `pip install "bi-components[streamlit]"`. It is imported when `dashboard` is called, so
this module can be imported without it.

Streamlit page (trusted)                         Sandboxed iframe (untrusted dashboard HTML + JS)
  st.components.v2 component  -- embedDashboard --> BI Components / custom scripts
        |  pending_queries (one batch)                      ^
        v                                                   |  settled_queries
  Python: resolve_query(spec) for each query  --------------+

The component (`frontend/dashboard_component.js`) gathers the queries of the dashboard and gives them to
Python as one value. `dashboard` answers them with `resolve_query`, then reruns the script once: that
rerun hands the answers to the component, and the loop stops there.
"""

from __future__ import annotations

import copy
import json
import logging
from functools import lru_cache
from pathlib import Path
from typing import Any, Callable

from .batch import answer_batch
from .conversation import Conversation, correction_message

__all__ = ["dashboard", "conversation"]

log = logging.getLogger("bi_components")

FRONTEND = Path(__file__).resolve().parent / "frontend"
# What the wheel holds besides the component: copied from dist/ of the repository when it is built. The frame loads
# bi-components.js, which loads echarts.js and ssf.js from the same folder (src/libraries.js of the repository).
BUILT_FILES = ("bi-components.js", "bi-components-host.js", "echarts.js", "ssf.js", "layout.css")
# "<name of the project>.<name of the component>", as declared in the pyproject.toml next to this file:
# Streamlit finds the folder of the component with it, and serves its files.
COMPONENT = "bi-components.dashboard"
# The dashboard decides how many queries it asks. Past this number the batch is refused as a whole.
MAX_QUERIES = 1000
# Events of the browser (the first figure, a runtime error...) the component keeps until Python has read them
MAX_EVENTS = 50
# What a dashboard of a conversation showed as errors (refused queries, runtime errors), kept to send back
MAX_SHOWN_ERRORS = 10


@lru_cache(maxsize=1)
def _component():
    """Registered once per server process."""
    import streamlit as st

    missing = [name for name in BUILT_FILES if not (FRONTEND / name).is_file()]
    if missing:
        raise RuntimeError(
            f"bi_components was not installed from a built package: {', '.join(missing)} missing in {FRONTEND}. "
            "From the repository: `npm ci && npm run build`, then `pip install ./python`."
        )
    return st.components.v2.component(
        COMPONENT,
        html='<div class="bic-host-root"></div>\n',
        css=".bic-host-root { border: 1px solid rgba(128, 128, 128, .25); border-radius: .6rem; overflow: hidden; }\n",
        js="dashboard_component.js",
    )


def _host_state(state: dict[str, Any] | None, theme: str | None) -> dict[str, Any]:
    """The state as `embedDashboard` names it. Only what was given: the rest is left to the dashboard."""
    state = dict(state or {})
    unknown = set(state) - {"filters", "date_range", "options", "variables"}
    if unknown:
        raise ValueError(f"state takes filters, date_range, options and variables, not {', '.join(sorted(unknown))}")
    if theme not in (None, "light", "dark"):
        raise ValueError(f'theme is "light" or "dark", not {theme!r}')
    if "date_range" in state:
        state["dateRange"] = state.pop("date_range")
    if theme:
        state["theme"] = {"mode": theme}
    return state


def dashboard(
    html: str,
    *,
    resolve_query: Callable[[Any], Any],
    height: int = 600,
    theme: str | None = None,
    state: dict[str, Any] | None = None,
    key: str | None = None,
    on_event: Callable[[dict[str, Any]], Any] | None = None,
) -> None:
    """Shows a dashboard written by someone else (a user, a model) and answers its queries.

    - `html`: the dashboard. It is untrusted: it only ever runs in a sandboxed frame, with no network.
    - `resolve_query(spec)`: your function. It gets each query as the page sent it and returns
      `{"rows": [...], "meta": {...}}`. The page runs in the browser of the viewer: check the query there
      (`validate_spec`) and apply the rights of the user (`restrict_filters`). Errors are handled as by
      `answer_batch`: a `QueryError` is shown where the chart would be, anything else is logged.
      When the dashboard has options (`<option-filter option="with_tax" type="toggle">`), the query holds them
      under `"options"`: `validate_spec` drops that key, so read it before, as any input of the page.
    - `height`: in pixels.
    - `theme`: `"light"` or `"dark"`.
    - `state`: what the dashboard starts with: `{"filters": {...}, "date_range": [start, end], "options": {...},
      "variables": {...}}`. When you change one of these later, it is pushed to the running dashboard, which
      asks its queries again; what the viewer chose in the dashboard for the others stays.
    - `key`: as for any Streamlit element. Give one when a page shows several dashboards.
    - `on_event(event)`: called with what happens, to log it: each query answered or refused (from `answer_batch`),
      and from the browser the dashboard loaded, the first figure, the end of the first render, a runtime error,
      a download. Plain dicts with `type`, `time` and `dashboard` (the `key`), never a data row. See the guide
      "Evaluations and observability". Without it, the browser sends no event.

    Whatever the answers depend on besides the query (who is looking, a widget of the page) goes in
    `state["variables"]`: answers computed before it changed are then never shown.
    """
    import streamlit as st

    if not callable(resolve_query):
        raise TypeError("dashboard needs resolve_query(spec), which returns {'rows': [...], 'meta': {...}}")
    if on_event is not None and not callable(on_event):
        raise TypeError("on_event is a function, called with each event")
    host_state = _host_state(state, theme)
    # rpc id -> {"spec", "answer"}: the answers of the batch being served. "pending": the batch seen during the previous run.
    memory = st.session_state.setdefault(f"bi_components.dashboard.{key}", {"answers": {}, "pending": {}, "given": None, "event": 0})
    given = json.dumps([html, host_state], sort_keys=True, default=str)
    if memory["given"] != given:
        memory["answers"] = {}  # computed for another dashboard, state or viewer: never served again
        memory["given"] = given

    # Answers for the batch seen during the previous run (an entry only counts for the exact spec it answered).
    settled = {
        rpc_id: memory["answers"][rpc_id]["answer"]
        for rpc_id, spec in memory["pending"].items()
        if memory["answers"].get(rpc_id, {}).get("spec") == spec
    }
    data = {"html": str(html), "height": int(height), "state": host_state, "settled_queries": settled}
    if on_event is not None:
        data["events"] = True  # the component forwards the events of the browser
    result = _component()(
        key=key,
        data=data,
        on_pending_queries_change=lambda: None,
        on_events_change=lambda: None,
    )
    if on_event is not None:
        _browser_events(memory, getattr(result, "events", None), on_event, key)

    # The component sends every query still waiting for an answer, in one batch. Only the ones not
    # answered yet are executed; one rerun then delivers the whole batch, and the loop stops there.
    pending = (result.pending_queries or {}).get("queries") if isinstance(result.pending_queries, dict) else None
    pending = pending if isinstance(pending, dict) and len(pending) <= MAX_QUERIES else {}
    memory["pending"] = pending
    memory["answers"] = {rpc_id: answer for rpc_id, answer in memory["answers"].items() if rpc_id in pending}  # bounded: the current batch only
    missing = {rpc_id: spec for rpc_id, spec in pending.items() if memory["answers"].get(rpc_id, {}).get("spec") != spec}
    if missing:
        # A copy: what `resolve_query` does to a query must not change the one its answer is kept for
        log_query = None if on_event is None else (lambda event: on_event({**event, "dashboard": key}))
        answers = answer_batch(copy.deepcopy(missing), resolve_query, max_queries=MAX_QUERIES, on_event=log_query)["answers"]
        for rpc_id, answer in answers.items():
            memory["answers"][rpc_id] = {"spec": pending[rpc_id], "answer": answer}
        st.rerun()


def _browser_events(memory: dict[str, Any], sent: Any, on_event: Callable[[dict[str, Any]], Any], key: str | None) -> None:
    """The events the component kept (each with a number), given once each to `on_event`.

    The component sends its last events at every change; those already read are skipped by their number, which
    starts again with each mounted component (`source`). The queries are not among them: `answer_batch` gives
    those, with their duration in Python."""
    events = sent.get("events") if isinstance(sent, dict) else None
    if not isinstance(events, list):
        return
    if memory.get("event_source") != sent.get("source"):
        memory["event_source"], memory["event"] = sent.get("source"), 0
    for event in events[-MAX_EVENTS:]:
        number = event.get("id") if isinstance(event, dict) else None
        if type(number) is not int or number <= memory["event"] or not isinstance(event.get("type"), str):
            continue
        memory["event"] = number
        try:
            on_event({**{name: value for name, value in event.items() if name != "id"}, "dashboard": key})
        except Exception:  # noqa: BLE001 - logging must never break the dashboard
            log.exception("on_event failed")


def conversation(
    ask: Conversation,
    *,
    resolve_query: Callable[[Any], Any],
    key: str = "conversation",
    height: int = 600,
    theme: str | None = None,
    state: dict[str, Any] | None = None,
    on_event: Callable[[dict[str, Any]], Any] | None = None,
    placeholder: str = "Ask a question about your data",
    show_html: bool = False,
) -> list[dict[str, Any]]:
    """A conversation whose answers are dashboards: the questions, the replies, a `dashboard` for each answer that
    passes the validator, and a box to ask the next question.

    - `ask`: a `Conversation` (`bi_components.conversation`): your model, your names. It can be created at each
      run of the script: the history is kept here, in the session, under `key`.
    - `resolve_query`, `height`, `theme`, `state`, `on_event`: as for `dashboard`, for every dashboard shown.
      The events of a dashboard have `dashboard` set to the id of its answer, as the events of `ask` have.
    - `placeholder`: the text of the empty question box.
    - `show_html`: a fold with the HTML under each dashboard.

    A dashboard that still has problems after the corrections is not shown: its problems are. When a dashboard
    shows errors (a query your engine refused, a script that failed), a button sends them back to the model.
    Returns the turns: `{"id", "question", "reply", "html", "ok", "problems", "corrections", "errors"}`."""
    import streamlit as st

    if not isinstance(ask, Conversation):
        raise TypeError("conversation needs a Conversation: Conversation(model, measures=...)")
    memory = st.session_state.setdefault(f"bi_components.conversation.{key}", {"turns": [], "history": []})
    turns = memory["turns"]

    def watch(turn: dict[str, Any]) -> Callable[[dict[str, Any]], Any]:
        """The errors a dashboard shows, kept with its turn; every event goes on to `on_event`."""
        def receive(event: dict[str, Any]) -> None:
            if event.get("type") in ("query_refused", "runtime_error"):
                text = str(event.get("error") or event.get("message") or "")[:500]
                if text and text not in turn["errors"] and len(turn["errors"]) < MAX_SHOWN_ERRORS:
                    turn["errors"].append(text)
            if on_event is not None:
                on_event(event)
        return receive

    def send(question: str) -> None:
        with st.chat_message("user"):
            st.markdown(question)
        with st.chat_message("assistant"), st.spinner("Writing the dashboard..."):
            try:
                answer = ask.ask(question, memory["history"])
            except Exception:  # noqa: BLE001 - the error of a model is the application's, never the viewer's
                log.exception("The model could not answer")
                st.error("The model could not answer. Try again in a moment.")
                return
        memory["history"] = answer["history"]
        turns.append({
            "id": answer["id"], "question": question, "reply": answer["reply"], "html": answer["html"], "ok": answer["ok"],
            "problems": [problem["message"] for problem in answer["problems"]], "corrections": answer["corrections"], "errors": [],
        })
        st.rerun()

    fix = None
    for number, turn in enumerate(turns):
        with st.chat_message("user"):
            st.markdown(turn["question"])
        with st.chat_message("assistant"):
            if turn["reply"]:
                st.markdown(turn["reply"])
            if turn["ok"]:
                dashboard(turn["html"], resolve_query=resolve_query, height=height, theme=theme, state=state, key=turn["id"], on_event=watch(turn))
            else:
                st.warning("This dashboard still has problems after the corrections:\n\n" + "\n".join(f"- {problem}" for problem in turn["problems"]))
            if show_html and turn["html"]:
                with st.expander("HTML"):
                    st.code(turn["html"], language="html")
            if turn["errors"] and number == len(turns) - 1 and st.button("Send the errors to the model", key=f"{turn['id']}.fix"):
                fix = correction_message(turn["errors"])

    question = st.chat_input(placeholder, key=f"{key}.input")
    if fix or question:
        send(fix or question)
    return [dict(turn) for turn in turns]
