"""How the components read their attributes: the pure functions of the JavaScript the validator needs.

Ports of parts of `src/query_spec.js`, `src/format.js`, `src/components/series.js`, `src/components/chart_shapes.js`,
`src/components/table_helpers.js` and `src/capabilities.js`, in the order of those files, with their messages:
`validate.py` must reach the verdicts of `src/validate.js` (the cases of tests/fixtures/validate_dashboard.json run
in both languages). Only what the validator calls is here.
"""

from __future__ import annotations

import json
import math
import re
from typing import Any

from ._js import SPACE, js_number, number_text, parse_int, pattern, trim
from .contract import CONTRACT, _show_contract
from .measures import CURRENCIES
from .sql import _is_aggregate, _split_alias


class AttributeProblem(ValueError):
    """What a component throws for an attribute it cannot read. `code`: the code the validator reports it under."""

    def __init__(self, message: str, code: str | None = None):
        super().__init__(message)
        self.code = code


def _refuse(message: str, code: str | None = None):
    raise AttributeProblem(message, code)


# ---------------------------------------------------------------------------
# src/query_spec.js
# ---------------------------------------------------------------------------

def split_list(raw: Any) -> list[str]:
    """Splits on top-level commas only: "sum(a), round(avg(b), 2)" -> ["sum(a)", "round(avg(b), 2)"]."""
    parts = []
    depth = 0
    quote = None
    current = ""
    for char in raw or "":
        if quote:
            quote = None if char == quote else quote
        elif char in ("'", '"'):
            quote = char
        elif char == "(":
            depth += 1
        elif char == ")":
            depth -= 1
        if char == "," and depth == 0 and not quote:
            parts.append(current)
            current = ""
        else:
            current += char
    parts.append(current)
    return [part for part in map(trim, parts) if part]


def display_name(value: Any) -> str:
    """The name shown for a measure or a dimension: its alias when it has one."""
    return _split_alias(value)["alias"] or value


_SORT = pattern(r"(.*?)\s+(asc|desc)", re.IGNORECASE)


def parse_sort(raw: Any) -> dict:
    """"sum(cost) desc" -> {"sort_by": "sum(cost)", "sort_ascending": False}"""
    value = trim(raw or "")
    if not value:
        return {"sort_by": None, "sort_ascending": None}
    match = _SORT.fullmatch(value)
    if match:
        return {"sort_by": trim(match[1]), "sort_ascending": match[2].lower() == "asc"}
    return {"sort_by": value, "sort_ascending": None}


# compare="year | month | previous": the names the engines know (`period_comparison_method`)
COMPARISONS = {"year": "yoy", "month": "mom", "previous": "prev_period"}


def comparison_method(value: str | None) -> str | None:
    """The comparison of a component, its `compare` attribute, with no option of the page set."""
    if value is None:
        return None
    word = trim(value)
    if word in ("", "auto"):
        return None
    if word in COMPARISONS:
        return COMPARISONS[word]
    # A comparison of the engine (yoy_364, or one it declares in its capabilities): sent as it is
    if not re.fullmatch(r"\w{1,100}", word):
        _refuse(f'compare="{value}": write compare="year", "month" or "previous", or a comparison of the engine (or compare alone, to follow the page).')
    return word


def build_query_spec(attrs: dict[str, str], *, multi: bool = False, default_sort: dict | None = None, default_breakdown_limit: int = 6) -> dict:
    """`buildQuerySpec(attrs, {}, options)`: the query of a component as the page loads, before any filter or
    option is chosen (an `*-option` attribute has no value yet: the attribute itself is used)."""
    default_sort = default_sort or {}

    def get(*names: str) -> str | None:
        for name in names:
            if attrs.get(name) is not None:
                return attrs[name]
        return None

    def flag(*names: str) -> bool:
        value = get(*names)
        return value is not None and value != "false"

    def choice(attribute: str, fallback: str | None = None) -> str | None:
        value = get(attribute)
        if value is None:
            return None
        return fallback if value in ("", "auto") else value

    params = {}
    for name, value in attrs.items():
        if name.startswith("param-") and len(name) > 6 and value is not None:
            params[name[6:].replace("-", "_")] = True if value in ("", "true") else False if value == "false" else value

    def with_params(spec: dict) -> dict:
        return {**spec, "params": params} if params else spec

    raw_measures = get("measure")
    raw_measures = "" if raw_measures is None else raw_measures
    measures = split_list(raw_measures) if multi else [measure for measure in [trim(raw_measures)] if measure]
    dimensions = split_list(get("by"))
    repeat = trim(get("repeat-by") or "") or None
    breakdown = trim(get("breakdown-by") or "") or repeat
    attributes = split_list(get("attributes"))
    table = trim(get("table") or "") or None

    sort = parse_sort(get("sort-by"))
    sort_by, sort_ascending = sort["sort_by"], sort["sort_ascending"]
    if sort_by is None:
        sort_by = default_sort.get("sort_by")
        sort_ascending = default_sort.get("sort_ascending")
    if sort_by is not None:
        aliased = next(
            (column for column in [*measures, *dimensions, *attributes] if (_split_alias(column)["alias"] or "").lower() == sort_by.lower() and _split_alias(column)["alias"]),
            None,
        )
        sort_by = aliased or sort_by
    if sort_ascending is None:
        sort_ascending = sort_by is not None and sort_by not in measures and not (table and _is_aggregate(sort_by))

    limit = parse_int(get("limit")) if get("limit") is not None else None
    limit = limit or None
    date_granularity = choice("time", "month")

    if table:
        spec = {
            "contract": CONTRACT,
            "mode": "table",
            "table": table,
            "measures": measures,
            "dimensions": dimensions,
            "breakdown": breakdown,
            "attributes": attributes,
            "filters": {},
            "date_range": None,
            "sort_by": sort_by,
            "sort_ascending": sort_ascending,
            "limit": limit,
        }
        if get("where"):
            spec["where"] = get("where")
        if get("date-column"):
            spec["date_column"] = get("date-column")
        if date_granularity:
            spec["date_granularity"] = date_granularity
        if breakdown:
            written = get("breakdown-limit")
            spec["breakdown_limit"] = (parse_int(written) if written is not None else None) or (12 if breakdown == repeat else default_breakdown_limit)
        if flag("normalized"):
            spec["normalized"] = True
        return with_params(spec)

    semantic_dimensions = [*dimensions, *([breakdown] if breakdown else [])]
    return with_params({
        "contract": CONTRACT,
        "mode": "semantic",
        "measures": measures,
        "dimensions": semantic_dimensions or None,
        "attributes": attributes or None,
        "date_granularity": date_granularity,
        "date_range": None,
        "filters": None,
        "period_comparison_method": comparison_method(get("compare")),
        "sort_by": sort_by,
        "sort_ascending": sort_ascending,
        "limit": limit,
    })


# ---------------------------------------------------------------------------
# src/format.js
# ---------------------------------------------------------------------------

NAMED_FORMATS = ["eur", "pct", "int", "dec"]
_EXPLICIT_CURRENCY = pattern(r"currency\s*:\s*([A-Za-z]+)", re.IGNORECASE)
_CODE = re.compile(r"[A-Z]{3}")


def currency_of(fmt: Any) -> str | None:
    """"usd", "USD", "currency:usd" -> "USD"; None for any other format."""
    value = trim("" if fmt is None else str(fmt))
    match = _EXPLICIT_CURRENCY.fullmatch(value)
    code = (match[1] if match else value).upper()
    return code if _CODE.fullmatch(code) and code in CURRENCIES else None


_CURRENCY_WORD = re.compile(f"currency[{SPACE}]*(:[{SPACE}]*(.*))?", re.IGNORECASE)


def currency_problem(fmt: Any) -> str | None:
    """What is wrong with a format that tries to name a currency, or None: "currency:XYZ", "currency:"."""
    value = trim("" if fmt is None else str(fmt))
    explicit = _CURRENCY_WORD.fullmatch(value)
    if not explicit or currency_of(value):
        return None
    code = trim(explicit[2] or "")
    return f'"{code}" is not a currency code of ISO 4217 (USD, EUR, GBP, JPY...)' if code else "currency needs its code: currency:USD"


def is_number_format(fmt: Any, named: list[str] = NAMED_FORMATS) -> bool:
    return fmt in named or currency_of(fmt) is not None


CELL_FORMATS = ["bar", "heatmap", "delta", "sparkline"]
RULE_LEVELS = ["good", "bad", "warn"]
_RULE = pattern(r"([A-Za-z_]+)\s*(<=|>=|<|>|=)\s*(.*)")
_NUMBER = re.compile(r"[-+]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][-+]?[0-9]+)?")


def parse_rule(word: Any) -> dict | None:
    """"bad<0.1" -> {"level": "bad", "operator": "<", "value": 0.1, "word": "bad<0.1"}, None when not a rule."""
    written = trim("" if word is None else str(word))
    match = _RULE.fullmatch(written)
    if not match:
        return None
    level = match[1].lower()
    value = float(trim(match[3])) if _NUMBER.fullmatch(trim(match[3])) else math.nan
    return {"level": level, "operator": match[2], "value": value, "word": written, "valid": level in RULE_LEVELS and math.isfinite(value)}


def split_rules(raw: Any) -> dict:
    """The format of a key figure and its rules: "pct:bad<0.1:good>=0.3" -> {"format": "pct", "rules": [...]}."""
    words = ("" if raw is None else str(raw)).split(":")
    rules = []
    while words and parse_rule(words[-1]):
        rules.insert(0, parse_rule(words.pop()))
    return {"format": trim(":".join(words)) or None, "rules": rules}


WIDTH_UNITS = ["em", "rem", "ch", "px", "%"]
_WIDTH = re.compile(r"[0-9]+(\.[0-9]+)?(em|rem|ch|px|%)", re.IGNORECASE)
SERIES_STYLES = ["line", "right"]
_DRAWING = [*CELL_FORMATS, *SERIES_STYLES]
_CURRENCY = re.compile("currency", re.IGNORECASE)


def parse_format(raw: Any) -> dict:
    """The `format` attribute of a chart or a table: {"shared", "entries": [{column, format, draw, cell, rules, width, sparkline}]}."""
    entries = []
    shared = None
    for part in ("" if raw is None else str(raw)).split(","):
        if ":" not in part or _EXPLICIT_CURRENCY.fullmatch(trim(part)):
            shared = trim(part) or shared
            continue
        words = [trim(word) for word in part.split(":")]
        fmt = None
        width = None
        draw: list[str] = []
        rules: list[dict] = []
        while len(words) > 1:
            last = words[-1]
            lower = last.lower()
            if last == "":
                words.pop()
            elif parse_rule(last):
                rules.insert(0, parse_rule(words.pop()))
            elif _WIDTH.fullmatch(last) and width is None:
                width = lower
                words.pop()
            elif lower in _DRAWING and lower not in draw:
                draw.append(lower)
                words.pop()
            elif fmt is None and len(words) > 2 and _CURRENCY.fullmatch(words[-2]):
                fmt = f"currency:{last}"
                del words[-2:]
            elif fmt is None:
                fmt = last
                words.pop()
            else:
                break
        column = trim(":".join(words))
        if column and (fmt is not None or draw or rules or width is not None):
            cell = next((word for word in draw if word in CELL_FORMATS and word != "sparkline"), None)
            entries.append({"column": column, "format": fmt, "draw": draw, "cell": cell, "rules": rules, "width": width, "sparkline": "sparkline" in draw})
    return {"shared": shared, "entries": entries}


# ---------------------------------------------------------------------------
# src/components/series.js
# ---------------------------------------------------------------------------

def parse_references(raw: Any) -> list[dict]:
    """reference="80000:Minimum, 80000..100000:Target zone" -> [{value, to?, label}]. NaN for a value that is not a number."""

    def number(value: str) -> float:
        return js_number(value) if trim(value) else math.nan

    references = []
    for part in split_list(raw):
        colon = part.find(":")
        value = trim(part if colon == -1 else part[:colon])
        label = "" if colon == -1 else trim(part[colon + 1:])
        ends = value.split("..")
        if len(ends) == 2:
            references.append({"value": number(ends[0]), "to": number(ends[1]), "label": label or None})
        else:
            references.append({"value": number(value), "label": label or None})
    return references


def check_references(references: list[dict]) -> None:
    """The part of `checkSeriesOptions` the validator reaches: the values of `reference`."""
    if any(not math.isfinite(reference["value"]) or ("to" in reference and not reference["to"] > reference["value"]) for reference in references):
        _refuse('reference takes numbers, or ranges from low to high, each with an optional label: reference="100000", reference="80000:Minimum, 100000:Target", or reference="80000..100000:Target zone".')


_WORDS = re.compile(f"[{SPACE}]+")


def parse_axis(raw: Any) -> list[dict]:
    """axis="0..150000, right 0..1" -> [{min, max, log}, {min, max, log}]."""
    axes = [{"min": None, "max": None, "log": False}, {"min": None, "max": None, "log": False}]
    if raw is None:
        return axes

    def refuse(why: str):
        _refuse(f'axis="{raw}": {why} Write for instance axis="0..120000", axis="..1", axis="log", or for a second axis axis="0..150000, right 0..1".')

    seen = set()
    for position, group in enumerate(split_list(raw)):
        words = [word for word in _WORDS.split(group) if word]
        index = 1 if words and words[0] == "right" else 0
        if index == 1:
            words.pop(0)
        if index in seen or (position > 0 and index == 0):
            refuse('one group for the first axis, then one that starts with "right" for the second.')
        seen.add(index)
        axis = axes[index]
        for word in words:
            if word == "log":
                axis["log"] = True
                continue
            ends = word.split("..")
            if len(ends) != 2:
                refuse(f'"{word}" is neither a range (min..max) nor log.')
            bounds = []
            for end in ends:
                if end == "":
                    bounds.append(None)
                    continue
                number = js_number(end)
                if not math.isfinite(number):
                    refuse(f'"{end}" is not a number.')
                bounds.append(number)
            axis["min"], axis["max"] = bounds
        if axis["min"] is not None and axis["max"] is not None and axis["min"] >= axis["max"]:
            refuse(f"{number_text(axis['min'])} is not below {number_text(axis['max'])}.")
        if axis["log"] and ((axis["min"] is not None and axis["min"] <= 0) or (axis["max"] is not None and axis["max"] <= 0)):
            refuse("a logarithmic axis starts above zero.")
    return axes


_COLOR = re.compile(r"(?:#(?:[0-9a-f]{3}|[0-9a-f]{6})|[a-z]+|var\(--[\w-]+\))", re.IGNORECASE | re.ASCII)


def parse_colors(raw: Any) -> dict:
    """colors="revenue:#2563eb, #f59e0b" -> {"named": [["revenue", "#2563eb"]], "palette": ["#f59e0b"]}"""
    colors: dict[str, list] = {"named": [], "palette": []}
    for part in split_list(raw):
        colon = part.rfind(":")
        color = trim(part[colon + 1:])
        if not _COLOR.fullmatch(color):
            _refuse(f'colors="{raw}": "{color}" is not a color. Write #rgb, #rrggbb, a CSS color name or var(--name), after a series name or alone: colors="Web:#2563eb, Store:#f59e0b", or colors="#2563eb, #f59e0b".')
        if colon == -1:
            colors["palette"].append(color)
        else:
            colors["named"].append([part[:colon], color])
    return colors


_QUOTED = re.compile(f"(['\"])(.*?)\\1[{SPACE}]*(?::|\\Z)", re.DOTALL)


def parse_annotations(raw: Any) -> list[dict]:
    """annotations="2026-03-01..2026-03-15:Spring sale, 2026-06-12:Launch": refuses a part that is not place:text."""
    annotations = []
    for part in split_list(raw):
        quoted = _QUOTED.match(part)
        colon = len(quoted[0]) - 1 if quoted else part.find(":")
        place = quoted[2] if quoted else trim(part if colon == -1 else part[:colon])
        ends = [place] if quoted else [trim(end) for end in place.split("..")]
        if not ends[0] or len(ends) > 2 or (len(ends) > 1 and ends[1] == ""):
            _refuse(f'annotations="{raw}": "{part}" is not place:text. Write for instance annotations="2026-03-01..2026-03-15:Spring sale, 2026-06-12:Launch", or on a category axis annotations="Paris:Flagship".')
        annotations.append({"from": ends[0], "to": ends[1] if len(ends) > 1 else None})
    return annotations


# ---------------------------------------------------------------------------
# src/components/chart_shapes.js
# ---------------------------------------------------------------------------

SCATTER_LIMIT = 2000
HISTOGRAM_LIMIT = 1000


def _is_number_text(value: Any) -> bool:
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return math.isfinite(value)
    return isinstance(value, str) and trim(value) != "" and math.isfinite(js_number(value))


def check_chart_attributes(tag: str, attrs: dict[str, str]) -> None:
    """What a tag cannot draw: raises AttributeProblem with the code the validator reports it under."""
    if tag == "scatter-chart":
        measures = split_list(attrs.get("measure"))
        if measures and len(measures) != 2:
            _refuse('<scatter-chart> takes two measures, X then Y: measure="revenue, margin_rate". A third one goes in size="...", the area of the points.', "several-measures")
    elif tag == "histogram-chart":
        has_table = bool(trim(attrs.get("table") or ""))
        width, bins = attrs.get("bin-width"), attrs.get("bins")
        if width is not None and not (_is_number_text(width) and js_number(width) > 0):
            _refuse('bin-width takes a number above 0: bin-width="50".', "invalid-value")
        if bins is not None:
            count = js_number(bins)
            if not (math.isfinite(count) and count == int(count) and 1 <= count <= HISTOGRAM_LIMIT):
                _refuse(f'bins takes a whole number of bins, from 1 to {HISTOGRAM_LIMIT}: bins="20".', "invalid-value")
        if not has_table and width is None:
            _refuse("<histogram-chart> without table needs bin-width=\"...\": the width cannot be read from the bounds of a named dimension.", "missing-attribute")
        if not has_table and not split_list(attrs.get("measure")):
            _refuse('<histogram-chart> without table needs a measure: measure="orders".', "missing-attribute")
    elif tag == "heatmap-chart":
        dimensions = len(split_list(attrs.get("by")))
        if dimensions and (dimensions > 2 or (dimensions == 2) == (attrs.get("time") is not None)):
            _refuse('<heatmap-chart> takes two dimensions, by="weekday, hour", or one dimension and time: by="store" time="month".', "invalid-value")
    elif tag == "funnel-chart":
        measures = len(split_list(attrs.get("measure")))
        if measures and split_list(attrs.get("by")) and measures > 1:
            _refuse('<funnel-chart> with by takes one measure: by="step" measure="users". Without by, each measure is a step: measure="visits, carts, orders".', "several-measures")
        if measures == 1 and not split_list(attrs.get("by")):
            _refuse('<funnel-chart> without by takes a measure per step: measure="visits, carts, orders". With one measure, add by="step".', "several-measures")
    elif tag == "waterfall-chart":
        measures = len(split_list(attrs.get("measure")))
        if measures and split_list(attrs.get("by")) and measures > 1:
            _refuse('<waterfall-chart> with by takes one measure, one change per value: by="month" measure="net_new_customers". Without by, the measures are a start then changes: measure="revenue_2025, price_effect, volume_effect".', "several-measures")
        if measures == 1 and not split_list(attrs.get("by")):
            _refuse('<waterfall-chart> without by takes a start then changes: measure="revenue_2025, price_effect, volume_effect". With one measure, add by="month".', "several-measures")


def chart_query(tag: str, spec: dict, attrs: dict[str, str]) -> dict:
    """What a tag asks beyond `build_query_spec`."""
    if tag == "scatter-chart":
        size = trim(attrs.get("size") or "")
        color = trim(attrs.get("color") or "")
        attributes = [*(spec.get("attributes") or []), *([color] if color else [])]
        return {
            **spec,
            "measures": [*spec["measures"], *([size] if size else [])],
            "attributes": None if spec["mode"] == "semantic" and not attributes else attributes,
            "limit": spec["limit"] if spec.get("limit") is not None else SCATTER_LIMIT,
        }
    if tag in ("funnel-chart", "waterfall-chart"):
        return {**spec, "measures": spec["measures"][:1]} if split_list(attrs.get("by")) else spec
    if tag == "heatmap-chart":
        return {**spec, "measures": spec["measures"][:1]}
    if tag == "histogram-chart":
        dimensions = spec.get("dimensions") or []
        by = dimensions[0] if dimensions else None
        width = js_number(attrs["bin-width"]) if attrs.get("bin-width") is not None else None
        result = {
            **spec,
            "measures": spec["measures"][:1] if spec["measures"] else (["count(*)"] if spec["mode"] == "table" else []),
            "dimensions": [by] if by else spec.get("dimensions"),
            "sort_by": by or None,
            "sort_ascending": True,
            "limit": HISTOGRAM_LIMIT,
        }
        if by and width is not None and width > 0:
            result["bins"] = {by: int(width) if width == int(width) else width}
        return result
    return spec


# ---------------------------------------------------------------------------
# src/components/table_helpers.js
# ---------------------------------------------------------------------------

def pick_columns(raw: Any, columns: list[str]) -> list[str]:
    """The columns named in a list, by their whole text, their alias or the expression of the alias, whatever the case."""
    wanted = [str(name).lower() for name in (raw if isinstance(raw, list) else split_list(raw))]
    return [column for column in columns if any(name.lower() in wanted for name in (column, display_name(column), _split_alias(column)["expression"]))]


_LINK_NAME = re.compile(r"\{([^{}]+)\}")


def link_names(template: Any) -> list[str]:
    return [trim(match[1]) for match in _LINK_NAME.finditer("" if template is None else str(template))]


_INVISIBLE = re.compile("[\x00- \x7f]")
_SCHEME = re.compile(r"([a-z][a-z0-9+.-]*):", re.IGNORECASE)


def is_safe_link(url: Any) -> bool:
    """http, https, or relative to the page; not javascript:, data:, nor "//host"."""
    value = _INVISIBLE.sub("", "" if url is None else str(url))
    if not value or re.match(r"[/\\]{2}", value):
        return False
    scheme = _SCHEME.match(value)
    return not scheme or scheme[1].lower() in ("http", "https")


# ---------------------------------------------------------------------------
# src/capabilities.js and measuresDictionary of src/measures.js
# ---------------------------------------------------------------------------

MODES = ["semantic", "table", "named"]
_NAME = re.compile(r"\w{1,100}", re.ASCII)


def _is_object(value: Any) -> bool:
    return isinstance(value, dict)


def _json(value: Any) -> str:
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


def check_capabilities(value: Any) -> dict:
    """The capabilities of an engine, checked, each comparison as {name, label?}. Raises TypeError."""

    def refuse(message: str):
        raise TypeError(f"capabilities: {message}")

    if not _is_object(value):
        refuse("an object with modes, as schema/answer.schema.json says")
    # The contract is at the top of the answer, next to capabilities: one place, as for every other answer
    if "contract" in value:
        refuse(f'contract is {CONTRACT} (this version of BI Components), not {_show_contract(value["contract"])} inside capabilities: write "contract": {CONTRACT} at the top of the answer, next to capabilities')
    modes = value.get("modes")
    if not isinstance(modes, list) or any(mode not in MODES for mode in modes):
        refuse(f"modes is a list of {', '.join(MODES)}")
    checked = {**value, "modes": list(dict.fromkeys(modes))}
    if value.get("comparisons") is not None or "comparisons" in value:
        comparisons = value.get("comparisons")
        if not isinstance(comparisons, list):
            refuse("comparisons is a list of names, or of { name, label }")
        items = []
        for comparison in comparisons:
            item = {"name": comparison} if isinstance(comparison, str) else comparison
            if not _is_object(item) or not isinstance(item.get("name"), str) or not _NAME.fullmatch(item["name"]):
                refuse(f"{_json(comparison)} is not a comparison: a name (letters, digits and _), or {{ name, label }}")
            items.append(item)
        checked["comparisons"] = items
    if "dialect" in value and not (isinstance(value["dialect"], str) and value["dialect"]):
        refuse('dialect is a text, such as "duckdb" or "bigquery"')
    if "dictionary" in value:
        dictionary = value["dictionary"]
        measures = dictionary.get("measures", []) if _is_object(dictionary) else []
        dimensions = dictionary.get("dimensions", []) if _is_object(dictionary) else []

        def named(items: Any) -> bool:
            return isinstance(items, list) and all(_is_object(item) and isinstance(item.get("name"), str) and item["name"] for item in items)

        if not _is_object(dictionary) or not named(measures) or not named(dimensions):
            refuse("dictionary is { measures: [{ name, label, format, ... }], dimensions: [{ name, label, attribute_of, ... }] }")
    if "params" in value and not (_is_object(value["params"]) and all(_is_object(item) for item in value["params"].values())):
        refuse("params is { name: { type, label, description } }")
    if "tables" in value and not (_is_object(value["tables"]) and all(isinstance(columns, list) for columns in value["tables"].values())):
        refuse("tables is { table: [columns] }")
    # <source-view> in a sandboxed dashboard: the server checks, keeps and answers the views (bi_components.views)
    if "views" in value:
        views = value["views"]
        tables = views.get("tables") if _is_object(views) else None
        if not _is_object(views) or not _is_object(tables) or not all(isinstance(columns, list) for columns in tables.values()):
            refuse("views is { dialect, tables: { table: [columns] }, max_views }: the tables a view may read")
        if "dialect" in views and not (isinstance(views["dialect"], str) and views["dialect"]):
            refuse('views.dialect is a text, such as "duckdb" or "bigquery": the SQL the views are written in')
        if "max_views" in views and not (type(views["max_views"]) is int and views["max_views"] > 0):
            refuse("views.max_views is a whole number above 0")
        if "table" not in checked["modes"]:
            refuse('views needs "table" in modes: the components read a view with table="name"')
    return checked


def capabilities_dictionary(capabilities: dict) -> dict | None:
    """The dictionary of the validator from the one of the capabilities. None when the engine gave none."""
    dictionary = capabilities.get("dictionary")
    if not _is_object(dictionary):
        return None
    measures = dictionary.get("measures") or []
    dimensions = dictionary.get("dimensions") or []
    dimensions = dimensions if isinstance(dimensions, list) else []
    synonyms: dict[str, str] = {}
    for item in [*measures, *dimensions]:
        words = item.get("synonyms")
        for word in words if isinstance(words, list) else []:
            if isinstance(word, str) and word not in synonyms:
                synonyms[word] = item["name"]
    return {
        "measures": [item["name"] for item in measures],
        "dimensions": [item["name"] for item in dimensions if not item.get("attribute_of")],
        "attributes": [item["name"] for item in dimensions if item.get("attribute_of")],
        "synonyms": synonyms,
    }
