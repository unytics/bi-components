"""The contract between the components and an engine: its version, its two JSON Schemas, and capabilities.

    from bi_components import Engine
    from bi_components.contract import capabilities

    class MyEngine(Engine):
        def capabilities(self):    # the answer to {"mode": "capabilities"}, which Engine.answer gives
            return capabilities(modes=["semantic"], comparisons=["yoy", {"name": "comparable", "label": "Comparable period"}],
                                dictionary={"measures": [{"name": "revenue", "format": "eur"}], "dimensions": [...]})

The schemas are the files of the `schema/` folder of the repository (`schema("query-spec")`, `schema("answer")`),
carried by the package. `capabilities` is the port of `checkCapabilities` of `src/capabilities.js`.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

__all__ = ["CONTRACT", "MODES", "COMPARISON_LABELS", "capabilities", "is_capabilities_query", "schema"]

CONTRACT = "1"
MODES = ("semantic", "table", "named")
NAME = re.compile(r"\w{1,100}")
# The comparisons of the components (compare="year | month | previous"), and what a page may call them
COMPARISON_LABELS = {"yoy": "Same period, a year before", "mom": "Same period, a month before", "prev_period": "The period just before"}
SCHEMAS = ("query-spec", "answer", "answers")


def is_capabilities_query(spec: Any) -> bool:
    """Whether a query asks what the engine accepts: `{"mode": "capabilities"}`."""
    return isinstance(spec, dict) and spec.get("mode") == "capabilities"


def _refuse(message: str):
    raise TypeError(f"capabilities: {message}")


def capabilities(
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
    """What an engine answers to `{"mode": "capabilities"}`, checked (`schema/answer.schema.json#/$defs/capabilities`).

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
    result: dict[str, Any] = {"contract": CONTRACT, "modes": list(dict.fromkeys(modes))}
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
    return {**result, **more}


def schema(name: str) -> dict[str, Any]:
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
