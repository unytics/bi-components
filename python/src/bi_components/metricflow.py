"""MetricFlow, the semantic layer of dbt, answering the queries of the components.

    import duckdb
    from bi_components import MetricFlowEngine

    engine = MetricFlowEngine("my_dbt_project", duckdb.connect("warehouse.duckdb"))  # reads target/semantic_manifest.json
    engine.query(spec, rights={"country": ["France"]})   # {"rows": [...], "meta": {...}}
    engine.capabilities()                              # the answer to {"mode": "capabilities"}

`pip install "bi-components[metricflow]"` (MetricFlow 0.214, Apache-2.0). No dbt at run time: `dbt parse` writes
the semantic manifest once, this module reads it. The metrics of the manifest are the measures of the
components, its categorical dimensions are their dimensions (`order__country` is `country` when no other
dimension has that name), and `metric_time` is the time column.

A query from a page is checked as the measures engine checks it (`sanitize_spec`, the names of the manifest,
`restrict_filters`), then MetricFlow writes the SQL. Filter values become SQL literals, escaped here, in the
`where` of MetricFlow: never SQL from the page. What MetricFlow cannot answer is refused with a `QueryError`.

What MetricFlow does not answer in one query (a comparison, weeks a year before, a histogram) is the layer of
the engines (`bi_components.engine_layer`): simple queries, written here as MetricFlow queries, and their rows
joined there. See https://unytics.io/bi-components/reference/semantic-layers/#metricflow
"""

from __future__ import annotations

import datetime
import json
import logging
import threading
from pathlib import Path
from typing import Any, Iterable

from ._js import fail
from .errors import QueryError
from .contract import COMPARISON_LABELS, CONTRACT, _check_query_contract, _is_capabilities_query
from .engine import Engine
from ._metricflow_where import metricflow_where, number_literal, text_literal
from .engine_layer import _answer_query
from .measures import NAME, PARAM_TYPES, _measures_text, _sanitize_params
from ._rights import Rights, checked_rights, refuse_unknown_rights
from .spec import restrict_filters, sanitize_spec

try:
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

__all__ = ["MetricFlowEngine"]

log = logging.getLogger("bi_components")

QUERY_KEYS = {
    "contract", "mode", "measures", "dimensions", "attributes", "date_granularity", "date_range", "filters",
    "period_comparison_method", "sort_by", "sort_ascending", "limit", "params", "options", "bins",
}
METRIC_TIME = "metric_time"
# The comparisons of the measures engine, computed by the layer of the engines
COMPARISONS = list(COMPARISON_LABELS)
# Aggregations whose results can be added up again: a total of daily totals, the smallest of daily minimums
ADDITIVE = {"sum": "sum", "count": "sum", "sum_boolean": "sum", "min": "min", "max": "max"}
# MetricFlow resets global counters when it writes a query: one query is written at a time
_WRITING = threading.Lock()


# ---------------------------------------------------------------------------------------------- loading

def _load_semantic_manifest(source: Any):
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


class _DuckDBClient:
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


# ---------------------------------------------------------------------------------------------- SQL literals

# Written once for MetricFlow and the dbt Semantic Layer (bi_components._metricflow_where)
_text_literal, _number_literal = text_literal, number_literal


# ---------------------------------------------------------------------------------------------- the engine

class MetricFlowEngine(Engine):
    """Answers the semantic queries of the components with MetricFlow.

    - `manifest`: the semantic manifest of a dbt project (`dbt parse` writes it): the project folder (its
      `target/semantic_manifest.json`), the path of the JSON file, its content as a dict, or the manifest MetricFlow
      parsed.
    - `connection`: a DuckDB connection holding the tables the manifest names. For another warehouse, give
      `sql_client=`, a MetricFlow `SqlClient` (the one of dbt-metricflow, for instance).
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
    Extension points: those of `Engine`.
    """

    def __init__(
        self,
        manifest: str | Path | dict | Any,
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
            raise TypeError("MetricFlowEngine needs a DuckDB connection, or sql_client=")
        if isinstance(manifest, (str, Path, dict)):
            manifest = _load_semantic_manifest(manifest)
        self.connection = connection
        self.client = sql_client or _DuckDBClient(connection)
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
        self.measures: dict[str, dict] = {}
        definitions = {metric.name: metric for metric in self.manifest.metrics}
        for metric in self.engine.list_metrics(include_dimensions=False):
            meta = (metric.config.meta if metric.config is not None else None) or {}
            self.measures[metric.name] = {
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
                free = counts[short] == 1 and short not in self.measures and short != self.time_column and NAME.fullmatch(short)
                chosen[short if free else dimension.dunder_name] = dimension.dunder_name
        self.dimensions: dict[str, dict] = {}
        for name, full_name in chosen.items():
            dimension = by_full_name.get(full_name)
            if dimension is None:
                raise ValueError(f"dimensions: {full_name} is no categorical dimension of the semantic manifest")
            if name in self.measures or name == self.time_column:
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
        """`{"measures", "dimensions", "attributes", "synonyms"}`: what `validateDashboard` takes as `dictionary`."""
        synonyms = {word: name for name, item in [*self.measures.items(), *self.dimensions.items()] for word in item["synonyms"] or []}
        return {"measures": list(self.measures), "dimensions": list(self.dimensions), "attributes": [], "synonyms": synonyms}

    def capabilities(self) -> dict[str, Any]:
        """What this engine answers to `{"mode": "capabilities"}`: semantic queries (and named ones when it has
        some), the three comparisons, the metrics and dimensions of the manifest with their labels, formats,
        descriptions and synonyms, and its params without their where."""

        def pick(item: dict, keys: tuple[str, ...]) -> dict:
            return {key: item[key] for key in keys if item.get(key) is not None}

        return {
            "modes": ["semantic", "named"] if self.named_queries else ["semantic"],
            "comparisons": [{"name": name, "label": label} for name, label in COMPARISON_LABELS.items()],
            "dictionary": {
                "measures": [pick(item, ("name", "label", "format", "description", "synonyms")) for item in self.measures.values()],
                "dimensions": [pick(item, ("name", "label", "description", "synonyms")) for item in self.dimensions.values()],
            },
            "params": {name: pick(item, ("type", "label", "description")) for name, item in self.params.items()},
        }

    def prompt_text(self) -> str:
        """The text a model reads, written as for a file of measures (`Measures.prompt_text`)."""

        def pick(item: dict, keys: tuple[str, ...]) -> dict:
            return {key: item[key] for key in keys if item.get(key) is not None}

        return _measures_text({
            "measures": [pick(item, ("name", "label", "format", "description", "synonyms")) for item in self.measures.values()],
            "dimensions": [pick(item, ("name", "label", "description", "synonyms")) for item in self.dimensions.values()],
            "time_column": self.time_column,
            "params": {name: pick(item, ("type", "label", "description")) for name, item in self.params.items()},
        })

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
        """The query, rebuilt and checked against the manifest. Raises `QueryError`."""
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
            fail(f"Unknown attributes: {', '.join(spec['attributes'])[:100]} (MetricFlow has no attributes: ask for a dimension)")
        for name in spec["filters"] or {}:
            if name not in self.dimensions:
                fail(f"Unknown dimension in filters: {name[:100]}")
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
        """The filters and params of a query, as filters of MetricFlow. Names come from the manifest, values
        are literals (`bi_components._metricflow_where`)."""
        dimensions = {name: item["group_by"] for name, item in self.dimensions.items()}
        return metricflow_where(filters, params, dimensions, {name: item["where"] for name, item in self.params.items()}, self._dialect)

    # ------------------------------------------------------------------------------------- running

    @property
    def _layer(self) -> dict[str, Any]:
        """MetricFlow as the layer of the engines reads it (`bi_components.engine_layer`)."""
        return {"name": "MetricFlow", "time_column": self.time_column, "measures": self.measures, "dimensions": self.dimensions}

    def _run(self, measures: list[str], group_by: list[str], where: list[str], order_by: list[str] | None = None, limit: int | None = None) -> list[dict]:
        """One MetricFlow query. Returns the rows by the names of MetricFlow."""
        request = MetricFlowQueryRequest.create(
            metric_names=measures or None, group_by_names=group_by or None, where_constraints=where or None,
            order_by_names=order_by or None, limit=limit,
        )
        try:
            with _WRITING:
                statement = self.engine.explain(request).sql_statement
        except InformativeUserError as error:  # a query MetricFlow cannot answer: its reason, in short
            reason = next((line.strip() for line in str(error).splitlines() if line.strip()), "")
            log.info("MetricFlow refused a query: %s", error)
            raise QueryError(f"MetricFlow cannot answer this query: {reason[:300]}") from None
        if self.connection is not None and isinstance(self.client, _DuckDBClient):
            cursor = self.connection.cursor().execute(statement.sql, _bind(statement.bind_parameter_set))
            names = [column[0] for column in cursor.description]
            return [dict(zip(names, row)) for row in cursor.fetchall()]
        table = self.client.query(statement.sql, statement.bind_parameter_set)
        return [dict(zip(table.column_names, row)) for row in table.rows]

    def _rows(self, simple: dict) -> list[dict]:
        """The rows of a simple query of the layer, by the names of the components. Its period is a `where` on
        the day of `metric_time`; its time column, `metric_time` at its grain."""
        where = self._where(simple["filters"], simple["params"])
        if simple["date_range"]:
            where += [f"{{{{ TimeDimension('{METRIC_TIME}', 'day') }}}} {operator} '{day}'" for day, operator in zip(simple["date_range"], (">=", "<="))]
        time_name = f"{METRIC_TIME}__{simple['date_granularity']}" if simple["date_granularity"] else None
        group_by = [*([time_name] if time_name else []), *(self.dimensions[name]["group_by"] for name in simple["dimensions"])]

        def metricflow_name(column: str) -> str:
            if column == self.time_column:
                return time_name
            return self.dimensions[column]["group_by"] if column in self.dimensions else column

        order_by = [("-" if direction == "desc" else "") + metricflow_name(column) for column, direction in simple["order"]]
        found = self._run(simple["measures"], group_by, where, order_by or None, simple["limit"])
        rows = []
        for row in found:
            out = {self.time_column: row.get(time_name)} if time_name else {}
            out.update({name: row.get(self.dimensions[name]["group_by"]) for name in simple["dimensions"]})
            out.update({name: row.get(name) for name in simple["measures"]})
            rows.append(out)
        return rows

    def query(self, spec: Any, *, rights: Rights, options: dict | None = None) -> dict[str, Any]:
        """Checks, applies the rights of the viewer, runs. Returns `{"rows": [...], "meta": {...}}`, as the
        measures engine (`MeasuresEngine.query`) does, with the same arguments.

        `{"mode": "capabilities"}` is answered with `{"capabilities": ...}`: what the engine accepts. What
        MetricFlow does not answer in one query (comparisons, weeks a year before, bins) is
        `bi_components.engine_layer`."""
        payload = spec
        if _is_capabilities_query(payload):
            return {"capabilities": self.capabilities()}
        rights = checked_rights(rights)
        spec = self._check(payload, options)
        refuse_unknown_rights(rights, self.dimensions, "a dimension of the semantic manifest")
        spec = {**spec, "filters": restrict_filters(spec["filters"], rights)}
        self._where(spec["filters"], spec["params"])  # a value refused before any query
        return _answer_query(spec, self._layer, self._rows)
