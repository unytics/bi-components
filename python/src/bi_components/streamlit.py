"""A sandboxed dashboard in a Streamlit app, and the frozen visuals of a conversation.

    import streamlit as st
    from bi_components.streamlit import dashboard, visual

    dashboard(html, engine=engine, rights={"country": ["France"]}, key="sales")   # live: the engine answers its queries
    visual(shown_html, title="Revenue by country", key="answer-3")              # frozen: the HTML show_dashboard returned

A conversation in the playground's way (docs/examples/streamlit): the model calls the tools of an MCP server
(query_data, show_dashboard, save_artifact); each visual of `show_dashboard` is a `visual`, in a frame of its own,
with its figures frozen; a live dashboard (`save_artifact`) is a `dashboard`, whose queries ask the engine with the
rights of the viewer (whatever your engine reads: the library hands them over and keys the answers it keeps with
`engine.rights_key(rights)`).

Needs Streamlit: `pip install "bi-components[streamlit]"`. It is imported when `dashboard` or `visual` is called,
so this module can be imported without it.

Streamlit page (trusted)                         Sandboxed iframe (untrusted dashboard HTML + JS)
  st.components.v2 component  -- embedDashboard --> BI Components / custom scripts
        |  pending_queries (one batch)                      ^
        v                                                   |  settled_queries
  Python: engine.query(spec, rights=rights) for each query  -+

The component (`frontend/dashboard_component.js`) gathers the queries of the dashboard and gives them to
Python as one value. `dashboard` answers them with the engine (or `resolve_query`), then reruns the script once:
that rerun hands the answers to the component, and the loop stops there.
"""

from __future__ import annotations

import copy
import json
import logging
from functools import lru_cache
from pathlib import Path
from typing import Any, Callable

from ._rights import rights_key
from .batch import _answer_batch
from .origin import QueryOrigin, query_origin_set

__all__ = ["dashboard", "visual"]

log = logging.getLogger("bi_components")

FRONTEND = Path(__file__).resolve().parent / "frontend"
# What the wheel holds besides the component: copied from dist/ of the repository when it is built. The frame loads
# bi-components.js, which loads echarts.js and ssf.js from the same folder (src/libraries.js of the repository), and
# gets layout.css and Inter (inter.woff2, its licence next to it) from the component; the component links conversation.css.
BUILT_FILES = ("bi-components.js", "bi-components-host.js", "echarts.js", "ssf.js", "bi-components-outputs.js", "layout.css", "inter.woff2", "inter-LICENSE.txt", "conversation.css")
# "<name of the project>.<name of the component>", as declared in the pyproject.toml next to this file:
# Streamlit finds the folder of the component with it, and serves its files.
COMPONENT = "bi-components.dashboard"
# The dashboard decides how many queries it asks. Past this number the batch is refused as a whole.
MAX_QUERIES = 1000
# Events of the browser (the first figure, a runtime error...) the component keeps until Python has read them
MAX_EVENTS = 50


def _streamlit() -> Any:
    """Streamlit, imported when a function of this module is called, with how to install it when it is not."""
    try:
        import streamlit
    except ImportError as error:
        raise ImportError('bi_components.streamlit needs Streamlit: pip install "bi-components[streamlit]"') from error
    return streamlit


@lru_cache(maxsize=1)
def _component():
    """Registered once per server process."""
    st = _streamlit()

    missing = [name for name in BUILT_FILES if not (FRONTEND / name).is_file()]
    if missing:
        raise RuntimeError(
            f"bi_components was not installed from a built package: {', '.join(missing)} missing in {FRONTEND}. "
            "From the repository: `npm ci && npm run build`, then `pip install ./python`."
        )
    return st.components.v2.component(
        COMPONENT,
        html='<div class="bic-host-root"></div>\n',
        css="dashboard_component.css",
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


_REQUIRED: Any = object()


def dashboard(
    html: str,
    *,
    engine: Any = None,
    rights: Any = _REQUIRED,
    resolve_query: Callable[[Any], Any] | None = None,
    height: int = 600,
    theme: str | None = None,
    state: dict[str, Any] | None = None,
    key: str | None = None,
    on_event: Callable[[dict[str, Any]], Any] | None = None,
) -> None:
    """Shows a dashboard written by someone else (a user, a model) and answers its queries.

    - `html`: the dashboard. It is untrusted: it only ever runs in a sandboxed frame, with no network.
    - `engine` (an `Engine`) answers each query with `rights`, the rights of the viewer, handed as they are
      (required with an engine; for the engines of this package `{dimension: allowed values}`, `rights=None` reads
      every row): `engine.query(spec, rights=rights)`. The answers kept between reruns are bound to
      `engine.rights_key(rights)`, called first: an engine whose rights are not a dict defines it. Errors
      are handled as by `Engine.answer`: a `QueryError` is shown where the chart would be, anything else is logged.
    - `resolve_query(spec)`, instead of `engine`, for advanced uses: your function. It gets each query as the page
      sent it and returns `{"columns": [...], "rows": [...], "meta": {...}}` (`columns_for(spec)` writes the columns of
      a query; the rows alone get them). The page runs in the browser of the viewer: check the
      query there (`sanitize_spec`) and apply the rights of the user (`restrict_filters`). When the dashboard has
      options (`<option-filter option="with_tax" type="toggle">`), the query holds them under `"options"`:
      `sanitize_spec` drops that key, so read it before, as any input of the page.
    - `height`: in pixels.
    - `theme`: `"light"` or `"dark"`.
    - `state`: what the dashboard starts with: `{"filters": {...}, "date_range": [start, end], "options": {...},
      "variables": {...}}`. When you change one of these later, it is pushed to the running dashboard, which
      asks its queries again; what the viewer chose in the dashboard for the others stays.
    - `key`: as for any Streamlit element. Give one when a page shows several dashboards.
    - `on_event(event)`: called with what happens, to log it: each query answered or refused (as `Engine.answer` gives them),
      and from the browser the dashboard loaded, the first figure, the end of the first render, a runtime error,
      a download. Plain dicts with `type`, `time` and `dashboard` (the `key`), never a data row. See the guide
      "Evaluations and observability". Without it, the browser sends no event.

    Whatever the answers depend on besides the query and `rights` (a widget of the page; who is looking, with
    `resolve_query`) goes in `state["variables"]`: answers computed before it changed are then never shown.
    """
    st = _streamlit()

    if (engine is None) == (resolve_query is None):
        raise TypeError("dashboard needs engine= and rights=, or resolve_query(spec) (one of the two)")
    if engine is not None:
        if rights is _REQUIRED:
            raise TypeError("dashboard(engine=...) needs rights=: the rights of the viewer (rights=None reads every row)")
        bound = rights_key(engine, rights)   # first: an engine without a key for its rights fails here, at once
        def resolve_query(spec: Any) -> Any:
            with query_origin_set(QueryOrigin("page")):   # query_origin(): the queries of a page
                return engine.query(spec, rights=rights)
    elif not callable(resolve_query):
        raise TypeError("resolve_query is a function resolve_query(spec), which returns {'columns': [...], 'rows': [...], 'meta': {...}}")
    if on_event is not None and not callable(on_event):
        raise TypeError("on_event is a function, called with each event")
    host_state = _host_state(state, theme)
    # rpc id -> {"spec", "answer"}: the answers of the batch being served. "pending": the batch seen during the previous run.
    memory = st.session_state.setdefault(f"bi_components.dashboard.{key}", {"answers": {}, "pending": {}, "given": None, "event": 0})
    # The rights given with an engine count too, by their key: answers computed for other rights are never shown
    given = json.dumps([html, host_state] + ([bound] if engine is not None else []), sort_keys=True, default=str)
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
        answers = _answer_batch(copy.deepcopy(missing), resolve_query, max_queries=MAX_QUERIES, on_event=log_query)["answers"]
        for rpc_id, answer in answers.items():
            memory["answers"][rpc_id] = {"spec": pending[rpc_id], "answer": answer}
        st.rerun()


def _browser_events(memory: dict[str, Any], sent: Any, on_event: Callable[[dict[str, Any]], Any], key: str | None) -> None:
    """The events the component kept (each with a number), given once each to `on_event`.

    The component sends its last events at every change; those already read are skipped by their number, which
    starts again with each mounted component (`source`). The queries are not among them: `on_event` gives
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


def visual(
    html: str,
    *,
    title: str | None = None,
    height: int | None = None,
    theme: str | None = None,
    key: str | None = None,
) -> None:
    """Shows frozen figures in a sandboxed frame of their own: a visual of a conversation, as Claude and the
    playground show the result of `show_dashboard`.

    - `html`: the HTML with its entries of state (`<script type="application/json" data-bi-state="q_...">`), whose
      tags cite them (`table="q_..."`): what `show_dashboard` of an MCP server returns (`structuredContent.html`). It
      is untrusted: it only ever runs in a sandboxed frame, with no network.
    - `title`: shown above the frame (a `<figcaption>` of `<bi-visual>`, conversation.css).
    - `height`: in pixels; by default, the height of its content (at most 5,000 px).
    - `theme`: `"light"` or `"dark"`.
    - `key`: as for any Streamlit element; give one per visual.

    The frame asks nothing: a query, from a tag that cites no result, is refused in the browser and shown where the
    chart would be. Python answers no query, and the script is never run again for it."""
    if height is not None and (type(height) is not int or height <= 0):
        raise ValueError("height is a number of pixels, or None for the height of the content")
    data = {"html": str(html), "height": height, "state": _host_state(None, theme), "frozen": True}
    if title:
        data["title"] = str(title)[:200]
    _component()(key=key, data=data, on_pending_queries_change=lambda: None, on_events_change=lambda: None)
