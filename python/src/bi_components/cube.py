"""Cube, the semantic layer, answering the queries of the components.

    from bi_components.cube import cube_engine

    engine = cube_engine("http://localhost:4000", api_secret=os.environ["CUBEJS_API_SECRET"])
    engine.query(spec, row_level_filters={"country": ["France"]})  # {"rows": [...], "meta": {...}}
    engine.capabilities                                            # the answer to {"mode": "capabilities"}

No dependency: the engine calls the REST API of Cube (`/cubejs-api/v1/meta` and `/load`) with the standard
library. The measures of the components are the measures of Cube, its dimensions are theirs (`orders.country`
is `country` when no other member has that name), and one time dimension of Cube is the time column.

A query from a page is checked as the measures engine checks it (`validate_spec`, the names read from `/meta`,
`restrict_filters`), then written as a Cube query: members, `filters`, `timeDimensions`, `order`, `limit`. Filter
values are values of Cube filters, which Cube binds as parameters: the page never writes SQL. What Cube refuses
comes back as a `QueryError`, with its message.

A comparison (`period_comparison_method`) is a second query on the period before, joined in Python, as the
MetricFlow engine does. Cube's own `compareDateRange` gives the rows of two periods but does not move one
onto the other. See https://unytics.io/bi-components/guides/cube/
"""

from __future__ import annotations

import base64
import calendar
import datetime
import functools
import hashlib
import hmac
import json
import logging
import math
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Callable, Iterable

from ._js import QueryError, fail
from .batch import plain
from .contract import COMPARISON_LABELS, CONTRACT, is_capabilities_query
from .measures import NAME, PARAM_TYPES, measures_text, sanitize_params
from .spec import restrict_filters, validate_spec

__all__ = ["CubeEngine", "cube_engine", "http_transport", "QUERY_KEYS"]

log = logging.getLogger("bi_components")

QUERY_KEYS = {
    "mode", "metrics", "dimensions", "attributes", "date_granularity", "date_range", "filters",
    "period_comparison_method", "sort_by", "sort_ascending", "limit", "params", "options", "bins",
}
COMPARISONS = ["yoy", "mom", "prev_period"]
# Aggregations of Cube whose results can be added up again: a total of daily totals, the smallest of daily minimums
ADDITIVE = {"sum": "sum", "count": "sum", "min": "min", "max": "max"}
# Cube answers "Continue wait" while a query runs: asked again after this many seconds
CONTINUE_WAIT = 0.5

Transport = Callable[[str, "dict | None", dict], dict]


# ---------------------------------------------------------------------------------------------- HTTP

def _api_url(url: str) -> str:
    """The base of the REST API: `http://localhost:4000`, `.../cubejs-api` and `.../cubejs-api/v1` all give
    `http://localhost:4000/cubejs-api/v1`."""
    url = url.rstrip("/")
    if url.endswith("/v1"):
        return url
    if url.endswith("/cubejs-api"):
        return url + "/v1"
    return url + "/cubejs-api/v1"


def http_transport(url: str, timeout: float = 30) -> Transport:
    """Calls the REST API of Cube at `url` with urllib: `transport(path, query, headers)` returns the JSON
    Cube answers. `path` is `meta` or `load`; `query` is the Cube query of `load`.

    An error of Cube (a 4xx with `{"error"}`) is returned as it is, for the engine to read."""
    base = _api_url(url)

    def transport(path: str, query: dict | None, headers: dict) -> dict:
        data = None
        request_headers = {"Accept": "application/json", **headers}
        if query is not None:
            data = json.dumps({"query": query}).encode("utf-8")
            request_headers["Content-Type"] = "application/json"
        request = urllib.request.Request(f"{base}/{path}", data=data, headers=request_headers, method="POST" if data else "GET")
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                return json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as error:
            body = error.read().decode("utf-8", "replace")
            try:
                answer = json.loads(body)
            except ValueError:
                answer = None
            if isinstance(answer, dict) and "error" in answer:
                return answer
            raise ConnectionError(f"Cube answered {error.code} to {path}: {body[:200]}") from None

    return transport


def _jwt(secret: str, claims: dict) -> str:
    """A JSON Web Token signed with HS256, as Cube checks them with `CUBEJS_API_SECRET`."""

    def part(data: bytes) -> str:
        return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")

    head = part(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
    body = part(json.dumps(claims, separators=(",", ":"), default=str).encode())
    signature = hmac.new(secret.encode("utf-8"), f"{head}.{body}".encode("ascii"), hashlib.sha256).digest()
    return f"{head}.{body}.{part(signature)}"


def cube_engine(url: str = "http://localhost:4000", **options: Any) -> "CubeEngine":
    """An engine answering the semantic queries of the components with Cube.

    - `url`: the Cube server (`http://localhost:4000`), or its REST API (`.../cubejs-api/v1`).
    - The other options are those of `CubeEngine`: `api_secret` or `token`, `time_dimension`, `params`..."""
    return CubeEngine(url, **options)


# ---------------------------------------------------------------------------------------------- dates

def _add_months(day: datetime.date, months: int) -> datetime.date:
    """`day` moved by whole months, on the last day of the month when it has fewer days: 2024-02-29 plus a
    year is 2025-02-28, as in DuckDB."""
    index = day.year * 12 + day.month - 1 + months
    year, month = divmod(index, 12)
    return day.replace(year=year, month=month + 1, day=min(day.day, calendar.monthrange(year, month + 1)[1]))


def _shift(comparison: str, days: int) -> Callable[[datetime.date, int], datetime.date]:
    """How a day of the period before is moved onto the current period (`sign` 1), or back (`sign` -1)."""
    if comparison == "yoy":
        return lambda day, sign: _add_months(day, 12 * sign)
    if comparison == "mom":
        return lambda day, sign: _add_months(day, sign)
    return lambda day, sign: day + datetime.timedelta(days=days * sign)


def _truncate(day: datetime.date, granularity: str | None) -> datetime.date:
    """The first day of the period of a day, as Cube and DuckDB write it (weeks start on Monday)."""
    if granularity == "week":
        return day - datetime.timedelta(days=day.weekday())
    if granularity == "month":
        return day.replace(day=1)
    if granularity == "quarter":
        return day.replace(month=3 * ((day.month - 1) // 3) + 1, day=1)
    if granularity == "year":
        return day.replace(month=1, day=1)
    return day


def _as_day(value: Any) -> datetime.date | None:
    """A day of Cube (`2026-03-01T00:00:00.000`) as a date."""
    if isinstance(value, datetime.datetime):
        return value.date()
    if isinstance(value, datetime.date):
        return value
    if isinstance(value, str) and len(value) >= 10:
        return datetime.date.fromisoformat(value[:10])
    return None


def _days_before(start: datetime.date, end: datetime.date, shift: Callable) -> tuple[datetime.date, datetime.date]:
    """The days whose shifted day falls in [start, end]: the period before. Moving by months is not exact at
    the end of a month, so both ends are moved one day at a time until they are."""
    one = datetime.timedelta(days=1)
    first, last = shift(start, -1), shift(end, -1)
    while shift(first, 1) < start:
        first += one
    while shift(first - one, 1) >= start:
        first -= one
    while shift(last, 1) > end:
        last -= one
    while shift(last + one, 1) <= end:
        last += one
    return first, last


def _aligned(comparison: str, granularity: str | None, days: int) -> bool:
    """Whether the periods of the period before, moved by the comparison, are periods of the current one:
    then Cube can group the period before at the same granularity. A month moved by a year is a month; a
    week moved by a year is not a week."""
    if granularity in (None, "day"):
        return True
    if comparison == "yoy":
        return granularity in ("month", "quarter", "year")
    if comparison == "mom":
        return granularity == "month"
    return granularity == "week" and days % 7 == 0


def _filter_text(item: Any) -> str:
    """A filter value as the text Cube takes, written as JavaScript writes it (`_filter_values` of the
    measures engine)."""
    if isinstance(item, bool):
        return "true" if item else "false"
    if isinstance(item, float) and item.is_integer():
        return str(int(item))
    return str(item)


# ---------------------------------------------------------------------------------------------- the engine

class CubeEngine:
    """Answers the semantic queries of the components with Cube. Build it with `cube_engine`.

    - `api_secret`: the `CUBEJS_API_SECRET` of the Cube server. The engine signs a short token for each
      request, with `security_context` (and the one given to `query`) as its claims: what Cube's
      `query_rewrite` and `access_policy` read. Or give `token`, a token you signed.
    - `time_dimension`: the Cube time dimension of the time series and periods (`orders.order_date`). By
      default the only time dimension of `/meta`; with several, name one.
    - `time_column`: the name of the time column for the components: `"date"` by default.
    - `cubes`: the cubes and views to read from `/meta` (all by default).
    - `measures`, `dimensions`: `{name: Cube member}` to choose the names of the components yourself. By
      default, each measure and dimension by its short name when no other member has it (`country`), else
      as `cube__member` (`orders__country`).
    - `params`: the `param-*` the engine reads, `{name: {type, filters, label, description}}`, where `filters`
      are Cube filters. `"{value}"` in their `values` is the value of the param.
    - `named_queries`: `{name: semantic query}`, as for the measures engine.
    - `row_limit`: the most rows asked from Cube for one query (50,000, Cube's default maximum). A query
      that reaches it is refused rather than cut.
    - `transport`: a function `(path, query, headers) -> answer`, to call Cube another way (or a recording, in
      tests). By default urllib, with `timeout` seconds.
    """

    def __init__(
        self,
        url: str = "http://localhost:4000",
        *,
        api_secret: str | None = None,
        token: str | None = None,
        security_context: dict | None = None,
        time_dimension: str | None = None,
        time_column: str = "date",
        cubes: Iterable[str] | None = None,
        measures: dict[str, str] | None = None,
        dimensions: dict[str, str] | None = None,
        params: dict | None = None,
        named_queries: dict | None = None,
        max_limit: int = 10_000,
        row_limit: int = 50_000,
        timeout: float = 30,
        transport: Transport | None = None,
    ):
        self.url = url
        self.api_secret = api_secret
        self.token = token
        self.security_context = dict(security_context or {})
        self.time_column = time_column
        self.max_limit = max_limit
        self.row_limit = row_limit
        self.timeout = timeout
        self.named_queries = named_queries or {}
        self.transport = transport or http_transport(url, timeout)
        self._time_dimension = time_dimension
        self._cubes = set(cubes) if cubes is not None else None
        self._chosen = (measures, dimensions)
        self.params = self._check_params(params or {})
        self._meta: dict | None = None

    # ------------------------------------------------------------------------------------- calling Cube

    def _headers(self, security_context: dict | None) -> dict:
        if self.api_secret:
            now = int(time.time())
            claims = {**self.security_context, **(security_context or {}), "iat": now, "exp": now + 300}
            return {"Authorization": _jwt(self.api_secret, claims)}
        if self.token:
            return {"Authorization": self.token}
        return {}

    def _call(self, path: str, query: dict | None = None, security_context: dict | None = None) -> dict:
        """One call to Cube. "Continue wait" (a query still running) is asked again until `timeout`."""
        deadline = time.monotonic() + self.timeout
        while True:
            answer = self.transport(path, query, self._headers(security_context))
            error = answer.get("error") if isinstance(answer, dict) else "not JSON"
            if error is None:
                return answer
            if error == "Continue wait" and time.monotonic() < deadline:
                time.sleep(CONTINUE_WAIT)
                continue
            message = error if isinstance(error, str) else json.dumps(error)
            log.info("Cube refused a query: %s %s", message, json.dumps(query)[:500] if query else "")
            raise QueryError(f"Cube cannot answer this query: {message[:300]}")

    # ------------------------------------------------------------------------------------- /meta

    def refresh(self) -> None:
        """Reads `/meta` again: after a change of the data model."""
        self._meta = None
        self._read_meta()

    def _read_meta(self) -> None:
        if self._meta is not None:
            return
        meta = self._call("meta", None)
        measures: dict[str, dict] = {}
        dimensions: dict[str, dict] = {}
        times: list[str] = []
        for cube in meta.get("cubes") or []:
            if self._cubes is not None and cube.get("name") not in self._cubes:
                continue
            if cube.get("isVisible") is False or cube.get("public") is False:
                continue
            for item in cube.get("measures") or []:
                if item.get("isVisible") is not False and item.get("public") is not False:
                    measures[item["name"]] = item
            for item in cube.get("dimensions") or []:
                if item.get("isVisible") is False or item.get("public") is False:
                    continue
                if item.get("type") == "time":
                    times.append(item["name"])
                else:
                    dimensions[item["name"]] = item
        time_dimension = self._time_dimension
        if time_dimension is None and len(times) == 1:
            time_dimension = times[0]
        if time_dimension is not None and time_dimension not in times:
            raise ValueError(f"time_dimension: {time_dimension} is no time dimension of Cube ({', '.join(times) or 'none'})")

        chosen_measures, chosen_dimensions = self._chosen
        short = {}
        for full in [*measures, *dimensions]:
            short[full.rsplit(".", 1)[-1]] = short.get(full.rsplit(".", 1)[-1], 0) + 1

        def names(members: dict[str, dict], chosen: dict[str, str] | None, label: str) -> dict[str, str]:
            if chosen is not None:
                for name, full in chosen.items():
                    if full not in members:
                        raise ValueError(f"{label}: {full} is not a {label[:-1]} of Cube")
                    if not NAME.fullmatch(name):
                        raise ValueError(f"{label}: {name} is not a name the components can use")
                return dict(chosen)
            out = {}
            for full in members:
                name = full.rsplit(".", 1)[-1]
                if short[name] != 1 or name == self.time_column or not NAME.fullmatch(name):
                    name = full.replace(".", "__")
                out[name] = full
            return out

        measure_names = names(measures, chosen_measures, "measures")
        dimension_names = names(dimensions, chosen_dimensions, "dimensions")
        clash = set(measure_names) & set(dimension_names) | ({self.time_column} & (set(measure_names) | set(dimension_names)))
        if clash:
            raise ValueError(f"{', '.join(sorted(clash))}: the name of a measure, of a dimension or of the time column twice")

        self.metrics = {}
        for name, full in measure_names.items():
            item = measures[full]
            info = item.get("meta") if isinstance(item.get("meta"), dict) else {}
            self.metrics[name] = {
                "name": name,
                "member": full,
                "label": item.get("shortTitle") or item.get("title"),
                "description": (item.get("description") or "").strip() or None,
                "format": info.get("format") if isinstance(info.get("format"), str) else None,
                "synonyms": [word for word in info.get("synonyms") or [] if isinstance(word, str) and NAME.fullmatch(word)] or None,
                "integer": item.get("aggType") in ("count", "countDistinct", "countDistinctApprox"),
            }
        by_member = {item["member"]: name for name, item in self.metrics.items()}
        for name, full in measure_names.items():
            self.metrics[name]["parts"] = self._parts(measures[full], measures, by_member)
        self.dimensions = {}
        for name, full in dimension_names.items():
            item = dimensions[full]
            info = item.get("meta") if isinstance(item.get("meta"), dict) else {}
            self.dimensions[name] = {
                "name": name,
                "member": full,
                "type": item.get("type"),
                "label": item.get("shortTitle") or item.get("title"),
                "description": (item.get("description") or "").strip() or None,
                "synonyms": [word for word in info.get("synonyms") or [] if isinstance(word, str) and NAME.fullmatch(word)] or None,
            }
        self.time_dimension = time_dimension
        self._meta = meta

    @staticmethod
    def _parts(item: dict, measures: dict[str, dict], by_member: dict[str, str]) -> dict | None:
        """How to add the measure up again from daily rows, or None when it cannot be: a total of an additive
        aggregate (`{"add": "sum"}`), or a ratio of two of them, named in `meta.ratio` (`{"ratio": [a, b]}`).

        `/meta` says how a measure aggregates (`aggType`), not what a `number` measure computes: a ratio is
        declared in its `meta`, with the names of two additive measures of the same cube."""

        def additive(member: dict | None) -> str | None:
            if member is None or member.get("cumulative") or member.get("cumulativeTotal"):
                return None
            return ADDITIVE.get(member.get("aggType"))

        how = additive(item)
        if how:
            return {"add": how}
        ratio = (item.get("meta") or {}).get("ratio") if isinstance(item.get("meta"), dict) else None
        if item.get("aggType") == "number" and isinstance(ratio, list) and len(ratio) == 2 and all(isinstance(part, str) for part in ratio):
            cube = item["name"].rsplit(".", 1)[0]
            members = [part if "." in part else f"{cube}.{part}" for part in ratio]
            if all(additive(measures.get(member)) and member in by_member for member in members):
                return {"ratio": [by_member[member] for member in members]}
        return None

    def _check_params(self, params: dict) -> dict[str, dict]:
        if not isinstance(params, dict):
            raise TypeError("params is {name: {type, filters, label, description}}")
        for name, item in params.items():
            kind = item.get("type") if isinstance(item, dict) else None
            if not (isinstance(name, str) and NAME.fullmatch(name)) or not (kind in PARAM_TYPES or (isinstance(kind, list) and kind)):
                raise TypeError(f"param {name}: {{type: boolean, string, number or a list of values, filters: Cube filters}}")
            filters = item.get("filters")
            if not (isinstance(filters, list) and filters and all(isinstance(one, dict) for one in filters)):
                raise TypeError(f"param {name}: filters is a list of Cube filters, such as [{{\"member\": \"orders.has_discount\", \"operator\": \"equals\", \"values\": [\"false\"]}}]")
        return params

    # ------------------------------------------------------------------------------------- what it says

    @property
    def dictionary(self) -> dict[str, Any]:
        """`{"metrics", "dimensions", "attributes", "synonyms"}`: what `validateDashboard` takes as `dictionary`."""
        self._read_meta()
        synonyms = {word: name for name, item in [*self.metrics.items(), *self.dimensions.items()] for word in item["synonyms"] or []}
        return {"metrics": list(self.metrics), "dimensions": list(self.dimensions), "attributes": [], "synonyms": synonyms}

    def _described(self) -> dict[str, Any]:
        def pick(item: dict, keys: tuple[str, ...]) -> dict:
            return {key: item[key] for key in keys if item.get(key) is not None}

        self._read_meta()
        return {
            "measures": [pick(item, ("name", "label", "format", "description", "synonyms")) for item in self.metrics.values()],
            "dimensions": [pick(item, ("name", "label", "description", "synonyms")) for item in self.dimensions.values()],
            "params": {name: pick(item, ("type", "label", "description")) for name, item in self.params.items()},
        }

    @property
    def capabilities(self) -> dict[str, Any]:
        """What this engine answers to `{"mode": "capabilities"}`: semantic queries (and named ones when it has
        some), the three comparisons when Cube has a time dimension, the measures and dimensions of `/meta`
        with their labels, formats, descriptions and synonyms, and its params without their filters."""
        described = self._described()
        return {
            "contract": CONTRACT,
            "modes": ["semantic", "named"] if self.named_queries else ["semantic"],
            "comparisons": [{"name": name, "label": label} for name, label in COMPARISON_LABELS.items()] if self.time_dimension else [],
            "dictionary": {"measures": described["measures"], "dimensions": described["dimensions"]},
            "params": described["params"],
        }

    def prompt_text(self) -> str:
        """The text a model reads, written as for a file of measures (`Model.prompt_text`)."""
        return measures_text({**self._described(), "time_column": self.time_column})

    # ------------------------------------------------------------------------------------- checking

    def resolve(self, payload: Any) -> Any:
        """A named query becomes the query stored on the server, with the filters, period and params sent
        next to its name (as `DuckDBEngine.resolve`)."""
        if isinstance(payload, str):
            payload = {"mode": "named", "name": payload}
        if isinstance(payload, dict) and payload.get("mode") == "named":
            named = self.named_queries.get(payload.get("name")) if isinstance(payload.get("name"), str) else None
            if named is None:
                fail("Unknown named query")
            context = {key: payload[key] for key in ("filters", "date_range", "params", "options") if payload.get(key) is not None}
            return {"mode": "semantic", **context, **named}
        return payload

    def check(self, payload: Any, options: dict | None = None) -> dict[str, Any]:
        """The query, rebuilt and checked against `/meta`. Raises `QueryError`."""
        self._read_meta()
        raw = self.resolve(payload)
        if not isinstance(raw, dict) or raw.get("mode") != "semantic":
            fail("Only semantic queries are accepted")
        extra = set(raw) - QUERY_KEYS
        if extra:
            fail(f"Unexpected fields: {', '.join(sorted(map(str, extra)))[:100]}")
        options = {**(raw.get("options") if isinstance(raw.get("options"), dict) else {}), **(options or {})}
        from_options = {name: value for name, value in options.items() if name in self.params}
        params = raw.get("params")
        if params is not None and not isinstance(params, dict):
            fail("params must be an object")
        raw = {**raw, "params": {**from_options, **(params or {})}}
        raw.pop("options", None)
        spec = validate_spec(raw, max_limit=self.max_limit, comparisons=COMPARISONS, time_column=self.time_column,
                             sanitize_params=lambda asked: sanitize_params(self.params, asked))

        def known(names: list[str] | None, allowed: Iterable[str], label: str) -> list[str]:
            allowed = set(allowed)
            unknown = [name for name in names or [] if name not in allowed]
            if unknown:
                fail(f"Unknown {label}: {', '.join(unknown)[:100]}")
            return list(names or [])

        metrics = known(spec["metrics"], self.metrics, "metrics")
        dimensions = known(spec["dimensions"], self.dimensions, "dimensions")
        if spec["attributes"]:
            fail(f"Unknown attributes: {', '.join(spec['attributes'])[:100]} (Cube has no attributes: ask for a dimension)")
        for name in spec["filters"] or {}:
            if name not in self.dimensions:
                fail(f"Unknown dimension in filters: {name[:100]}")
        if (spec["date_granularity"] or spec["date_range"] or spec["period_comparison_method"]) and not self.time_dimension:
            fail("Cube has no time dimension for this engine: give time_dimension=")
        return {
            **spec,
            "metrics": metrics,
            "dimensions": dimensions,
            "attributes": [],
            "date_range": [datetime.date.fromisoformat(day) for day in spec["date_range"]] if spec["date_range"] else None,
            "filters": spec["filters"] or {},
            "params": spec.get("params", {}),
        }

    def _filters(self, filters: dict[str, Any], params: dict[str, Any]) -> list[dict]:
        """The filters and params of a query, as Cube filters. Members come from `/meta`; values are values,
        which Cube binds as parameters of its SQL."""
        out: list[dict] = []
        for name, value in filters.items():
            if name not in self.dimensions:  # a dimension of the rights of the viewer
                fail(f"Unknown dimension in filters: {str(name)[:100]}")
            member = self.dimensions[name]["member"]
            if isinstance(value, dict):  # a condition, checked by validate_spec: {"between": [a, b]} or {"contains": "text"}
                if "contains" in value:
                    out.append({"member": member, "operator": "contains", "values": [_filter_text(value["contains"])]})
                else:
                    for end, operator in zip(value["between"], ("gte", "lte")):
                        if end is not None:
                            out.append({"member": member, "operator": operator, "values": [_filter_text(end)]})
                continue
            values = value if isinstance(value, list) else [value]
            out.append({"member": member, "operator": "equals", "values": [_filter_text(item) for item in values]})
        for name, value in params.items():
            text = _filter_text(value)
            for condition in self.params[name]["filters"]:
                condition = json.loads(json.dumps(condition))
                if isinstance(condition.get("values"), list):
                    condition["values"] = [text if item == "{value}" else item for item in condition["values"]]
                out.append(condition)
        return out

    # ------------------------------------------------------------------------------------- running

    def _load(self, query: dict, security_context: dict | None) -> list[dict]:
        answer = self._call("load", query, security_context)
        rows = answer.get("data")
        if not isinstance(rows, list):
            raise QueryError("Cube cannot answer this query: no data in its answer")
        return rows

    def _number(self, value: Any, integer: bool) -> Any:
        """Cube writes numbers as text: `"3836"`, `"1121103.01"`."""
        if value is None or isinstance(value, bool):
            return value
        try:
            number = float(value)
        except (TypeError, ValueError):
            return value
        if not math.isfinite(number):
            return None
        return int(number) if integer and number.is_integer() else number

    def _data_period(self, metrics: list[str], filters: list[dict], security_context: dict | None) -> tuple:
        """The first and last days of the measures: the period of a comparison asked without a period. Two
        queries of one row each: the first day, and the last."""
        member = self.time_dimension
        days = []
        for direction in ("asc", "desc"):
            query = {
                "measures": [self.metrics[name]["member"] for name in metrics],
                "timeDimensions": [{"dimension": member, "granularity": "day"}],
                "order": [[member, direction]], "limit": 1,
            }
            if filters:
                query["filters"] = filters
            days += [_as_day(row.get(f"{member}.day")) for row in self._load(query, security_context)]
        days = [day for day in days if day is not None]
        return (min(days), max(days)) if days else (None, None)

    def _rows(self, spec: dict, filters: list[dict], period: tuple | None, security_context: dict | None, shift: Callable | None = None,
              aligned: bool = True, order: list[list[str]] | None = None, limit: int | None = None) -> list[dict]:
        """The rows of a query, by the names of the components. `shift`: the rows of the period before, moved
        onto the current one. Cube groups them at the granularity of the query when the periods match
        (`aligned`), else by day, and they are added up again here; so are the bins of a histogram."""
        metrics, dimensions, granularity = spec["metrics"], spec["dimensions"], spec["date_granularity"]
        bins = spec.get("bins") or {}
        by_python = bool(bins) or not aligned
        grain = "day" if not aligned else granularity
        asked = list(metrics)
        if by_python:  # what each measure is added up from
            for name in metrics:
                if self.metrics[name]["parts"] is None:
                    reason = "a histogram (bins)" if bins else f"this comparison by {granularity}"
                    fail(f"Cube cannot answer {reason} with {name} here: only sums, counts, minimums, maximums and their ratios (meta.ratio) can be added up again")
            asked = list(dict.fromkeys(part for name in metrics for part in (self.metrics[name]["parts"].get("ratio") or [name])))
        query: dict[str, Any] = {"measures": [self.metrics[name]["member"] for name in asked],
                                 "dimensions": [self.dimensions[name]["member"] for name in dimensions]}
        if grain or period is not None:
            time_dimension: dict[str, Any] = {"dimension": self.time_dimension}
            if grain:
                time_dimension["granularity"] = grain
            if period is not None:
                time_dimension["dateRange"] = [day.isoformat() for day in period]
            query["timeDimensions"] = [time_dimension]
        if filters:
            query["filters"] = filters
        if order and not by_python:
            query["order"] = order
        query["limit"] = limit if limit and not by_python else self.row_limit
        found = self._load(query, security_context)
        if len(found) >= self.row_limit and query["limit"] == self.row_limit:
            fail(f"More than {self.row_limit} rows: ask for fewer (a coarser time, fewer dimensions, a filter)")

        time_key = f"{self.time_dimension}.{grain}" if grain else None

        def renamed(row: dict) -> dict:
            out = {}
            if time_key:
                day = _as_day(row.get(time_key))
                if day is not None and shift is not None:
                    day = _truncate(shift(day, 1), granularity)
                out[self.time_column] = day.isoformat() if day is not None else None
            for name in dimensions:
                item = self.dimensions[name]
                value = row.get(item["member"])
                if item["type"] == "number":
                    value = self._number(value, False)
                if name in bins and value is not None:
                    if not isinstance(value, (int, float)) or isinstance(value, bool):
                        fail(f"bins: {name} is not a number")
                    value = float(math.floor(value / bins[name]) * bins[name])
                out[name] = value
            for name in asked:
                out[name] = self._number(row.get(self.metrics[name]["member"]), self.metrics[name]["integer"])
            return out

        rows = [renamed(row) for row in found]
        columns = [*([self.time_column] if granularity else []), *dimensions]
        if not by_python:
            return [{key: row[key] for key in [*columns, *metrics]} for row in rows]
        groups: dict[tuple, dict] = {}
        for row in rows:
            key = tuple(json.dumps(plain(row[column])) for column in columns)
            group = groups.get(key)
            if group is None:
                groups[key] = dict(row)
                continue
            for name in asked:
                how = self.metrics[name]["parts"]["add"]
                values = [value for value in (group[name], row[name]) if value is not None]
                group[name] = None if not values else sum(values) if how == "sum" else min(values) if how == "min" else max(values)
        result = []
        for group in groups.values():
            out = {column: group[column] for column in columns}
            for name in metrics:
                ratio = self.metrics[name]["parts"].get("ratio")
                if ratio:
                    numerator, denominator = group[ratio[0]], group[ratio[1]]
                    out[name] = None if numerator is None or denominator in (None, 0) else float(numerator) / float(denominator)
                else:
                    out[name] = group[name]
            result.append(out)
        return result

    def query(self, payload: Any, row_level_filters: dict | None = None, *, options: dict | None = None,
              security_context: dict | None = None) -> dict[str, Any]:
        """Checks, applies the rights of the viewer, runs. Returns `{"rows": [...], "meta": {...}}`, as the
        measures engine (`DuckDBEngine.query`) does, with the same arguments.

        - `row_level_filters`: `{dimension: allowed values}`, applied by the engine (`restrict_filters`).
        - `security_context`: claims added to the token of this query, for the rules Cube applies itself
          (`query_rewrite`, `access_policy`). Needs `api_secret`.

        `{"mode": "capabilities"}` is answered with `{"capabilities": ...}`: what the engine accepts."""
        if is_capabilities_query(payload):
            return {"capabilities": self.capabilities}
        if security_context and not self.api_secret:
            raise TypeError("security_context needs api_secret: the engine signs the token of each query")
        spec = self.check(payload, options)
        filters = self._filters(restrict_filters(spec["filters"], row_level_filters), spec["params"])
        metrics, dimensions = spec["metrics"], spec["dimensions"]
        granularity, comparison = spec["date_granularity"], spec["period_comparison_method"]
        columns = [*([self.time_column] if granularity else []), *dimensions]

        # The order of the measures engine: by the time, else by the first dimension, then by the other columns
        sort_by = spec["sort_by"] or (self.time_column if granularity else (dimensions[0] if dimensions else None))
        ascending = spec["sort_ascending"] or spec["sort_by"] is None
        sort_order = [sort_by, *(column for column in columns if column != sort_by)] if sort_by else []

        def member(column: str) -> str:
            if column == self.time_column:
                return self.time_dimension
            return (self.dimensions.get(column) or self.metrics[column])["member"]

        order = [[member(column), "asc" if ascending or index else "desc"] for index, column in enumerate(sort_order)]

        period = spec["date_range"]
        if comparison and metrics and period is None:
            first, last = self._data_period(metrics, filters, security_context)
            period = (first, last) if first is not None else None
        rows = self._rows(spec, filters, period, security_context, order=order, limit=spec["limit"])
        rows = _sorted(rows, sort_order, ascending)[: spec["limit"] or None]

        meta: dict[str, Any] = {
            "formats": {name: self.metrics[name]["format"] for name in metrics if self.metrics[name]["format"]},
            "labels": {name: (self.metrics.get(name) or self.dimensions.get(name))["label"] for name in [*metrics, *dimensions] if (self.metrics.get(name) or self.dimensions.get(name))["label"]},
        }
        if comparison and metrics:
            days = (period[1] - period[0]).days + 1 if period else 0
            shift = _shift(comparison, days)
            if period is None:
                before = []
            else:
                before = self._rows(spec, filters, _days_before(period[0], period[1], shift), security_context, shift=shift,
                                    aligned=_aligned(comparison, granularity, days))
            previous = {tuple(json.dumps(plain(row[column])) for column in columns): row for row in before}
            for row in rows:
                match = previous.get(tuple(json.dumps(plain(row[column])) for column in columns), {})
                for name in metrics:
                    current, last = row[name], match.get(name)
                    row[f"{name}_prev"] = last
                    row[f"{name}_variation"] = None if current is None or last is None or last == 0 else (float(current) - float(last)) / abs(float(last))
            meta["comparisons"] = {name: f"{name}_prev" for name in metrics}
        if granularity:
            meta["time_col"] = self.time_column
        if spec.get("bins"):
            meta["bins"] = dict(spec["bins"])
        return {"rows": [{key: plain(value) for key, value in row.items()} for row in rows], "meta": meta}


def _sorted(rows: list[dict], order: list[str], ascending: bool) -> list[dict]:
    """The rows by the first column (ascending or not), then by the others ascending, missing values last:
    the `order by` of the measures engine. Cube sorts too, but a comparison or a histogram is joined here."""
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
