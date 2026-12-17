"""The protocol of `<source-api>`, answered: one request holds the queries of a whole page.

    POST <url>   { ...body, "queries": { id: { "contract": 2, "mode": ... } } }
             ->  { "answers": { id: { "contract": 2, columns, rows, meta } | { "contract": 2, error } } }

Every answer says the contract (`bi_components.contract.CONTRACT`): `resolve` returns `{columns, rows, meta}`, the
rows alone (their columns are then `columns_for(spec)`, with a variation column per measure when the first row holds
`<m>_variation`), or `{capabilities}`, and the answer gets `contract` here.
An answer that does not describe its rows in `columns` is refused (`check_answer`), never sent as it is.

It is described at the top of `src/connectors/http-api.js`. `Engine.answer` (`bi_components.engine`) answers it,
with the limits of a page (`Limits`: the rows and the size of each answer, the size of the batch): it takes the body
as a `dict` and returns the answer as a `dict`, and knows no web framework. This module holds what it is made of.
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

from .answer import check_answer, columns_for, holds_variations
from .errors import QueryError
from .contract import CONTRACT, _check_query_contract, _is_capabilities_query, _is_contract, _show_contract
from .store import _now as _now_seconds

__all__ = ["Limits"]

log = logging.getLogger("bi_components")


def _plain(value: Any) -> Any:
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
        return {str(key): _plain(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_plain(item) for item in value]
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


def _describe_query(spec: Any) -> dict[str, Any]:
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
        described["measures"] = _names(spec.get("measures"))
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
    """One answer, with its contract: `{"contract": 2, "columns", "rows", "meta"}`, `{"contract": 2, "error"}` or
    `{"contract": 2, "capabilities"}`."""
    return {"contract": CONTRACT, **_result(spec, resolve, on_event)}


def _result(spec: Any, resolve: Callable[[Any], Any], on_event: Callable[[dict[str, Any]], Any] | None = None) -> dict[str, Any]:
    started = time.perf_counter()
    described = _describe_query(spec) if on_event else {}  # before `resolve`, which may change the query
    try:
        if isinstance(spec, dict):
            _check_query_contract(spec)  # before any engine, even one that reads the query itself
        result = resolve(spec)
    except QueryError as error:  # a refused query, its message written to be shown to the component that asked
        message = str(error) or "Invalid query"
        _emit(on_event, "query_refused", described, started, refused_by="engine", error=message[:500])
        return {"error": message}
    except Exception as error:  # noqa: BLE001 - the detail goes to the log, never to the browser
        log.exception("A query failed")
        _emit(on_event, "query_refused", described, started, refused_by="engine", error="Query failed", exception=type(error).__name__)
        return {"error": "Query failed"}
    if isinstance(result, dict) and "contract" in result and not _is_contract(result["contract"]):
        # An engine that answers another contract: never read as this one
        log.error("The engine answered contract %s, this server answers contract %s", _show_contract(result["contract"]), CONTRACT)
        _emit(on_event, "query_refused", described, started, refused_by="engine", error="Query failed", exception="contract")
        return {"error": "Query failed"}
    if isinstance(result, dict) and "capabilities" in result:  # the answer to {"mode": "capabilities"}
        return {"capabilities": _plain(result["capabilities"])}
    try:
        if isinstance(result, dict):
            rows, meta = [_plain(row) for row in (result.get("rows") or [])], _plain(result.get("meta")) or {}
            answer = {**({"columns": _plain(result["columns"])} if "columns" in result else {}), "rows": rows, "meta": meta}
        else:  # the rows alone: their columns are those of the query
            rows = [_plain(row) for row in (result or [])]
            answer = {"columns": _columns_of(spec, rows), "rows": rows, "meta": {}}
    except Exception as error:  # noqa: BLE001 - what `resolve` returned is not rows
        log.exception("The answer of a query is not { columns, rows, meta }")
        _emit(on_event, "query_refused", described, started, refused_by="engine", error="Query failed", exception=type(error).__name__)
        return {"error": "Query failed"}
    try:
        check_answer(spec, answer)
    except ValueError as error:  # an answer of another shape (contract 1), or columns that do not describe the rows
        log.error("The answer of a query is refused: %s", error)
        _emit(on_event, "query_refused", described, started, refused_by="engine", error=str(error)[:500], exception="columns")
        return {"error": str(error)}
    # A count, never the rows
    _emit(on_event, "query", described, started, row_count=len(answer["rows"]))
    return answer


def _columns_of(spec: Any, rows: list) -> list[dict]:
    """The columns of rows given alone: those of the query (`columns_for`), with the variation of each measure only
    when the first row holds it (else the components compute it from the previous value). A named query names none:
    the keys of its rows, in the order they come."""
    if isinstance(spec, dict) and spec.get("mode") in ("semantic", "table"):
        return columns_for(spec, variation_columns=holds_variations(spec, rows))
    names = dict.fromkeys(key for row in rows if isinstance(row, dict) for key in row)
    return [{"name": str(name)} for name in names]


def _answer_batch(
    body_or_queries: Any,
    resolve: Callable[[Any], Any],
    *,
    max_queries: int | None = 100,
    on_event: Callable[[dict[str, Any]], Any] | None = None,
    capabilities: Any = None,
) -> dict[str, Any]:
    """The answers of one request of `<source-api>`, without limits on their size: `{"answers": {id: ...}}`.

    `resolve(spec)` answers one query (`{"columns", "rows", "meta"}`, or the rows alone); `capabilities` (or a function returning
    them) answers `{"mode": "capabilities"}`. What `resolve` raises is the answer of that query: see `Engine.answer`.
    Raises `QueryError` when the body is not a batch of at most `max_queries` queries."""
    queries = body_or_queries
    if isinstance(queries, dict) and "queries" in queries:
        queries = queries["queries"]
    if not isinstance(queries, dict):
        raise QueryError('A batch is { "queries": { id: query } }')
    if max_queries is not None and len(queries) > max_queries:
        raise QueryError(f"A batch is at most {max_queries} queries")
    if capabilities is not None:
        answer_engine = resolve

        def resolve(spec: Any) -> Any:
            if _is_capabilities_query(spec):
                return {"capabilities": capabilities() if callable(capabilities) else capabilities}
            return answer_engine(spec)
    return {"answers": {str(query_id): _answer(spec, resolve, on_event) for query_id, spec in queries.items()}}


@dataclass(frozen=True)
class Limits:
    """What one answer, and one batch, may hold: a page, not an export. None: no limit.

    - `max_rows`: the rows of one result (of `Engine.answer`, and of `query_data` of `bi_components.mcp`);
    - `max_bytes`: the size of one answer, as JSON;
    - `max_batch_bytes`: the size of the answers of one batch, as JSON;
    - `max_queries`: the queries of one batch; a bigger batch is refused as a whole.
    Extension points: none (a value)."""

    max_rows: int | None = 2000
    max_bytes: int | None = 256 * 1024
    max_batch_bytes: int | None = 1024 * 1024
    max_queries: int | None = 100


def _answer_queries(batch: Any, resolve: Callable[[Any], Any], *, limits: Limits = Limits(),
                    on_event: Callable[[dict[str, Any]], Any] | None = None, capabilities: Any = None) -> dict[str, dict]:
    """The answers of a batch of queries of a live dashboard, `{id: query}` (or the body `{"queries": ...}`) ->
    `{id: {contract, columns, rows, meta} | {contract, error}}`: `_answer_batch`, then the `limits`. An answer of more than `max_rows` rows or
    `max_bytes` bytes is refused, and so is each answer past `max_batch_bytes` for the whole batch. Each answer's
    `meta` gets `computed_at`, the time of the batch to the second. A query refused does not refuse the others."""
    computed_at = _now_seconds()
    answers = _answer_batch(batch, resolve, max_queries=limits.max_queries, on_event=on_event, capabilities=capabilities)["answers"]
    size = 0
    for name, answer in answers.items():
        if "rows" not in answer:
            continue
        answer["meta"] = {**answer["meta"], "computed_at": computed_at}
        if limits.max_rows is not None and len(answer["rows"]) > limits.max_rows:
            answers[name] = {"contract": CONTRACT, "error": f"The result has more than {limits.max_rows} rows: aggregate more (fewer dimensions, a coarser time, a limit)."}
            continue
        if limits.max_bytes is None and limits.max_batch_bytes is None:
            continue
        weight = len(json.dumps(answer, ensure_ascii=False, default=str))
        if limits.max_bytes is not None and weight > limits.max_bytes:
            answers[name] = {"contract": CONTRACT, "error": f"The result is more than {limits.max_bytes // 1024} KB: aggregate more, or ask for fewer columns."}
        elif limits.max_batch_bytes is not None and size + weight > limits.max_batch_bytes:
            answers[name] = {"contract": CONTRACT, "error": f"The answers of this batch are more than {limits.max_batch_bytes // 1024} KB: fewer components, or more aggregated figures."}
        else:
            size += weight
    return answers
