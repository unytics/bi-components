"""The filters of a query as filters of MetricFlow (`where`), for the two engines that send them: MetricFlow in
this process (`bi_components.metricflow`) and the dbt Semantic Layer, which runs MetricFlow on dbt's servers
(`bi_components.dbt_semantic_layer`).

A filter of MetricFlow is SQL with Jinja in it: `{{ Dimension('order__country') }} IN ('France')`. The page never
writes one. Names come from the metadata of the engine; values become SQL literals written here.
"""

from __future__ import annotations

import math
from typing import Any

from ._js import fail

# Engines whose text literals read a backslash as an escape: it is doubled there. Names as MetricFlow (`BigQuery`)
# and the dbt Semantic Layer (`BIGQUERY`, `DATABRICKS_SPARK`) write them, compared in lower case.
BACKSLASH_ESCAPES = {"bigquery", "databricks", "databricks_spark", "apache_spark", "snowflake", "clickhouse"}
# Engines whose escapes are not known here: a backslash in a value is refused rather than guessed
UNKNOWN_DIALECTS = {"", "unknown"}
TEXT_TYPES = {"bigquery": "STRING", "databricks": "STRING", "databricks_spark": "STRING", "apache_spark": "STRING"}


def text_literal(value: str, dialect: str) -> str:
    """A text as a SQL literal in a filter of MetricFlow. Quotes are doubled (backslashes too where the engine
    reads them as escapes), and every `{` closes the literal, so that no `{{`, `{%` or `{#` reaches the Jinja
    of MetricFlow: `a{{b` is written `'a{' || '{b'`."""
    dialect = (dialect or "").lower()
    if "\x00" in value:
        fail("A filter value holds a NUL character")
    if "\\" in value and dialect in UNKNOWN_DIALECTS:
        fail("A filter value holds a backslash, and the SQL dialect of the engine is not known")
    escaped = value.replace("'", "''")
    if dialect in BACKSLASH_ESCAPES:
        escaped = escaped.replace("\\", "\\\\")
    return "'" + escaped.replace("{", "{' || '") + "'"


def number_literal(value: Any) -> str:
    if not (isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)):
        fail("Invalid number in a filter")
    return repr(int(value)) if float(value).is_integer() and abs(value) < 2**53 else repr(float(value))


def filter_text(item: Any) -> str:
    """Filter values as text, as JavaScript writes them (`_filter_values` of the measures engine)."""
    if isinstance(item, bool):
        return "true" if item else "false"
    if isinstance(item, float) and item.is_integer():
        return str(int(item))
    return str(item)


def metricflow_where(filters: dict[str, Any], params: dict[str, Any], dimensions: dict[str, str],
                     param_where: dict[str, str], dialect: str) -> list[str]:
    """The filters and params of a query, as filters of MetricFlow.

    - `dimensions`: `{name of the components: name of MetricFlow}` (`{"country": "order__country"}`). A filter
      on any other name is refused: it may come from the rights of the viewer, after the check of the query.
    - `param_where`: `{param: where}`, written by the application; `{value}` in it is the value, as a literal.
    - `dialect`: the SQL of the warehouse (`DuckDB`, `BIGQUERY`...), for the literals."""
    dialect = (dialect or "").lower()
    text_type = TEXT_TYPES.get(dialect, "VARCHAR")
    where = []
    for name, value in filters.items():
        if name not in dimensions:
            fail(f"Unknown dimension in filters: {str(name)[:100]}")
        column = "{{ Dimension('" + dimensions[name] + "') }}"
        as_text = f"CAST({column} AS {text_type})"
        if isinstance(value, dict):  # a condition, checked by validate_spec: {"between": [a, b]} or {"contains": "text"}
            if "contains" in value:
                needle = f"LOWER({text_literal(filter_text(value['contains']), dialect)})"
                haystack = f"LOWER({as_text})"
                where.append(f"STRPOS({haystack}, {needle}) > 0" if dialect == "bigquery" else f"POSITION({needle} IN {haystack}) > 0")
            else:
                for end, operator in zip(value["between"], (">=", "<=")):
                    if end is not None:
                        literal = text_literal(end, dialect) if isinstance(end, str) else number_literal(end)
                        where.append(f"{column} {operator} {literal}")
            continue
        values = value if isinstance(value, list) else [value]
        if not values:  # `IN ()`: refused rather than sent
            fail(f"No value in the filter on {str(name)[:100]}")
        where.append(f"{as_text} IN ({', '.join(text_literal(filter_text(item), dialect) for item in values)})")
    for name, value in params.items():
        condition = param_where[name]
        if "{value}" in condition:
            literal = number_literal(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else text_literal(str(value), dialect)
            condition = condition.replace("{value}", literal)
        where.append(condition)
    return where
