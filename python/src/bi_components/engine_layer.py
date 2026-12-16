"""What every engine that is not the measures engine needs, written once: the port of
src/connectors/engine_layer.js, the same rules (tests/fixtures/engine_layer.json checks both). The Cube and
MetricFlow engines use it. Guide: https://unytics.io/bi-components/guides/write-a-connector/

    from bi_components.engine_layer import EngineLayer

    layer = EngineLayer(name="My engine", time_column="order_date", measures={...}, dimensions={...})
    layer.query(spec, run)                    # the answer, with run(simple_query) -> rows
    plan = layer.plan(spec)                   # or step by step: the simple queries,
    answer = layer.compose(plan, rows_of_each)    # {"contract", "columns", "rows", "meta"}, or {"period"}: plan again with it

The components ask more than a semantic layer answers in one query. The layer asks the engine *simple* queries
and makes the answer of their rows:

- a comparison (`period_comparison_method`): a second query on the period compared with
  (`bi_components.comparisons`), its rows moved onto the current period and joined on the columns;
- a comparison whose periods are not periods of the current one (weeks a year before): the period compared with
  asked by day, its days grouped again here, for the measures that can be added up again (`parts`);
- a comparison by day where several days of the period compared with move onto the same day (30 and 31 March
  onto 30 April a month after, 29 February onto 28 February a year after): their rows added up again (`parts`),
  as the measures engine does; a measure that cannot be added up is asked for those days together;
- a comparison without a period: the first and last days are asked first;
- a histogram (`bins`): the values of the dimension asked, cut into bins and added up again here;
- the order of the measures engine, the limit, and the `columns` of the answer (labels and formats of the engine,
  the periods in `date`, the previous period and the variation of each measure by their `role`, `bin_width`);
- the values of a dimension, for an engine that cannot ask without a measure (`values_measure`).

Not Cube's own `compareDateRange`: it answers by day where the periods do not match, and applies the order and
the limit of the first period to both. Two plain queries give the answer of the measures engine.

A simple query, what an engine translates (a subset of the QuerySpec, with the sort written out):
`{"role", "measures", "dimensions", "date_granularity", "date_range", "filters", "params", "order", "limit"}`.
`role` is `rows`, `compared`, `first_day` or `last_day`; `order` is `[[column, "asc" | "desc"]]` by the names
of the components, the time being `time_column` of the engine; `limit` a number or None. The engine answers with rows
by the names of the components: its time column (a date, or text that starts with "YYYY-MM-DD"), the dimensions and
the measures. The answer has the periods in the column `date`, whatever the time column of the engine. A query of role
`compared` with no `date_granularity` and a `date_range` of a few days may follow the first one: a measure that
cannot be added up, on days of the period compared with that move onto one day.

The engine, as the layer reads it (the arguments of `EngineLayer`): `{"name", "time_column", "measures": {name: {"parts", "label", "format"}},
"dimensions": {name: {"label"}}, "row_limit", "ratio_hint", "native": {"comparisons", "bins"},
"values_measure"}`. `parts`: `{"add": "sum" | "min" | "max"}`, `{"ratio": [numerator, denominator]}`, or None.
"""

from __future__ import annotations

import datetime
import functools
import json
import math
from typing import Any, Callable

from ._js import fail
from .batch import _plain
from .answer import DATE
from .contract import CONTRACT
from .comparisons import _aligned_periods, _period_before, _shift_of, _truncate

__all__ = ["EngineLayer"]

_UNSET = object()

# The most queries a comparison by day asks for the days compared with several days (a measure that cannot be
# added up): mom by day finds about five a year, yoy one each leap year.
MAX_MERGED_DAYS = 31


def _as_day(value: Any) -> datetime.date | None:
    """A day as a date: a date, a datetime, or text that starts with "YYYY-MM-DD"."""
    if isinstance(value, datetime.datetime):
        return value.date()
    if isinstance(value, datetime.date):
        return value
    if isinstance(value, str) and len(value) >= 10:
        return datetime.date.fromisoformat(value[:10])
    return None


def _key(row: dict, columns: list[str]) -> tuple:
    return tuple(json.dumps(_plain(row.get(column))) for column in columns)


def _regroup(rows: list[dict], columns: list[str], asked: list[str], measures: list[str], parts: dict) -> list[dict]:
    """Rows added up again on `columns`. `parts[name]` says how a measure is added up: `{"add": "sum"}` (or
    min, max), or `{"ratio": [a, b]}`, a ratio of two measures added up first. `asked`: the measures the rows
    hold; `measures`: the measures the answer gives."""
    groups: dict[tuple, dict] = {}
    for row in rows:
        key = _key(row, columns)
        group = groups.get(key)
        if group is None:
            groups[key] = dict(row)
            continue
        for name in asked:
            how = (parts.get(name) or {}).get("add")
            if not how:  # a measure that cannot be added up (no parts): no value for a group of several rows
                group[name] = None
                continue
            values = [value for value in (group[name], row[name]) if value is not None]
            group[name] = None if not values else sum(values) if how == "sum" else min(values) if how == "min" else max(values)
    result = []
    for group in groups.values():
        out = {column: group[column] for column in columns}
        for name in measures:
            ratio = (parts.get(name) or {}).get("ratio")
            if ratio:
                numerator, denominator = group[ratio[0]], group[ratio[1]]
                out[name] = None if numerator is None or denominator in (None, 0) else float(numerator) / float(denominator)
            else:
                out[name] = group[name]
        result.append(out)
    return result


def _variation(current: Any, last: Any) -> float | None:
    return None if current is None or last is None or last == 0 else (float(current) - float(last)) / abs(float(last))


def _role_columns(measures: list[str]) -> list[dict]:
    """The columns of a comparison: for each measure, its previous period and its variation, said by their `role`."""
    return [column for name in measures for column in (
        {"name": f"{name}_prev", "role": "previous", "of": name},
        {"name": f"{name}_variation", "role": "variation", "of": name},
    )]


def _join_comparison(rows: list[dict], before: list[dict], columns: list[str], measures: list[str]) -> list[dict]:
    """The rows with `<measure>_prev` and `<measure>_variation` (a ratio), from the rows of the period before
    (already moved onto the current one), matched on `columns`. Changes the rows; returns the two columns of each
    measure (`role` previous and variation)."""
    previous = {_key(row, columns): row for row in before}
    for row in rows:
        match = previous.get(_key(row, columns), {})
        for name in measures:
            last = match.get(name)
            row[f"{name}_prev"] = last
            row[f"{name}_variation"] = _variation(row[name], last)
    return _role_columns(measures)


def _sort_rows(rows: list[dict], order: list[str], ascending: bool) -> list[dict]:
    """The rows by the first column (ascending or not), then by the others ascending, missing values last:
    the `order by` of the measures engine."""
    if not order:
        return rows

    def compare(left: dict, right: dict) -> int:
        for index, column in enumerate(order):
            a, b = left.get(column), right.get(column)
            if a == b:
                continue
            if a is None or b is None:
                return 1 if a is None else -1
            result = -1 if a < b else 1
            return result if ascending or index else -result
        return 0

    return sorted(rows, key=functools.cmp_to_key(compare))


# ---------------------------------------------------------------------------------------------- planning

def _read(spec: dict, engine: dict) -> dict:
    """The query of the components as the layer reads it: a checked QuerySpec, the rights of the viewer applied."""
    native = engine.get("native") or {}
    comparison = spec.get("period_comparison_method") or None
    date_range = spec.get("date_range")
    return {
        "measures": list(spec.get("measures") or []),
        "dimensions": list(spec.get("dimensions") or []),
        "granularity": spec.get("date_granularity") or None,
        "range": (_as_day(date_range[0]), _as_day(date_range[1])) if date_range else None,
        "filters": spec.get("filters") or {},
        "params": spec.get("params") or {},
        "comparison": comparison,
        "native_comparison": bool(comparison and comparison in (native.get("comparisons") or [])),
        "bins": (spec.get("bins") or {}) if not native.get("bins") else {},
    }


def _rows_part(spec: dict, engine: dict, asked: dict, period: tuple | None, *, role: str, shift: Callable | None = None,
               aligned: bool = True, merging: bool = False, order: list | None = None, limit: int | None = None) -> dict:
    """One simple query for the rows of a period. `shift`: the rows of the period compared with, moved onto the
    current one. Asked at the grain of the query when the periods match (`aligned`), else by day and grouped
    again here; so are the bins of a histogram."""
    measures, granularity, bins = asked["measures"], asked["granularity"], asked["bins"]
    regrouped = bool(bins) or not aligned or merging
    fetched = list(measures)
    if merging and aligned and not bins:
        # Days of the period compared with that move onto one day: added up from the parts of each measure; a
        # measure without parts is kept, and asked again for those days together (_merged_parts)
        fetched = list(dict.fromkeys(part for name in measures
                                      for part in (((engine["measures"].get(name) or {}).get("parts") or {}).get("ratio") or [name])))
    elif regrouped:  # what each measure is added up from
        for name in measures:
            if not (engine["measures"].get(name) or {}).get("parts"):
                reason = "a histogram (bins)" if bins else f"this comparison by {granularity}"
                fail(f"{engine.get('name') or 'The engine'} cannot answer {reason} with {name}: only sums, counts, minimums, maximums and their ratios{engine.get('ratio_hint') or ''} can be added up again")
        fetched = list(dict.fromkeys(part for name in measures for part in (engine["measures"][name]["parts"].get("ratio") or [name])))
    if not fetched and engine.get("values_measure"):  # the values of a dimension, for an engine that needs a measure
        fetched = [engine["values_measure"]]
    row_limit = engine.get("row_limit") or None
    query = {
        "role": role,
        "measures": fetched,
        "dimensions": list(asked["dimensions"]),
        "date_granularity": granularity if aligned else "day",
        "date_range": [day.isoformat() for day in period] if period is not None else None,
        "filters": asked["filters"],
        "params": asked["params"],
        "order": [] if regrouped else list(order or []),
        "limit": (None if regrouped else limit) or row_limit,
    }
    if role == "rows" and asked["native_comparison"]:
        query["period_comparison_method"] = asked["comparison"]
    if spec.get("bins") and (engine.get("native") or {}).get("bins"):
        query["bins"] = dict(spec["bins"])
    return {"query": query, "regrouped": regrouped, "shift": shift}


def _plan_queries(spec: dict, engine: dict, period: Any = _UNSET) -> dict:
    """The simple queries that answer a query of the components: `{"queries", ...}`, for `_compose_answer` with
    their rows. Raises `QueryError` for a query the engine cannot answer, before any query.

    `period`: the first and last days of the data, given back after a plan of `first_day` and `last_day` queries
    (a comparison without `date_range`); None when there is no data."""
    asked = _read(spec, engine)
    measures, dimensions, granularity, comparison = asked["measures"], asked["dimensions"], asked["granularity"], asked["comparison"]
    time = engine["time_column"]
    columns = [*([DATE] if granularity else []), *dimensions]  # the columns of the answer, the periods in `date`
    comparing = bool(comparison and measures and not asked["native_comparison"])
    if comparing and asked["range"] is None and period is _UNSET:
        # A comparison without a period: the whole data, whose first and last days are asked first
        def bound(role: str, direction: str) -> dict:
            return {"role": role, "measures": list(measures), "dimensions": [], "date_granularity": "day", "date_range": None,
                    "filters": asked["filters"], "params": asked["params"], "order": [[time, direction]], "limit": 1}

        return {"spec": spec, "engine": engine, "asked": asked, "queries": [bound("first_day", "asc"), bound("last_day", "desc")]}

    # The order of the measures engine: by the time, else by the first dimension, then by the other columns. The
    # answer is sorted by its columns (the periods in `date`); a simple query by the time column of the engine.
    sort_by = spec.get("sort_by") or (DATE if granularity else (dimensions[0] if dimensions else None))
    ascending = bool(spec.get("sort_ascending") or spec.get("sort_by") is None)
    sort_order = [sort_by, *(column for column in columns if column != sort_by)] if sort_by else []
    order = [[time if granularity and column == DATE else column, "asc" if ascending or index else "desc"]
             for index, column in enumerate(sort_order)]

    current = asked["range"]
    if current is None and comparing and period not in (_UNSET, None):
        current = tuple(_as_day(day) for day in period)
    parts = [_rows_part(spec, engine, asked, current, role="rows", order=order, limit=spec.get("limit") or None)]
    if comparing and current is not None:
        days = (current[1] - current[0]).days + 1
        shift = _shift_of(comparison, days)
        before = _period_before(current[0], current[1], shift)
        merged = _merged_days(before, current, shift) if granularity == "day" else []
        parts.append(_rows_part(spec, engine, asked, before, role="compared", shift=shift,
                                aligned=_aligned_periods(comparison, granularity, days), merging=bool(merged)))
        parts.extend(_merged_parts(engine, asked, merged))
    return {"spec": spec, "engine": engine, "asked": asked, "parts": parts, "queries": [part["query"] for part in parts],
            "columns": columns, "sort_order": sort_order, "ascending": ascending, "comparing": comparing}


def _merged_days(before: tuple, current: tuple, shift: Callable) -> list[tuple]:
    """The days of the current period onto which several days of the period compared with move:
    `[(day, (first, last))]`, by day. Only by day: a month, a quarter, a year or a week moved by a comparison is
    one period. `before`: the period compared with; `current`: the current period."""
    found: dict[datetime.date, list[datetime.date]] = {}
    day = before[0]
    while day <= before[1]:
        moved = shift(day, 1)
        if current[0] <= moved <= current[1]:
            found.setdefault(moved, []).append(day)
        day += datetime.timedelta(days=1)
    return [(moved, (days[0], days[-1])) for moved, days in found.items() if len(days) > 1]


def _merged_parts(engine: dict, asked: dict, merged: list[tuple]) -> list[dict]:
    """For the measures that cannot be added up (a distinct count), one query for each day of `merged`: its days
    of the period compared with together, as the measures engine counts them. The others are added up again."""
    whole = [name for name in asked["measures"] if not (engine["measures"].get(name) or {}).get("parts")]
    if not whole or not merged:
        return []
    if len(merged) > MAX_MERGED_DAYS:
        fail(f"{engine.get('name') or 'The engine'} cannot answer this comparison by day with {whole[0]}: {len(merged)} days are compared with several days, each asked apart ({MAX_MERGED_DAYS} at most). Ask for a shorter period")
    return [{"query": {"role": "compared", "measures": list(whole), "dimensions": list(asked["dimensions"]), "date_granularity": None,
                       "date_range": [first.isoformat(), last.isoformat()], "filters": asked["filters"], "params": asked["params"],
                       "order": [], "limit": engine.get("row_limit") or None},
             "regrouped": False, "shift": None, "day": day} for day, (first, last) in merged]


# ---------------------------------------------------------------------------------------------- composing

def _read_rows(plan: dict, part: dict, found: Any) -> list[dict]:
    """The rows of one simple query, by the columns of the answer: days moved and truncated, bins cut, groups
    added up again."""
    engine, asked, columns = plan["engine"], plan["asked"], plan["columns"]
    measures, dimensions, granularity, bins = asked["measures"], asked["dimensions"], asked["granularity"], asked["bins"]
    query = part["query"]
    if not isinstance(found, list):
        fail(f"{engine.get('name') or 'The engine'} cannot answer this query: no data in its answer")
    row_limit = engine.get("row_limit")
    if row_limit and len(found) >= row_limit and query["limit"] == row_limit:
        fail(f"More than {row_limit} rows: ask for fewer (a coarser time, fewer dimensions, a filter)")
    time = engine["time_column"]
    # A comparison the engine answers itself: its `<measure>_prev`, and `<measure>_variation` when it gives one
    extra = [f"{name}_{suffix}" for name in measures for suffix in ("prev", "variation")] if query.get("period_comparison_method") else []

    def renamed(row: dict) -> dict:
        out = {}
        if part.get("day") is not None:  # the days of a period compared with that move onto one day: that day
            out[DATE] = part["day"].isoformat()
        elif query["date_granularity"]:
            day = _as_day(row.get(time))
            if day is not None and part["shift"] is not None:
                day = _truncate(part["shift"](day, 1), granularity)
            out[DATE] = day.isoformat() if day is not None else None
        for name in dimensions:
            value = row.get(name)
            if name in bins and value is not None:
                if not isinstance(value, (int, float)) or isinstance(value, bool):
                    fail(f"bins: {name} is not a number")
                value = float(math.floor(value / bins[name]) * bins[name])
            out[name] = value
        for name in query["measures"]:
            out[name] = row.get(name)
        for name in extra:  # a variation the engine did not give is computed in _compose_answer, never one it gave
            if name in row:
                out[name] = row[name]
        return out

    rows = [renamed(row) for row in found]
    if not part["regrouped"]:
        return [{key: row.get(key) for key in [*columns, *measures, *extra] if key in row or key not in extra} for row in rows]
    parts = {name: item.get("parts") for name, item in engine["measures"].items()}
    return _regroup(rows, columns, query["measures"], measures, parts)


def _compose_answer(plan: dict, answers: list) -> dict:
    """The rows of each simple query of the plan, in order -> the answer of the components: `{"contract", "columns",
    "rows", "meta"}`. Or `{"period"}` after the queries of the first and last days: plan again with it."""
    spec, engine, asked = plan["spec"], plan["engine"], plan["asked"]
    if "parts" not in plan:
        days = sorted(day for rows in answers for row in (rows if isinstance(rows, list) else []) if (day := _as_day(row.get(engine["time_column"]))) is not None)
        return {"period": (days[0].isoformat(), days[-1].isoformat()) if days else None}
    measures, dimensions = asked["measures"], asked["dimensions"]
    rows = _sort_rows(_read_rows(plan, plan["parts"][0], answers[0]), plan["sort_order"], plan["ascending"])[: spec.get("limit") or None]

    def described(name: str) -> dict:
        return engine["measures"].get(name) or (engine.get("dimensions") or {}).get(name) or {}

    bins = spec.get("bins") or {}

    def column(name: str, measure: bool = False) -> dict:
        """A column of the answer: its label and format from the engine; `bin_width` on the dimension cut into bins."""
        item = described(name) if name != DATE else {}
        out: dict[str, Any] = {"name": name}
        if item.get("label"):
            out["label"] = item["label"]
        if measure and item.get("format"):
            out["format"] = item["format"]
        if name in bins:
            out["bin_width"] = bins[name]
        return out

    columns = [*(column(name) for name in plan["columns"]), *(column(name, measure=True) for name in measures)]
    if plan["comparing"]:
        before = _read_rows(plan, plan["parts"][1], answers[1]) if len(plan["parts"]) > 1 else []
        if len(plan["parts"]) > 2:  # the measures that cannot be added up, on the days compared with several days
            merged = plan["parts"][2:]
            whole = merged[0]["query"]["measures"]
            days = {part["day"].isoformat() for part in merged}
            values = {_key(row, plan["columns"]): row for index, part in enumerate(merged) for row in _read_rows(plan, part, answers[index + 2])}
            for row in before:
                if row.get(DATE) in days:
                    value = values.get(_key(row, plan["columns"]), {})
                    for name in whole:
                        row[name] = value.get(name)
        columns += _join_comparison(rows, before, plan["columns"], measures)
    elif asked["native_comparison"] and measures:
        for row in rows:  # the engine gave <measure>_prev: the variation, when it did not. One it gave is kept as it
            for name in measures:  # is, even null: it may be computed on another base (a like-for-like comparison)
                if f"{name}_variation" not in row:
                    row[f"{name}_variation"] = _variation(row[name], row.get(f"{name}_prev"))
        columns += _role_columns(measures)
    return {"contract": CONTRACT, "columns": columns,
            "rows": [{key: _plain(value) for key, value in row.items()} for row in rows], "meta": {}}


def _answer_query(spec: dict, engine: dict, run: Callable[[dict], list]) -> dict:
    """`_plan_queries` and `_compose_answer` around `run(simple_query)`, which returns its rows. The queries of a
    plan run one after the other, in order."""
    plan = _plan_queries(spec, engine)
    while True:
        answer = _compose_answer(plan, [run(query) for query in plan["queries"]])
        if "period" not in answer:
            return answer
        plan = _plan_queries(spec, engine, answer["period"])




class EngineLayer:
    """The layer of the engines for a connector of yours: it asks your engine simple queries and makes the answer of
    the components from their rows. Its arguments describe the engine, as the layer reads it:

    - `name`: the name of the engine, in its messages; `time_column`: the column of the time in its rows (the
      answer has the periods in the column `date`, whatever this name);
    - `measures`: `{name: {"parts", "label", "format"}}`, `parts` being `{"add": "sum" | "min" | "max"}`,
      `{"ratio": [numerator, denominator]}` or None (never added up again: a distinct count);
    - `dimensions`: `{name: {"label"}}`; and optionally `row_limit`, `ratio_hint`, `native` (`{"comparisons",
      "bins"}` the engine answers itself) and `values_measure` (for an engine that cannot ask without a measure).

    Guide: https://unytics.io/bi-components/guides/write-a-connector/
    Extension points: none; your engine gives `run(simple_query)`, or runs the queries of `plan` itself."""

    def __init__(self, *, time_column: str, measures: dict[str, dict], dimensions: dict[str, dict] | None = None,
                 row_limit: int | None = None, ratio_hint: str | None = None, native: dict | None = None,
                 values_measure: str | None = None, name: str | None = None) -> None:
        if not isinstance(time_column, str) or not isinstance(measures, dict):
            raise TypeError("EngineLayer needs time_column (a name) and measures ({name: {parts, label, format}})")
        given = {"name": name, "time_column": time_column, "measures": measures, "dimensions": dimensions,
                 "row_limit": row_limit, "ratio_hint": ratio_hint, "native": native, "values_measure": values_measure}
        self._engine = {key: value for key, value in given.items() if value is not None}

    def query(self, spec: dict, run: Callable[[dict], list]) -> dict:
        """The answer of a query of the components (`spec`, checked, the rights of the viewer applied: the layer
        trusts it): `{"contract", "columns", "rows", "meta"}`. `run(simple_query)` returns the rows of one simple query; the queries of a
        plan run one after the other, in order."""
        return _answer_query(spec, self._engine, run)

    def plan(self, spec: dict, period: Any = _UNSET) -> dict:
        """The simple queries that answer a query of the components: `{"queries", ...}`, for `compose` with their
        rows. Raises `QueryError` for a query the engine cannot answer, before any query. `period`: the first and
        last days of the data, given back by `compose` after a plan of `first_day` and `last_day` queries (a
        comparison without `date_range`); None when there is no data."""
        return _plan_queries(spec, self._engine, period)

    def compose(self, plan: dict, rows: list) -> dict:
        """The rows of each simple query of `plan`, in order -> the answer of the components: `{"contract", "columns", "rows", "meta"}`. Or
        `{"period"}` after the queries of the first and last days: `plan(spec, period)` again with it."""
        return _compose_answer(plan, rows)
