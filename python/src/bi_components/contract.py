"""The contract between the components and an engine: its number, its JSON Schemas, and capabilities.

    from bi_components import Engine
    from bi_components.contract import build_capabilities

    class MyEngine(Engine):
        def capabilities(self):    # {"contract": 1, "capabilities": ...} answers {"contract": 1, "mode": "capabilities"}
            return build_capabilities(modes=["semantic"], comparisons=["yoy", {"name": "comparable", "label": "Comparable period"}],
                                dictionary={"measures": [{"name": "revenue", "format": "eur"}], "dimensions": [...]})

The schemas are the files of the `schema/` folder of the repository (`Engine.schema("query-spec")`, `Engine.schema("answer")`),
carried by the package. `build_capabilities` is the port of `checkCapabilities` of `src/capabilities.js`.

`CONTRACT` is the contract number: one integer for every format two versions of BI Components may exchange, or that
is saved and read again (each query and answer, each message between a frame and its Host, the measures file, the
answers file of the outputs). Raised when any of them breaks. Before 2.0.0, a reader takes this one only, and refuses
another or none with a message naming both.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from .errors import QueryError

__all__ = ["CONTRACT", "build_capabilities"]

CONTRACT = 2
MODES = ("semantic", "table", "named")
NAME = re.compile(r"\w{1,100}")
# The comparisons of the components (compare="year | month | previous"), and what a page may call them
COMPARISON_LABELS = {"yoy": "Same period, a year before", "mom": "Same period, a month before", "prev_period": "The period just before"}
SCHEMAS = ("query-spec", "answer", "answers")


def _is_contract(value: Any) -> bool:
    """Whether a value is the contract of this version: the integer 1, not "1", 1.0 nor True."""
    return type(value) is int and value == CONTRACT


def _show_contract(value: Any) -> str:
    """How a contract read is written in a message: the number, a text in quotes, `none` when there is none
    (`showContract` of `src/capabilities.js`)."""
    return "none" if value is None else json.dumps(value, separators=(",", ":"), ensure_ascii=False, default=str)


def _check_contract(value: Any, what: str) -> int:
    """The contract of a file or an answer, checked: raises TypeError "<what>: contract is 1 (this version of
    BI Components), not 2" (`checkContract` of `src/capabilities.js`)."""
    if not _is_contract(value):
        raise TypeError(f"{what}: contract is {CONTRACT} (this version of BI Components), not {_show_contract(value)}")
    return value


def _check_query_contract(query: Any) -> int:
    """The contract of a query, checked first by every engine: raises `QueryError` naming both numbers and what to
    load (`checkQueryContract` of `src/capabilities.js`)."""
    value = query.get("contract") if isinstance(query, dict) else None
    if value is None:
        raise QueryError(f"This query has no contract: this engine answers contract {CONTRACT}. Load a version of BI Components that sends contract {CONTRACT}.")
    if not _is_contract(value):
        raise QueryError(f"This query is of contract {_show_contract(value)[:50]}: this engine answers contract {CONTRACT}. Load a version of BI Components that sends contract {CONTRACT}, or update the engine.")
    return value


def _is_capabilities_query(spec: Any) -> bool:
    """Whether a query asks what the engine accepts: `{"contract": 1, "mode": "capabilities"}`. Raises `QueryError` for
    one of another contract, or of none."""
    if isinstance(spec, dict) and spec.get("mode") == "capabilities":
        _check_query_contract(spec)
        return True
    return False


def _refuse(message: str):
    raise TypeError(f"capabilities: {message}")


def build_capabilities(
    *,
    modes: list[str],
    comparisons: list[str | dict] | None = None,
    dialect: str | None = None,
    dictionary: dict | None = None,
    params: dict | None = None,
    tables: dict | None = None,
    views: dict | None = None,
    **more: Any,
) -> dict[str, Any]:
    """What an engine answers to `{"contract": 1, "mode": "capabilities"}` in `capabilities`, checked
    (`schema/answer.schema.json#/$defs/capabilities`). The answer says `"contract": 1` beside it, as every answer.

    - `modes`: those it accepts, among semantic, table and named.
    - `comparisons`: the values of `period_comparison_method` it knows: names, or `{"name", "label", "description"}`
      for its own (a comparable period of a retail calendar).
    - `dialect`: the SQL dialect of the expressions of table mode (duckdb, bigquery...).
    - `dictionary`: `{"measures": [{name, label, format, description, synonyms}], "dimensions": [{name, label,
      description, synonyms, attribute_of}]}`, as in a file of measures, without SQL.
    - `params`: `{name: {type, label, description}}`, the `param-*` it reads.
    - `tables`: `{table: [columns]}`, for table mode.
    - `views`: `{"dialect", "tables": {table: [columns]}, "max_views"}`: the engine takes the `<source-view>` of a
      sandboxed dashboard, checks them and answers them (`bi_components.views.ViewRegistry.capabilities`).

    What is left out is not checked by `validateDashboard`. Raises `TypeError` for a wrong shape."""
    if not isinstance(modes, (list, tuple)) or any(mode not in MODES for mode in modes):
        _refuse(f"modes is a list of {', '.join(MODES)}")
    result: dict[str, Any] = {"modes": list(dict.fromkeys(modes))}
    if comparisons is not None:
        if not isinstance(comparisons, (list, tuple)):
            _refuse("comparisons is a list of names, or of {name, label}")
        for comparison in comparisons:
            name = comparison.get("name") if isinstance(comparison, dict) else comparison
            if not isinstance(name, str) or not NAME.fullmatch(name):
                _refuse(f"{json.dumps(comparison)} is not a comparison: a name (letters, digits and _), or {{name, label}}")
        result["comparisons"] = list(comparisons)
    if dialect is not None:
        if not isinstance(dialect, str) or not dialect:
            _refuse('dialect is a text, such as "duckdb" or "bigquery"')
        result["dialect"] = dialect
    if dictionary is not None:
        def named(items: Any) -> bool:
            return isinstance(items, list) and all(isinstance(item, dict) and isinstance(item.get("name"), str) and item["name"] for item in items)

        if not isinstance(dictionary, dict) or not named(dictionary.get("measures", [])) or not named(dictionary.get("dimensions", [])):
            _refuse("dictionary is {measures: [{name, label, format, ...}], dimensions: [{name, label, attribute_of, ...}]}")
        result["dictionary"] = dictionary
    if params is not None:
        if not isinstance(params, dict) or not all(isinstance(item, dict) for item in params.values()):
            _refuse("params is {name: {type, label, description}}")
        result["params"] = params
    if tables is not None:
        if not isinstance(tables, dict) or not all(isinstance(columns, (list, tuple)) for columns in tables.values()):
            _refuse("tables is {table: [columns]}")
        result["tables"] = {table: list(columns) for table, columns in tables.items()}
    if views is not None:
        from ._attributes import check_capabilities
        check_capabilities({**result, "views": views})  # its tables, its dialect, and the table mode it needs
        result["views"] = views
    if "contract" in more:
        _refuse(f'contract is {CONTRACT} (this version of BI Components), not {_show_contract(more["contract"])} inside capabilities: write "contract": {CONTRACT} at the top of the answer, next to capabilities')
    return {**result, **more}


def _schema(name: str) -> dict[str, Any]:
    """The JSON Schema `query-spec`, `answer` or `answers` (the answers file of the outputs) of the contract, as a dict (for `jsonschema`, a test of your engine)."""
    if name not in SCHEMAS:
        raise ValueError(f"The schemas are {', '.join(SCHEMAS)}")
    here = Path(__file__).resolve().parent
    # In the package, copied by setup.py; in the repository, the files themselves
    for folder in (here / "schema", here.parents[2] / "schema"):
        path = folder / f"{name}.schema.json"
        if path.is_file():
            return json.loads(path.read_text(encoding="utf-8"))
    raise FileNotFoundError(f"{name}.schema.json is not in the package: build it from the repository (python/setup.py)")
