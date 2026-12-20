"""The shape of a definition (docs/reference/define.md): two types, and its data written at the top.

``{"tag", "type": "echarts" | "element", "summary", "kind", "example", "attributes", "check", "query", "uses", "scope"}``
-> ``{"manifest", "query"}``: its entry in the manifest (kind, summary, example, requires, attributes) and its query
(multi, breakdownLimit, check, none). The same as ``readShape`` of ``src/definition_shape.js``, line for line
(tests/fixtures/definition_shape.json). An earlier shape (manifest, option, html, figure, compose, a class, mount,
level, requires) is refused with the new form.
"""

from __future__ import annotations

import json
import math
import re
from typing import Any

TYPES = ["echarts", "element"]
KINDS = ["chart", "value", "table", "explore", "filter"]
DATA_KEYS = ["tag", "type", "kind", "summary", "example", "attributes", "check", "query", "uses", "scope"]
CODE_KEYS = {
    "echarts": ["render", "click", "maps", "describe", "outputs"],
    "element": ["render", "update", "unmount", "css", "actions", "escape", "inline", "title", "empty", "describe", "outputs"],
}
QUERY_KEYS = ["sort", "spec", "extras", "answer", "breakdownLimit"]
QUERY_DATA = ["breakdownLimit"]

_TAG_LIKE = re.compile(r"[a-z][a-z0-9]*(-[a-z0-9]+)+", re.ASCII)
_OR = re.compile(r"or\s+[a-z][\w-]*(\s+or\s+[a-z][\w-]*)*", re.ASCII)
_QUERY_COMMON = ["table", "where", "date-column", "title", "format", "download"]
_EXAMPLE_VALUES = {"table": "orders", "measure": "revenue", "measures": "revenue, orders", "by": "country", "time": "month", "compare": "previous", "breakdown-by": "channel"}

OLD_KEYS = {
    "manifest": "manifest is not written any more: kind, summary, example and attributes go at the top of the definition, and requires is "
                "required: true on an attribute: { tag, type: 'echarts', summary, attributes: { measure: { required: true } }, render }.",
    "option": "option(answer, ctx) is now type: 'echarts' with render(data, ctx), which returns the option.",
    "html": "html: { render, css, actions } is now type: 'element' with render(data, ctx), css and actions at the top.",
    "figure": "figure: { html, css } is now type: 'element' with render(data, ctx): one measure gets data.value, data.text, data.comparison.",
    "compose": "compose: { template, css } is now type: 'element', query: false, render(data, ctx) and uses: the tags it writes.",
    "element": "element (a class) is now type: 'element' with update(el, data, ctx), and unmount(el) to free what it built.",
    "mount": "mount(el, ctx) is now update(el, data, ctx) alone: el stays the same from one answer to the next, build on the first call "
             "(el.map ||= L.map(el)); unmount(el) frees what it built.",
    "level": "level is now type: 'echarts' or 'element'.",
    "requires": "requires is now uses: the tags render writes.",
}
_OLD_QUERY = {
    "multi": "query.multi is now attributes: { measures: {} } for several measures.",
    "check": "query.check is now check, at the top.",
    "none": "query: { none: true } is now query: false.",
}


class ShapeError(ValueError):
    """What a definition writes wrong, with what to write instead."""


def _problem(tag: Any, message: str) -> ShapeError:
    return ShapeError(f"<{tag}>: {message}")


def _js_string(value: Any) -> str:
    """String(value) of JavaScript, for a value of JSON."""
    if isinstance(value, bool):
        return "true" if value else "false"
    if value is None:
        return "null"
    if isinstance(value, float) and math.isfinite(value) and value == int(value):
        return str(int(value))
    if isinstance(value, list):
        return ",".join("" if one is None else _js_string(one) for one in value)
    if isinstance(value, dict):
        return "[object Object]"
    return str(value)


def _truthy(value: Any) -> bool:
    """A value of JSON as JavaScript tests it: an object or a list is true, even empty."""
    return not (value is None or value is False or value == "" or (isinstance(value, (int, float)) and not isinstance(value, bool) and (value == 0 or value != value)))


def old_shape(definition: dict) -> str | None:
    """What an earlier shape writes, said with the new form: a message, or None."""
    key = next((one for one in OLD_KEYS if one in definition), None)
    if key:
        return OLD_KEYS[key]
    query = definition.get("query") if isinstance(definition.get("query"), dict) else {}
    old = next((one for one in _OLD_QUERY if one in query), None)
    return _OLD_QUERY[old] if old else None


def _kind_of(kind_type: str, asks: bool, names: list[str]) -> str:
    if kind_type == "echarts":
        return "chart"
    if not asks:
        return "explore"
    return "table" if "by" in names or "measures" in names else "value" if "measure" in names else "table"


def _attributes_of(tag: Any, written: Any, kind_type: str, asks: bool, builtin: bool, library: dict) -> tuple[dict, list]:
    if not isinstance(written, dict):
        raise _problem(tag, "attributes is { name: { required, type, default, description } }: attributes: { measure: { required: true } }.")
    if _truthy(written.get("measure")) and _truthy(written.get("measures")):
        raise _problem(tag, "attributes has measure (one) or measures (several), not both.")
    names = list(written)
    implied = [*_QUERY_COMMON, *(["height"] if kind_type == "echarts" else []), *(["sort-by", "limit"] if "by" in names else [])] if asks else []
    attributes: dict = {}
    requires: list = []
    for name in [*names, *(one for one in implied if one not in names)]:
        own = written[name] if name in written else {}
        if own is False and name in implied:
            continue
        if not isinstance(own, dict):
            leave = ", or false to leave it out" if name in implied else ""
            raise _problem(tag, f"attributes.{name} is an object: {{ required: true }}, {{ type: 'integer', default: 100, description: '...' }}{leave}.")
        shared = library.get(name)
        keys = {key: value for key, value in own.items() if key != "required"}
        if shared is not None and not keys:
            entry = shared
        else:
            merged = {**(shared if shared is not None else {"type": "text"}), **keys} if "type" not in keys else keys
            entry = {key: value for key, value in merged.items() if value is not None}
            if not isinstance(entry.get("type"), str):
                raise _problem(tag, f"attributes.{name}.type is a text: 'integer', 'boolean', 'text', 'enum', 'measure', 'dimension'...")
            if not isinstance(entry.get("description"), str) and not builtin:
                raise _problem(tag, (
                    f"attributes.{name} is written with its type: it replaces the attribute of the library, and needs a description, what a model reads. "
                    "Without type, the keys written change that of the library."
                ) if shared is not None else (
                    f"attributes.{name} is not an attribute of the library: it needs a description, what a model reads: "
                    "{ type: 'integer', description: 'The end of the gauge.' }."
                ))
        key = "measure" if name == "measures" else name
        attributes[key] = entry
        if "required" not in own or own["required"] is False:
            continue
        required = own["required"]
        if required is True:
            requires.append([key])
        elif isinstance(required, str) and _OR.fullmatch(required.strip()):
            others = ["measure" if one == "measures" else one for one in re.split(r"\s+or\s+|^or\s+", required.strip()) if one]
            group = [key, *others]
            if not any(sorted(one) == sorted(group) for one in requires):
                requires.append(group)
        else:
            raise _problem(tag, f"attributes.{name}.required is true, or 'or <attribute>' for one of two: by: {{ required: 'or time' }}.")
    for group in requires:
        unknown = next((name for name in group if name not in attributes), None)
        if unknown:
            raise _problem(tag, f'attributes: "{unknown}" is required with {" or ".join(group)} but is not an attribute: add it, {unknown}: {{}}.')
    return attributes, requires


def _example_of(tag: str, attributes: dict, requires: list) -> str:
    parts = []
    for group in requires:
        name = group[0]
        entry = attributes[name]
        # (a value of the list of the attribute, when it has one)
        usual = None if isinstance(entry.get("values"), list) and _EXAMPLE_VALUES.get(name) not in entry["values"] else _EXAMPLE_VALUES.get(name)
        if name == "measure" and entry.get("type") == "measures":
            value = _EXAMPLE_VALUES["measures"]
        elif usual is not None:
            value = usual
        elif "default" in entry:
            value = _js_string(entry["default"])
        else:
            values = entry.get("values")
            value = values[0] if isinstance(values, list) and values and values[0] is not None else "..."
        parts.append(f' {name}="{_js_string(value).replace(chr(34), "&quot;")}"')
    return f"<{tag}{''.join(parts)}></{tag}>"


def read_shape(definition: dict, shared: dict, *, builtin: bool = False) -> dict:
    """The data of a definition -> {"manifest", "query"}; raises ShapeError with what to write.
    `shared`: the attributes of the library ({"LIBRARY", "VALUE_LIBRARY"} of the manifest)."""
    tag, kind_type = definition.get("tag"), definition.get("type")
    old = old_shape(definition)
    if old:
        raise _problem(tag, old)
    if kind_type not in TYPES:
        written_type = json.dumps(kind_type, ensure_ascii=False, separators=(",", ":")) if "type" in definition else "undefined"
        raise _problem(tag, f"type is 'echarts' (render returns an ECharts option) or 'element' (render returns HTML), not {written_type}.")
    allowed = [*DATA_KEYS, *CODE_KEYS[kind_type], *(["semanticExample", "only"] if builtin else [])]
    unknown = [key for key in definition if key not in allowed]
    if unknown:
        raise _problem(tag, f"a definition of type {kind_type} has no {', '.join(unknown)}: it takes {', '.join(dict.fromkeys(allowed))}.")
    summary = definition.get("summary")
    if not isinstance(summary, str) or (not builtin and not summary.strip()):
        raise _problem(tag, "summary is what it shows, in one sentence: what a model reads.")
    if "example" in definition and not isinstance(definition["example"], str):
        raise _problem(tag, f"example is the tag as a dashboard writes it: example: '<{tag} measure=\"revenue\"></{tag}>'.")
    query = definition.get("query")
    query = {} if query is None else query
    if query is not False and not isinstance(query, dict):
        raise _problem(tag, f"query is false (no query of its own), or what changes the query its attributes make: {{ {', '.join(QUERY_KEYS)} }}.")
    asks = query is not False
    if asks:
        wrong = next((key for key in query if key not in QUERY_KEYS), None)
        if wrong:
            raise _problem(tag, f"query has no {wrong}: it takes {', '.join(QUERY_KEYS)}.")
        limit = query.get("breakdownLimit")
        if "breakdownLimit" in query and not (isinstance(limit, (int, float)) and not isinstance(limit, bool) and math.isfinite(limit) and limit == int(limit) and limit > 0):
            raise _problem(tag, "query.breakdownLimit is a whole number above 0.")
    if kind_type == "echarts" and not asks:
        raise _problem(tag, "a component of type echarts draws its answer: query: false is for an element.")
    if "kind" in definition and definition["kind"] not in KINDS:
        raise _problem(tag, f"kind is one of {', '.join(KINDS)}: it is derived from the type and the attributes when not written.")
    uses = definition.get("uses")
    if "uses" in definition and not (isinstance(uses, list) and all(isinstance(one, str) and _TAG_LIKE.fullmatch(one) for one in uses)):
        raise _problem(tag, "uses is the list of the tags render writes: uses: ['score-card', 'line-chart'].")
    if "scope" in definition and definition["scope"] != "page":
        raise _problem(tag, "scope is 'page' (the view values its HTML names are those of the page), or not written (its own).")
    written = definition.get("attributes")
    written = {} if written is None else written
    names = [name for name in written if written[name] is not False] if isinstance(written, dict) else []
    kind = definition["kind"] if definition.get("kind") is not None else _kind_of(kind_type, asks, names)
    library = (shared.get("VALUE_LIBRARY") if kind == "value" else shared.get("LIBRARY")) or {}
    attributes, requires = _attributes_of(tag, written, kind_type, asks, builtin, library)
    manifest = {
        "kind": kind,
        "summary": summary,
        "example": definition["example"] if "example" in definition else _example_of(tag, attributes, requires),
        **({"semanticExample": definition["semanticExample"]} if "semanticExample" in definition else {}),
        **({"only": definition["only"]} if "only" in definition else {}),
        **({"requires": requires} if requires else {}),
        "attributes": attributes,
    }
    check = {"check": definition["check"]} if "check" in definition else {}
    internal = {**query, "multi": (attributes.get("measure") or {}).get("type") == "measures", **check} if asks else {"none": True, **check}
    return {"manifest": manifest, "query": internal}
