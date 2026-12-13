"""The protocol of `<source-api>`, answered: one request holds the queries of a whole page.

    POST <url>   { ...body, "queries": { id: QuerySpec } }
             ->  { "answers": { id: { rows, meta } | { error } } }

It is described at the top of `src/connectors/http-api.js`. `answer_batch` takes the body as a `dict` and
returns the answer as a `dict`: it knows no web framework. `answer_queries` is `answer_batch` with the limits of a
page (`Limits`: the rows and the size of each answer, the size of the batch), as a server of dashboards answers it.
"""

from __future__ import annotations

import datetime
import logging
import math
import time
import json
import uuid
from dataclasses import dataclass
from decimal import Decimal
from typing import Any, Callable

from ._js import QueryError
from .contract import is_capabilities_query
from .store import now as _now_seconds

__all__ = ["answer_batch", "answer_queries", "Limits", "describe_query", "plain"]

log = logging.getLogger("bi_components")


def plain(value: Any) -> Any:
    """A value JSON can hold, as the components read it: dates as ISO text, `Decimal` as a number.

    A number that is not finite (a division by zero in DuckDB gives `inf` or `nan`) becomes `None`:
    `json.dumps` would write `NaN`, which a browser refuses for the whole answer."""
    if value is None or isinstance(value, (str, bool, int)):
        return value
    if isinstance(value, Decimal):
        value = float(value)
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    if isinstance(value, (datetime.date, datetime.time)):  # a datetime is a date
        return value.isoformat()
    if isinstance(value, dict):
        return {str(key): plain(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [plain(item) for item in value]
    if isinstance(value, uuid.UUID):
        return str(value)
    if isinstance(value, datetime.timedelta):
        return value.total_seconds()
    return str(value)


_MAX_NAMES = 50
_MAX_NAME = 200


def _text(value: Any) -> str | None:
    return value[:_MAX_NAME] if isinstance(value, str) and value else None


def _names(value: Any) -> list[str]:
    return [name[:_MAX_NAME] for name in value if isinstance(name, str) and name][:_MAX_NAMES] if isinstance(value, list) else []


def describe_query(spec: Any) -> dict[str, Any]:
    """What a query asked, by its names: the fields of an event (`describeQuery` of `src/events.js`).

    Never a value of a filter (a store, a customer, an amount): only which dimensions are filtered. The query
    comes from the page, so only short texts are kept."""
    if isinstance(spec, str):
        return {"mode": "named", "name": _text(spec)}
    if not isinstance(spec, dict):
        return {"mode": None}
    mode = spec.get("mode") if spec.get("mode") in ("semantic", "table", "named") else None
    described: dict[str, Any] = {"mode": mode}
    if mode == "named":
        described["name"] = _text(spec.get("name"))
    if mode == "table":
        described["table"] = _text(spec.get("table"))
    if mode != "named":
        described["measures"] = _names(spec.get("metrics"))
        breakdown = _text(spec.get("breakdown"))
        described["dimensions"] = _names(spec.get("dimensions")) + ([breakdown] if breakdown else [])
    filters = spec.get("filters")
    names = [str(name)[:_MAX_NAME] for name in filters if str(name)][:_MAX_NAMES] if isinstance(filters, dict) else []
    if names:
        described["filters"] = names
    for key, field in (("date_granularity", "granularity"), ("period_comparison_method", "compare")):
        if _text(spec.get(key)):
            described[field] = _text(spec.get(key))
    date_range = spec.get("date_range")
    if isinstance(date_range, list) and len(date_range) == 2 and all(isinstance(date, str) and len(date) <= 30 for date in date_range):
        described["date_range"] = list(date_range)
    return described


def _now() -> str:
    """As `new Date().toISOString()` writes it: UTC, milliseconds, a Z."""
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _emit(on_event: Callable[[dict[str, Any]], Any] | None, event_type: str, described: dict[str, Any], started: float, **fields: Any) -> None:
    """Calls `on_event`: whatever it raises is logged, and the batch goes on."""
    if on_event is None:
        return
    try:
        event = {"type": event_type, "time": _now(), **described, **fields,
                 "duration_ms": round((time.perf_counter() - started) * 1000)}
        on_event(event)
    except Exception:  # noqa: BLE001 - logging must never break the answers
        log.exception("on_event failed")


def _answer(spec: Any, resolve: Callable[[Any], Any], on_event: Callable[[dict[str, Any]], Any] | None = None) -> dict[str, Any]:
    started = time.perf_counter()
    described = describe_query(spec) if on_event else {}  # before `resolve`, which may change the query
    try:
        result = resolve(spec)
    except ValueError as error:  # a QueryError is one: a refused query, said to the component that asked
        message = str(error) or "Invalid query"
        _emit(on_event, "query_refused", described, started, refused_by="engine", error=message[:500])
        return {"error": message}
    except Exception as error:  # noqa: BLE001 - the detail goes to the log, never to the browser
        log.exception("A query failed")
        _emit(on_event, "query_refused", described, started, refused_by="engine", error="Query failed", exception=type(error).__name__)
        return {"error": "Query failed"}
    if isinstance(result, dict) and "capabilities" in result:  # the answer to {"mode": "capabilities"}
        return {"capabilities": plain(result["capabilities"])}
    if isinstance(result, dict):
        rows, meta = result.get("rows"), result.get("meta")
    else:
        rows, meta = result, None  # the rows alone
    try:
        answer = {"rows": [plain(row) for row in (rows or [])], "meta": plain(meta) or {}}
    except Exception as error:  # noqa: BLE001 - what `resolve` returned is not rows
        log.exception("The answer of a query is not { rows, meta }")
        _emit(on_event, "query_refused", described, started, refused_by="engine", error="Query failed", exception=type(error).__name__)
        return {"error": "Query failed"}
    # A count, never the rows
    _emit(on_event, "query", described, started, row_count=len(answer["rows"]))
    return answer


def answer_batch(
    body_or_queries: Any,
    resolve: Callable[[Any], Any],
    *,
    max_queries: int = 100,
    on_event: Callable[[dict[str, Any]], Any] | None = None,
    capabilities: Any = None,
) -> dict[str, Any]:
    """Answers the queries of one request of `<source-api>`.

    - `body_or_queries`: the body of the request (`{"queries": {id: spec}, ...}`), or its queries (`{id: spec}`).
    - `resolve(spec)`: your function. It gets each query as the page sent it, and returns
      `{"rows": [...], "meta": {...}}` (or the rows alone). Check the query there: `validate_spec`.
    - `max_queries`: a bigger batch is refused as a whole.
    - `on_event(event)`: called after each query, to log it. `{"type": "query", "time", "mode", "measures",
      "dimensions", "row_count", "duration_ms", ...}`, or `{"type": "query_refused", ..., "refused_by": "engine",
      "error"}` (and `"exception"`, the class name, for an error that is not a `ValueError`). Never a row, never
      a value of a filter. What it raises is logged, and the batch goes on. See the guide "Evaluations and observability".
    - `capabilities`: what your engine accepts (`bi_components.capabilities(...)`, or a function returning it), the
      answer to `{"mode": "capabilities"}`. Without it, that query goes to `resolve` like the others: an engine of
      the package answers it, and a `resolve` that refuses it is an engine that accepts everything.

    Returns `{"answers": {id: {"rows", "meta"} or {"error"}}}`, ready for `json.dumps`. One query that fails
    does not fail the others. A `QueryError`, or any `ValueError`, raised by `resolve` is the answer of that
    query: its message is shown where the chart would be. Any other exception is logged (logger
    `bi_components`) and answered with "Query failed": the page never sees its detail.

    Raises `QueryError` when the body itself is not a batch: answer it with a 400.
    """
    queries = body_or_queries
    if isinstance(queries, dict) and "queries" in queries:
        queries = queries["queries"]
    if not isinstance(queries, dict):
        raise QueryError('A batch is { "queries": { id: query } }')
    if len(queries) > max_queries:
        raise QueryError(f"A batch is at most {max_queries} queries")
    if capabilities is not None:
        answer_engine = resolve

        def resolve(spec: Any) -> Any:
            if is_capabilities_query(spec):
                return {"capabilities": capabilities() if callable(capabilities) else capabilities}
            return answer_engine(spec)
    return {"answers": {str(query_id): _answer(spec, resolve, on_event) for query_id, spec in queries.items()}}


@dataclass(frozen=True)
class Limits:
    """What one answer, and one batch, may hold: a page, not an export.

    - `max_rows`: the rows of one result (of `answer_queries`, and of `query_data` of `bi_components.mcp`);
    - `max_bytes`: the size of one answer, as JSON;
    - `max_batch_bytes`: the size of the answers of one batch, as JSON;
    - `max_queries`: the queries of one batch; a bigger batch is refused as a whole."""

    max_rows: int = 2000
    max_bytes: int = 256 * 1024
    max_batch_bytes: int = 1024 * 1024
    max_queries: int = 100


def answer_queries(queries: Any, resolve: Callable[[Any], Any], *, limits: Limits = Limits()) -> dict[str, dict]:
    """The answers of a batch of queries of a live dashboard, `{id: query}` -> `{id: {rows, meta} | {error}}`.

    `answer_batch`, then the `limits`: an answer of more than `max_rows` rows or `max_bytes` bytes is refused, and
    so is each answer past `max_batch_bytes` for the whole batch. Each answer's `meta` gets `computed_at`, the time
    of the batch to the second. `resolve(spec)` is the engine, with the rights of the viewer. A query refused does
    not refuse the others. Raises `ValueError` when `queries` is not an object of at most `max_queries` queries:
    answer it with a 400 (`run_queries` of `bi_components.mcp` answers it as a refusal)."""
    if not isinstance(queries, dict) or len(queries) > limits.max_queries:
        raise ValueError(f"queries must be an object of at most {limits.max_queries} queries")
    computed_at = _now_seconds()
    answers = answer_batch(queries, resolve, max_queries=limits.max_queries)["answers"]
    size = 0
    for name, answer in answers.items():
        if "rows" not in answer:
            continue
        answer["meta"] = {**answer["meta"], "computed_at": computed_at}
        if len(answer["rows"]) > limits.max_rows:
            answers[name] = {"error": f"The result has more than {limits.max_rows} rows: aggregate more (fewer dimensions, a coarser time, a limit)."}
            continue
        weight = len(json.dumps(answer, ensure_ascii=False, default=str))
        if weight > limits.max_bytes:
            answers[name] = {"error": f"The result is more than {limits.max_bytes // 1024} KB: aggregate more, or ask for fewer columns."}
        elif size + weight > limits.max_batch_bytes:
            answers[name] = {"error": f"The answers of this batch are more than {limits.max_batch_bytes // 1024} KB: fewer components, or more aggregated figures."}
        else:
            size += weight
    return answers
