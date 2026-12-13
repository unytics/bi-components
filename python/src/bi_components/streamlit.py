"""A sandboxed dashboard in a Streamlit app, and the frozen visuals of a conversation.

    import streamlit as st
    from bi_components.streamlit import dashboard, visual

    dashboard(html, resolve_query=resolve, height=600, key="sales")   # live: its queries are answered by resolve
    visual(shown_html, title="Revenue by country", key="answer-3")  # frozen: the HTML show_dashboard returned

A conversation in the playground's way (docs/examples/streamlit): the model calls the tools of an MCP server
(query_data, show_dashboard, save_artifact); each visual of `show_dashboard` is a `visual`, in a frame of its own,
with its figures frozen; a live dashboard (`save_artifact`) is a `dashboard`, whose queries ask the engine with the
rights of the viewer.

Needs Streamlit: `pip install "bi-components[streamlit]"`. It is imported when `dashboard` or `visual` is called,
so this module can be imported without it.

Streamlit page (trusted)                         Sandboxed iframe (untrusted dashboard HTML + JS)
  st.components.v2 component  -- embedDashboard --> BI Components / custom scripts
        |  pending_queries (one batch)                      ^
        v                                                   |  settled_queries
  Python: resolve_query(spec) for each query  --------------+

The component (`frontend/dashboard_component.js`, the Streamlit glue: the package carries it) imports the library
from `library_url`, the address of bi-components-host.js: jsDelivr, at the exact version of this package, by default.
Its frames load bi-components.js, echarts.js, ssf.js, bi-components-outputs.js, layout.css and inter.woff2 from the
same folder, and the component links conversation.css from there. Offline or on an intranet: serve the files of
dist/ yourself, then `library_url="https://intranet.example/bi-components/dist/bi-components-host.js"` (or set
`LIBRARY_URL` once). Every integration takes the address of the library the same way (`mcp_app_page(script=...)`).

The component gathers the queries of the dashboard and gives them to Python as one value. `dashboard` answers them with `resolve_query`, then reruns the script once: that
rerun hands the answers to the component, and the loop stops there.
"""

from __future__ import annotations

import copy
import json
import logging
from functools import lru_cache
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urljoin, urlsplit

from .batch import answer_batch

__all__ = ["dashboard", "visual", "LIBRARY_URL"]

log = logging.getLogger("bi_components")

FRONTEND = Path(__file__).resolve().parent / "frontend"
# The address of bi-components-host.js every `dashboard` and `visual` imports, unless it gives its own `library_url`.
# None: jsDelivr, at the exact version of this package (`_library`). The rest of the library is read from its folder.
LIBRARY_URL: str | None = None
# "<name of the project>.<name of the component>", as declared in the pyproject.toml next to this file:
# Streamlit finds the folder of the component with it, and serves its files.
COMPONENT = "bi-components.dashboard"
# The dashboard decides how many queries it asks. Past this number the batch is refused as a whole.
MAX_QUERIES = 1000
# Events of the browser (the first figure, a runtime error...) the component keeps until Python has read them
MAX_EVENTS = 50


@lru_cache(maxsize=1)
def _component():
    """Registered once per server process."""
    import streamlit as st

    return st.components.v2.component(
        COMPONENT,
        html='<div class="bic-host-root"></div>\n',
        css="dashboard_component.css",
        js="dashboard_component.js",
    )


def _library(url: str | None = None) -> str:
    """The address of bi-components-host.js the component imports: `url`, else `LIBRARY_URL`, else jsDelivr at the
    exact version of this package (the folder of `artifact_script()`). A full http(s) address, or one relative to the
    Streamlit page."""
    url = url if url is not None else LIBRARY_URL
    if url is None:
        from .mcp_app import artifact_script

        return urljoin(artifact_script(), "bi-components-host.js")
    parts = urlsplit(url) if isinstance(url, str) else None
    if parts is None or not parts.path.endswith(".js") or (parts.scheme and parts.scheme not in ("http", "https")):
        raise ValueError(f"library_url is the address of bi-components-host.js, got {str(url)[:100]!r}")
    return url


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
    library_url: str | None = None,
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
    library = _library(library_url)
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
    data = {"html": str(html), "height": int(height), "state": host_state, "settled_queries": settled, "library": library}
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


def visual(
    html: str,
    *,
    title: str | None = None,
    height: int | None = None,
    theme: str | None = None,
    key: str | None = None,
    library_url: str | None = None,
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
    - `library_url`: the address of bi-components-host.js, as for `dashboard`.

    The frame asks nothing: a query, from a tag that cites no result, is refused in the browser and shown where the
    chart would be. Python answers no query, and the script is never run again for it."""
    if height is not None and (type(height) is not int or height <= 0):
        raise ValueError("height is a number of pixels, or None for the height of the content")
    data = {"html": str(html), "height": height, "state": _host_state(None, theme), "frozen": True, "library": _library(library_url)}
    if title:
        data["title"] = str(title)[:200]
    _component()(key=key, data=data, on_pending_queries_change=lambda: None, on_events_change=lambda: None)
