"""The dbt Semantic Layer (the metrics of a dbt project, served by dbt) answering the queries of the components.

    import os
    from bi_components import DbtSemanticLayerEngine

    engine = DbtSemanticLayerEngine(
        environment_id=os.environ["DBT_SL_ENVIRONMENT_ID"], token=os.environ["DBT_SL_TOKEN"],
        measures=["revenue", "orders", "avg_order_value"],    # the metrics of dbt a page may ask (each one is billed)
    )
    engine.query(spec, rights={"country": ["France"]})   # {"rows": [...], "meta": {...}}
    engine.capabilities()                              # the answer to {"mode": "capabilities"}

`pip install "bi-components[dbt]"`: the Python client of dbt Labs (`dbt-sl-sdk`), on the GraphQL API of the dbt
Semantic Layer. The metrics of the project are the measures of the components, its categorical dimensions are
their dimensions (`order__country` is `country` when no other dimension has that name), `metric_time` is the
time column, and its saved queries are named queries.

The token stays on your server. The dbt Semantic Layer has no rights per viewer: the warehouse credential of the
token is its only access control, and its filters are SQL written by the caller. So this engine is the security
boundary: a query from a page is checked as the measures engine checks it (`sanitize_spec`, the names of the
metadata, `restrict_filters`), only the metrics of `measures=` may be asked, and each filter is written here from
the structured filters of the query, values as escaped literals: never SQL from the page.

What the dbt Semantic Layer does not answer in one query (a comparison, weeks a year before, a histogram) is the
layer of the engines (`bi_components.engine_layer`): simple queries, sent here as `createQuery`, and their rows
joined there. See https://unytics.io/bi-components/reference/semantic-layers/#dbt-semantic-layer
"""

from __future__ import annotations

import datetime
import decimal
import logging
import math
import os
import threading
import time
from typing import Any, Iterable

from ._js import fail
from .errors import QueryError
from ._metricflow_where import metricflow_where
from .comparisons import COMPARISON_METHODS
from .contract import CONTRACT, _check_query_contract, _is_capabilities_query
from .engine import Engine
from .engine_layer import _answer_query
from .measures import NAME, PARAM_TYPES, _measures_text, _sanitize_params
from ._rights import Rights, checked_rights, refuse_unknown_rights
from .spec import restrict_filters, sanitize_spec

try:
    from dbtsl.api.shared.query_params import GroupByParam, GroupByType, OrderByGroupBy, OrderByMetric
    from dbtsl.api.graphql.client.sync import SyncGraphQLClient
    from dbtsl.error import AuthError, SemanticLayerError
    from dbtsl.models.query import QueryStatus
    from gql.transport.exceptions import TransportQueryError
except ImportError as error:  # pragma: no cover - said once, when the module is imported
    raise ImportError('bi_components.dbt_semantic_layer needs the client of dbt Labs: pip install "bi-components[dbt]"') from error

__all__ = ["DbtSemanticLayerEngine"]

log = logging.getLogger("bi_components")

QUERY_KEYS = {
    "contract", "mode", "measures", "dimensions", "attributes", "date_granularity", "date_range", "filters",
    "period_comparison_method", "sort_by", "sort_ascending", "limit", "params", "options", "bins",
}
COMPARISONS = list(COMPARISON_METHODS)  # yoy, mom, prev_period, yoy_364: bi_components.comparisons
METRIC_TIME = "metric_time"
GRAINS = ("day", "week", "month", "quarter", "year")
# The hosts of the GraphQL API of dbt, by region (docs.getdbt.com/docs/dbt-cloud-apis/sl-graphql). Single-tenant
# and multi-cell accounts have their own: give it as `host`.
HOSTS = {"us": "semantic-layer.cloud.getdbt.com", "emea": "semantic-layer.emea.dbt.com", "au": "semantic-layer.au.dbt.com"}
# Aggregations whose results can be added up again: a total of daily totals, the smallest of daily minimums
ADDITIVE = {"SUM": "sum", "COUNT": "sum", "SUM_BOOLEAN": "sum", "MIN": "min", "MAX": "max"}
# How long a query is asked again, first after POLL_FIRST seconds, then each time longer, up to POLL_MAX
POLL_FIRST, POLL_MAX = 0.1, 2.0


# ---------------------------------------------------------------------------------------------- the client

def _host(host: str | None) -> str:
    """The host of the API: a region of HOSTS (`emea`), a host, or a URL (`https://.../api/graphql`)."""
    host = (host or "us").strip()
    if host.lower() in HOSTS:
        return HOSTS[host.lower()]
    for prefix in ("https://", "http://"):
        if host.lower().startswith(prefix):
            host = host[len(prefix):]
    return host.split("/", 1)[0]


class _GraphQLClient(SyncGraphQLClient):
    """The GraphQL client of dbt-sl-sdk, with the transport of gql given (a recording, in tests)."""

    def __init__(self, *args: Any, transport: Any = None, **kwargs: Any):
        self._given_transport = transport
        super().__init__(*args, **kwargs)

    def _create_transport(self, url: str, headers: dict) -> Any:
        return self._given_transport if self._given_transport is not None else super()._create_transport(url, headers)


def _number(value: Any) -> Any:
    """A number of the answer as a number of Python: a decimal of the warehouse as a float."""
    if isinstance(value, decimal.Decimal):
        value = float(value)
    if isinstance(value, float) and not math.isfinite(value):
        return None
    return value


# ---------------------------------------------------------------------------------------------- the engine

class DbtSemanticLayerEngine(Engine):
    """Answers the semantic queries of the components with the dbt Semantic Layer. The metadata is read at the
    first query (`refresh()` reads it again).

    - `environment_id`: the id of the dbt environment (`DBT_SL_ENVIRONMENT_ID` when not given).
    - `token`: a service token with the "Semantic Layer Only" and "Metadata Only" permissions, or a personal
      access token (`DBT_SL_TOKEN` when not given). It never leaves your server: never in a message, a log or the
      repr.
    - `host`: `us` (the default), `emea`, `au`, or the host of your account (`DBT_SL_HOST` when not given).
    - `measures`: the metrics of dbt a page may ask, the measures of the components: a list of names, or
      `{name: {label, format, description, synonyms, parts}}` to add what the metadata does not say. None: every
      metric of the project. Each metric queried is billed by dbt: list the ones your dashboards need.
      `parts` says how a metric is added up again from days (`{"ratio": ["revenue", "orders"]}`); by default,
      a simple metric of a sum, count, minimum or maximum is, and no other.
    - `dimensions`: `{name: dbt name}` (`{"country": "order__country"}`) to choose the names of the components
      yourself. By default, each categorical dimension of the metrics by its own name when no other one has it
      (`country`), else by its name with its entity (`order__country`).
    - `time_column`: the name of the time column for the components: `"date"` by default. dbt calls it
      `metric_time`.
    - `params`: the `param-*` the engine reads, `{name: {type, where, label, description}}`, where `where` is a
      filter of dbt (`"{{ Dimension('order__customer_type') }} = 'Returning'"`); `{value}` in it is the value
      of the param, as a literal.
    - `named_queries`: `{name: semantic query}`, as for the measures engine. The saved queries of the project
      are named queries too (`saved_queries=False` to leave them out); a name given here wins.
    - `dialect`: the SQL of the warehouse (`SNOWFLAKE`, `BIGQUERY`...), for the literals of the filters. By
      default, what the API says (`environmentInfo`).
    - `row_limit`: the most rows asked for one query (50,000). A query that reaches it is refused rather than cut.
    - `timeout`: seconds a query may run before it is refused (60).
    - `transport`: a transport of gql, to call the API another way (or a recording, in tests).
    Extension points: those of `Engine`.
    """

    def __init__(
        self,
        environment_id: int | str | None = None,
        token: str | None = None,
        host: str | None = None,
        *,
        measures: Iterable[str] | dict[str, dict] | None = None,
        dimensions: dict[str, str] | None = None,
        time_column: str = "date",
        params: dict | None = None,
        named_queries: dict | None = None,
        saved_queries: bool = True,
        dialect: str | None = None,
        max_limit: int = 10_000,
        row_limit: int = 50_000,
        timeout: float = 60,
        transport: Any = None,
    ):
        environment_id = environment_id if environment_id is not None else os.environ.get("DBT_SL_ENVIRONMENT_ID")
        token = token if token is not None else os.environ.get("DBT_SL_TOKEN")
        host = host if host is not None else os.environ.get("DBT_SL_HOST")
        if not environment_id or not token:
            raise TypeError("DbtSemanticLayerEngine needs environment_id and token (or DBT_SL_ENVIRONMENT_ID and DBT_SL_TOKEN)")
        self.environment_id = int(environment_id)
        self.host = _host(host)
        self.__token = token  # never in a message, a log or the repr
        self.time_column = time_column
        self.max_limit = max_limit
        self.row_limit = row_limit
        self.timeout = timeout
        self.transport = transport
        self._chosen_measures = (dict(measures) if isinstance(measures, dict) else {name: {} for name in measures}) if measures is not None else None
        self._chosen_dimensions = dict(dimensions) if dimensions is not None else None
        self._named = dict(named_queries or {})
        self._use_saved_queries = saved_queries
        self._dialect = dialect
        self.params = self._check_params(params or {})
        self._loaded = False
        self._lock = threading.Lock()

    def __repr__(self) -> str:
        return f"DbtSemanticLayerEngine(environment_id={self.environment_id}, host={self.host!r})"

    # ------------------------------------------------------------------------------------- calling dbt

    def _client(self) -> _GraphQLClient:
        """A client of the GraphQL API of dbt (dbt-sl-sdk). One per call: a client holds one session at a time."""
        return _GraphQLClient(server_host=self.host, environment_id=self.environment_id, auth_token=self.__token,
                              timeout=self.timeout, lazy=False, transport=self.transport)

    def _call(self, what: str, operation: Any) -> Any:
        """One call to the API: its errors as `QueryError`, with the message of dbt."""
        try:
            return operation()
        except QueryError:
            raise
        except AuthError:
            log.warning("The dbt Semantic Layer refused the token (%s)", what)
            raise QueryError("The dbt Semantic Layer refused the token of the server") from None
        except TransportQueryError as error:  # a GraphQL error: a query dbt cannot answer
            errors = error.errors or [{"message": str(error)}]
            message = "; ".join(str(item.get("message", item)) if isinstance(item, dict) else str(item) for item in errors)
            log.info("The dbt Semantic Layer refused %s: %s", what, message)
            raise QueryError(f"The dbt Semantic Layer cannot answer this query: {message[:300]}") from None
        except SemanticLayerError as error:
            log.info("The dbt Semantic Layer failed on %s: %s", what, error)
            raise QueryError(f"The dbt Semantic Layer cannot answer this query: {str(error)[:300]}") from None

    # ------------------------------------------------------------------------------------- metadata

    def refresh(self) -> None:
        """Reads the metadata again: after a change of the dbt project."""
        with self._lock:
            self._loaded = False
        self._load()

    def _load(self) -> None:
        with self._lock:
            if self._loaded:
                return
            client = self._client()
            with client.session():
                found = self._call("the metrics", client.metrics)
                saved = self._call("the saved queries", client.saved_queries) if self._use_saved_queries else []
                dialect = self._dialect
                if dialect is None:
                    try:
                        info = client.environment_info()
                        dialect = info.dialect.value if info.dialect.value != "UNKNOWN" else info.sql_dialect.value
                    except Exception:  # noqa: BLE001 - an older API: the literals refuse backslashes
                        log.info("The dbt Semantic Layer did not say its SQL dialect")
                        dialect = "UNKNOWN"
            self._read_metrics(found)
            self._read_dimensions(found)
            self._read_saved_queries(saved)
            self.dialect = dialect
            self._loaded = True

    def _read_metrics(self, found: list) -> None:
        by_name = {metric.name: metric for metric in found}
        chosen = self._chosen_measures if self._chosen_measures is not None else {name: {} for name in by_name}
        missing = [name for name in chosen if name not in by_name]
        if missing:
            raise ValueError(f"measures: {', '.join(missing)} not in the dbt Semantic Layer")
        self.measures: dict[str, dict] = {}
        for name, extra in chosen.items():
            if not NAME.fullmatch(name) or name == self.time_column:
                raise ValueError(f"measures: {name} is not a name the components can use")
            metric = by_name[name]
            self.measures[name] = {
                "name": name,
                "label": extra.get("label") or metric.label or None,
                "description": extra.get("description") or (metric.description or "").strip() or None,
                "format": extra.get("format"),
                "synonyms": [word for word in extra.get("synonyms") or [] if isinstance(word, str) and NAME.fullmatch(word)] or None,
                "parts": extra["parts"] if "parts" in extra else self._parts(metric),
                "grains": [grain.lower() for grain in metric.queryable_time_granularities or []],
            }
        for name, item in self.measures.items():
            ratio = (item["parts"] or {}).get("ratio")
            if ratio and not all(part in self.measures and (self.measures[part]["parts"] or {}).get("add") for part in ratio):
                raise ValueError(f"measures: the parts of {name} are two metrics of measures= that add up")

    @staticmethod
    def _parts(metric: Any) -> dict | None:
        """How to add the metric up again from daily rows, or None when it cannot be. The metadata says the type
        of a metric and the aggregation of its measures: a simple metric of one sum, count, minimum or maximum
        adds up. A ratio does too, but the metadata does not say which measure is the numerator: declare it in
        `measures=` (`parts`)."""
        if metric.type.value != "SIMPLE" or len(metric.measures or []) != 1:
            return None
        how = ADDITIVE.get(metric.measures[0].agg.value)
        return {"add": how} if how else None

    def _read_dimensions(self, found: list) -> None:
        categorical: dict[str, Any] = {}
        for metric in found:
            if metric.name in self.measures:
                for dimension in metric.dimensions or []:
                    if dimension.type.value == "CATEGORICAL":
                        categorical.setdefault(dimension.qualified_name, dimension)
        chosen = self._chosen_dimensions
        if chosen is None:
            counts: dict[str, int] = {}
            for dimension in categorical.values():
                counts[dimension.name] = counts.get(dimension.name, 0) + 1
            chosen = {}
            for qualified, dimension in categorical.items():
                short = dimension.name
                free = counts[short] == 1 and short not in self.measures and short != self.time_column and NAME.fullmatch(short)
                chosen[short if free else qualified] = qualified
        self.dimensions: dict[str, dict] = {}
        for name, qualified in chosen.items():
            dimension = categorical.get(qualified)
            if dimension is None:
                raise ValueError(f"dimensions: {qualified} is no categorical dimension of the metrics")
            if not NAME.fullmatch(name) or name in self.measures or name == self.time_column:
                raise ValueError(f"dimensions: {name} is not a free name for the components")
            self.dimensions[name] = {
                "name": name,
                "group_by": qualified,
                "label": dimension.label or None,
                "description": (dimension.description or "").strip() or None,
                "synonyms": None,
            }
        by_dbt_name = {item["group_by"]: name for name, item in self.dimensions.items()}
        self._by_dbt_name = by_dbt_name

    def _read_saved_queries(self, saved: list) -> None:
        """Each saved query whose metrics and dimensions the components know becomes a named query. Its `where`
        is the project's: sent as it is, with the filters of the page."""
        self._named_queries: dict[str, dict] = {}
        self._saved_where: dict[str, list[str]] = {}
        for item in saved:
            params = item.query_params
            measures = [metric.name for metric in params.metrics]
            query: dict[str, Any] = {"measures": measures, "dimensions": []}
            usable = bool(measures) and all(name in self.measures for name in measures) and NAME.fullmatch(item.name)
            for group_by in params.group_by:
                grain = (group_by.time_granularity or "").lower() or None
                if group_by.name == METRIC_TIME and grain in GRAINS and group_by.date_part is None and "date_granularity" not in query:
                    query["date_granularity"] = grain
                elif group_by.name in self._by_dbt_name and grain is None:
                    query["dimensions"].append(self._by_dbt_name[group_by.name])
                else:
                    usable = False
            if not usable:
                log.info("Saved query %s left out: it asks what the components do not know", item.name)
                continue
            self._named_queries[item.name] = query
            if params.where is not None and params.where.where_sql_template:
                self._saved_where[item.name] = [params.where.where_sql_template]
        for name, query in self._named.items():
            self._named_queries[name] = query
            self._saved_where.pop(name, None)

    def _check_params(self, params: dict) -> dict[str, dict]:
        if not isinstance(params, dict):
            raise TypeError("params is {name: {type, where, label, description}}")
        for name, item in params.items():
            kind = item.get("type") if isinstance(item, dict) else None
            if not (isinstance(name, str) and NAME.fullmatch(name)) or not (kind in PARAM_TYPES or (isinstance(kind, list) and kind)):
                raise TypeError(f"param {name}: {{type: boolean, string, number or a list of values, where: a filter of dbt}}")
            if not isinstance(item.get("where"), str):
                raise TypeError(f"param {name}: where is a filter of dbt, such as \"{{{{ Dimension('order__channel') }}}} = 'Web'\"")
        return params

    # ------------------------------------------------------------------------------------- what it says

    @property
    def named_queries(self) -> dict[str, dict]:
        """`{name: semantic query}`: the saved queries of the project the components can ask, and `named_queries=`."""
        self._load()
        return self._named_queries

    @property
    def _grains(self) -> list[str]:
        """The time grains every metric of the engine can be asked by."""
        self._load()
        grains = [grain for grain in GRAINS if all(grain in item["grains"] for item in self.measures.values() if item["grains"])]
        return grains

    @property
    def dictionary(self) -> dict[str, Any]:
        """`{"measures", "dimensions", "attributes", "synonyms"}`: what `validateDashboard` takes as `dictionary`."""
        self._load()
        synonyms = {word: name for name, item in [*self.measures.items(), *self.dimensions.items()] for word in item["synonyms"] or []}
        return {"measures": list(self.measures), "dimensions": list(self.dimensions), "attributes": [], "synonyms": synonyms}

    def _described(self) -> dict[str, Any]:
        def pick(item: dict, keys: tuple[str, ...]) -> dict:
            return {key: item[key] for key in keys if item.get(key) is not None}

        self._load()
        return {
            "measures": [pick(item, ("name", "label", "format", "description", "synonyms")) for item in self.measures.values()],
            "dimensions": [pick(item, ("name", "label", "description", "synonyms")) for item in self.dimensions.values()],
            "params": {name: pick(item, ("type", "label", "description")) for name, item in self.params.items()},
        }

    def capabilities(self) -> dict[str, Any]:
        """What this engine answers to `{"mode": "capabilities"}`: semantic queries (and named ones: its saved
        queries), the comparison methods, the metrics of `measures=` and their dimensions with their labels, its
        params without their where, and the time grains of its metrics (`granularities`, a key of this engine)."""
        described = self._described()
        return {
            "modes": ["semantic", "named"] if self.named_queries else ["semantic"],
            "comparisons": [{"name": name, "label": label} for name, label in COMPARISON_METHODS.items()],
            "dictionary": {"measures": described["measures"], "dimensions": described["dimensions"]},
            "params": described["params"],
            "granularities": self._grains,
        }

    def prompt_text(self) -> str:
        """The text a model reads, written as for a file of measures (`Measures.prompt_text`)."""
        return _measures_text({**self._described(), "time_column": self.time_column})

    # ------------------------------------------------------------------------------------- checking

    def _resolve(self, payload: Any) -> Any:
        """A named query becomes the query stored on the server, with the filters, period and params sent
        next to its name (as `MeasuresEngine.resolve`)."""
        if isinstance(payload, str):
            payload = {"contract": CONTRACT, "mode": "named", "name": payload}
        if isinstance(payload, dict):
            _check_query_contract(payload)  # first: a query of another contract may mean anything else
        if isinstance(payload, dict) and payload.get("mode") == "named":
            self._load()
            named = self.named_queries.get(payload.get("name")) if isinstance(payload.get("name"), str) else None
            if named is None:
                fail("Unknown named query")
            context = {key: payload[key] for key in ("filters", "date_range", "params", "options") if payload.get(key) is not None}
            return {"contract": payload["contract"], "mode": "semantic", **context, **named}
        return payload

    def _check(self, payload: Any, options: dict | None = None) -> dict[str, Any]:
        """The query, rebuilt and checked against the metadata and `measures=`. Raises `QueryError`."""
        self._load()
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
        spec = sanitize_spec(raw, max_limit=self.max_limit, comparisons=COMPARISONS, time_column=self.time_column,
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
            fail(f"Unknown attributes: {', '.join(spec['attributes'])[:100]} (the dbt Semantic Layer has no attributes: ask for a dimension)")
        for name in spec["filters"] or {}:
            if name not in self.dimensions:
                fail(f"Unknown dimension in filters: {name[:100]}")
        grain = spec["date_granularity"]
        if grain:
            refused = [name for name in measures if self.measures[name]["grains"] and grain not in self.measures[name]["grains"]]
            if refused:
                fail(f"{', '.join(refused)[:100]} cannot be asked by {grain} in the dbt Semantic Layer")
        return {
            **spec,
            "measures": measures,
            "dimensions": dimensions,
            "attributes": [],
            "date_range": [datetime.date.fromisoformat(day) for day in spec["date_range"]] if spec["date_range"] else None,
            "filters": spec["filters"] or {},
            "params": spec.get("params", {}),
        }

    def _where(self, filters: dict[str, Any], params: dict[str, Any]) -> list[str]:
        """The filters and params of a query (the rights of the viewer applied) as filters of dbt: names from the
        metadata, values as literals (`bi_components._metricflow_where`). Never a text of the page as SQL."""
        self._load()
        dimensions = {name: item["group_by"] for name, item in self.dimensions.items()}
        return metricflow_where(filters, params, dimensions, {name: item["where"] for name, item in self.params.items()}, self.dialect)

    # ------------------------------------------------------------------------------------- running

    @property
    def _layer(self) -> dict[str, Any]:
        """The dbt Semantic Layer as the layer of the engines reads it (`bi_components.engine_layer`)."""
        self._load()
        return {"name": "The dbt Semantic Layer", "time_column": self.time_column, "measures": self.measures,
                "dimensions": self.dimensions, "row_limit": self.row_limit, "ratio_hint": " (parts in measures=)"}

    def _query_parameters(self, simple: dict, trusted_where: list[str] | None = None) -> dict[str, Any]:
        """A simple query of the layer as the parameters of `createQuery` (those of dbt-sl-sdk): metrics,
        `group_by`, `where`, `order_by`, `limit`. Its period is a filter on the day of `metric_time`."""
        grain = simple["date_granularity"]
        where = self._where(simple["filters"], simple["params"]) + list(trusted_where or [])
        if simple["date_range"]:
            where += [f"{{{{ TimeDimension('{METRIC_TIME}', 'day') }}}} {operator} '{datetime.date.fromisoformat(str(day)).isoformat()}'"
                      for day, operator in zip(simple["date_range"], (">=", "<="))]
        group_by: list[Any] = [GroupByParam(name=METRIC_TIME, grain=grain, type=GroupByType.TIME_DIMENSION)] if grain else []
        group_by += [GroupByParam(name=self.dimensions[name]["group_by"], type=GroupByType.DIMENSION) for name in simple["dimensions"]]
        order_by: list[Any] = []
        for column, direction in simple["order"]:
            descending = direction == "desc"
            if column == self.time_column:
                order_by.append(OrderByGroupBy(name=METRIC_TIME, grain=grain, descending=descending))
            elif column in self.dimensions:
                order_by.append(OrderByGroupBy(name=self.dimensions[column]["group_by"], grain=None, descending=descending))
            else:
                order_by.append(OrderByMetric(name=column, descending=descending))
        parameters: dict[str, Any] = {"group_by": group_by}
        if simple["measures"]:
            parameters["metrics"] = list(simple["measures"])
        if where:
            parameters["where"] = where
        if order_by:
            parameters["order_by"] = order_by
        if simple["limit"]:
            parameters["limit"] = int(simple["limit"])
        return parameters

    def _fetch(self, parameters: dict) -> list[dict]:
        """`createQuery`, then `query` until it is done, then its pages: the rows as dicts, by the names of the
        columns of dbt."""
        client = self._client()
        with client.session():
            query_id = self._call("a query", lambda: client.create_query(**parameters))
            deadline = time.monotonic() + self.timeout
            wait = POLL_FIRST
            while True:
                first = self._call("a query", lambda: client.get_query_result(query_id=query_id, page_num=1))
                if first.status in (QueryStatus.SUCCESSFUL, QueryStatus.FAILED):
                    break
                if time.monotonic() + wait > deadline:
                    raise QueryError(f"The dbt Semantic Layer did not answer within {self.timeout:g} seconds")
                time.sleep(wait)
                wait = min(wait * 2, POLL_MAX)
            if first.status is QueryStatus.FAILED:
                log.info("The dbt Semantic Layer failed on a query: %s", first.error)
                raise QueryError(f"The dbt Semantic Layer cannot answer this query: {str(first.error or 'it failed')[:300]}")
            pages = [first]
            for page in range(2, (first.total_pages or 1) + 1):
                pages.append(self._call("a page", lambda page=page: client.get_query_result(query_id=query_id, page_num=page)))
        rows: list[dict] = []
        for page in pages:
            if page.arrow_result is None:  # no rows
                continue
            rows.extend(page.result_table.to_pylist())
        return rows

    def _rows(self, simple: dict, trusted_where: list[str] | None = None) -> list[dict]:
        """The rows of a simple query, by the names of the components. The names of the columns are compared in
        lower case: Snowflake writes them in upper case."""
        found = self._fetch(self._query_parameters(simple, trusted_where))
        grain = simple["date_granularity"]
        time_key = f"{METRIC_TIME}__{grain}" if grain else None
        rows = []
        for row in found:
            lower = {str(key).lower(): value for key, value in row.items()}
            out = {self.time_column: lower.get(time_key)} if time_key else {}
            out.update({name: lower.get(self.dimensions[name]["group_by"].lower()) for name in simple["dimensions"]})
            out.update({name: _number(lower.get(name.lower())) for name in simple["measures"]})
            rows.append(out)
        return rows

    def query(self, spec: Any, *, rights: Rights, options: dict | None = None) -> dict[str, Any]:
        """Checks, applies the rights of the viewer, runs. Returns `{"rows": [...], "meta": {...}}`, as the
        measures engine (`MeasuresEngine.query`) does, with the same arguments.

        - `rights`: the rights of the viewer, `{dimension: allowed values}`, applied by the engine (`restrict_filters`) and
          sent as filters of dbt with every query. An empty list means no access; a right on no dimension:
          "Access denied".

        `{"mode": "capabilities"}` is answered with `{"capabilities": ...}`: what the engine accepts. What dbt
        does not answer in one query (comparisons, weeks a year before, bins) is `bi_components.engine_layer`."""
        payload = spec
        if _is_capabilities_query(payload):
            return {"capabilities": self.capabilities()}
        self._load()
        name = payload if isinstance(payload, str) else payload.get("name") if isinstance(payload, dict) and payload.get("mode") == "named" else None
        trusted_where = self._saved_where.get(name) if isinstance(name, str) else None
        rights = checked_rights(rights)
        spec = self._check(payload, options)
        refuse_unknown_rights(rights, self.dimensions, "a dimension of the dbt Semantic Layer")
        spec = {**spec, "filters": restrict_filters(spec["filters"], rights)}
        self._where(spec["filters"], spec["params"])  # a value refused before any query
        return _answer_query(spec, self._layer, lambda simple: self._rows(simple, trusted_where))
