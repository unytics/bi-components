"""Rows written in the page, `<static-data name="gaps">[{"country": "France", "gap": 1200}]</static-data>`, as the
validator checks them: src/static_data.js, with the same messages (tests/fixtures/validate_dashboard.json). The page and
the renderer of the outputs read the rows in JavaScript."""

from __future__ import annotations

import json
import re
from typing import Any

from . import _attributes as A

STATIC_TAG = "static-data"
MAX_ROWS = 1000
STATIC_NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,99}")

# What a component cannot ask of rows written in the page
REFUSED = {
    "compare": "they have no period. Write the change in a column of its own",
    "totals": "they are never added up. Write the total in a <score-card>",
    "subtotals": "they are never added up. Write the subtotals as rows",
    "sparkline": "they have no period. Draw a <line-chart> beside it",
}


class StaticProblem(ValueError):
    pass


def _tag(name: str) -> str:
    return f'<{STATIC_TAG} name="{name}">'


def _constant(word: str) -> None:
    raise ValueError(word)  # NaN and Infinity are not JSON


def read_rows(name: str, text: str) -> dict[str, list]:
    """`{"columns": [name], "rows": [...]}`. An empty text has no rows yet (the script of the page writes them)."""
    if not text.strip():
        return {"columns": [], "rows": []}
    try:
        rows = json.loads(text, parse_constant=_constant)
    except (ValueError, RecursionError):
        rows = None
    if not isinstance(rows, list) or not all(isinstance(row, dict) for row in rows):
        raise StaticProblem(f'{_tag(name)} holds a list of rows in JSON: [{{"country": "France", "gap": 1200}}]. In HTML, write < as &lt; and & as &amp;')
    if len(rows) > MAX_ROWS:
        raise StaticProblem(f"{_tag(name)} has {len(rows)} rows, {MAX_ROWS} at most: ask the figures with a query, or keep the first rows")
    columns = list(dict.fromkeys(column for row in rows for column in row))
    nested = next((column for column in columns if any(isinstance(row.get(column), (dict, list)) for row in rows)), None)
    if nested is not None:
        raise StaticProblem(f"{_tag(name)}: the column {nested} holds a list or an object. A value is a text, a number, true, false or null")
    return {"columns": columns, "rows": rows}


def attribute_problem(tag: str, attrs: dict) -> tuple[str, str] | None:
    """The attribute a component cannot have on these rows, and why; None when it has none."""
    table = (attrs.get("table") or "").strip()
    attribute = next((name for name in REFUSED if attrs.get(name) is not None and attrs[name] != "false"), None)
    if attribute is None:
        return None
    return attribute, f'{attribute} on <{tag} table="{table}">: the rows of {_tag(table)} are shown as they are, {REFUSED[attribute]}'


def _column_of(columns: list[str], name: str) -> str | None:
    if name in columns:
        return name
    alias = A._split_alias(name)
    expression = alias["expression"].strip()
    return expression if alias["alias"] and expression in columns else None


def _value(value: Any) -> str:
    # 1 and 1.0 are the same number in a page
    return json.dumps(int(value) if isinstance(value, float) and value.is_integer() else value)


def check_query(name: str, table: dict[str, list], spec: dict) -> None:
    """Raises what a query gets wrong about the rows."""
    where = _tag(name)
    if spec.get("date_granularity"):
        raise StaticProblem(f'time cannot regroup the rows of {where}: write by="..." with their column of dates')
    for field, attribute in (("where", "where"), ("date_column", "date-column"), ("normalized", "normalized"), ("params", "param-*")):
        if spec.get(field):
            raise StaticProblem(f"{attribute} does nothing on the rows of {where}, shown as they are: remove it, and write the rows you want")
    columns, rows = table["columns"], table["rows"]
    if not rows:
        return
    keys = [*(spec.get("dimensions") or []), *([spec["breakdown"]] if spec.get("breakdown") else []), *(spec.get("attributes") or [])]
    measures = spec.get("measures") or []
    unknown = [column for column in [*keys, *measures] if _column_of(columns, column) is None]
    if unknown:
        raise StaticProblem(f"{where} has no column {', '.join(unknown)}: write the name of a column, not an expression. Its columns: {', '.join(columns)}")
    if measures:
        read = [_column_of(columns, key) or key for key in keys]
        if len({tuple(_value(row.get(column)) for column in read) for row in rows}) < len(rows):
            raise StaticProblem(f"{where} has several rows for the same {', '.join(read) if read else 'figure (no by)'}, and they are never aggregated: name in by the columns that tell them apart, or write one row for each")
