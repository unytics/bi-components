"""PROTOTYPE (branch claude/proto-two-types): the short shape of a definition, read from a block of JSON.

``{"tag", "type": "echarts" | "element", "summary", "kind", "example", "attributes", "check", "query", "uses", "scope"}``
-> ``{"manifest", "query"}``, the same as ``fromShape`` of ``src/definition_shape.js``, line for line
(tests/fixtures/definition_shape.json).
"""

from __future__ import annotations

import json
import re
from typing import Any

TYPES = ["echarts", "element"]
_KINDS = ["chart", "value", "table", "explore", "filter"]
LIBRARY_ATTRIBUTES = {
    "table": "table", "measure": "measure", "measures": "measures", "by": "by", "breakdown-by": "breakdownBy", "breakdown-limit": "breakdownLimit",
    "sort-by": "sortBy", "limit": "limit", "format": "format", "title": "title", "where": "where", "date-column": "dateColumn",
    "time": "time", "compare": "compare", "height": "height", "download": "download", "colors": "colors", "labels": "labels",
    "stacked": "stacked", "reference": "reference", "axis": "axis", "tooltip": "tooltip", "annotations": "annotations",
}
_QUERY_COMMON = ["table", "where", "date-column", "title", "format", "download"]
_EXAMPLE_VALUES = {"table": "orders", "measure": "revenue", "measures": "revenue, orders", "by": "country", "time": "month", "compare": "previous", "breakdown-by": "channel"}
DATA_KEYS = ["tag", "type", "kind", "summary", "example", "attributes", "check", "query", "uses", "scope"]
QUERY_DATA = ["multi", "breakdownLimit"]
_OR = re.compile(r"^or\s+[a-z][\w-]*(\s+or\s+[a-z][\w-]*)*$")


class ShapeError(ValueError):
    pass


def _attributes_of(tag: str, written: Any, kind_type: str, asks: bool, shared: dict) -> tuple[dict, list, bool]:
    if not isinstance(written, dict):
        raise ShapeError(f"<{tag}>: attributes is {{ name: {{ required, type, default, description }} }}: attributes: {{ measure: {{ required: true }} }}.")
    if written.get("measure") is not None and written.get("measures") is not None:
        raise ShapeError(f"<{tag}>: attributes has measure (one) or measures (several), not both.")
    names = list(written)
    implied = [*_QUERY_COMMON, *(["height"] if kind_type == "echarts" else []), *(["sort-by", "limit"] if written.get("by") is not None else [])] if asks else []
    attributes: dict = {}
    requires: list = []
    for name in [*(one for one in implied if one not in names), *names]:
        own = written.get(name)
        own = {} if own is None else own
        if not isinstance(own, dict):
            raise ShapeError(f"<{tag}>: attributes.{name} is an object: {{ required: true }}, {{ type: 'integer', default: 100, description: '...' }}.")
        library = shared.get(LIBRARY_ATTRIBUTES[name]) if name in LIBRARY_ATTRIBUTES else None
        keys = {key: value for key, value in own.items() if key != "required"}
        required = own.get("required")
        entry = library if library is not None and not keys else {**(library or {"type": "text"}), **keys}
        if library is None and not isinstance(entry.get("description"), str):
            raise ShapeError(f"<{tag}>: attributes.{name} is not an attribute of the library: it needs a description, what a model reads: {{ type: 'integer', description: 'The end of the gauge.' }}.")
        key = "measure" if name == "measures" else name
        attributes[key] = entry
        if "required" in own:
            if required is True:
                requires.append([key])
            elif isinstance(required, str) and _OR.fullmatch(required.strip()):
                others = ["measure" if one == "measures" else one for one in re.split(r"\s+or\s+|^or\s+", required.strip()) if one]
                group = sorted([key, *others])
                if not any(one == group for one in requires):
                    requires.append(group)
            elif required is not False:
                raise ShapeError(f"<{tag}>: attributes.{name}.required is true, or 'or <attribute>' for one of two: by: {{ required: 'or time' }}.")
    for group in requires:
        unknown = next((name for name in group if name not in attributes), None)
        if unknown:
            raise ShapeError(f'<{tag}>: attributes: "{unknown}" is required with {" or ".join(group)} but is not an attribute: add it, {unknown}: {{}}.')
    return attributes, requires, written.get("measures") is not None


def _kind_of(kind_type: str, asks: bool, attributes: dict, multi: bool) -> str:
    if kind_type == "echarts":
        return "chart"
    if not asks:
        return "explore"
    return "table" if "by" in attributes or multi else "value" if "measure" in attributes else "table"


def _example_of(tag: str, attributes: dict, requires: list) -> str:
    parts = []
    for group in requires:
        name = group[0]
        entry = attributes[name]
        if name == "measure" and entry.get("type") == "measures":
            value = _EXAMPLE_VALUES["measures"]
        elif name in _EXAMPLE_VALUES:
            value = _EXAMPLE_VALUES[name]
        elif "example" in entry:
            value = entry["example"]
        elif "default" in entry:
            value = entry["default"]
            value = ("true" if value else "false") if isinstance(value, bool) else str(value)
        else:
            values = entry.get("values") or []
            value = values[0] if values else "..."
        parts.append(f' {name}="{str(value).replace(chr(34), "&quot;")}"')
    return f"<{tag}{''.join(parts)}></{tag}>"


def from_shape(definition: dict, shared: dict) -> dict:
    """The data of a definition of the short shape -> {"manifest", "query"}; raises ShapeError with what to write."""
    tag, kind_type = definition.get("tag"), definition.get("type")
    if kind_type not in TYPES:
        raise ShapeError(f'<{tag}>: type is "echarts" (render returns an ECharts option) or "element" (render returns HTML, or mount and update draw), not {json.dumps(kind_type)}.')
    if "manifest" in definition:
        raise ShapeError(f"<{tag}>: with type, summary, kind, example and attributes are written at the top of the definition, not in manifest.")
    summary = definition.get("summary")
    if not isinstance(summary, str) or not summary.strip():
        raise ShapeError(f"<{tag}>: summary is what it shows, in one sentence: what a model reads.")
    query = definition.get("query", {})
    query = {} if query is None else query
    if query is not False and not isinstance(query, dict):
        raise ShapeError(f"<{tag}>: query is false (no query of its own: a composition of other tags), or what changes the query derived from its attributes: {{ sort, spec, extras, breakdownLimit }}.")
    asks = query is not False
    if kind_type == "echarts" and not asks:
        raise ShapeError(f"<{tag}>: an echarts component draws its answer: query: false is for an element made of other tags.")
    attributes, requires, multi = _attributes_of(tag, definition.get("attributes", {}) if definition.get("attributes") is not None else {}, kind_type, asks, shared)
    kind = definition.get("kind")
    if "kind" in definition and kind not in _KINDS:
        raise ShapeError(f"<{tag}>: kind is one of {', '.join(_KINDS)}: it is derived from the type and the attributes when not written.")
    uses = definition.get("uses")
    if "uses" in definition and not (isinstance(uses, list) and all(isinstance(one, str) for one in uses)):
        raise ShapeError(f"<{tag}>: uses is the list of the tags render writes: uses: ['score-card', 'line-chart'].")
    if "scope" in definition and definition["scope"] != "page":
        raise ShapeError(f"<{tag}>: scope is 'page' (the view values its HTML reads and writes are those of the page), or not written (its own).")
    manifest = {
        "kind": kind if kind is not None else _kind_of(kind_type, asks, attributes, multi),
        "summary": summary,
        "example": definition["example"] if "example" in definition else _example_of(tag, attributes, requires),
        **({"requires": requires} if requires else {}),
        "attributes": attributes,
    }
    check = {"check": definition["check"]} if "check" in definition else {}
    internal = {**query, "multi": query.get("multi", multi), **check} if asks else {"none": True, **check}
    return {"manifest": manifest, "query": internal}
