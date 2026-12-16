"""The query of a component, checked: a port of `sanitizeSpec`, `sanitizeFilters`, `sanitizeDateRange` and
`restrictFilters` of `src/connectors/host-bridge.js`.

A page runs in the browser of a visitor: what it sends is untrusted, whoever wrote the page. `sanitize_spec`
rebuilds a clean query from it, `restrict_filters` applies the rights of the user. Both refuse with a
`QueryError`, whose message is the one of the JavaScript.

The functions come in the order of the JavaScript file, with its comments, so the two can be read side by side.
The cases of `tests/fixtures/validate_spec.json` and `filters.json` run in both languages.
"""

from __future__ import annotations

import copy
import math
from typing import Any, Callable, Iterable

from ._js import as_list, fail, is_integer, is_number, length, pattern, same, text, truthy
from ._rights import checked_rights, refuse_unknown_rights
from .answer import DATE as DATE_COLUMN, check_date_name
from .contract import CONTRACT, _check_query_contract

__all__ = ["sanitize_spec", "restrict_filters"]

DATE = pattern(r"\d{4}-\d{2}-\d{2}")
IDENTIFIER = pattern(r"\w{1,100}")
GRANULARITIES = ["day", "week", "month", "quarter", "year"]
COMPARISONS = ["yoy", "mom", "prev_period", "yoy_364"]  # the methods of bi_components.comparisons

# Everything coming from the page is bounded: a value the server stores, logs or forwards
# must not be usable to carry large amounts of data out of the dashboard.
MAX_TEXT = 256


def _is_primitive(value: Any) -> bool:
    return is_number(value) or isinstance(value, bool) or (isinstance(value, str) and length(value) <= MAX_TEXT)


# A filter is a value, a list of values, or a condition: a dict with exactly one key, the operator (a port of
# `isCondition` in src/query_spec.js).
#   {"between": [10, 100]}   from 10 to 100, both included. One end may be None: [10, None] is "at least 10".
#                            Two numbers, or two "YYYY-MM-DD" days.
#   {"contains": "dup"}      the text contains this, ignoring case. 1 to 256 characters.
def _is_condition(value: Any) -> bool:
    """Whether a filter value is a condition, within its limits."""
    if not isinstance(value, dict) or len(value) != 1:
        return False
    [(key, argument)] = value.items()
    if key == "contains":
        return isinstance(argument, str) and 1 <= length(argument) <= MAX_TEXT
    if key == "between":
        if not isinstance(argument, list) or len(argument) != 2:
            return False

        def kind(end: Any) -> str | None:
            if end is None:
                return None
            if is_number(end) and math.isfinite(end):
                return "number"
            if isinstance(end, str) and DATE.fullmatch(end):
                return "day"
            return "other"

        kinds = [one for one in map(kind, argument) if one is not None]
        return bool(kinds) and "other" not in kinds and len(set(kinds)) == 1
    return False


# Does a value pass a condition? Numbers are compared as numbers, days as days, a text without its case.
def _satisfies(value: Any, condition: dict) -> bool:
    if "contains" in condition:
        return (isinstance(value, (str, bool)) or is_number(value)) and condition["contains"].lower() in text(value).lower()
    start, end = condition["between"]
    day = isinstance(start if start is not None else end, str)
    comparable = isinstance(value, str) and DATE.fullmatch(value) if day else is_number(value) and math.isfinite(value)
    return bool(comparable) and (start is None or value >= start) and (end is None or value <= end)


def _names(value: Any, allowed: list[str] | None, label: str, *, nullable: bool = True) -> list[str] | None:
    if value is None:
        return None if nullable else fail(f"{label} is required")
    if not isinstance(value, list) or len(value) > 50 or any(not isinstance(name, str) for name in value):
        fail(f"{label} must be a list of strings")
    for name in value:
        if allowed and name not in allowed:
            fail(f"Unknown {label}: {name}")
    return list(value) if value else (None if nullable else fail(f"{label} is required"))


def _one_of(value: Any, allowed: list[str], label: str) -> str | None:
    if value is None or value == "":
        return None
    return value if isinstance(value, str) and value in allowed else fail(f"Invalid {label}: {text(value)[:50]}")


def _sanitize_filters(filters: Any) -> dict[str, Any] | None:
    """The filters of a query, checked: `{dimension: value, list of values or condition}`, or None when there is none."""
    if filters is None:
        return None
    if not isinstance(filters, dict):
        fail("filters must be an object")
    clean = {}
    if len(filters) > 100:
        fail("Too many filters")
    for dimension, value in filters.items():
        if not isinstance(dimension, str) or not dimension or length(dimension) > 200:
            fail(f"Invalid filter dimension: {text(dimension)[:50]}")
        # A condition: {"between": [a, b]} or {"contains": "text"}, rebuilt from its parts (see is_condition)
        if _is_condition(value):
            clean[dimension] = {"between": list(value["between"])} if "between" in value else {"contains": value["contains"]}
            continue
        values = value if isinstance(value, list) else [value]
        if len(values) > 1000 or not all(_is_primitive(item) for item in values):
            fail(f"Filter values must be primitives of at most {MAX_TEXT} characters (dimension {dimension})")
        clean[dimension] = list(value) if isinstance(value, list) else value
    return clean or None


# Row-level security: restricts the filters asked by the page to what the user may see.
# On a dimension the user is limited on, the asked values are intersected with the allowed ones,
# so a click on one allowed value still narrows the result (it is not overwritten by the whole list).
# Asking only for values outside the allowed ones is an access error.
# A condition ({"between"}, {"contains"}) on such a dimension is evaluated here, against the allowed values, and
# replaced by those that pass: it never reaches rows outside the scope, and the server sees a plain list there.
# A user allowed nothing on a dimension (empty list) is refused: the function never returns an empty filter.
#   restrict_filters({"store_code": "M001"}, {"store_code": ["M001", "M002"]})  ->  {"store_code": "M001"}
#   restrict_filters({"amount": {"between": [10, 50]}}, {"amount": [5, 20, 40, 90]})  ->  {"amount": [20, 40]}
def restrict_filters(filters: dict[str, Any] | None, rights: Any,
                     *, dimensions: Iterable[str] | None = None) -> dict[str, Any]:
    """The filters asked, restricted to what the user may see (`rights`: `{dimension: allowed values}`; None or
    `{}`: every row).

    Raises `QueryError` ("Access denied: ...") when nothing asked is allowed, or when nothing is allowed. With
    `dimensions` (the names your engine knows), a right on any other name is refused too: fail closed, a typo in the
    rights never reads every row."""
    rights = checked_rights(rights)
    if dimensions is not None:
        refuse_unknown_rights(rights, dimensions)
    restricted = dict(filters or {})
    for dimension, allowed_values in (rights or {}).items():
        allowed = as_list(allowed_values)
        if not allowed:
            # An empty scope means "nothing", never "no restriction": an empty filter would be ignored downstream.
            fail(f"Access denied: no access to any {dimension}")
        asked = restricted.get(dimension)
        if asked is None or (isinstance(asked, list) and not asked):
            restricted[dimension] = allowed if isinstance(allowed_values, (list, tuple, set, frozenset)) else allowed_values
            continue
        condition = _is_condition(asked)
        if condition:
            kept = [value for value in allowed if _satisfies(value, asked)]
        else:
            kept = [value for value in as_list(asked) if any(same(value, one) for one in allowed)]
        if not kept:
            fail(f"Access denied: no access to the requested {dimension}")
        restricted[dimension] = kept if (isinstance(asked, list) or condition) and len(kept) > 1 else kept[0]
    return restricted


def _sanitize_date_range(date_range: Any) -> list[str] | None:
    """The period of a query, checked: `["YYYY-MM-DD", "YYYY-MM-DD"]`, or None."""
    if date_range is None:
        return None
    valid = isinstance(date_range, list) and len(date_range) == 2 and all(isinstance(date, str) and DATE.fullmatch(date) for date in date_range)
    return [date_range[0], date_range[1]] if valid else fail('date_range must be ["YYYY-MM-DD", "YYYY-MM-DD"]')


def _sanitize_limit(limit: Any, max_limit: int) -> int | None:
    if limit is None:
        return None
    return int(limit) if is_integer(limit) and 0 < limit <= max_limit else fail("Invalid limit")


# `spec.params` is the extension point of a QuerySpec (`param-*` attributes of the components).
# The library does not know what they mean: they are kept only if the application gives `sanitize_params`,
# a function returning the clean params (or raising). Without it they are dropped.
def _sanitize_params(params: Any, sanitize_params: Callable[[dict], dict | None] | None) -> dict[str, Any]:
    if params is None or not sanitize_params:
        return {}
    if not isinstance(params, dict):
        fail("params must be an object")
    clean = sanitize_params(dict(params))
    return {"params": clean} if clean else {}


def _check_date_name(spec: dict) -> None:
    """`check_date_name` of bi_components.answer (`date` taken by a name of a time series), as a `QueryError`."""
    try:
        check_date_name(spec)
    except ValueError as error:
        fail(str(error))


# Rebuilds a clean QuerySpec from an untrusted message. Unknown keys are dropped: a page cannot
# add arguments to the query. What depends on the user (rights, cache keys...) is added by
# the code that calls this function, which is yours.
def sanitize_spec(
    raw: Any,
    *,
    max_limit: int = 10000,
    comparisons: list[str] | None = None,
    values_measure: str | None = None,
    sanitize_params: Callable[[dict], dict | None] | None = None,
    state: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """A clean query, rebuilt from what a page sent (`sanitizeSpec` of the JavaScript): a new dict, never the one
    given. Raises `QueryError` when it is refused.

    The query says its `contract` (`bi_components.contract.CONTRACT`, 2): one of another contract, or of none, is
    refused first, with a message naming both and what to load. The result keeps it, then has a `mode`, and the
    fields of that mode:

    - `"semantic"`: names of measures and dimensions. Their shape is checked; which ones exist is for you to say.
    - `"table"`: SQL expressions on a table. The obvious checks are made (see `check_table_spec` without tables); give
      `compile_sql` the tables and columns it may read.
    - `"named"`: a query you define, by its name. You decide which names exist.

    - `max_limit`: the biggest `limit` accepted.
    - `comparisons`: the values of `period_comparison_method` you know (`yoy`, `mom`, `prev_period`, `yoy_364` by default).
    - `values_measure`: the measure to add to a query asking for the values of a dimension (`<value-filter>`),
      for an engine that cannot run a query without one.
    - `sanitize_params`: a function that gets the `param-*` attributes and returns those to keep (or raises).
      Without it they are dropped.
    - `state`: for a named query, the selection it gets: `{"filters": ..., "date_range": ...}`. In JavaScript
      it is the one the Host holds. A server holds none: without `state`, the selection sent with the name is
      checked and kept.
    """
    max_limit = max_limit or 10000
    if isinstance(raw, str):
        # dashboard.query('region_profile'): short for a named query, of the contract of the message that carried it
        raw = {"contract": CONTRACT, "mode": "named", "name": raw}
    if not isinstance(raw, dict):
        fail("Invalid query spec")
    contract = _check_query_contract(raw)

    if raw.get("mode") == "named":
        # A query the application defines, by its name: you know which exist. It gets the selection of the
        # viewer as `state` gives it (already checked), or as the page sent it (checked here).
        name = raw.get("name")
        if not isinstance(name, str) or not IDENTIFIER.fullmatch(name):
            fail(f"Invalid named query: {text(name, 'name' not in raw)[:50]}")
        if state is None:
            filters = _sanitize_filters(raw.get("filters"))
            date_range = _sanitize_date_range(raw.get("date_range"))
        else:
            filters = copy.deepcopy(state.get("filters")) or None
            date_range = state.get("date_range") or state.get("dateRange")
            date_range = list(date_range) if date_range else None
        return {
            "contract": contract,
            "mode": "named",
            "name": name,
            "filters": filters,
            "date_range": date_range,
            **_sanitize_params(raw.get("params"), sanitize_params),
        }

    if raw.get("mode") == "table":
        from .sql import _validate_bins, check_table_spec  # sql.py imports this module's errors

        # SQL expressions on a table. Refuse them if your engine does not take them.
        spec = {
            "contract": contract,
            "mode": "table",
            "table": raw["table"] if isinstance(raw.get("table"), str) else fail("Invalid table"),
            "measures": _names(raw.get("measures"), None, "measures") or [],
            "dimensions": _names(raw.get("dimensions"), None, "dimensions") or [],
            "breakdown": raw["breakdown"] if isinstance(raw.get("breakdown"), str) else None,
            "attributes": _names(raw.get("attributes"), None, "attributes") or [],
            "filters": _sanitize_filters(raw.get("filters")) or {},
            "date_range": _sanitize_date_range(raw.get("date_range")),
            "sort_by": raw["sort_by"] if isinstance(raw.get("sort_by"), str) else None,
            "sort_ascending": raw.get("sort_ascending") is True,
            "limit": _sanitize_limit(raw.get("limit"), max_limit),
        }
        # time="month" with table: the engine truncates the date column of the table
        date_granularity = _one_of(raw.get("date_granularity"), GRANULARITIES, "date_granularity")
        if date_granularity:
            spec["date_granularity"] = date_granularity
        # date-column="..." of the component: the column the period, the time series and the comparisons apply to,
        # when it is not the one you know for the table. A column name only, never an expression: which columns
        # exist is for you to say (`compile_sql(spec, tables=...)` checks it).
        date_column = raw.get("date_column")
        if date_column is not None and date_column != "":
            if not isinstance(date_column, str) or not IDENTIFIER.fullmatch(date_column):
                fail(f"Invalid date_column: {text(date_column)[:50]}")
            spec["date_column"] = date_column
        if "breakdown_limit" in raw:
            spec["breakdown_limit"] = _sanitize_limit(raw["breakdown_limit"], 100)
        if raw.get("normalized") is True:
            spec["normalized"] = True
        # A histogram: one dimension cut into bins of a width above 0 (_validate_bins)
        if raw.get("bins") is not None:
            spec["bins"] = _validate_bins(raw["bins"], spec["dimensions"])
        if truthy(raw.get("where")):
            fail('Raw "where" clauses are not allowed from an iframe')
        spec.update(_sanitize_params(raw.get("params"), sanitize_params))
        # Obvious checks only: a plain table name, one expression each, no statement or unsafe function.
        # Which table and columns exist, and who may read them, is for you to say: `compile_sql(spec, tables=...)`.
        return check_table_spec(spec)

    if raw.get("mode") != "semantic":
        fail(f"Unsupported query mode: {text(raw.get('mode'), 'mode' not in raw)[:50]}")
    from .sql import _validate_bins

    # Names are checked for their shape only: which ones exist is for your engine to say.
    dimensions = _names(raw.get("dimensions"), None, "dimensions")
    measures = _names(raw.get("measures"), None, "measures") or []
    if not measures:
        # No measure but a dimension: "which values does this dimension have?" (asked by <value-filter>).
        # `values_measure` names the measure to use for engines that cannot run a query without one.
        if not dimensions:
            fail("measures is required")
        measures = [values_measure] if values_measure else []
    attributes = _names(raw.get("attributes"), None, "attributes")
    date_granularity = _one_of(raw.get("date_granularity"), GRANULARITIES, "date_granularity")
    # A time series has its periods in the column `date` of the answer, which it can be sorted on: so no dimension,
    # attribute or measure of it may be named date.
    _check_date_name({"date_granularity": date_granularity, "measures": measures, "dimensions": dimensions, "attributes": attributes})
    sortable = [*measures, *(dimensions or []), *(attributes or []), *([DATE_COLUMN] if date_granularity else [])]
    return {
        "contract": contract,
        "mode": "semantic",
        "measures": measures,
        "dimensions": dimensions,
        "attributes": attributes,
        "date_granularity": date_granularity,
        "date_range": _sanitize_date_range(raw.get("date_range")),
        "filters": _sanitize_filters(raw.get("filters")),
        "period_comparison_method": _one_of(raw.get("period_comparison_method"), comparisons or COMPARISONS, "period_comparison_method"),
        "sort_by": _one_of(raw.get("sort_by"), sortable, "sort_by"),
        "sort_ascending": raw.get("sort_ascending") is True,
        "limit": _sanitize_limit(raw.get("limit"), max_limit),
        # A histogram: one dimension cut into bins, by an engine that says so with `bin_width` on its column
        **({"bins": _validate_bins(raw["bins"], dimensions)} if raw.get("bins") is not None else {}),
        **_sanitize_params(raw.get("params"), sanitize_params),
    }
