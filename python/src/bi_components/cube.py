"""Cube, the semantic layer, answering the queries of the components.

    from bi_components import CubeEngine

    engine = CubeEngine("http://localhost:4000", api_secret=os.environ["CUBEJS_API_SECRET"])
    engine.query(spec, rights={"country": ["France"]})   # {"contract", "columns", "rows", "meta"}
    engine.capabilities()                              # the answer to {"mode": "capabilities"}

No dependency: the engine calls the REST API of Cube (`/cubejs-api/v1/meta` and `/load`) with the standard
library. The measures of the components are the measures of Cube, its dimensions are theirs (`orders.country`
is `country` when no other member has that name), and one time dimension of Cube is the time column.

A query from a page is checked as the measures engine checks it (`sanitize_spec`, the names read from `/meta`,
`restrict_filters`), then written as a Cube query: members, `filters`, `timeDimensions`, `order`, `limit`. Filter
values are values of Cube filters, which Cube binds as parameters: the page never writes SQL. What Cube refuses
comes back as a `QueryError`, with its message.

What Cube does not answer in one query (a comparison, weeks a year before, a histogram) is the layer of the
engines (`bi_components.engine_layer`): simple queries, written here as Cube queries, and their rows joined
there, as for MetricFlow. See https://unytics.io/bi-components/reference/semantic-layers/#cube
"""

from __future__ import annotations

import base64
import datetime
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

from .answer import DATE
from ._js import fail
from .errors import QueryError
from .comparisons import COMPARISON_METHODS
from .contract import CONTRACT, _check_query_contract, _is_capabilities_query
from .engine import Engine
from .engine_layer import _answer_query
from .measures import NAME, PARAM_TYPES, _measures_text, _sanitize_params
from ._rights import Rights, checked_rights, refuse_unknown_rights
from .spec import restrict_filters, sanitize_spec

__all__ = ["CubeEngine"]

log = logging.getLogger("bi_components")

QUERY_KEYS = {
    "contract", "mode", "measures", "dimensions", "attributes", "date_granularity", "date_range", "filters",
    "period_comparison_method", "sort_by", "sort_ascending", "limit", "params", "options", "bins",
}
COMPARISONS = list(COMPARISON_METHODS)  # yoy, mom, prev_period, yoy_364: bi_components.comparisons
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


def _http_transport(url: str, timeout: float = 30) -> Transport:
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


def _describe_cube_query(query: dict) -> dict:
    """A query of Cube by its members: what a log may hold. The values of its filters (a store, the rights of a
    viewer) are left out."""
    return {
        "measures": query.get("measures"), "dimensions": query.get("dimensions"),
        "filters": [item.get("member") for item in query.get("filters") or [] if isinstance(item, dict)],
        "timeDimensions": [{key: item.get(key) for key in ("dimension", "granularity")} for item in query.get("timeDimensions") or [] if isinstance(item, dict)],
        "limit": query.get("limit"),
    }


# ---------------------------------------------------------------------------------------------- dates

def _filter_text(item: Any) -> str:
    """A filter value as the text Cube takes, written as JavaScript writes it (`_filter_values` of the
    measures engine)."""
    if isinstance(item, bool):
        return "true" if item else "false"
    if isinstance(item, float) and item.is_integer():
        return str(int(item))
    return str(item)


# ---------------------------------------------------------------------------------------------- the engine

class CubeEngine(Engine):
    """Answers the semantic queries of the components with Cube.

    - `url`: the Cube server (`http://localhost:4000`), or its REST API (`.../cubejs-api/v1`).
    - `api_secret`: the `CUBEJS_API_SECRET` of the Cube server. The engine signs a short token for each
      request, with `security_context` as its claims: what Cube's `query_rewrite` and `access_policy` read. Or
      give `token`, a token you signed.
    - `security_context`: the claims of every token (a dict), or a function `security_context(rights) -> claims`
      called for each query with the rights of its viewer (the `rights` of `query`, `answer`, `Artifact.render`): the
      rules Cube applies itself, per viewer. Needs `api_secret`.
    - `time_dimension`: the Cube time dimension of the time series and periods (`orders.order_date`). By
      default the only time dimension of `/meta`; with several, name one.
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
    The secret and the token are kept private: never in a message, a log or the repr.

    Its `rights` are `{dimension: allowed values}` (None: every row), the filter convention of the engines of this
    package: these filters add to Cube's own security (`security_context`, its `query_rewrite` and access policies),
    they do not replace it.
    Extension points: those of `Engine`.
    """

    def __init__(
        self,
        url: str,
        *,
        api_secret: str | None = None,
        token: str | None = None,
        security_context: dict | Callable[[dict | None], dict] | None = None,
        time_dimension: str | None = None,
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
        self.__api_secret = api_secret  # never in a message, a log or the repr
        self.__token = token
        if security_context is not None and not api_secret:
            raise TypeError("security_context needs api_secret: the engine signs the token of each query")
        self.security_context = security_context if callable(security_context) else dict(security_context or {})
        self.max_limit = max_limit
        self.row_limit = row_limit
        self.timeout = timeout
        self.named_queries = named_queries or {}
        self.transport = transport or _http_transport(url, timeout)
        self._time_dimension = time_dimension
        self._cubes = set(cubes) if cubes is not None else None
        self._chosen = (measures, dimensions)
        self.params = self._check_params(params or {})
        self._meta: dict | None = None

    def page_token(self, security_context: dict | None = None, *, expires_in: int = 900) -> dict:
        """A token for a page that calls Cube itself (`<source-cube token-url="/cube-token">`): signed with the API
        secret of Cube (`api_secret`), carrying the security context of the viewer, valid `expires_in` seconds
        (15 minutes).

        Returns `{"token", "expires_in"}`, what `token-url` reads. The secret stays on your server; the page gets a
        token it cannot change: Cube checks its signature and applies its rules to the context it carries."""
        if not self.__api_secret:
            raise TypeError("page_token needs api_secret: the secret Cube checks the tokens with")
        now = int(time.time())
        claims = {**(security_context or {}), "iat": now, "exp": now + expires_in}
        return {"token": _jwt(self.__api_secret, claims), "expires_in": expires_in}

    def __repr__(self) -> str:
        return f"CubeEngine({self.url!r})"

    # ------------------------------------------------------------------------------------- calling Cube

    def _headers(self, security_context: dict | None) -> dict:
        if self.__api_secret:
            now = int(time.time())
            fixed = {} if callable(self.security_context) else self.security_context
            claims = {**fixed, **(security_context or {}), "iat": now, "exp": now + 300}
            return {"Authorization": _jwt(self.__api_secret, claims)}
        if self.__token:
            return {"Authorization": self.__token}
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
            # What the query asked, by its names: never a value of a filter (the rights of a viewer are some)
            log.info("Cube refused a query: %s %s", message, json.dumps(_describe_cube_query(query)) if query else "")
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
                if short[name] != 1 or name == DATE or not NAME.fullmatch(name):
                    name = full.replace(".", "__")
                out[name] = full
            return out

        measure_names = names(measures, chosen_measures, "measures")
        dimension_names = names(dimensions, chosen_dimensions, "dimensions")
        clash = set(measure_names) & set(dimension_names) | ({DATE} & (set(measure_names) | set(dimension_names)))
        if clash:
            raise ValueError(f"{', '.join(sorted(clash))}: the name of a measure, of a dimension or of the column of the periods ({DATE}) twice")

        self.measures = {}
        for name, full in measure_names.items():
            item = measures[full]
            info = item.get("meta") if isinstance(item.get("meta"), dict) else {}
            self.measures[name] = {
                "name": name,
                "member": full,
                "label": item.get("shortTitle") or item.get("title"),
                "description": (item.get("description") or "").strip() or None,
                "format": info.get("format") if isinstance(info.get("format"), str) else None,
                "synonyms": [word for word in info.get("synonyms") or [] if isinstance(word, str) and NAME.fullmatch(word)] or None,
                "integer": item.get("aggType") in ("count", "countDistinct", "countDistinctApprox"),
            }
        by_member = {item["member"]: name for name, item in self.measures.items()}
        for name, full in measure_names.items():
            self.measures[name]["parts"] = self._parts(measures[full], measures, by_member)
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
        """`{"measures", "dimensions", "attributes", "synonyms"}`: what `validateDashboard` takes as `dictionary`."""
        self._read_meta()
        synonyms = {word: name for name, item in [*self.measures.items(), *self.dimensions.items()] for word in item["synonyms"] or []}
        return {"measures": list(self.measures), "dimensions": list(self.dimensions), "attributes": [], "synonyms": synonyms}

    def _described(self) -> dict[str, Any]:
        def pick(item: dict, keys: tuple[str, ...]) -> dict:
            return {key: item[key] for key in keys if item.get(key) is not None}

        self._read_meta()
        return {
            "measures": [pick(item, ("name", "label", "format", "description", "synonyms")) for item in self.measures.values()],
            "dimensions": [pick(item, ("name", "label", "description", "synonyms")) for item in self.dimensions.values()],
            "params": {name: pick(item, ("type", "label", "description")) for name, item in self.params.items()},
        }

    def capabilities(self) -> dict[str, Any]:
        """What this engine answers to `{"mode": "capabilities"}`: semantic queries (and named ones when it has
        some), the comparison methods of `bi_components.comparisons` when Cube has a time dimension, the measures and dimensions of `/meta`
        with their labels, formats, descriptions and synonyms, and its params without their filters."""
        described = self._described()
        return {
            "modes": ["semantic", "named"] if self.named_queries else ["semantic"],
            "comparisons": [{"name": name, "label": label} for name, label in COMPARISON_METHODS.items()] if self.time_dimension else [],
            "dictionary": {"measures": described["measures"], "dimensions": described["dimensions"]},
            "params": described["params"],
        }

    def prompt_text(self) -> str:
        """The text a model reads, written as for a file of measures (`Measures.prompt_text`)."""
        return _measures_text({**self._described(), "time_column": DATE})

    # ------------------------------------------------------------------------------------- checking

    def _resolve(self, payload: Any) -> Any:
        """A named query becomes the query stored on the server, with the filters, period and params sent
        next to its name (as `MeasuresEngine.resolve`)."""
        if isinstance(payload, str):
            payload = {"contract": CONTRACT, "mode": "named", "name": payload}
        if isinstance(payload, dict):
            _check_query_contract(payload)  # first: a query of another contract may mean anything else
        if isinstance(payload, dict) and payload.get("mode") == "named":
            named = self.named_queries.get(payload.get("name")) if isinstance(payload.get("name"), str) else None
            if named is None:
                fail("Unknown named query")
            context = {key: payload[key] for key in ("filters", "date_range", "params", "options") if payload.get(key) is not None}
            return {"contract": payload["contract"], "mode": "semantic", **context, **named}
        return payload

    def _check(self, payload: Any, options: dict | None = None) -> dict[str, Any]:
        """The query, rebuilt and checked against `/meta`. Raises `QueryError`."""
        self._read_meta()
        raw = self._resolve(payload)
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
        spec = sanitize_spec(raw, max_limit=self.max_limit, comparisons=COMPARISONS,
                             sanitize_params=lambda asked: _sanitize_params(self.params, asked))

        def known(names: list[str] | None, allowed: Iterable[str], label: str) -> list[str]:
            allowed = set(allowed)
            unknown = [name for name in names or [] if name not in allowed]
            if unknown:
                fail(f"Unknown {label}: {', '.join(unknown)[:100]}")
            return list(names or [])

        measures = known(spec["measures"], self.measures, "measures")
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
            "measures": measures,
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
            if isinstance(value, dict):  # a condition, checked by sanitize_spec: {"between": [a, b]} or {"contains": "text"}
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

    @property
    def _layer(self) -> dict[str, Any]:
        """Cube as the layer of the engines reads it (`bi_components.engine_layer`)."""
        self._read_meta()
        return {"name": "Cube", "time_column": DATE, "measures": self.measures, "dimensions": self.dimensions,
                "row_limit": self.row_limit, "ratio_hint": " (meta.ratio)"}

    def _cube_query(self, simple: dict) -> dict[str, Any]:
        """A simple query of the layer as a Cube query: members, `timeDimensions`, `filters`, `order`, `limit`.
        The queries of the first and last days have no `dimensions`."""

        def member(column: str) -> str:
            if column == DATE:
                return self.time_dimension
            return (self.dimensions.get(column) or self.measures[column])["member"]

        query: dict[str, Any] = {"measures": [self.measures[name]["member"] for name in simple["measures"]]}
        if simple["role"] not in ("first_day", "last_day"):
            query["dimensions"] = [self.dimensions[name]["member"] for name in simple["dimensions"]]
        if simple["date_granularity"] or simple["date_range"]:
            time_dimension: dict[str, Any] = {"dimension": self.time_dimension}
            if simple["date_granularity"]:
                time_dimension["granularity"] = simple["date_granularity"]
            if simple["date_range"]:
                time_dimension["dateRange"] = list(simple["date_range"])
            query["timeDimensions"] = [time_dimension]
        filters = self._filters(simple["filters"], simple["params"])
        if filters:
            query["filters"] = filters
        if simple["order"]:
            query["order"] = [[member(column), direction] for column, direction in simple["order"]]
        query["limit"] = simple["limit"]
        return query

    def _run(self, simple: dict, security_context: dict | None) -> list[dict]:
        """The rows of a simple query, by the names of the components: numbers as numbers."""
        found = self._load(self._cube_query(simple), security_context)
        time_key = f"{self.time_dimension}.{simple['date_granularity']}" if simple["date_granularity"] else None

        def renamed(row: dict) -> dict:
            out = {}
            if time_key:
                out[DATE] = row.get(time_key)
            for name in simple["dimensions"]:
                item = self.dimensions[name]
                value = row.get(item["member"])
                out[name] = self._number(value, False) if item["type"] == "number" else value
            for name in simple["measures"]:
                out[name] = self._number(row.get(self.measures[name]["member"]), self.measures[name]["integer"])
            return out

        return [renamed(row) for row in found]

    def query(self, spec: Any, *, rights: Rights, options: dict | None = None) -> dict[str, Any]:
        """Checks, applies the rights of the viewer, runs. Returns `{"contract", "columns", "rows", "meta"}`, as the
        measures engine (`MeasuresEngine.query`) does, with the same arguments.

        - `rights`: the rights of the viewer, `{dimension: allowed values}`, applied by the engine (`restrict_filters`),
          and given to `security_context(rights)` when it is a function: the claims of the token of this query, for
          the rules Cube applies itself (`query_rewrite`, `access_policy`). A right on no dimension: "Access denied".
          These filters add to Cube's own security, they do not replace it.

        `{"mode": "capabilities"}` is answered with `{"capabilities": ...}`: what the engine accepts. What Cube
        does not answer in one query (comparisons, weeks a year before, bins) is `bi_components.engine_layer`."""
        payload = spec
        if _is_capabilities_query(payload):
            return {"capabilities": self.capabilities()}
        rights = checked_rights(rights)
        claims = self.security_context(rights) if callable(self.security_context) else None
        if claims is not None and not isinstance(claims, dict):
            raise TypeError("security_context(rights) returns the claims of the token, a dict")
        spec = self._check(payload, options)
        refuse_unknown_rights(rights, self.dimensions, "a dimension of Cube")
        spec = {**spec, "filters": restrict_filters(spec["filters"], rights)}
        return _answer_query(spec, self._layer, lambda simple: self._run(simple, claims))
