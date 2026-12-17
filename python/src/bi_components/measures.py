"""A file of measures: the names of your data, written once, for the engine, the validator and a model.

    from bi_components import MeasuresEngine, Measures

    measures = Measures.load("measures.yaml")    # or .json, or a dict
    engine = MeasuresEngine(measures, connection)  # any DuckDB connection with the table (or the path of the file)
    engine.query(spec, rights={"country": ["France"]})  # {"contract", "columns", "rows", "meta"}, with the rights of the viewer
    measures.dictionary                          # the `dictionary` of the validator: {"measures", "dimensions", ...}
    measures.prompt_text()                       # the text a model reads

The file is trusted: its SQL goes into the queries as written. What comes from a page never does: names
are looked up in the file, values are query parameters.

`src/measures.js` writes the same dictionary and the same text from the JSON of a file. The cases of
`tests/fixtures/measures.json` run in both languages.
See https://unytics.io/bi-components/guides/measures-and-sql/#a-file-of-measures
"""

from __future__ import annotations

import datetime
import json
import re
from pathlib import Path
from typing import Any, Iterable

from ._js import fail
from ._rights import Rights, checked_rights, refuse_unknown_rights, rights_key
from .answer import DATE, VARIATIONS, columns_for
from .batch import _plain
from .contract import COMPARISON_LABELS, CONTRACT, _check_query_contract, _is_capabilities_query, _is_contract, _show_contract
from .engine import Engine
from .errors import MeasuresError
from .spec import restrict_filters, sanitize_spec

__all__ = ["Measures", "MeasuresEngine", "CombinedEngine"]

NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,99}")
TABLE = re.compile(r"[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*){0,2}")
REFERENCE = re.compile(r"\{([^{}]*)\}")
NAMED_FORMATS = ("eur", "pct", "int", "dec")
# The currencies of ISO 4217 a format may name: "usd", "currency:USD". The list of src/format.js (CURRENCIES).
CURRENCIES = frozenset(
    """
    AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF
    CHF CLP CNY COP CRC CUC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD
    HKD HNL HRK HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD
    LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP
    PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SLL SOS SRD SSP STN SVC SYP SZL THB TJS TMT
    TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VES VND VUV WST XAF XCD XCG XDR XOF XPF XSU YER ZAR ZMW ZWG ZWL
    """.split()
)
EXPLICIT_CURRENCY = re.compile(r"currency\s*:\s*([A-Za-z]+)", re.IGNORECASE)
PARAM_TYPES = ("boolean", "string", "number")


def _currency_of(fmt):
    """The currency a format names, as its ISO code ("usd", "currency:usd" -> "USD"), else None (as currencyOf)."""
    text = str(fmt or "").strip()
    match = EXPLICIT_CURRENCY.fullmatch(text)
    code = (match.group(1) if match else text).upper()
    return code if len(code) == 3 and code in CURRENCIES else None


def _is_number_format(fmt):
    """One of eur, pct, int, dec, or a currency (as isNumberFormat)."""
    return fmt in NAMED_FORMATS or _currency_of(fmt) is not None
KEYS = {
    "file": ("contract", "table", "sql", "time_column", "dimensions", "measures", "params"),
    "dimension": ("name", "sql", "label", "description", "synonyms", "attribute_of"),
    "measure": ("name", "sql", "filter", "label", "format", "variation", "description", "synonyms"),
    "param": ("type", "where", "label", "description"),
}
# How a day of the comparison period is moved onto the current period
COMPARISONS = {"yoy": "{day} + interval 1 year", "mom": "{day} + interval 1 month", "prev_period": "{day} + $period_days"}
QUERY_KEYS = {
    "contract", "mode", "measures", "dimensions", "attributes", "date_granularity", "date_range", "filters",
    "period_comparison_method", "sort_by", "sort_ascending", "limit", "params", "options", "bins",
}
DAY = "_bic_day"  # the day of a row, as a date: a column of the engine's own


# ---------------------------------------------------------------------------------------------- loading

def _read(path: Path) -> Any:
    text = path.read_text(encoding="utf-8")
    if path.suffix.lower() in (".yaml", ".yml"):
        try:
            import yaml
        except ImportError:
            raise ImportError(f'{path.name} is YAML: install PyYAML (pip install "bi-components[yaml]"), or write the file in JSON') from None
        return yaml.safe_load(text)
    return json.loads(text)


def _sentence(text: str) -> str:
    text = text.strip()
    return text if not text or text[-1] in ".!?" else f"{text}."


def _one_call(sql: str) -> bool:
    """`sum(revenue)`: one function call, whose parenthesis closes at the end."""
    match = re.fullmatch(r"\s*\w+\s*\((.*)\)\s*", sql, re.S)
    if not match:
        return False
    depth, quoted = 1, False
    for char in match[1]:
        if char == "'":
            quoted = not quoted
        elif not quoted and char in "()":
            depth += 1 if char == "(" else -1
            if depth == 0:
                return False
    return depth == 1


class Measures:
    """A file of measures, checked: its measures, dimensions, params, the text a model reads. Build it with
    `Measures.load(path or dict)`.
    Extension points: none (data); `MeasuresEngine` answers its queries."""

    @classmethod
    def load(cls, source: "str | Path | dict | Measures") -> "Measures":
        """Reads and checks a file of measures (YAML or JSON), or its content as a dict.

        Raises `MeasuresError` with every problem found: unknown keys, names that are not identifiers or are
        used twice, references to no measure, cycles, a `filter` on a derived measure, an `attribute_of` that
        names no dimension, an unknown `format`."""
        if isinstance(source, Measures):
            return source
        if not isinstance(source, (str, Path)):
            return cls(source)
        path = Path(source)
        return cls(_read(path), source=path.name)

    def __init__(self, data: Any, source: str = "The file of measures"):
        errors: list[str] = []
        self.data = data
        if not isinstance(data, dict):
            raise MeasuresError(["the file is an object with contract, table or sql, dimensions, measures and params"], source)

        def unknown_keys(item: dict, kind: str, where: str):
            extra = [key for key in item if key not in KEYS[kind]]
            if extra:
                errors.append(f"{where}: unknown key{'s' if len(extra) > 1 else ''} {', '.join(map(str, extra))}. The keys are: {', '.join(KEYS[kind])}")

        def text(item: dict, key: str, where: str):
            if key in item and not isinstance(item[key], str):
                errors.append(f"{where}: {key} is a text")

        def synonyms(item: dict, where: str):
            value = item.get("synonyms")
            if value is not None and not (isinstance(value, list) and all(isinstance(word, str) and NAME.fullmatch(word) for word in value)):
                errors.append(f"{where}: synonyms is a list of names (letters, digits and _)")

        # A file of an earlier version says `version`: it gets its own message, not an unknown key
        unknown_keys({key: value for key, value in data.items() if key != "version"}, "file", "file")
        if "version" in data:
            errors.append(f'file: version is now contract: write "contract": {CONTRACT}')
        elif not _is_contract(data.get("contract")):
            errors.append(f"file: contract is {CONTRACT} (this version of BI Components), not {_show_contract(data.get('contract'))}")
        if ("table" in data) == ("sql" in data):
            errors.append("file: give table (a name) or sql (a select), one of the two")
        elif "table" in data and not (isinstance(data["table"], str) and TABLE.fullmatch(data["table"])):
            errors.append("file: table is the name of a table (schema.table is fine). Write a select in sql instead")
        elif "sql" in data and not (isinstance(data["sql"], str) and data["sql"].strip()):
            errors.append("file: sql is a select")
        time_column = data.get("time_column")
        if time_column is not None and not (isinstance(time_column, str) and NAME.fullmatch(time_column)):
            errors.append("file: time_column is the name of a column")

        names: dict[str, str] = {}  # name -> where it is defined

        def name_of(item: Any, kind: str, index: int) -> str | None:
            where = f"{kind} {index + 1}"
            if not isinstance(item, dict):
                errors.append(f"{where}: an object with a name")
                return None
            name = item.get("name")
            if not isinstance(name, str) or not NAME.fullmatch(name):
                errors.append(f"{where}: name {json.dumps(name)} is not a name (letters, digits and _, not starting with a digit)")
                return None
            if name in names:
                errors.append(f"{kind} {name}: the name is already used by {names[name]}")
                return None
            names[name] = f"a {kind}"
            return name

        if time_column:
            names[time_column] = "the time column"

        self.dimensions: dict[str, dict] = {}
        dimensions = data.get("dimensions", [])
        if not isinstance(dimensions, list):
            errors.append("file: dimensions is a list")
            dimensions = []
        for index, item in enumerate(dimensions):
            name = name_of(item, "dimension", index)
            if name is None:
                continue
            where = f"dimension {name}"
            unknown_keys(item, "dimension", where)
            for key in ("sql", "label", "description", "attribute_of"):
                text(item, key, where)
            synonyms(item, where)
            self.dimensions[name] = {**item, "sql": item.get("sql") if isinstance(item.get("sql"), str) else f'"{name}"'}
        for name, item in self.dimensions.items():
            parent = item.get("attribute_of")
            if isinstance(parent, str) and (parent not in self.dimensions or self.dimensions[parent].get("attribute_of")):
                errors.append(f"dimension {name}: attribute_of names no dimension ({parent})")

        self.measures: dict[str, dict] = {}
        measures = data.get("measures", [])
        if not isinstance(measures, list) or not measures:
            errors.append("file: measures is a list of one measure or more")
            measures = []
        for index, item in enumerate(measures):
            name = name_of(item, "measure", index)
            if name is None:
                continue
            where = f"measure {name}"
            unknown_keys(item, "measure", where)
            for key in ("label", "description", "filter"):
                text(item, key, where)
            synonyms(item, where)
            if not isinstance(item.get("sql"), str) or not item["sql"].strip():
                errors.append(f"{where}: sql is required: an aggregate, such as sum(revenue), or references to other measures, such as {{revenue}} / {{orders}}")
                continue
            fmt = item.get("format")
            if fmt is not None and not (isinstance(fmt, str) and (_is_number_format(fmt) or ("0" in fmt or "#" in fmt))):
                errors.append(f"{where}: format {json.dumps(fmt)} is not eur, pct, int, dec, a currency (usd, currency:USD) or a spreadsheet pattern such as #,##0.00")
            # How its variation reads: a ratio (+6.7 %, by default), or absolute (+2.0 pts for a rate, +3 for a count)
            if "variation" in item and item["variation"] not in VARIATIONS:
                errors.append(f"{where}: variation is ratio or absolute")
            self.measures[name] = item

        for name, item in self.measures.items():
            where = f"measure {name}"
            references = REFERENCE.findall(item["sql"])
            for reference in references:
                if reference not in self.measures:
                    errors.append(f"{where}: {{{reference}}} is no measure of the file")
            if references and isinstance(item.get("filter"), str):
                errors.append(f"{where}: a derived measure has no filter. Put the filter on the measures it uses")
            if not references and isinstance(item.get("filter"), str) and not _one_call(item["sql"]):
                errors.append(f"{where}: with a filter, sql is one aggregate, such as sum(revenue)")
        errors.extend(self._cycles())

        self.params: dict[str, dict] = {}
        params = data.get("params", {})
        if not isinstance(params, dict):
            errors.append("file: params is an object: { name: { type, where } }")
            params = {}
        for name, item in params.items():
            where = f"param {name}"
            if not isinstance(name, str) or not NAME.fullmatch(name):
                errors.append(f"{where}: not a name (letters, digits and _, not starting with a digit)")
                continue
            if name in names:
                errors.append(f"{where}: the name is already used by {names[name]}")
                continue
            names[name] = "a param"
            if not isinstance(item, dict):
                errors.append(f"{where}: an object with a type and a where")
                continue
            unknown_keys(item, "param", where)
            for key in ("where", "label", "description"):
                text(item, key, where)
            kind = item.get("type")
            if not (kind in PARAM_TYPES or (isinstance(kind, list) and kind and all(isinstance(value, (str, int, float)) and not isinstance(value, bool) for value in kind))):
                errors.append(f"{where}: type is boolean, string, number, or a list of values")
            elif kind == "boolean" and "{value}" in item.get("where", ""):
                errors.append(f"{where}: a boolean param has no {{value}}: its where applies when it is true")
            self.params[name] = item

        synonym_of: dict[str, str] = {}
        for name, item in [*self.measures.items(), *self.dimensions.items()]:
            words = item.get("synonyms") if isinstance(item.get("synonyms"), list) else []
            for word in (word for word in words if isinstance(word, str)):
                if word in names:
                    errors.append(f"{name}: the synonym {word} is a name of the file")
                elif word in synonym_of and synonym_of[word] != name:
                    errors.append(f"{name}: the synonym {word} is also one of {synonym_of[word]}")
                else:
                    synonym_of[word] = name

        if errors:
            raise MeasuresError(errors, source)
        self.time_column: str | None = time_column
        self.source = data["table"] if "table" in data else f"({data['sql'].strip().rstrip(';')}) as source"
        self.synonyms = synonym_of

    def _cycles(self) -> list[str]:
        errors, state = [], {}  # name -> "visiting" | "done"

        def visit(name: str, path: list[str]):
            if state.get(name) == "done" or name not in self.measures:
                return
            if state.get(name) == "visiting":
                cycle = path[path.index(name):] + [name]
                errors.append(f"measure {name}: a cycle, {' -> '.join(cycle)}")
                return
            state[name] = "visiting"
            for reference in REFERENCE.findall(self.measures[name]["sql"]):
                visit(reference, [*path, name])
            state[name] = "done"

        for name in self.measures:
            visit(name, [])
        return errors

    # ------------------------------------------------------------------------------------- what it says

    @property
    def dictionary(self) -> dict[str, Any]:
        """`{"measures", "dimensions", "attributes", "synonyms"}`: what `validateDashboard` takes as `dictionary`."""
        return {
            "measures": list(self.measures),
            "dimensions": [name for name, item in self.dimensions.items() if not item.get("attribute_of")],
            "attributes": [name for name, item in self.dimensions.items() if item.get("attribute_of")],
            "synonyms": dict(self.synonyms),
        }

    def capabilities(self, *, named: bool = False) -> dict[str, Any]:
        """What an engine on this file answers to `{"mode": "capabilities"}`: semantic queries, and named ones
        when it has some (`named`); the three comparisons when the file has a time column; the names of the file
        with their labels, formats, descriptions and synonyms, never their SQL; its params, without their where.
        `measuresCapabilities` of `src/measures.js` writes the same."""

        def pick(item: dict, keys: tuple[str, ...]) -> dict:
            return {key: item[key] for key in keys if item.get(key) is not None}

        data = self.data
        return {
            "modes": ["semantic", "named"] if named else ["semantic"],
            "comparisons": [{"name": name, "label": label} for name, label in COMPARISON_LABELS.items()] if data.get("time_column") else [],
            "dictionary": {
                "measures": [pick(item, ("name", "label", "format", "description", "synonyms")) for item in data.get("measures") or []],
                "dimensions": [pick(item, ("name", "label", "description", "synonyms", "attribute_of")) for item in data.get("dimensions") or []],
            },
            "params": {name: pick(item, ("type", "label", "description")) for name, item in (data.get("params") or {}).items()},
        }

    def to_dict(self) -> dict:
        """The file as it was read: what `src/measures.js` and `bi-components validate --measures` read."""
        return self.data

    def prompt_text(self) -> str:
        """The text a model reads: one line per measure, dimension, attribute and param. `measuresText` of
        `src/measures.js` writes the same."""
        return _measures_text(self.data)

    def expand(self, name: str) -> str:
        """The SQL of a measure, with the measures it uses written in place and its filter applied:
        `{revenue} / nullif({orders}, 0)` -> `(sum(revenue)) / nullif((count(*)), 0)`."""
        item = self.measures[name]
        sql = item["sql"].strip()
        if REFERENCE.search(sql):
            return REFERENCE.sub(lambda match: f"({self.expand(match[1])})", sql)
        if isinstance(item.get("filter"), str):
            return f"{sql} filter (where {item['filter']})"
        return sql

    # ------------------------------------------------------------------------------------- params

    def sanitize_params(self, params: dict) -> dict:
        """The `param-*` of a query, checked against `params` of the file. Unknown or wrong ones are refused."""
        return _sanitize_params(self.params, params)


def _sanitize_params(definitions: dict, params: dict) -> dict:
    """`params` of a query, checked against `{name: {type, ...}}`: unknown names and wrong values are refused,
    a boolean that is false is left out. Also used by the MetricFlow engine (`bi_components.metricflow`)."""
    unknown = [name for name in params if name not in definitions]
    if unknown:
        fail(f"Unknown params: {', '.join(map(str, unknown))[:100]}")
    clean = {}
    for name, value in params.items():
        kind = definitions[name]["type"]
        valid = (
            isinstance(value, bool) if kind == "boolean"
            else isinstance(value, str) and len(value) <= 256 if kind == "string"
            else isinstance(value, (int, float)) and not isinstance(value, bool) if kind == "number"
            else not isinstance(value, bool) and value in kind
        )
        if not valid:
            fail(f"Invalid value for param {name}")
        if value is not False:
            clean[name] = value
    return clean


def _type_text(kind: Any) -> str:
    if kind == "boolean":
        return "true or false"
    if kind == "string":
        return "a text"
    if kind == "number":
        return "a number"
    return "one of " + ", ".join(str(value) for value in kind)


def _line(name: str, head: list[Any], item: dict) -> str:
    parts = ", ".join(str(part) for part in head if part)
    line = f"- {name}{': ' + parts if parts else ''}."
    if isinstance(item.get("description"), str) and item["description"].strip():
        line += f" {_sentence(item['description'])}"
    if item.get("synonyms"):
        line += f" Also: {', '.join(item['synonyms'])}."
    return line


def _measures_text(data: dict) -> str:
    """The text of `Measures.prompt_text`, from the JSON of a file. A port of `measuresText` (src/measures.js)."""
    sections = []
    dimensions = data.get("dimensions") or []
    measures = [_line(item["name"], [item.get("label"), item.get("format")], item) for item in data.get("measures") or []]
    if measures:
        sections.append("Measures:\n" + "\n".join(measures))
    plain_dimensions = [_line(item["name"], [item.get("label")], item) for item in dimensions if not item.get("attribute_of")]
    if plain_dimensions:
        sections.append("Dimensions:\n" + "\n".join(plain_dimensions))
    attributes = [_line(item["name"], [item.get("label"), f"describes {item['attribute_of']}"], item) for item in dimensions if item.get("attribute_of")]
    if attributes:
        sections.append("Attributes, shown next to their dimension:\n" + "\n".join(attributes))
    if data.get("time_column"):
        sections.append(f"Time column: {data['time_column']}.")
    params = [_line(name, [item.get("label"), _type_text(item.get("type"))], item) for name, item in (data.get("params") or {}).items()]
    if params:
        sections.append("Params:\n" + "\n".join(params))
    return "\n\n".join(sections)


# ---------------------------------------------------------------------------------------------- the engine

def _filter_values(value: Any) -> list[str]:
    """Filter values as text, as JavaScript writes them: compared with the dimension cast to text."""
    def one(item: Any) -> str:
        if isinstance(item, bool):
            return "true" if item else "false"
        if isinstance(item, float) and item.is_integer():
            return str(int(item))
        return str(item)

    return [one(item) for item in (value if isinstance(value, list) else [value])]


def _quote(name: str) -> str:
    return f'"{name}"'


class MeasuresEngine(Engine):
    """Answers the semantic queries of the components with the measures of a file, on DuckDB.
    `MeasuresEngine.combine(a, b)` answers with several files.

    - `measures`: the file of measures: its path (YAML or JSON), its content as a dict, or a `Measures`.
    - `connection`: any DuckDB connection with the table the file names.
    - `max_limit`: the biggest `limit` a query may ask.
    - `named_queries`: `{name: semantic query}`, the queries a page may only ask by name (`{"mode": "named"}`).

    Every query is checked by `sanitize_spec`, its names are looked up in the file, the rights of the
    viewer are applied by `restrict_filters` (a right on no dimension of the file: "Access denied"), and every
    value is a query parameter.
    Extension points: those of `Engine`."""

    def __init__(self, measures: str | Path | dict | Measures, connection: Any, *, max_limit: int = 10_000,
                 named_queries: dict | None = None):
        self.measures = Measures.load(measures)
        self.connection = connection
        self.max_limit = max_limit
        self.named_queries = named_queries or {}

    @staticmethod
    def combine(*engines: "MeasuresEngine") -> "CombinedEngine":
        """One engine over several files: a query goes to the file that has all its names, or is refused
        ("revenue and sessions come from two models")."""
        if not engines:
            raise ValueError("MeasuresEngine.combine needs one engine or more")
        return CombinedEngine(list(engines))

    @property
    def dictionary(self) -> dict[str, Any]:
        return self.measures.dictionary

    def capabilities(self) -> dict[str, Any]:
        """What this engine answers to `{"mode": "capabilities"}` (see `Measures.capabilities`)."""
        return self.measures.capabilities(named=bool(self.named_queries))

    def prompt_text(self) -> str:
        """The text a model reads: the names of the file of measures (`Measures.prompt_text`)."""
        return self.measures.prompt_text()

    def validation_options(self) -> dict[str, Any]:
        """`Artifact.validate(engine)`, with the checks of the file of measures: each query of the page as this
        engine checks it (a sort on a measure the chart does not ask for, a `limit` above `max_limit`...)."""
        return {"measures": self.measures, "capabilities": self.capabilities(), "max_limit": self.max_limit}

    def _resolve(self, payload: Any) -> Any:
        """A named query (`{"mode": "named", "name": id, ...}`) becomes the query stored on the server,
        with the filters, period and params sent next to its name."""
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
        """The query, rebuilt and checked against the file. Raises `QueryError`."""
        model = self.measures
        raw = self._resolve(payload)
        if not isinstance(raw, dict) or raw.get("mode") != "semantic":
            fail("Only semantic queries are accepted")
        extra = set(raw) - QUERY_KEYS
        if extra:
            fail(f"Unexpected fields: {', '.join(sorted(map(str, extra)))[:100]}")
        # Options are the switches of the page (`<option-filter>`): those named in params are params.
        options = {**(raw.get("options") if isinstance(raw.get("options"), dict) else {}), **(options or {})}
        from_options = {name: value for name, value in options.items() if name in model.params}
        params = raw.get("params")
        if params is not None and not isinstance(params, dict):
            fail("params must be an object")
        raw = {**raw, "params": {**from_options, **(params or {})}}
        raw.pop("options", None)
        spec = sanitize_spec(
            raw, max_limit=self.max_limit, comparisons=list(COMPARISONS) if model.time_column else [""],
            sanitize_params=model.sanitize_params,
        )

        def known(names: list[str] | None, allowed: Iterable[str], label: str) -> list[str]:
            allowed = set(allowed)
            unknown = [name for name in names or [] if name not in allowed]
            if unknown:
                fail(f"Unknown {label}: {', '.join(unknown)[:100]}")
            return list(names or [])

        dictionary = model.dictionary
        measures = known(spec["measures"], dictionary["measures"], "measures")
        dimensions = known(spec["dimensions"], dictionary["dimensions"], "dimensions")
        attributes = known(spec["attributes"], dictionary["attributes"], "attributes")
        for attribute in attributes:
            parent = model.dimensions[attribute]["attribute_of"]
            if parent not in dimensions:
                fail(f"{attribute} describes {parent}: group by {parent} to show it")
        for name in spec["filters"] or {}:
            if name not in model.dimensions:
                fail(f"Unknown dimension in filters: {name[:100]}")
        if not model.time_column and (spec["date_granularity"] or spec["date_range"]):
            fail("These measures have no time column: no period, no time series")
        return {
            **spec,
            "measures": measures,
            "dimensions": dimensions,
            "attributes": attributes,
            "date_range": [datetime.date.fromisoformat(day) for day in spec["date_range"]] if spec["date_range"] else None,
            "filters": spec["filters"] or {},
            "params": spec.get("params", {}),
        }

    def query(self, spec: Any, *, rights: Rights, options: dict | None = None) -> dict[str, Any]:
        """Checks, applies the rights of the viewer, runs. Returns `{"contract", "columns", "rows", "meta"}`: the
        columns with the labels, formats and variations of the file, the periods of a time series in `date`, the
        previous period and the variation of each measure in `<measure>_prev` and `<measure>_variation` (in the
        format of its `variation`: a ratio, or the difference when absolute).

        - `rights`: the rights of the viewer, `{dimension: allowed values}`, as `restrict_filters` takes them
          (None: every row). A right on no dimension of the file is refused: "Access denied".
        - `options`: the options of the page (`<option-filter>`). Those named in `params` of the file are
          applied as params; the others are ignored. An `options` key of the query is read the same way.

        `{"mode": "capabilities"}` is answered with `{"capabilities": ...}`: what the engine accepts."""
        if _is_capabilities_query(spec):
            return {"capabilities": self.capabilities()}
        model = self.measures
        rights = checked_rights(rights)
        refuse_unknown_rights(rights, model.dimensions, "a dimension of the file of measures")
        spec = self._check(spec, options)
        filters = restrict_filters(spec["filters"], rights)
        measures, dimensions, attributes = spec["measures"], spec["dimensions"], spec["attributes"]
        granularity, comparison = spec["date_granularity"], spec["period_comparison_method"]
        time_column = model.time_column
        values: dict[str, Any] = {}

        conditions = []
        for index, (name, value) in enumerate(filters.items()):
            if name not in model.dimensions:  # a dimension of the rights of the viewer
                fail(f"Unknown dimension in filters: {str(name)[:100]}")
            column = f"({model.dimensions[name]['sql']})"
            if isinstance(value, dict):  # a condition, checked by sanitize_spec: {"between": [a, b]} or {"contains": "text"}
                if "contains" in value:
                    values[f"filter_{index}"] = value["contains"]
                    conditions.append(f"contains(lower(cast({column} as varchar)), lower($filter_{index}))")
                else:
                    for side, end, operator in zip(("from", "to"), value["between"], (">=", "<=")):
                        if end is not None:
                            values[f"filter_{index}_{side}"] = end
                            conditions.append(f"{column} {operator} $filter_{index}_{side}")
                continue
            values[f"filter_{index}"] = _filter_values(value)
            conditions.append(f"list_contains($filter_{index}, cast({column} as varchar))")
        for name, value in spec["params"].items():
            where = model.params[name].get("where")
            if where:
                if "{value}" in where:
                    values[f"param_{name}"] = value
                    where = where.replace("{value}", f"$param_{name}")
                conditions.append(f"({where})")

        start = end = None
        if spec["date_range"]:
            start, end = spec["date_range"]
        elif comparison:  # the comparison of the whole data: its first and last days
            # On a cursor of its own, as the query below: the connection is shared by the threads of a server, and
            # DuckDB refuses a second call on a connection that is busy ("All time" compared with last year).
            start, end = self.connection.cursor().execute(f"select min(cast({_quote(time_column)} as date)), max(cast({_quote(time_column)} as date)) from {model.source}").fetchone()
        if start is not None:
            values["start"], values["end"] = start, end

        # The columns of a group: the periods (always named date), the dimensions, the attributes
        columns = [*([DATE] if granularity else []), *dimensions, *attributes]
        # A histogram (`bins`, checked by sanitize_spec): the dimension named is cut into bins of this width
        bins = spec.get("bins") or {}
        for name, width in bins.items():
            values[f"bin_{name}"] = width

        def dimension_sql(name: str) -> str:
            sql = model.dimensions[name]["sql"]
            return f"floor(({sql}) / $bin_{name}) * $bin_{name}" if name in bins else sql

        source = f"(select *, cast({_quote(time_column)} as date) as {DAY} from {model.source}) as source" if time_column else f"{model.source}"

        def aggregate(day: str) -> str:
            selected = [f"strftime(date_trunc('{granularity}', {day}), '%Y-%m-%d') as {_quote(DATE)}"] if granularity else []
            selected += [f"{dimension_sql(name)} as {_quote(name)}" for name in [*dimensions, *attributes]]
            selected += [f"{model.expand(name)} as {_quote(name)}" for name in measures]
            where = [*conditions, *([f"cast({day} as date) between $start and $end"] if start is not None else [])]
            return (
                f"select {', '.join(selected)} from {source}"
                + (f" where {' and '.join(where)}" if where else "")
                + (f" group by {', '.join(str(i + 1) for i in range(len(columns)))}" if columns else "")
            )

        if comparison and measures:
            values["period_days"] = (end - start).days + 1 if start is not None else 0
            join = " and ".join(f"cur.{_quote(column)} is not distinct from previous.{_quote(column)}" for column in columns) or "true"

            def variation(name: str) -> str:
                """The variation of a measure in its format: the difference when absolute (null only when a value is
                missing), else the ratio (null when the previous value is 0 too)."""
                difference = f"cur.{_quote(name)} - previous.{_quote(name)}"
                if model.measures[name].get("variation") == "absolute":
                    return difference
                return f"({difference}) / nullif(abs(previous.{_quote(name)}), 0)"

            compared = ", ".join(f'previous.{_quote(name)} as "{name}_prev", {variation(name)} as "{name}_variation"' for name in measures)
            shifted = COMPARISONS[comparison].format(day=DAY)
            sql = f"select cur.*, {compared} from ({aggregate(DAY)}) cur left join ({aggregate(shifted)}) previous on {join}"
        else:
            sql = f"select * from ({aggregate(DAY)}) cur"

        sort_by = spec["sort_by"] or (DATE if granularity else (dimensions[0] if dimensions else None))
        if sort_by:
            ascending = spec["sort_ascending"] or spec["sort_by"] is None
            # Then by the other columns of the group: the same query gives the rows in the same order
            ties = "".join(f", cur.{_quote(column)} asc nulls last" for column in columns if column != sort_by)
            sql += f" order by cur.{_quote(sort_by)} {'asc' if ascending else 'desc'} nulls last{ties}"
        if spec["limit"]:
            sql += " limit $limit"
            values["limit"] = spec["limit"]

        used = {name: value for name, value in values.items() if re.search(rf"\${name}\b", sql)}
        cursor = self.connection.cursor().execute(sql, used)
        names = [column[0] for column in cursor.description]
        rows = [{name: _plain(value) for name, value in zip(names, row)} for row in cursor.fetchall()]

        described = [*measures, *dimensions, *attributes]
        labels = {name: (model.measures.get(name) or model.dimensions.get(name)).get("label") for name in described}
        # The columns of the answer, from the query and the file (`bin_width`: the bins were computed, the histogram
        # can draw them). Without a measure there is no comparison: no column of the previous period either.
        columns = columns_for(
            {**spec, "period_comparison_method": comparison if measures else None},
            labels={name: label for name, label in labels.items() if label},
            formats={name: model.measures[name]["format"] for name in measures if model.measures[name].get("format")},
            variations={name: model.measures[name]["variation"] for name in measures if model.measures[name].get("variation")},
            variation_columns=True,
        )
        return {"contract": spec["contract"], "columns": columns, "rows": rows, "meta": {}}


class CombinedEngine(Engine):
    """Several `MeasuresEngine` behind one `query`: each query goes to the one whose file has all its names, or is
    refused ("revenue and sessions come from two models"). Build it with `MeasuresEngine.combine(a, b)`.
    Extension points: those of `Engine`."""

    def __init__(self, engines: list[MeasuresEngine]):
        self.engines = engines

    def rights_key(self, rights: Rights) -> str:
        """The key of its engines, which receive the same rights: theirs when they all give the same one, else their
        keys in order, as a JSON list (deterministic, and different whenever one of them differs)."""
        keys = [rights_key(engine, rights) for engine in self.engines]
        return keys[0] if len(set(keys)) == 1 else json.dumps(keys, separators=(",", ":"))

    @property
    def dictionary(self) -> dict[str, Any]:
        merged: dict[str, Any] = {"measures": [], "dimensions": [], "attributes": [], "synonyms": {}}
        for engine in self.engines:
            dictionary = engine.dictionary
            for key in ("measures", "dimensions", "attributes"):
                merged[key] += [name for name in dictionary[key] if name not in merged[key]]
            merged["synonyms"] = {**dictionary["synonyms"], **merged["synonyms"]}
        return merged

    def capabilities(self) -> dict[str, Any]:
        """What the engines accept together: the names of every file (the first one wins), the comparisons of a
        file with a time column, named queries when one has some."""
        each = [engine.capabilities() for engine in self.engines]

        def unique(items: list[dict]) -> list[dict]:
            first: dict[str, dict] = {}
            for item in items:
                first.setdefault(item["name"], item)
            return list(first.values())

        return {
            "modes": ["semantic", "named"] if any("named" in one["modes"] for one in each) else ["semantic"],
            "comparisons": next((one["comparisons"] for one in each if one["comparisons"]), []),
            "dictionary": {key: unique([item for one in each for item in one["dictionary"][key]]) for key in ("measures", "dimensions")},
            "params": {name: item for one in reversed(each) for name, item in one["params"].items()},
        }

    def query(self, spec: Any, *, rights: Rights, options: dict | None = None) -> dict[str, Any]:
        """The query, answered by the engine whose file has all its names (see `MeasuresEngine.query`)."""
        payload = spec
        if _is_capabilities_query(payload):
            return {"capabilities": self.capabilities()}
        named = payload if isinstance(payload, str) else payload.get("name") if isinstance(payload, dict) and payload.get("mode") == "named" else None
        if named is not None:
            engine = next((engine for engine in self.engines if named in engine.named_queries), self.engines[0])
            return engine.query(payload, rights=rights, options=options)
        asked = []
        if isinstance(payload, dict):
            for key in ("measures", "dimensions", "attributes"):
                if isinstance(payload.get(key), list):
                    asked += [name for name in payload[key] if isinstance(name, str)]
        owners = [engine for engine in self.engines if all(name in engine.measures.measures or name in engine.measures.dimensions for name in asked)]
        if owners:
            return owners[0].query(payload, rights=rights, options=options)
        homes = {name: next((index for index, engine in enumerate(self.engines) if name in engine.measures.measures or name in engine.measures.dimensions), None) for name in asked}
        found = {name: index for name, index in homes.items() if index is not None}
        if len(set(found.values())) > 1:
            first, second = (next(name for name, index in found.items() if index == one) for one in sorted(set(found.values()))[:2])
            fail(f"{first} and {second} come from two models")
        return self.engines[0].query(payload, rights=rights, options=options)  # refused with the unknown names
