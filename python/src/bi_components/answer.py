"""An answer of rows, contract 2: what its columns are, read in one place (the port of `src/answer.js`).

    {"contract": 2,
     "columns": [{"name": "date"}, {"name": "country", "label": "Country"},
                 {"name": "placement_rate", "label": "Placement rate", "format": "pct", "variation": "absolute"},
                 {"name": "placement_rate_prev", "role": "previous", "of": "placement_rate"},
                 {"name": "placement_rate_variation", "role": "variation", "of": "placement_rate"}],
     "rows": [{"date": "2026-10-01", "country": "France", "placement_rate": 0.32, ...}],
     "meta": {"sql": "...", "computed_at": "2026-12-16T09:00:00Z"}}

A column: ``{name, label?, format?, variation?, role?, of?, bin_width?, note?}``, in the order to display. A server of
its own writes the columns of its rows with `columns_for(spec)`, next to `compile_sql(spec)`; a script reads a label or
a format with `label_of` and `format_of`, never the structure of an answer.
"""

from __future__ import annotations

import json
import re
from typing import Any, Mapping

__all__ = [
    "DATE",
    "VARIATIONS",
    "check_answer",
    "check_date_name",
    "columns_for",
    "comparison_note",
    "format_of",
    "label_of",
    "previous_column",
    "variation_column",
    "variation_format",
]

VARIATIONS = ("ratio", "absolute")
ROLES = ("previous", "variation", "measure", "dimension")
# The column of the periods of every answer to a query with `date_granularity`
DATE = "date"

NO_COLUMNS = (
    'The answer has no columns: contract 2 describes each column of the rows in "columns" '
    "(https://unytics.io/bi-components/reference/query-contract/#the-answer)."
)

# The keys of `meta` of contract 1, and where contract 2 writes what they said
CONTRACT_1_META = {
    "formats": lambda first: f'write it as "format" on the column {first}',
    "labels": lambda first: f'write it as "label" on the column {first}',
    "comparisons": lambda first: f'write it as a column with role: "previous" and of: "{first}"',
    "bins": lambda first: f'write it as "bin_width" on the column {first}',
    "time_col": lambda first: f'write the periods in the column "{DATE}"',
}

# The label of a measure written with an alias in table mode: "sum(ca) as CA" -> "CA"
ALIAS = re.compile(r'\s+as\s+"?([^"]+?)"?\s*$', re.IGNORECASE)


def _alias_of(name: Any) -> str | None:
    match = ALIAS.search(name) if isinstance(name, str) else None
    return match.group(1) if match else None


def _list(value: Any) -> list:
    if isinstance(value, list):
        return value
    return [] if value is None or value == "" else [value]


def _short(value: Any) -> str:
    return str(value)[:100]


def _show(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, default=str)


def _has_time(spec: Any) -> bool:
    return isinstance(spec, Mapping) and spec.get("date_granularity") is not None


def variation_error(value: Any) -> str:
    """'variation is ratio or absolute, not "points"': the refusal of a variation format (`variationError`)."""
    return f"variation is ratio or absolute, not {_show(value)}"


def _columns(answer: Any) -> list:
    columns = answer.get("columns") if isinstance(answer, Mapping) else None
    return columns if isinstance(columns, list) else []


def answer_column(answer: Any, name: str) -> dict | None:
    """The entry of `columns` named `name`, or None."""
    return next((column for column in _columns(answer) if isinstance(column, Mapping) and column.get("name") == name), None)


def label_of(answer: Any, name: str) -> str:
    """The displayed name of a column: its label, else its name."""
    column = answer_column(answer, name)
    label = column.get("label") if column else None
    return name if label is None else label


def format_of(answer: Any, name: str, attr_format: str | None = None) -> str | None:
    """The format of a column: the `format` attribute of the tag first, then the column's. The column of the period
    compared with takes the format of its measure; the column of a variation takes "pct" for a ratio and the format of
    its measure when absolute. None when none is said."""
    if attr_format:
        return attr_format
    column = answer_column(answer, name)
    if not column:
        return None
    if column.get("format"):
        return column["format"]
    if column.get("role") == "previous" and column.get("of"):
        return format_of(answer, column["of"])
    if column.get("role") == "variation" and column.get("of"):
        return format_of(answer, column["of"]) if variation_format(answer, column["of"]) == "absolute" else "pct"
    return None


def _role_column(answer: Any, role: str, measure: str) -> str | None:
    return next(
        (c["name"] for c in _columns(answer) if isinstance(c, Mapping) and c.get("role") == role and c.get("of") == measure),
        None,
    )


def previous_column(answer: Any, measure: str) -> str | None:
    """The name of the column of the period compared with of `measure`, or None."""
    return _role_column(answer, "previous", measure)


def variation_column(answer: Any, measure: str) -> str | None:
    """The name of the column of the variation of `measure`, or None. When there is one, it is shown as it is: it may
    be computed on another base than the previous value shown (a like-for-like comparison)."""
    return _role_column(answer, "variation", measure)


def comparison_note(answer: Any, measure: str) -> str | None:
    """What the engine says of the comparison of `measure` ("date to date", "comparable days"): the `note` of its
    column of role variation, else of role previous; None when it says nothing (`comparisonNote`). The components show
    it only when the comparison is hovered, never as text; the outputs leave it out."""
    for role in ("variation", "previous"):
        column = answer_column(answer, _role_column(answer, role, measure) or "")
        note = column.get("note") if column else None
        if isinstance(note, str) and note.strip():
            return note.strip()
    return None


def variation_format(answer: Any, measure: str, attr: str | None = None) -> str:
    """How the variation of `measure` reads: the `variation` attribute of the tag first, then the column's; "ratio" by
    default. Raises ValueError on another value of the attribute."""
    if attr not in (None, ""):
        if attr not in VARIATIONS:
            raise ValueError(variation_error(attr))
        return attr
    column = answer_column(answer, measure)
    value = column.get("variation") if column else None
    return value if value in VARIATIONS else "ratio"


def bin_width(answer: Any, dimension: str) -> float | None:
    """The width of the bins `dimension` was cut into, or None when the server did not cut it."""
    column = answer_column(answer, dimension)
    width = column.get("bin_width") if column else None
    return width if isinstance(width, (int, float)) and not isinstance(width, bool) and width > 0 else None


def _query_names(spec: Mapping) -> tuple[list, list]:
    """The names of a query its answer describes, in the order of the columns: the periods, the dimensions, the
    attributes, the breakdown; then the measures. A time series in breakdown keeps the periods in place of the
    dimensions (as compile_sql writes it)."""
    time = _has_time(spec)
    keys = [] if time and spec.get("breakdown") else [*_list(spec.get("dimensions")), *_list(spec.get("attributes"))]
    return [*([DATE] if time else []), *keys, *_list(spec.get("breakdown"))], _list(spec.get("measures"))


def check_date_name(spec: Any) -> Any:
    """`date` is the column of the periods: with `date_granularity`, no dimension, attribute, breakdown or measure (nor
    its alias) is named date. Raises ValueError; returns the query."""
    if not _has_time(spec):
        return spec
    names = [*_list(spec.get("dimensions")), *_list(spec.get("attributes")), *_list(spec.get("breakdown")), *_list(spec.get("measures"))]
    if any(name == DATE or _alias_of(name) == DATE for name in names):
        raise ValueError(
            f"{DATE} is the column of the periods of a time series: with date_granularity, "
            f"no dimension, attribute or measure alias may be named {DATE}."
        )
    return spec


def columns_for(
    spec: Mapping,
    *,
    labels: Mapping[str, str] | None = None,
    formats: Mapping[str, str] | None = None,
    variations: Mapping[str, str] | None = None,
    variation_columns: bool = False,
) -> list[dict]:
    """The columns of the answer to a query, from the query alone: what `compile_sql` selects, and what a server of
    its own writes next to rows it computed (`columnsFor` of `src/answer.js`, the same output).

    - labels: {"revenue": "Revenue"}; a measure written "sum(ca) as CA" is labelled "CA" without it
    - formats: {"revenue": "eur"}; a measure of a `normalized` query is "pct" without it
    - variations: {"placement_rate": "absolute"}
    - variation_columns: True when the rows hold `<m>_variation` (False by default)

    With `period_comparison_method`, each measure gets the column of its previous period, `<m>_prev`, and, with
    `variation_columns`, the column of its variation, `<m>_variation`: the names the engines of the package write. A
    variation column is shown as it is, never recomputed: a server that writes the previous value alone leaves it
    out, and the components compute the variation from the previous value."""
    if not isinstance(spec, Mapping):
        raise ValueError("columns_for reads a query")
    labels, formats, variations = labels or {}, formats or {}, variations or {}
    check_date_name(spec)
    keys, measures = _query_names(spec)
    bins = spec.get("bins") if isinstance(spec.get("bins"), Mapping) else {}

    def describe(name: str, measure: bool = False) -> dict:
        column: dict[str, Any] = {"name": name}
        label = labels.get(name, _alias_of(name))
        if label is not None:
            column["label"] = label
        format_ = formats.get(name) or ("pct" if measure and spec.get("normalized") else None)
        if format_:
            column["format"] = format_
        if measure and name in variations:
            if variations[name] not in VARIATIONS:
                raise ValueError(f"{_short(name)}: {variation_error(variations[name])}")
            column["variation"] = variations[name]
        width = bins.get(name)
        if isinstance(width, (int, float)) and not isinstance(width, bool):
            column["bin_width"] = width
        return column

    columns = [*(describe(name) for name in keys), *(describe(name, measure=True) for name in measures)]
    if spec.get("period_comparison_method"):
        for measure in measures:
            columns.append({"name": f"{measure}_prev", "role": "previous", "of": measure})
            if variation_columns:
                columns.append({"name": f"{measure}_variation", "role": "variation", "of": measure})
    return columns


def holds_variations(spec: Any, rows: Any) -> bool:
    """Whether rows given alone hold the variation of a measure of a comparison (`<m>_variation`), read on the first
    row: the `variation_columns` of `columns_for` for them, so their columns describe what they hold."""
    if not isinstance(spec, Mapping) or not spec.get("period_comparison_method") or not isinstance(rows, list) or not rows:
        return False
    first = rows[0]
    return isinstance(first, Mapping) and any(f"{measure}_variation" in first for measure in _list(spec.get("measures")))


def check_answer(spec: Any, answer: Any) -> Any:
    """An answer of rows checked against its query (`checkAnswer` of `src/answer.js`, the same messages). Raises
    ValueError saying what to write; returns the answer. An error or capabilities answer passes as it is."""
    if not isinstance(answer, Mapping) or "error" in answer or "capabilities" in answer:
        return answer
    meta = answer.get("meta")
    if isinstance(meta, Mapping):
        for key, hint in CONTRACT_1_META.items():
            if key in meta:
                value = meta[key]
                first = next(iter(value), "") if isinstance(value, Mapping) else value
                raise ValueError(f"meta.{key} is contract 1: {hint(_short(first))} (contract 2).")
    columns = answer.get("columns")
    if not isinstance(columns, list):
        raise ValueError(NO_COLUMNS)
    named = isinstance(spec, Mapping) and spec.get("mode") == "named"
    names: set[str] = set()
    for column in columns:
        if not isinstance(column, Mapping) or not isinstance(column.get("name"), str) or not column["name"]:
            raise ValueError('Each entry of "columns" is an object with a name: { "name": "revenue", "label": "Revenue" }.')
        name = column["name"]
        names.add(name)
        if "variation" in column and column["variation"] not in VARIATIONS:
            raise ValueError(f"The column {_short(name)}: {variation_error(column['variation'])}.")
        if "note" in column and (not isinstance(column["note"], str) or not column["note"].strip()):
            raise ValueError(
                f"The column {_short(name)} has note {_short(_show(column['note']))}: a note is a text that says how "
                'the comparison was made ("date to date"), or no note at all.'
            )
        role = column.get("role")
        if "role" in column and role not in ROLES:
            raise ValueError(
                f"The column {_short(name)} has role {_show(role)}: a role is previous or variation (with of), "
                "or in mode named measure or dimension."
            )
        if not named and role in ("measure", "dimension"):
            raise ValueError(
                f'The column {_short(name)} has role "{role}": only the answer to a query of mode named says it; '
                "the query names its measures and dimensions."
            )
    if named:
        measures = [c["name"] for c in columns if c.get("role") not in ("previous", "variation")]
    else:
        measures = _list(spec.get("measures")) if isinstance(spec, Mapping) else []
    for column in columns:
        if column.get("role") in ("previous", "variation") and column.get("of") not in measures:
            raise ValueError(f'The column {_short(column["name"])} has role "{column["role"]}" but of names no measure of the query.')
    if not named and isinstance(spec, Mapping):
        if _has_time(spec) and DATE not in names:
            raise ValueError(f'A query with date_granularity is answered with its periods in the column "{DATE}"; this answer has none.')
        keys, queried = _query_names(spec)
        missing = [name for name in [*keys, *queried] if name != DATE and name not in names]
        if missing:
            raise ValueError(
                f'The answer does not describe {", ".join(_short(n) for n in missing)} in "columns": each name of the query has a column.'
            )
    unknown: list[str] = []
    rows = answer.get("rows")
    for row in rows if isinstance(rows, list) else []:
        if isinstance(row, Mapping):
            for key in row:
                if key not in names and key not in unknown:
                    unknown.append(key)
    if unknown:
        raise ValueError(
            f'The rows hold {", ".join(_short(k) for k in unknown[:5])}, which "columns" does not describe: '
            "each key of the rows has a column."
        )
    held = [row for row in rows if isinstance(row, Mapping)] if isinstance(rows, list) else []
    if held:
        for column in columns:
            if column.get("role") == "variation" and not any(column["name"] in row for row in held):
                raise ValueError(
                    f'The column {_short(column["name"])} has role "variation" but no row holds it: write its values, '
                    "or leave it out and the components compute the variation from the previous value."
                )
    return answer
