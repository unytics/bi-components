"""MetricFlow, the semantic layer of dbt, answering the queries of the components.

    import duckdb
    from bi_components.metricflow import metricflow_engine

    engine = metricflow_engine("my_dbt_project", duckdb.connect("warehouse.duckdb"))  # reads target/semantic_manifest.json
    engine.query(spec, row_level_filters={"country": ["France"]})  # {"rows": [...], "meta": {...}}
    engine.capabilities                                            # the answer to {"mode": "capabilities"}

`pip install "bi-components[metricflow]"` (MetricFlow 0.214, Apache-2.0). No dbt at run time: `dbt parse` writes
the semantic manifest once, this module reads it. The metrics of the manifest are the measures of the
components, its categorical dimensions are their dimensions (`order__country` is `country` when no other
dimension has that name), and `metric_time` is the time column.

A query from a page is checked as the measures engine checks it (`validate_spec`, the names of the manifest,
`restrict_filters`), then MetricFlow writes the SQL. Filter values become SQL literals, escaped here, in the
`where` of MetricFlow: never SQL from the page. What MetricFlow cannot answer is refused with a `QueryError`.

A comparison (`period_comparison_method`) is a second query on the period before, joined in Python, as the
measures engine joins it in SQL. See https://unytics.io/bi-components/guides/metricflow/
"""

from __future__ import annotations

import datetime
import functools
import json
import logging
import math
import threading
from pathlib import Path
from typing import Any, Iterable

from ._js import QueryError, fail
from .batch import plain
from .contract import COMPARISON_LABELS, CONTRACT, is_capabilities_query
from .measures import NAME, PARAM_TYPES, measures_text, sanitize_params
from .spec import restrict_filters, validate_spec

try:
    from dateutil.relativedelta import relativedelta  # a dependency of MetricFlow
    from metricflow.data_table.mf_table import MetricFlowDataTable
    from metricflow.engine.metricflow_engine import MetricFlowEngine as _MetricFlow
    from metricflow.engine.metricflow_engine import MetricFlowQueryRequest
    from metricflow.protocols.sql_client import SqlEngine
    from metricflow.sql.render.duckdb_renderer import DuckDbSqlPlanRenderer
    from metricflow_semantic_interfaces.type_enums import AggregationType, DimensionType, MetricType
    from metricflow_semantics.errors.error_classes import InformativeUserError
    from metricflow_semantics.model.dbt_manifest_parser import parse_manifest_from_dbt_generated_manifest
    from metricflow_semantics.model.semantic_manifest_lookup import SemanticManifestLookup
except ImportError as error:  # pragma: no cover - said once, when the module is imported
    raise ImportError('bi_components.metricflow needs MetricFlow: pip install "bi-components[metricflow]"') from error

__all__ = ["MetricFlowEngine", "metricflow_engine", "load_semantic_manifest", "DuckDBClient", "QUERY_KEYS"]

log = logging.getLogger("bi_components")

QUERY_KEYS = {
    "mode", "metrics", "dimensions", "attributes", "date_granularity", "date_range", "filters",
    "period_comparison_method", "sort_by", "sort_ascending", "limit", "params", "options", "bins",
}
METRIC_TIME = "metric_time"
# How a day of the period before is moved onto the current period (as `COMPARISONS` of the measures engine)
SHIFTS = {"yoy": lambda days: relativedelta(years=1), "mom": lambda days: relativedelta(months=1), "prev_period": lambda days: datetime.timedelta(days=days)}
# Aggregations whose results can be added up again: a total of daily totals, the smallest of daily minimums
ADDITIVE = {"sum": "sum", "count": "sum", "sum_boolean": "sum", "min": "min", "max": "max"}
# Engines whose text literals read a backslash as an escape: it is doubled there
BACKSLASH_ESCAPES = {"BigQuery", "Databricks", "Snowflake", "ClickHouse"}
TEXT_TYPES = {"BigQuery": "STRING", "Databricks": "STRING"}
# MetricFlow resets global counters when it writes a query: one query is written at a time
_WRITING = threading.Lock()


# ---------------------------------------------------------------------------------------------- loading

def load_semantic_manifest(source: Any):
    """The semantic manifest of a dbt project, for MetricFlow: a dbt project folder (its
    `target/semantic_manifest.json`, else `semantic_manifest.json` in it), the path of the JSON file, or its
    content as a dict. `dbt parse` writes the file."""
    if isinstance(source, dict):
        text = json.dumps(source)
    else:
        path = Path(source)
        if path.is_dir():
            path = next((candidate for candidate in (path / "target" / "semantic_manifest.json", path / "semantic_manifest.json") if candidate.is_file()), path / "target" / "semantic_manifest.json")
        if not path.is_file():
            raise FileNotFoundError(f"{path}: no semantic manifest. Run `dbt parse` in the dbt project, it writes target/semantic_manifest.json")
        text = path.read_text(encoding="utf-8")
    return parse_manifest_from_dbt_generated_manifest(text)


class DuckDBClient:
    """The `SqlClient` MetricFlow needs, on a DuckDB connection (`duckdb.connect(...)`). MetricFlow only writes
    SQL here: the engine runs it on a cursor of the connection, as the measures engine does."""

    sql_engine_type = SqlEngine.DUCKDB

    def __init__(self, connection: Any):
        self.connection = connection
        self.sql_plan_renderer = DuckDbSqlPlanRenderer()

    def query(self, stmt: str, sql_bind_parameter_set: Any = None) -> MetricFlowDataTable:
        cursor = self.connection.cursor().execute(stmt, _bind(sql_bind_parameter_set))
        return MetricFlowDataTable.create_from_rows(column_names=[column[0] for column in cursor.description], rows=cursor.fetchall())

    def execute(self, stmt: str, sql_bind_parameter_set: Any = None) -> None:
        self.connection.cursor().execute(stmt, _bind(sql_bind_parameter_set))

    def dry_run(self, stmt: str, sql_bind_parameter_set: Any = None) -> None:
        self.connection.cursor().execute(f"explain {stmt}", _bind(sql_bind_parameter_set))

    def close(self) -> None:
        pass  # the connection is the application's

    def render_bind_parameter_key(self, bind_parameter_key: str) -> str:
        return f"${bind_parameter_key}"


def _bind(parameters: Any) -> dict[str, Any]:
    """The bind parameters MetricFlow gives with a statement, as DuckDB takes them."""
    if not parameters:
        return {}
    return {item.key: item.value.query_param_value if hasattr(item.value, "query_param_value") else item.value for item in parameters.param_items}


def metricflow_engine(manifest: Any, connection: Any = None, **options: Any) -> "MetricFlowEngine":
    """An engine answering the semantic queries of the components with MetricFlow.

    - `manifest`: a dbt project folder, a `semantic_manifest.json`, or its content (`load_semantic_manifest`).
    - `connection`: a DuckDB connection holding the tables the manifest names. For another warehouse, give
      `sql_client=`, a MetricFlow `SqlClient` (the one of dbt-metricflow, for instance).
    - The other options are those of `MetricFlowEngine`."""
    return MetricFlowEngine(load_semantic_manifest(manifest), connection, **options)


# ---------------------------------------------------------------------------------------------- SQL literals

def _text_literal(value: str, engine: str) -> str:
    """A text as a SQL literal in a `where` of MetricFlow. Quotes are doubled (backslashes too where the
    engine reads them as escapes), and every `{` closes the literal, so that no `{{`, `{%` or `{#` reaches
    the Jinja of MetricFlow: `a{{b` is written `'a{' || '{b'`."""
    if "\x00" in value:
        fail("A filter value holds a NUL character")
    escaped = value.replace("'", "''")
    if engine in BACKSLASH_ESCAPES:
        escaped = escaped.replace("\\", "\\\\")
    return "'" + escaped.replace("{", "{' || '") + "'"


def _number_literal(value: Any) -> str:
    if not (isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)):
        fail("Invalid number in a filter")
    return repr(int(value)) if float(value).is_integer() and abs(value) < 2**53 else repr(float(value))


def _filter_text(item: Any) -> str:
    """Filter values as text, as JavaScript writes them (`_filter_values` of the measures engine)."""
    if isinstance(item, bool):
        return "true" if item else "false"
    if isinstance(item, float) and item.is_integer():
        return str(int(item))
    return str(item)


# ---------------------------------------------------------------------------------------------- dates

def _truncate(day: datetime.date, granularity: str) -> datetime.date:
    """The first day of the period of a day, as `date_trunc` of DuckDB (weeks start on Monday)."""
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
    if isinstance(value, datetime.datetime):
        return value.date()
    if isinstance(value, datetime.date):
        return value
    if isinstance(value, str):
        return datetime.date.fromisoformat(value[:10])
    return None


def _days_before(start: datetime.date, end: datetime.date, shift: Any) -> tuple[datetime.date, datetime.date]:
    """The days whose shifted day falls in [start, end]: the period before. `2024-02-29 + 1 year` is
    `2025-02-28`, as in DuckDB, so both ends are moved one day at a time until they are exact."""
    one = datetime.timedelta(days=1)
    first, last = start - shift, end - shift
    while first + shift < start:
        first += one
    while (first - one) + shift >= start:
        first -= one
    while last + shift > end:
        last -= one
    while (last + one) + shift <= end:
        last += one
    return first, last


def _aligned(comparison: str, granularity: str | None, days: int) -> bool:
    """Whether the periods of the period before, moved by the comparison, are periods of the current one:
    then MetricFlow can group the period before at the same granularity. A month moved by a year is a month;
    a week moved by a year is not a week."""
    if granularity in (None, "day"):
        return True
    if comparison == "yoy":
        return granularity in ("month", "quarter", "year")
    if comparison == "mom":
        return granularity == "month"
    return granularity == "week" and days % 7 == 0


# ---------------------------------------------------------------------------------------------- the engine

class MetricFlowEngine:
    """Answers the semantic queries of the components with MetricFlow. Build it with `metricflow_engine`.

    - `time_column`: the name of the time column for the components (`date` in the examples): the column
      of a time series in the answer, and the `sort_by` of one. MetricFlow calls it `metric_time`.
    - `params`: the `param-*` the engine reads, `{name: {type, where, label, description}}` as in a file of
      measures, where `where` is a filter of MetricFlow: `"{{ Dimension('order__customer_type') }} = 'Returning'"`.
      `{value}` in it is the value of the param, as a literal.
    - `dimensions`: `{name: MetricFlow name}` to choose the names of the components yourself. By default,
      each categorical dimension of the manifest, by its name when no other one has it (`country`), else by
      its full name (`order__country`).
    - `named_queries`: `{name: semantic query}`, as for the measures engine.
    - `sql_client`: a MetricFlow `SqlClient`, for a warehouse that is not DuckDB. It runs the queries.
    """

    def __init__(
        self,
        manifest: Any,
        connection: Any = None,
        *,
        time_column: str = "date",
        params: dict | None = None,
        dimensions: dict[str, str] | None = None,
        named_queries: dict | None = None,
        max_limit: int = 10_000,
        sql_client: Any = None,
    ):
        if connection is None and sql_client is None:
            raise TypeError("metricflow_engine needs a DuckDB connection, or sql_client=")
        self.connection = connection
        self.client = sql_client or DuckDBClient(connection)
        self.manifest = manifest
        self.time_column = time_column
        self.max_limit = max_limit
        self.named_queries = named_queries or {}
        self.engine = _MetricFlow(SemanticManifestLookup(manifest), self.client)
        self._dialect = self.client.sql_engine_type.value
        self._read_metrics()
        self._read_dimensions(dimensions)
        self.params = self._check_params(params or {})

    # ------------------------------------------------------------------------------------- the manifest

    def _read_metrics(self) -> None:
        self.metrics: dict[str, dict] = {}
        definitions = {metric.name: metric for metric in self.manifest.metrics}
        for metric in self.engine.list_metrics(include_dimensions=False):
            meta = (metric.config.meta if metric.config is not None else None) or {}
            self.metrics[metric.name] = {
                "name": metric.name,
                "label": metric.label,
                "description": (metric.description or "").strip() or None,
                "format": meta.get("format") if isinstance(meta.get("format"), str) else None,
                "synonyms": [word for word in meta.get("synonyms") or [] if isinstance(word, str) and NAME.fullmatch(word)] or None,
                "parts": self._parts(definitions.get(metric.name), definitions),
            }

    @staticmethod
    def _parts(metric: Any, definitions: dict) -> dict | None:
        """How to add the metric up again from daily rows, or None when it cannot be: a total of an additive
        aggregate (`{"add": "sum"}`), or a ratio of two of them (`{"ratio": [numerator, denominator]}`)."""

        def additive(definition: Any) -> str | None:
            # A filter of the metric is fine: MetricFlow applies it in each query
            if definition is None or definition.type is not MetricType.SIMPLE:
                return None
            params = definition.type_params
            aggregation = params.metric_aggregation_params
            if aggregation is None or aggregation.non_additive_dimension is not None or params.join_to_timespine or params.fill_nulls_with not in (None, 0):
                return None
            return ADDITIVE.get(aggregation.agg.value if isinstance(aggregation.agg, AggregationType) else str(aggregation.agg))

        if metric is None:
            return None
        if metric.type is MetricType.SIMPLE:
            how = additive(metric)
            return {"add": how} if how else None
        if metric.type is MetricType.RATIO:
            numerator, denominator = metric.type_params.numerator, metric.type_params.denominator
            plain_input = all(item is not None and item.filter is None and item.offset_window is None and item.offset_to_grain is None for item in (numerator, denominator))
            if plain_input and additive(definitions.get(numerator.name)) and additive(definitions.get(denominator.name)):
                return {"ratio": [numerator.name, denominator.name]}
        return None

    def _read_dimensions(self, chosen: dict[str, str] | None) -> None:
        categorical = [dimension for dimension in self.engine.list_dimensions() if dimension.type is DimensionType.CATEGORICAL]
        by_full_name = {dimension.dunder_name: dimension for dimension in categorical}
        if chosen is None:
            counts: dict[str, int] = {}
            for dimension in categorical:
                counts[dimension.name] = counts.get(dimension.name, 0) + 1
            chosen = {}
            for dimension in categorical:
                short = dimension.name
                free = counts[short] == 1 and short not in self.metrics and short != self.time_column and NAME.fullmatch(short)
                chosen[short if free else dimension.dunder_name] = dimension.dunder_name
        self.dimensions: dict[str, dict] = {}
        for name, full_name in chosen.items():
            dimension = by_full_name.get(full_name)
            if dimension is None:
                raise ValueError(f"dimensions: {full_name} is no categorical dimension of the semantic manifest")
            if name in self.metrics or name == self.time_column:
                raise ValueError(f"dimensions: {name} is already the name of a metric or of the time column")
            meta = (dimension.config.meta if dimension.config is not None else None) or {}
            self.dimensions[name] = {
                "name": name,
                "group_by": full_name,
                "label": dimension.label,
                "description": (dimension.description or "").strip() or None,
                "synonyms": [word for word in meta.get("synonyms") or [] if isinstance(word, str) and NAME.fullmatch(word)] or None,
            }

    def _check_params(self, params: dict) -> dict[str, dict]:
        if not isinstance(params, dict):
            raise TypeError("params is {name: {type, where, label, description}}")
        for name, item in params.items():
            kind = item.get("type") if isinstance(item, dict) else None
            if not (isinstance(name, str) and NAME.fullmatch(name)) or not (kind in PARAM_TYPES or (isinstance(kind, list) and kind)):
                raise TypeError(f"param {name}: {{type: boolean, string, number or a list of values, where: a MetricFlow filter}}")
            if not isinstance(item.get("where"), str):
                raise TypeError(f"param {name}: where is a filter of MetricFlow, such as \"{{{{ Dimension('order__channel') }}}} = 'Web'\"")
        return params

    # ------------------------------------------------------------------------------------- what it says

    @property
    def dictionary(self) -> dict[str, Any]:
        """`{"metrics", "dimensions", "attributes", "synonyms"}`: what `validateDashboard` takes as `dictionary`."""
        synonyms = {word: name for name, item in [*self.metrics.items(), *self.dimensions.items()] for word in item["synonyms"] or []}
        return {"metrics": list(self.metrics), "dimensions": list(self.dimensions), "attributes": [], "synonyms": synonyms}

    @property
    def capabilities(self) -> dict[str, Any]:
        """What this engine answers to `{"mode": "capabilities"}`: semantic queries (and named ones when it has
        some), the three comparisons, the metrics and dimensions of the manifest with their labels, formats,
        descriptions and synonyms, and its params without their where."""

        def pick(item: dict, keys: tuple[str, ...]) -> dict:
            return {key: item[key] for key in keys if item.get(key) is not None}

        return {
            "contract": CONTRACT,
            "modes": ["semantic", "named"] if self.named_queries else ["semantic"],
            "comparisons": [{"name": name, "label": label} for name, label in COMPARISON_LABELS.items()],
            "dictionary": {
                "measures": [pick(item, ("name", "label", "format", "description", "synonyms")) for item in self.metrics.values()],
                "dimensions": [pick(item, ("name", "label", "description", "synonyms")) for item in self.dimensions.values()],
            },
            "params": {name: pick(item, ("type", "label", "description")) for name, item in self.params.items()},
        }

    def prompt_text(self) -> str:
        """The text a model reads, written as for a file of measures (`Model.prompt_text`)."""

        def pick(item: dict, keys: tuple[str, ...]) -> dict:
            return {key: item[key] for key in keys if item.get(key) is not None}

        return measures_text({
            "measures": [pick(item, ("name", "label", "format", "description", "synonyms")) for item in self.metrics.values()],
            "dimensions": [pick(item, ("name", "label", "description", "synonyms")) for item in self.dimensions.values()],
            "time_column": self.time_column,
            "params": {name: pick(item, ("type", "label", "description")) for name, item in self.params.items()},
        })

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
        """The query, rebuilt and checked against the manifest. Raises `QueryError`."""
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
        spec = validate_spec(raw, max_limit=self.max_limit, comparisons=list(SHIFTS), time_column=self.time_column,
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
            fail(f"Unknown attributes: {', '.join(spec['attributes'])[:100]} (MetricFlow has no attributes: ask for a dimension)")
        for name in spec["filters"] or {}:
            if name not in self.dimensions:
                fail(f"Unknown dimension in filters: {name[:100]}")
        return {
            **spec,
            "metrics": metrics,
            "dimensions": dimensions,
            "attributes": [],
            "date_range": [datetime.date.fromisoformat(day) for day in spec["date_range"]] if spec["date_range"] else None,
            "filters": spec["filters"] or {},
            "params": spec.get("params", {}),
        }

    def _where(self, filters: dict[str, Any], params: dict[str, Any]) -> list[str]:
        """The filters and params of a query, as filters of MetricFlow. Names come from the manifest, values
        are literals written by `_text_literal` and `_number_literal`."""
        text_type = TEXT_TYPES.get(self._dialect, "VARCHAR")
        where = []
        for name, value in filters.items():
            if name not in self.dimensions:  # a dimension of the rights of the viewer
                fail(f"Unknown dimension in filters: {str(name)[:100]}")
            column = "{{ Dimension('" + self.dimensions[name]["group_by"] + "') }}"
            as_text = f"CAST({column} AS {text_type})"
            if isinstance(value, dict):  # a condition, checked by validate_spec: {"between": [a, b]} or {"contains": "text"}
                if "contains" in value:
                    needle = f"LOWER({_text_literal(value['contains'], self._dialect)})"
                    haystack = f"LOWER({as_text})"
                    where.append(f"STRPOS({haystack}, {needle}) > 0" if self._dialect == "BigQuery" else f"POSITION({needle} IN {haystack}) > 0")
                else:
                    for end, operator in zip(value["between"], (">=", "<=")):
                        if end is not None:
                            literal = _text_literal(end, self._dialect) if isinstance(end, str) else _number_literal(end)
                            where.append(f"{column} {operator} {literal}")
                continue
            values = value if isinstance(value, list) else [value]
            where.append(f"{as_text} IN ({', '.join(_text_literal(_filter_text(item), self._dialect) for item in values)})")
        for name, value in params.items():
            condition = self.params[name]["where"]
            if "{value}" in condition:
                literal = _number_literal(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else _text_literal(str(value), self._dialect)
                condition = condition.replace("{value}", literal)
            where.append(condition)
        return where

    # ------------------------------------------------------------------------------------- running

    def _run(self, metrics: list[str], group_by: list[str], where: list[str], order_by: list[str] | None = None, limit: int | None = None) -> list[dict]:
        """One MetricFlow query. Returns the rows by the names of MetricFlow."""
        request = MetricFlowQueryRequest.create(
            metric_names=metrics or None, group_by_names=group_by or None, where_constraints=where or None,
            order_by_names=order_by or None, limit=limit,
        )
        try:
            with _WRITING:
                statement = self.engine.explain(request).sql_statement
        except InformativeUserError as error:  # a query MetricFlow cannot answer: its reason, in short
            reason = next((line.strip() for line in str(error).splitlines() if line.strip()), "")
            log.info("MetricFlow refused a query: %s", error)
            raise QueryError(f"MetricFlow cannot answer this query: {reason[:300]}") from None
        if self.connection is not None and isinstance(self.client, DuckDBClient):
            cursor = self.connection.cursor().execute(statement.sql, _bind(statement.bind_parameter_set))
            names = [column[0] for column in cursor.description]
            return [dict(zip(names, row)) for row in cursor.fetchall()]
        table = self.client.query(statement.sql, statement.bind_parameter_set)
        return [dict(zip(table.column_names, row)) for row in table.rows]

    def _data_period(self, metrics: list[str]) -> tuple[datetime.date, datetime.date] | tuple[None, None]:
        """The first and last days of the metrics: the period of a comparison asked without a period."""
        days = [_as_day(row[f"{METRIC_TIME}__day"]) for row in self._run(metrics, [f"{METRIC_TIME}__day"], [])]
        days = [day for day in days if day is not None]
        return (min(days), max(days)) if days else (None, None)

    def _rows(self, spec: dict, where: list[str], period: tuple | None, shift: Any = None, aligned: bool = True,
              order_by: list[str] | None = None, limit: int | None = None) -> list[dict]:
        """The rows of a query, by the names of the components. `shift`: the rows of the period before,
        moved onto the current one. MetricFlow groups them at the granularity of the query when the periods
        match (`aligned`), else by day, and they are added up again here; so are the bins of a histogram."""
        metrics, dimensions, granularity = spec["metrics"], spec["dimensions"], spec["date_granularity"]
        bins = spec.get("bins") or {}
        if period is not None:
            where = [*where, *(f"{{{{ TimeDimension('{METRIC_TIME}', 'day') }}}} {operator} '{day.isoformat()}'" for day, operator in zip(period, (">=", "<=")))]
        by_python = bool(bins) or not aligned
        grain = "day" if not aligned else granularity
        asked = list(metrics)
        if by_python:  # what each metric is added up from
            for name in metrics:
                parts = self.metrics[name]["parts"]
                if parts is None:
                    reason = "a histogram (bins)" if bins else f"this comparison by {granularity}"
                    fail(f"MetricFlow cannot answer {reason} with {name}: only sums, counts, minimums, maximums and their ratios can be added up again")
            asked = list(dict.fromkeys(part for name in metrics for part in (self.metrics[name]["parts"].get("ratio") or [name])))
        time_name = f"{METRIC_TIME}__{grain}" if grain else None
        group_by = [*([time_name] if time_name else []), *(self.dimensions[name]["group_by"] for name in dimensions)]
        found = self._run(asked, group_by, where, None if by_python else order_by, None if by_python else limit)

        def renamed(row: dict) -> dict:
            out = {}
            if time_name:
                day = _as_day(row.get(time_name))
                if day is not None and shift is not None:
                    day = _truncate(day + shift, granularity)
                out[self.time_column] = day.isoformat() if day is not None else None
            for name in dimensions:
                value = row.get(self.dimensions[name]["group_by"])
                if name in bins and value is not None:
                    if not isinstance(value, (int, float)) or isinstance(value, bool):
                        fail(f"bins: {name} is not a number")
                    value = float(math.floor(value / bins[name]) * bins[name])
                out[name] = value
            for name in asked:
                out[name] = row.get(name)
            return out

        rows = [renamed(row) for row in found]
        if not by_python:
            return [{key: row[key] for key in [*([self.time_column] if granularity else []), *dimensions, *metrics]} for row in rows]
        groups: dict[tuple, dict] = {}
        columns = [*([self.time_column] if granularity else []), *dimensions]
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

    def query(self, payload: Any, row_level_filters: dict | None = None, *, options: dict | None = None) -> dict[str, Any]:
        """Checks, applies the rights of the viewer, runs. Returns `{"rows": [...], "meta": {...}}`, as the
        measures engine (`DuckDBEngine.query`) does, with the same arguments.

        `{"mode": "capabilities"}` is answered with `{"capabilities": ...}`: what the engine accepts."""
        if is_capabilities_query(payload):
            return {"capabilities": self.capabilities}
        spec = self.check(payload, options)
        filters = restrict_filters(spec["filters"], row_level_filters)
        where = self._where(filters, spec["params"])
        metrics, dimensions = spec["metrics"], spec["dimensions"]
        granularity, comparison = spec["date_granularity"], spec["period_comparison_method"]
        columns = [*([self.time_column] if granularity else []), *dimensions]

        # The order of the measures engine: by the time, else by the first dimension, then by the other columns
        sort_by = spec["sort_by"] or (self.time_column if granularity else (dimensions[0] if dimensions else None))
        ascending = spec["sort_ascending"] or spec["sort_by"] is None
        order = [sort_by, *(column for column in columns if column != sort_by)] if sort_by else []

        def metricflow_name(column: str) -> str:
            if column == self.time_column:
                return f"{METRIC_TIME}__{granularity}"
            return self.dimensions[column]["group_by"] if column in self.dimensions else column

        order_by = [("" if ascending or index else "-") + metricflow_name(column) for index, column in enumerate(order)]

        period = spec["date_range"]
        if comparison and metrics and period is None:
            first, last = self._data_period(metrics)
            period = (first, last) if first is not None else None
        rows = self._rows(spec, where, period, order_by=order_by, limit=spec["limit"])
        rows = _sorted(rows, order, ascending)[: spec["limit"] or None]

        meta: dict[str, Any] = {
            "formats": {name: self.metrics[name]["format"] for name in metrics if self.metrics[name]["format"]},
            "labels": {name: (self.metrics.get(name) or self.dimensions.get(name))["label"] for name in [*metrics, *dimensions] if (self.metrics.get(name) or self.dimensions.get(name))["label"]},
        }
        if comparison and metrics:
            days = (period[1] - period[0]).days + 1 if period else 0
            shift = SHIFTS[comparison](days)
            if period is None:
                before = []
            else:
                before = self._rows(spec, where, _days_before(period[0], period[1], shift), shift=shift, aligned=_aligned(comparison, granularity, days))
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
