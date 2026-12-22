"""The validator of dashboards, in Python: the rules of `src/validate.js`, and the checks of the engine.

    from bi_components import Artifact

    result = Artifact(html=html).validate(engine, setup="sandbox")   # or validate(measures=model), without an engine
    if not result["ok"]:
        print(result["errors"])        # [{"code", "line", "tag", "attribute", "message"}]

Two levels, `checks=`:

- "browser": what `validateDashboard` of the JavaScript library says, the same verdicts and the same messages
  (the cases of tests/fixtures/validate_dashboard.json run in both languages). Every rule about a tag or an
  attribute comes from the manifest of the components (`bi-components.manifest.json`, built from
  src/manifest.js and carried in the package), so the two never drift apart.
- "engine" (the default): the same, then each query the dashboard would send as it loads is checked as the
  server checks it, so a dashboard the engine would refuse is refused here:
  - `sanitize_spec` on each query (the limit, the sort, the comparisons and params the engine knows);
  - with `measures` (a file of measures): the check of its engine, `MeasuresEngine.check` (an attribute needs its
    dimension, a file without a time column has no time series...);
  - the SQL expressions of the tags with `table` on their syntax tree, with sqlglot when it is installed
    (`pip install "bi-components[sqlglot]"`): against `tables` when given, else as SQL that must parse.
    Without sqlglot they are checked word by word, as in the browser.
  - with `views` in the capabilities, the SQL of each `<source-view>` with sqlglot (`bi_components.views`): one
    SELECT, the tables it may read, the functions; with `views=` (a `ViewRegistry`), also as the database reads
    it, and the columns of each view for the expressions of the tags that read it.

The HTML is read with `html.parser` of the standard library. No Node.js, no JavaScript engine.
"""

from __future__ import annotations

import json
import math
import re
from datetime import date
from functools import lru_cache
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

from . import _attributes as A
from ._js import SPACE, trim
from .errors import QueryError
from .answer import variation_error
from .comparisons import COMPARISON_METHODS
from .measures import MeasuresEngine, Measures, _sanitize_params
from .spec import IDENTIFIER as _COLUMN_NAME
from .contract import CONTRACT
from .spec import sanitize_spec
from .sql import _table_expressions, check_expression, check_table_spec
from ._state import _is_state_result
from .errors import ViewError
from ._static_data import STATIC_NAME, STATIC_TAG, StaticProblem, attribute_problem, check_query, read_rows
from .views import _check_view, extract_views, _view_problems
from ._view import resolve_attributes, view_reference
from ._components import with_components
from ._definition_blocks import OLD_DEFINITION, definition_blocks, old_definitions, read_block
from ._checks import broken_rule

__all__ = ["static_dir"]

SETUPS = ("page", "backend", "sandbox")
CHECKS = ("engine", "browser")
PACKAGE = Path(__file__).resolve().parent
# Where the built files are: in the package once installed, in dist/ of the repository when it is used from it
PLACES = (PACKAGE / "frontend", PACKAGE.parents[2] / "dist")


def _built_file(name: str) -> Path:
    """A file of dist/ (`bi-components.manifest.json`, `components-reference.txt`): the copy in the package, or dist/."""
    for place in PLACES:
        if (place / name).is_file():
            return place / name
    raise RuntimeError(
        f"{name} is missing: bi_components was not installed from a built package. "
        "From the repository: `npm ci && npm run build`, then `pip install ./python`."
    )


def static_dir() -> Path:
    """The folder of the library the package carries, at exactly its version: bi-components.js, bi-components-host.js,
    the libraries bi-components.js loads from its folder (echarts.js, ssf.js, bi-components-outputs.js), layout.css,
    Inter, chat.css (conversation.css, its former name) and the chat kit, bi-components-chat.js. dist/ of the
    repository when the package is used from it, not built. Serve it, and every page loads the library from your own origin:

        from fastapi.staticfiles import StaticFiles
        from bi_components import static_dir

        app.mount("/bi", StaticFiles(directory=static_dir()), name="bi")
        # every page then loads /bi/bi-components.js (or bi-components-host.js) from your own origin

    The sandboxed frames of embedDashboard have no origin: they read layout.css and Inter with CORS, so answer the
    files of /bi/ with `Access-Control-Allow-Origin: *` (a middleware; docs/examples/server/server.py does it).
    """
    return _built_file("bi-components-host.js").parent


@lru_cache(maxsize=1)
def _load_manifest() -> dict:
    """Every tag and attribute of the components, as data: dist/bi-components.manifest.json."""
    return json.loads(_built_file("bi-components.manifest.json").read_text(encoding="utf-8"))


MODE_NAMES = {"semantic": "named measures", "table": "SQL expressions", "named": "named queries"}


def _list_modes(modes: list[str]) -> str:
    return ", ".join(MODE_NAMES[mode] for mode in modes) if modes else "no query"


# Never reported, even when close to an attribute of the component (`id` and `by`). `param-*` goes to the server.
ALWAYS_ACCEPTED = re.compile(r"^(data-|aria-|param-)|^(class|style|id|hidden|slot|role|tabindex|for)$")

# What a sandboxed frame may not load: its Content Security Policy has no network
RESOURCES = {"script": "src", "link": "href", "img": "src", "iframe": "src"}
LOCAL_ADDRESS = re.compile(r"^(data:|blob:|about:|#|javascript:)", re.IGNORECASE)

# The lines that load the library itself, written for a page of its own (a Claude artifact): accepted and never
# reported, the frame of embedDashboard removes them and has both (src/page_tags.js)
# (bi-components.js, or a bundle of your own, bi-components-acme.js: not bi-components-host.js, -chat, -outputs, -duckdb)
LIBRARY_SCRIPT = re.compile(r"(?:^|/)bi-components(?:-(?!(?:host|chat|outputs|duckdb)(?:\.min)?\.js)[\w.-]+?)?(?:\.min)?\.js(?:[?#].*)?$", re.IGNORECASE)
LAYOUT_STYLESHEET = re.compile(r"(?:^|/)layout(?:\.min)?\.css(?:[?#].*)?$", re.IGNORECASE)


def _is_page_tag(name: str, attributes: list[dict]) -> bool:
    """Whether the opening tag `name` loads the library: `<script src=".../bi-components.js">` or `<link
    rel="stylesheet" href=".../layout.css">` (isPageTag of src/page_tags.js)."""
    values = {str(attribute["name"]).lower(): attribute.get("value") or "" for attribute in attributes or []}
    if name == "script":
        return bool(LIBRARY_SCRIPT.search(trim(values.get("src", ""))))
    if name == "link":
        return bool(re.search(r"(?:^|\s)stylesheet(?:\s|$)", values.get("rel", ""), re.IGNORECASE)) and bool(LAYOUT_STYLESHEET.search(trim(values.get("href", ""))))
    return False


_EMPTY_SCRIPT = re.compile(r"<script\b([^>]*)>\s*</script\s*>[^\S\n]*\n?", re.IGNORECASE)
_LINK = re.compile(r"<link\b([^>]*?)/?>[^\S\n]*\n?", re.IGNORECASE)
_WRITTEN = re.compile(r"""([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?""")


def _without_page_tags(text: Any) -> str:
    """The HTML without the lines that load the library, and the line break that follows each (withoutPageTags of
    src/page_tags.js): the dashboards of a chat page go in a frame that has it."""
    def dropped(name: str) -> Any:
        def replace(found: re.Match) -> str:
            attributes = [{"name": one[1], "value": next((value for value in one.groups()[1:] if value is not None), "")} for one in _WRITTEN.finditer(found[1])]
            return "" if _is_page_tag(name, attributes) else found[0]
        return replace
    return _LINK.sub(dropped("link"), _EMPTY_SCRIPT.sub(dropped("script"), str(text or "")))


# The content of these tags is not HTML
RAW_TEXT = ("script", "style")
# Elements that never have content: no closing tag
VOID = ("area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr")

# The classes of layout.css until 1.11, replaced by tags in 1.12.0: class -> tag
# The components that show data, and the filters of the page: a filter in a page of frozen figures (a component reads
# a result of query_data, table="q_...") is an error: the figures of a result never change. With frozen_only (the
# conversation), every data component must read one.
DATA_KINDS = ("chart", "value", "table", "explore")
PAGE_FILTERS = ("period-filter", "value-filter", "option-filter")
FROZEN_FILTER = 'Frozen figures (table="q_…") cannot be filtered: remove the filters, or make a live dashboard / artifact to explore.'
FROZEN_SCRIPT = 'A visual of the conversation has no <script type="dashboard">: its figures never change, and it asks no query. Write the texts from the results of query_data; a script is for an artifact.'


def _not_frozen(name: str) -> str:
    return f'<{name}> reads no result of query_data: here every component draws one. Call query_data, then cite its name: table="q_...". A live dashboard (named measures, filters) is an artifact.'

ROW = "bi-row"
OLD_CLASSES = {"bic-row": "bi-row", "bic-dashboard": "bi-dashboard"}


def _old_classes(attributes: list[dict]) -> list[str]:
    value = next((attribute["value"] or "" for attribute in attributes if attribute["name"] == "class"), "")
    return [word for word in value.split() if word in OLD_CLASSES]


class _Children:
    """The elements open, to count the elements right inside the tags of `count` (unclosed elements end at the
    closing tag of an element that holds them), as scanHtml of src/validate.js does."""

    def __init__(self, count: tuple[str, ...]):
        self.count = count
        self.stack: list[list] = []  # [name, children]

    def start(self, name: str, self_closed: bool) -> None:
        if self.stack and self.stack[-1][0] in self.count:
            self.stack[-1][1] += 1
        if not self_closed and name not in VOID:
            self.stack.append([name, 0])

    def end(self, name: str) -> dict:
        """{"children": n} for a tag of `count`, else {}"""
        names = [element[0] for element in self.stack]
        if name not in names:
            return {}
        index = len(names) - 1 - names[::-1].index(name)
        closed = self.stack[index]
        del self.stack[index:]
        return {"children": closed[1]} if name in self.count else {}

# Names with a hyphen that HTML, SVG and MathML already own: they are not custom elements
NOT_CUSTOM = ("annotation-xml", "color-profile", "font-face", "font-face-src", "font-face-uri", "font-face-format", "font-face-name", "missing-glyph")

# The names 1.6.0 changed. No component reads the old ones: the validator says what to write instead.
RENAMED_TAGS = {
    "ui-filter": '<value-filter dimension="..."> for a dimension, <option-filter option="..."> for an option of the page',
    "date-range-filter": "<period-filter>",
    "simple-value": "<bi-value>",
    "tables-list-chart": "<tables-list>",
    "table-description-chart": "<table-columns>",
}
RENAMED_ATTRIBUTES = {
    "measures": 'measure="a, b"',
    "formats": 'format="revenue:eur"',
    "lines": 'format="measure:line"',
    "right-axis": 'format="measure:right"',
    "reference-line": 'reference="100000:Target"',
    "reference-label": 'reference="100000:Target"',
    "target-label": 'target="1200000:Budget"',
    "granularity": 'time="month"',
    "sparkline-granularity": 'sparkline="month"',
    "sparkline-by": 'sparkline="month"',
    "time-by": 'time="month"',
    "time_by": 'time="month"',
    "options": 'choices="..."',
}
# The names of version 1, read until 1.5 and removed in 1.6.0. None: nothing replaces it.
V1_TAGS = {
    "table-chart": "<data-table>",
    "date-range-picker": "<period-filter>",
    "generic-chart": "<bar-chart>, <line-chart>, <pie-chart> or <doughnut-chart>",
    "unytics-app": '<source-table name="..." url="..."> for each table',
}
V1_ATTRIBUTES = {
    "value": 'measure="..."',
    "breakdown_by": 'breakdown-by="..."',
    "breakdown_limit": 'breakdown-limit="..."',
    "sort_by": 'sort-by="revenue desc"',
    "order_by": 'sort-by="revenue desc"',
    "order-by": 'sort-by="revenue desc"',
    "sort-asc": 'sort-by="revenue asc"',
    "sort_asc": 'sort-by="revenue asc"',
    "date_column": 'date-column="..."',
    "style_value": None,
}
# What 1.8.0 removed to shorten the grammar (CHANGELOG, 1.8.0), as REMOVED_VALUES and
# REMOVED_ATTRIBUTES of src/validate.js. A value of an attribute: attribute -> value -> what to write instead.
REMOVED_VALUES = {
    "time": {"auto": "time alone, which follows the date_granularity option of the page"},
    "compare": {"auto": "compare alone, which follows the period_comparison_method option of the page"},
    "sparkline": {"auto": "sparkline alone, which follows the date_granularity option of the page"},
}
# An attribute some tags had: tag -> attribute -> (level, what to do instead). An attribute that did nothing on its
# tag is a warning; one that did something is an error. "*": every tag that asks for a measure (they all had it);
# "chart": every chart.
_NO_AXIS = ("warning", "a pie has no axis, so it did nothing. Remove it")


def _set_from_script(attribute: str, instead: str) -> tuple[str, str]:
    # A component queries again when an attribute changes: a script of the page sets the attribute itself
    return ("error", f"write {instead}, or set {attribute} from a script of the page (element.setAttribute('{attribute}', value)): the component queries again")


REMOVED_ATTRIBUTES = {
    "*": {
        "measure-option": _set_from_script("measure", 'measure="..."'),
        "by-option": _set_from_script("by", "one chart per dimension"),
        "breakdown-by-option": _set_from_script("breakdown-by", "one chart per dimension"),
    },
    "chart": {"hide-axis-names": ("warning", "the chart shows the names of its axes. Remove it")},
    "pie-chart": {"hide-axis-names": _NO_AXIS},
    "doughnut-chart": {"hide-axis-names": _NO_AXIS},
}


def _removed_attribute(tag: str, attribute: str, definition: dict) -> tuple[str, str] | None:
    return (
        REMOVED_ATTRIBUTES.get(tag, {}).get(attribute)
        or (REMOVED_ATTRIBUTES["chart"].get(attribute) if definition.get("kind") == "chart" else None)
        or (REMOVED_ATTRIBUTES["*"].get(attribute) if "measure" in definition["attributes"] else None)
    )


# The attribute an old name stands for: written, it counts as present
STANDS_FOR = {"measures": "measure", "value": "measure", "measure-option": "measure"}


# The tags the next major version removed: what to write instead
REMOVED_TAGS = {
    "inline-value": "<bi-value>, the same value, which also takes compare and show",
}


def _old_tag(name: str) -> str | None:
    if name in REMOVED_TAGS:
        return f"<{name}> was removed: write {REMOVED_TAGS[name]}."
    if name in RENAMED_TAGS:
        return f"<{name}> was renamed in 1.6.0: write {RENAMED_TAGS[name]}."
    return f"<{name}> is a name of version 1, removed in 1.6.0: write {V1_TAGS[name]}." if name in V1_TAGS else None


def _old_attribute(name: str) -> str | None:
    if name in RENAMED_ATTRIBUTES:
        return f'"{name}" was renamed in 1.6.0: write {RENAMED_ATTRIBUTES[name]}.'
    if name not in V1_ATTRIBUTES:
        return None
    instead = V1_ATTRIBUTES[name]
    return f'"{name}" is a name of version 1, removed in 1.6.0: write {instead}.' if instead else f'"{name}" is a name of version 1, removed in 1.6.0. Remove it.'


def _check_references(value: str) -> None:
    A.check_references(A.parse_references(value))


# The settings of a chart the validator reads as the chart does: each parser raises the message of the chart
CHART_SETTINGS = {"axis": A.parse_axis, "colors": A.parse_colors, "annotations": A.parse_annotations, "reference": _check_references}

ENTITIES = {"amp": "&", "lt": "<", "gt": ">", "quot": '"', "apos": "'", "nbsp": " "}
_REFERENCE = re.compile(r"&(?:#([0-9]{1,7})|#x([0-9a-f]{1,6})|([a-z]+));", re.IGNORECASE)


def _with_view_defaults(node: Any) -> None:
    """The view of the page at its defaults, in the tree of the outputs (src/outputs/view_defaults.js)."""
    for child in node.children:
        if getattr(child, "attrs", None):
            child.attrs = resolve_attributes(child.attrs, {})
        _with_view_defaults(child)


def _decode_entities(value: str) -> str:
    """The value of an attribute as the browser gives it to the component: "a &gt; 1" -> "a > 1"."""
    if "&" not in value:
        return value

    def replace(match: re.Match) -> str:
        decimal, hexadecimal, named = match.groups()
        if named:
            return ENTITIES.get(named.lower(), match[0])
        code = int(decimal) if decimal else int(hexadecimal, 16)
        return chr(code) if 0 < code <= 0x10FFFF else match[0]

    return _REFERENCE.sub(replace, value)


# ---------------------------------------------------------------------------
# Reading the HTML
# ---------------------------------------------------------------------------

_TAG = re.compile(f"<(/?)([A-Za-z][^{SPACE}/>]*)")
_ATTRIBUTE = re.compile(f"([^{SPACE}/>=]+)(?:[{SPACE}]*=[{SPACE}]*(?:\"([^\"]*)\"|'([^']*)'|([^{SPACE}>]*)))?")
_NOT_A_NAME = re.compile(f"[{SPACE}/=]")


def _wanted(name: str) -> bool:
    return ("-" in name and name not in NOT_CUSTOM) or name in RESOURCES


def _read_attributes(text: str, position: int, line: int) -> tuple[list[dict], bool, int]:
    """The attributes of a start tag, from `position` (after its name) to its ">": `(attributes, self_closed, end)`.
    The attributes as the browser gives them: names in lower case, values with their references decoded, and the
    line of each."""
    attributes = []
    self_closed = False
    start = position
    while position < len(text):
        char = text[position]
        if char == ">":
            position += 1
            break
        if char == "/" and text[position + 1:position + 2] == ">":
            self_closed = True
            position += 2
            break
        attribute = None if _NOT_A_NAME.match(char) else _ATTRIBUTE.match(text, position)
        if not attribute:
            position += 1
            continue
        value = next((group for group in attribute.groups()[1:] if group is not None), None)  # a ">" inside quotes is part of the value
        attributes.append({"name": attribute[1].lower(), "value": None if value is None else _decode_entities(value), "line": line + text.count("\n", start, position)})
        position = attribute.end()
    return attributes, self_closed, position


def _scan_text(text: str, raw_text: tuple[str, ...], first_line: int = 1, count: tuple[str, ...] = ()) -> list[dict]:
    """The scanner of src/validate.js, for what html.parser leaves unread at the end of a document: a tag cut by
    the end of the answer, an attribute whose quote never closes."""
    tags = []
    children = _Children(count)
    position = 0
    line_of = lambda offset: first_line + text.count("\n", 0, offset)  # noqa: E731
    while position < len(text):
        start = text.find("<", position)
        if start == -1:
            break
        if text.startswith("<!--", start):
            end = text.find("-->", start + 2)
            position = len(text) if end == -1 else end + 3
            continue
        match = _TAG.match(text, start)
        if not match:
            position = start + 1
            continue
        name = match[2].lower()
        position = match.end()
        if match[1]:
            end = text.find(">", position)
            position = len(text) if end == -1 else end + 1
            closed = children.end(name)
            if _wanted(name):
                tags.append({"type": "close", "name": name, "line": line_of(start), **closed})
            continue
        attributes, self_closed, position = _read_attributes(text, position, line_of(start))
        if _wanted(name) or _old_classes(attributes):
            tags.append({"type": "open", "name": name, "line": line_of(start), "self_closed": self_closed, "attributes": attributes})
        children.start(name, self_closed)
        if not self_closed and name in raw_text:
            closing = re.compile(f"</{re.escape(name)}(?![\\w-])", re.IGNORECASE | re.ASCII).search(text, position)
            position = closing.start() if closing else len(text)
    return tags


class _Reader(HTMLParser):
    """The tags of a document, by html.parser: custom elements (a hyphen in the name) and <script>, <link>, <img>,
    <iframe>, opening and closing, each with its line and its attributes. Comments and the content of <script>,
    <style> and of the tags in `raw_text` (the SQL of a <source-view> may hold a "<") are skipped."""

    def __init__(self, raw_text: tuple[str, ...], count: tuple[str, ...] = ()):
        super().__init__(convert_charrefs=True)
        self.children = _Children(count)
        # The same raw text whatever the version of Python: the lists of html.parser changed between versions
        self.CDATA_CONTENT_ELEMENTS = raw_text
        self.RCDATA_CONTENT_ELEMENTS = ()
        self.raw_text = raw_text
        self.tags: list[dict] = []

    # Comments end at the first "-->" after "<!--" opens, so "<!-->" and "<!--->" are whole comments, as in a
    # browser (older versions of html.parser read on to the next "-->")
    def parse_comment(self, i: int, report: bool = True) -> int:
        end = self.rawdata.find("-->", i + 2)
        return -1 if end < 0 else end + 3

    def _start(self) -> None:
        text = self.get_starttag_text() or ""
        match = _TAG.match(text)
        if not match:
            return
        name = match[2].lower()
        line = self.getpos()[0]
        attributes, self_closed, _ = _read_attributes(text, match.end(), line)
        if _wanted(name) or _old_classes(attributes):
            self.tags.append({"type": "open", "name": name, "line": line, "self_closed": self_closed, "attributes": attributes})
        self.children.start(name, self_closed)

    def handle_starttag(self, tag: str, attrs: list) -> None:
        self._start()

    def handle_startendtag(self, tag: str, attrs: list) -> None:
        self._start()

    def handle_endtag(self, tag: str) -> None:
        closed = self.children.end(tag)
        if _wanted(tag):
            self.tags.append({"type": "close", "name": tag, "line": self.getpos()[0], **closed})


def _written_rows(text: str) -> tuple[dict[str, dict | None], list[tuple[int, str]]]:
    """The rows written in the page (`<static-data>`), by name, None when they cannot be read, and what is wrong in
    them: `[(line, message)]`."""
    written: dict[str, dict | None] = {}
    problems: list[tuple[int, str]] = []
    if not re.search(r"<static-data[\s/>]", text, re.IGNORECASE):
        return written, problems
    from .outputs._dashboard_script import find_dashboard_script
    from .outputs._tree import elements, parse_tree

    tree = parse_tree(text)
    filled = find_dashboard_script(tree) is not None  # (a dashboard script may write the rows)
    for node in [one for one in elements(tree) if one.tag == STATIC_TAG]:
        name = trim(node.attrs.get("name") or "")
        line = text.count("\n", 0, node.offset) + 1
        if not name:
            continue  # missing-attribute says it
        if not STATIC_NAME.fullmatch(name) or _is_state_result(name):
            problems.append((line, f'<static-data name="{name[:60]}">: a name is letters without accents, digits and _, starting with a letter: name="gaps".'))
        if name in written:
            problems.append((line, f'<static-data name="{name}">: two have this name. Give each its own.'))
            continue
        content = "".join(child.text or "" for child in node.children)
        written[name] = None
        try:
            written[name] = read_rows(name, content)
            if not content.strip() and not filled:
                problems.append((line, f'<static-data name="{name}"> has no rows: write them in it, [{{"country": "France", "gap": 1200}}].'))
        except StaticProblem as exception:
            problems.append((line, f"{exception}."))
    return written, problems


def _scan_html(html: Any, *, raw_text: tuple[str, ...] | list[str] = (), count: tuple[str, ...] | list[str] = ()) -> list[dict]:
    """The tags the validator reads, in the order of the document:

        scan_html('<bar-chart measure="revenue" stacked></bar-chart>')
        -> [{"type": "open", "name": "bar-chart", "line": 1, "self_closed": False,
             "attributes": [{"name": "measure", "value": "revenue", "line": 1}, {"name": "stacked", "value": None, "line": 1}]},
            {"type": "close", "name": "bar-chart", "line": 1}]

    Any element with a class of layout.css until 1.11 (bic-row, bic-dashboard) is found too. The closing tag of a
    tag named in `count` has "children": the number of elements right inside it.
    """
    text = "" if html is None else str(html)
    raw = tuple(dict.fromkeys([*RAW_TEXT, *raw_text]))
    count = tuple(count)
    reader = _Reader(raw, count)
    try:
        reader.feed(text)
    except Exception:  # noqa: BLE001 - an old html.parser that gives up on some markup: read it as the browser validator does
        return _scan_text(text, raw, count=count)
    tail = reader.rawdata  # what html.parser keeps for more input: an unfinished tag, comment or raw text
    if tail and not reader.cdata_elem:
        return [*reader.tags, *_scan_text(tail, raw, reader.getpos()[0])]
    return reader.tags


# ---------------------------------------------------------------------------
# Words
# ---------------------------------------------------------------------------

def _edit_distance(a: str, b: str) -> int:
    previous = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        current = [i]
        for j in range(1, len(b) + 1):
            current.append(min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (0 if a[i - 1] == b[j - 1] else 1)))
        previous = current
    return previous[len(b)]


def _closest(name: str, names: list[str]) -> str | None:
    """The closest of `names`, at an edit distance of 2 or less: "mesure" -> "measure"."""
    best = None
    best_distance = 3
    for candidate in names:
        if abs(len(candidate) - len(name)) >= best_distance:
            continue
        distance = _edit_distance(name.lower(), candidate.lower())
        if distance < best_distance:
            best = candidate
            best_distance = distance
    return best


# The presets of <period-filter> with a name (PRESETS of src/periods.js); <N>d and <N>m are the others, and
# this_month, this_quarter, this_year other names of mtd, qtd, ytd
PERIOD_PRESETS = ["all", "today", "yesterday", "wtd", "last_week", "mtd", "last_month", "qtd", "last_quarter", "ytd", "last_year"]
_PRESET_ALIASES = ("this_month", "this_quarter", "this_year")


def _is_preset(word: str) -> bool:
    word = trim(word)
    count = re.fullmatch(r"(\d+)[dm]", word)
    return bool(count and int(count.group(1)) > 0) or word in PERIOD_PRESETS or word in _PRESET_ALIASES


def _is_day(text: str) -> bool:
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", text):
        return False
    try:
        date.fromisoformat(text)
        return True
    except ValueError:
        return False


def _is_period_default(text: str) -> bool:
    """A `default` of <period-filter>: a preset, or two dates "YYYY-MM-DD, YYYY-MM-DD" (isPeriodDefault of src/periods.js)."""
    parts = [trim(part) for part in str(text).split(",")]
    if len(parts) == 2:
        return all(_is_day(part) for part in parts)
    return _is_preset(parts[0])


def _quoted(names: list[str]) -> str:
    return ", ".join(f'"{name}"' for name in names)


def _one_of(names: list[str]) -> str:
    return f'{_quoted(names[:-1])} or "{names[-1]}"' if len(names) > 1 else _quoted(names)


def _shown(item: dict) -> bool:
    return not item.get("internal")


def _names(items: Any) -> list[str] | None:
    if not isinstance(items, list):
        return None
    found = [item if isinstance(item, str) else item.get("name") if isinstance(item, dict) else None for item in items]
    return [name for name in found if name]


def _suggest_attribute(name: str, tag: dict) -> str | None:
    """The attribute to write instead of `name`: a name models often write (`mistakes`), or the closest spelling."""
    current = [(attribute, definition) for attribute, definition in tag["attributes"].items() if _shown(definition)]
    mistaken = next((attribute for attribute, definition in current if name in (definition.get("mistakes") or [])), None)
    return mistaken or _closest(name, [attribute for attribute, _ in current])


def _model(measures: Any) -> Measures:
    return Measures.load(measures if isinstance(measures, (Measures, dict, str, Path)) else str(measures))


def _has_sqlglot() -> bool:
    try:
        import sqlglot  # noqa: F401
    except ImportError:
        return False
    return True


# ---------------------------------------------------------------------------
# The validator
# ---------------------------------------------------------------------------

def _validate_dashboard(
    html: Any,
    *,
    setup: str | None = None,
    dictionary: dict | None = None,
    measures: Any = None,
    tables: dict | None = None,
    date_columns: dict | None = None,
    capabilities: dict | None = None,
    checks: str = "engine",
    max_limit: int = 10000,
    views: Any = None,
    frozen_only: bool = False,
    figures: bool = False,
    manifest: dict | None = None,  # noqa: A002 - another manifest than the one of the package (a test, a fork)
    components: Any = None,
) -> dict[str, Any]:
    """`{"ok", "errors", "warnings"}`: lists of `{"code", "line", "tag", "attribute", "message"}`, `ok` without error.

    - `setup`: "page", "backend" or "sandbox". With "sandbox", what a sandboxed frame refuses is reported.
    - `dictionary`: `{"measures", "dimensions", "attributes", "synonyms"}`, the names the server knows.
    - `measures`: a file of measures (a `Measures`, its JSON or its path), for the dictionary, the capabilities and
      the checks of its engine.
    - `tables`: `{table: [columns]}` for the SQL expressions; `date_columns`: `{table: column}`.
    - `capabilities`: what the engine answers to `{"mode": "capabilities"}`.
    - `checks`: "engine" (the default) also checks the queries the dashboard sends as the server would;
      "browser" says exactly what the JavaScript validator says.
    - `max_limit`: the biggest `limit` the engine accepts (`sanitize_spec`).
    - `views`: the `ViewRegistry` of the server, when the engine takes `<source-view>` (`capabilities.views`, which
      it gives when `capabilities` is not): each view is checked as the server will check it, with its columns.
    - `frozen_only`: every component that shows data reads a result of query_data (`table="q_..."`), and no
      filter of the page: a visual of the conversation (`show_dashboard`).
    - `figures`: warns of a figure typed in the text of a <bi-markdown> (`markdown-figure`), for a page a model wrote.
    - `components`: the components a page defines outside the library (`BIComponents.define`): the file of
      `bi-components manifest --components file.mjs` (its path, or its JSON), for their tags, attributes and verdicts.

    Wrong options raise `TypeError` or `ValueError`, with the message of the JavaScript validator."""
    if setup is not None and setup not in SETUPS:
        raise ValueError(f'Unknown setup "{setup}": {_one_of(list(SETUPS))}')
    if checks not in CHECKS:
        raise ValueError(f'checks is "engine" or "browser", not {checks!r}')
    model = _model(measures) if measures is not None else None
    if views is not None and capabilities is None and model is None:
        raise TypeError("views= is the ViewRegistry of an engine: give capabilities too, with views in them")
    if model is not None:
        if dictionary is None:
            dictionary = model.dictionary
        if capabilities is None:
            capabilities = model.capabilities()
    the_manifest = with_components(manifest if manifest is not None else _load_manifest(), components)
    engine = None if capabilities is None else A.check_capabilities(capabilities)
    if engine:
        if dictionary is None:
            dictionary = A.capabilities_dictionary(engine)
        if tables is None:
            tables = engine.get("tables")
    comparison_names = [comparison["name"] for comparison in engine["comparisons"]] if engine and engine.get("comparisons") is not None else None
    param_names = list(engine["params"]) if engine and engine.get("params") is not None else None
    if dictionary is not None:
        keys = [key for key in ("measures", "dimensions", "attributes") if isinstance(dictionary, dict) and dictionary.get(key) is not None]
        if not isinstance(dictionary, dict) or not keys or not all(isinstance(dictionary[key], list) for key in keys):
            raise TypeError("dictionary is { measures, dimensions, attributes }, each a list of names")
        synonyms = dictionary.get("synonyms")
        if synonyms is not None and not (isinstance(synonyms, dict) and all(isinstance(name, str) for name in synonyms.values())):
            raise TypeError("dictionary is { measures, dimensions, attributes }, each a list of names, and synonyms: { word: name }")
    if tables is not None and not (isinstance(tables, dict) and all(isinstance(columns, list) for columns in tables.values())):
        raise TypeError("tables is { table: [columns] }: an object with the list of columns of each table")
    if date_columns is not None and not (isinstance(date_columns, dict) and all(isinstance(column, str) for column in date_columns.values())):
        raise TypeError("dateColumns is { table: column }: an object with the date column of each table")
    text = "" if html is None else str(html)
    sandbox = setup == "sandbox"
    errors: list[dict] = []
    warnings: list[dict] = []
    # <source-view> in a sandbox, when the engine takes views: a table of the page; its columns with `views=`
    views_taken = bool(engine and engine.get("views"))
    declared_views = extract_views(text)[1] if views_taken else []
    view_names = {view["name"] for view in declared_views}
    view_tables: dict[str, list[str]] = {}  # the columns of each view, as the database gives them (checks="engine")

    written_rows, static_problems = _written_rows(text)

    def report(found: list, code: str, line: int, tag: str | None, attribute: str | None, message: str) -> None:
        problem: dict[str, Any] = {"code": code, "line": line}
        if tag:
            problem["tag"] = tag
        if attribute:
            problem["attribute"] = attribute
        problem["message"] = message
        found.append(problem)

    def error(*args: Any) -> None:
        report(errors, *args)

    def warning(*args: Any) -> None:
        report(warnings, *args)

    # A rule of format: a level, an operator and a number (bad<0.1)
    def check_rules(tag_name: str, attribute: str, rules: list[dict], at: int) -> None:
        for rule in rules:
            if rule["level"] not in A.RULE_LEVELS:
                suggestion = _closest(rule["level"], A.RULE_LEVELS)
                mean = f'Did you mean "{suggestion}"? ' if suggestion else ""
                error("invalid-value", at, tag_name, attribute, f'"{rule["word"]}" in {attribute}: "{rule["level"]}" is not a level. {mean}A rule is good, bad or warn, an operator and a number: bad<0.1.')
            elif not math.isfinite(rule["value"]):
                error("invalid-value", at, tag_name, attribute, f'"{rule["word"]}" in {attribute}: a rule compares with a number, written as the value is (0.1 for 10 %): bad<0.1.')

    # format="eur, revenue:eur:bar": one format for every measure, and for a column its number format and how the tag draws it
    def check_formats(tag_name: str, attribute: str, definition: dict, value: str, at: int) -> None:
        numbers = definition.get("values") or []
        draws = definition.get("draws") or []
        cells = [word for word in draws if word not in ("line", "right", "sparkline")]
        example = "revenue:eur:bar" if cells else "revenue:eur, margin_rate:pct:line" if draws else "revenue:eur"
        drawn = f", and to draw: {', '.join(draws)}" if draws else ""
        words = f"The formats are: {', '.join(numbers)}, a currency (usd, gbp, currency:USD){drawn}."

        def bad_currency(fmt: str) -> bool:
            problem = A.currency_problem(fmt)
            if problem:
                error("invalid-value", at, tag_name, attribute, f'"{fmt}" in {attribute}: {problem}.')
            return bool(problem)

        def mean(suggestion: str | None) -> str:
            return f'Did you mean "{suggestion}"? ' if suggestion else ""

        for part in value.split(","):
            if not trim(part):
                continue
            parsed = A.parse_format(part)
            shared, entry = parsed["shared"], (parsed["entries"] or [None])[0]
            if shared is not None:
                if not bad_currency(shared) and not A.is_number_format(shared, numbers):
                    error("invalid-value", at, tag_name, attribute, f'"{shared}" is not a format of {attribute} on <{tag_name}>. {mean(_closest(shared, numbers))}{words}')
                continue
            if entry is None:
                error("invalid-value", at, tag_name, attribute, f'"{trim(part)}" in {attribute} is not column:format. Write for instance {attribute}="{example}".')
                continue
            if re.search(r"[()]|::", entry["column"]):
                error("invalid-value", at, tag_name, attribute, f'"{entry["column"]}" in {attribute}: name the measure with as, then use the name: measure="sum(revenue) as revenue" {attribute}="revenue:eur".')
            refused = [word for word in entry["draw"] if word not in draws]
            if refused:
                error("invalid-value", at, tag_name, attribute, f'"{refused[0]}" in {attribute}: <{tag_name}> does not draw it. {words}')
            if not cells and (entry["rules"] or entry["width"]):
                first = entry["rules"][0]["word"] if entry["rules"] and entry["rules"][0]["word"] else entry["width"]
                error("invalid-value", at, tag_name, attribute, f'"{first}" in {attribute}: rules and widths are for tables and key figures, not <{tag_name}>.')
            check_rules(tag_name, attribute, entry["rules"], at)
            fmt = entry["format"]
            if fmt is not None and re.fullmatch(r"[0-9]+(\.[0-9]+)?[a-z]+", fmt, re.IGNORECASE) and cells:
                error("invalid-value", at, tag_name, attribute, f'"{fmt}" in {attribute}: a width is a number with {", ".join(A.WIDTH_UNITS)}: {entry["column"]}:14em.')
            elif fmt is not None and bad_currency(fmt):
                pass  # reported
            elif fmt is not None and not A.is_number_format(fmt, numbers):
                twice = fmt.lower() in [*draws, "line", "right", "bar", "heatmap", "delta", "sparkline"]
                suggestion = None if twice else _closest(fmt, [*numbers, *draws])
                error("invalid-value", at, tag_name, attribute, f'"{entry["column"]}" has "{fmt}" twice in {attribute}: write each word once.' if twice
                      else f'"{fmt}" is not a format of {attribute} on <{tag_name}>. {mean(suggestion)}{words}')
            elif len([word for word in entry["draw"] if word in cells]) > 1:
                error("invalid-value", at, tag_name, attribute, f'"{entry["column"]}" has two cell formats in {attribute}: one per column, among {", ".join(cells)}.')

    # The components the page defines (_definition_blocks.py): tags of the manifest from here on, read from their blocks
    # of JSON, with what define would refuse. The outputs draw a table of their data (INLINE_VERDICTS of outputs/_kinds.py)
    from .outputs._kinds import INLINE_VERDICTS

    def line_at(offset: int) -> int:
        return 1 + text.count("\n", 0, max(offset, 0))

    library_tags = [*the_manifest["tags"], *((the_manifest.get("bundle") or {}).get("absent") or [])]
    defined_tags = dict(the_manifest["tags"])
    defined_components = dict(the_manifest.get("components") or {})
    for found in definition_blocks(text):
        at = line_at(found["offset"])
        read = read_block(found["text"], attributes=the_manifest.get("attributes") or {}, tags=library_tags)
        tag_name, definition = read["tag"], read["definition"]
        for problem in read["problems"]:
            error("invalid-definition", at, tag_name, None, problem)
        if definition is None:
            continue
        if tag_name in defined_tags:
            error("invalid-definition", at, tag_name, None, f"BIComponents.define refuses <{tag_name}>: it is defined twice in the page.")
            continue
        manifest_of = definition["manifest"]
        defined_tags[tag_name] = {
            "kind": manifest_of["kind"], "summary": manifest_of["summary"], "example": manifest_of["example"],
            "requires": manifest_of.get("requires") or [], "attributes": manifest_of["attributes"], "inline": True,
        }
        defined_components[tag_name] = {"type": "element", "verdicts": INLINE_VERDICTS, "shape": None, "block": None, "parts": False, "problems": [],
                                        "check": definition["query"].get("check") or []}
    for offset in old_definitions(text):
        error("invalid-definition", line_at(offset), None, None, OLD_DEFINITION)
    the_manifest = {**the_manifest, "tags": defined_tags, "components": defined_components}
    absent = (the_manifest.get("bundle") or {}).get("absent") or []

    tag_names = list(the_manifest["tags"])
    current_tags = [name for name in tag_names if _shown(the_manifest["tags"][name])]
    raw_text = tuple(name for name in tag_names if the_manifest["tags"][name].get("content") == "sql")
    dictionary_names = {key: _names((dictionary or {}).get(key)) for key in ("measures", "dimensions", "attributes")}
    synonyms = (dictionary or {}).get("synonyms") or {}

    open_tags: dict[str, list[int]] = {}  # name -> the lines of its opening tags that wait for their closing tag
    sources: dict[str, dict] = {}  # name -> {tag, date_column} of the first <source-table> or <source-view> of that name
    dated: list[dict] = []  # the tags with `table` the period of the page applies to, or that need a date column
    period_filter = False
    # Frozen figures (table="q_..."): no filter of the page next to them
    page_filters: list[tuple[str, int]] = []  # the names and lines of the <period-filter>, <value-filter> and <option-filter>
    frozen_data = 0
    components = 0
    output_tags = 0
    unknown_tags = 0

    # ---- the checks that need what was read: the ones of the JavaScript functions inside validateDashboard ----

    # link="https://shop.example.com/stores/{store}": an address a link may open, and names that are columns
    def check_link(tag_name: str, attribute: str, value: str, attrs: dict, at: int) -> None:
        if not A.is_safe_link(re.sub(r"\{[^{}]*\}", "x", value)):
            error("invalid-value", at, tag_name, attribute, f'{attribute}="{value}": a link is an http or https address, or one relative to the page. Write for instance {attribute}="https://shop.example.com/stores/{{store}}".')
            return
        measure = attrs["measure"] if attrs.get("measure") is not None else attrs.get("value")
        columns = [*A.split_list(attrs.get("by")), *A.split_list(attrs.get("attributes")), *A.split_list(measure)]
        names = A.link_names(value)
        if not names:
            error("invalid-value", at, tag_name, attribute, f'{attribute}="{value}" names no column: write the column whose value goes in the address between braces, {attribute}="https://shop.example.com/stores/{{store}}".')
        for written in names:
            if not A.pick_columns([written], columns):
                listed = ", ".join(A._split_alias(column)["alias"] or column for column in columns)
                error("invalid-value", at, tag_name, attribute, f"{{{written}}} in {attribute} is not a column of the table. The columns are: {listed}.")

    # <period-filter>: `default` is a preset or two dates, `presets` lists presets (checkPeriod of src/validate.js)
    def check_period(tag_name: str, attribute: str, current: str, value: str, at: int) -> None:
        words = f"The presets are {', '.join(PERIOD_PRESETS[:3])}, <N>d, <N>m (the last N days or months), {', '.join(PERIOD_PRESETS[3:])}"
        if current == "default" and trim(value) and not _is_period_default(value):
            suggestion = _closest(trim(value), PERIOD_PRESETS)
            hint = f'Did you mean "{suggestion}"? ' if suggestion else ""
            error("invalid-value", at, tag_name, attribute, f'{attribute}="{value}" is neither a preset nor two dates: the period would be left open. {hint}{words}; or two dates: {attribute}="2026-06-01, 2026-11-30".')
        if current == "presets":
            wrong = next((word for word in (trim(item.split(":")[0]) for item in A.split_list(value)) if not _is_preset(word)), None)
            if wrong is not None:
                suggestion = _closest(wrong, PERIOD_PRESETS)
                hint = f'Did you mean "{suggestion}"? ' if suggestion else ""
                error("invalid-value", at, tag_name, attribute, f'"{wrong}" in {attribute} is not a preset: it is left out. {hint}{words}.')

    # What the engine accepts, when it said it (capabilities)
    def check_modes(tag_name: str, tag: dict, attrs: dict, present: set, has_table: bool, line: int, lines: dict) -> None:
        modes = engine["modes"]
        kind = trim(attrs.get("type") or "select")
        asks_measures = any(
            definition.get("type") in ("measure", "measures") and not definition.get("internal") and attribute in present
            for attribute, definition in tag["attributes"].items()
        )
        choices = tag["attributes"].get("choices")
        asks_values = tag["kind"] == "filter" and "dimension" in present and "choices" not in present and bool(choices and kind in (choices.get("types") or []))
        # A result of query_data (table="q_..."), or rows of the page (<static-data>): read there, not asked of the engine
        if has_table and "table" not in modes and not _is_state_result(attrs.get("table")) and trim(attrs["table"]) not in written_rows:
            instead = " Remove table, and use the measures and dimensions the engine knows." if "semantic" in modes else ""
            error("mode-not-accepted", lines.get("table", line), tag_name, "table", f"The engine does not accept SQL expressions (table=\"...\"): it accepts {_list_modes(modes)}.{instead}")
        elif not has_table and (asks_measures or asks_values) and "semantic" not in modes:
            instead = ' Add table="..." and write SQL expressions.' if "table" in modes else ""
            error("mode-not-accepted", line, tag_name, None, f"The engine does not accept named measures and dimensions: it accepts {_list_modes(modes)}.{instead}")
        if comparison_names is None:
            return
        known = f"The engine knows: {', '.join(comparison_names)}." if comparison_names else "The engine compares no period."
        compare = trim(attrs.get("compare") or "")
        method = A.COMPARISONS.get(compare, compare)
        if not has_table and tag["attributes"].get("compare") and "compare" in attrs and method and re.fullmatch(r"\w{1,100}", method) and compare != "auto" and method not in comparison_names:
            asks = f' asks the engine for "{method}", which it' if method != compare else " is a comparison the engine"
            error("comparison-not-accepted", lines.get("compare"), tag_name, "compare", f'compare="{compare}"{asks} does not know. {known}')
        if tag_name == "option-filter" and trim(attrs.get("option") or "") == "period_comparison_method":
            for choice in A.split_list(attrs.get("choices")):
                word = trim(choice.split(":")[0])
                method = A.COMPARISONS.get(word, word)
                if method and method not in comparison_names:
                    error("comparison-not-accepted", lines.get("choices"), tag_name, "choices", f'"{word}" in choices is a comparison the engine does not know. {known}')

    # param-xxx: a param the engine reads, when it listed them (capabilities)
    def check_param(tag_name: str, attribute: str, at: int) -> None:
        if param_names is None or not attribute.startswith("param-") or len(attribute) <= 6:
            return
        param = attribute[6:].replace("-", "_")
        if param not in param_names:
            suggestion = _closest(param, param_names)
            listed = f"The params of the engine are: {', '.join(param_names)}." if param_names else "The engine reads no param."
            mean = f' Did you mean "param-{suggestion.replace("_", "-")}"?' if suggestion else ""
            error("unknown-param", at, tag_name, attribute, f'The engine does not read the param "{param}".{mean} {listed}')

    # A name of the dictionary, for the tags without `table`
    def check_names(tag_name: str, attribute: str, current: str, definition: dict, value: str, at: int, time_series: bool) -> None:
        def check(written: str, allowed: list[str] | None, code: str, what: str) -> None:
            if not allowed or written in allowed:
                return
            synonym = synonyms[written] if written in synonyms and synonyms[written] in allowed else None
            suggestion = synonym or _closest(written, allowed)
            listed = f" The {what}s are: {', '.join(allowed)}." if len(allowed) < 30 else ""
            mean = f' Did you mean "{suggestion}"?' if suggestion else ""
            error(code, at, tag_name, attribute, f'"{written}" is not a {what} the server knows.{mean}{listed}')

        if current == "sort-by":
            sort_by = A.parse_sort(value)["sort_by"]
            known_measures, dimensions, attributes = dictionary_names["measures"], dictionary_names["dimensions"], dictionary_names["attributes"]
            if sort_by and known_measures and dimensions and not time_series:
                check(sort_by, [*known_measures, *dimensions, *(attributes or [])], "unknown-measure", "measure or dimension")
        elif definition.get("type") in ("measure", "measures"):
            for written in A.split_list(value):
                check(written, dictionary_names["measures"], "unknown-measure", "measure")
        elif definition.get("type") in ("dimension", "dimensions"):
            described = current in ("attributes", "color")
            for written in A.split_list(value):
                check(written, dictionary_names["attributes"] if described else dictionary_names["dimensions"], "unknown-dimension", "attribute" if described else "dimension")

    def table_query(tag_name: str, tag: dict, attrs: dict) -> tuple[dict, dict]:
        """The query of a tag with `table`, as the component builds it (`where` has its own check)."""
        rest = {key: value for key, value in attrs.items() if key != "where"}
        query_attrs = {"table": rest.get("table"), "by": rest.get("dimension")} if tag["kind"] == "filter" else rest
        query_attrs = {key: value for key, value in query_attrs.items() if value is not None}
        multi = (tag["attributes"].get("measure") or {}).get("type") == "measures"
        return A.chart_query(tag_name, A.build_query_spec(query_attrs, multi=multi), query_attrs), query_attrs

    # The query of a tag with `table`, checked as a Host checks it, or against `tables` when given
    def check_table_query(tag_name: str, tag: dict, attrs: dict, line: int) -> None:
        query_attrs = attrs
        try:
            spec, query_attrs = table_query(tag_name, tag, attrs)
            # A view of the page: its columns are known by the server (view_tables, checks="engine")
            # A result of query_data (table="q_..."): its columns are in the entry of state the server writes
            view = (spec["table"] in view_names or _is_state_result(spec["table"])) and not (tables is not None and spec["table"] in tables)
            if view and spec["table"] in view_tables:
                check_table_spec(spec, view_tables)
            elif tables is not None and not view and spec["table"] not in tables:
                raise QueryError(f"Unknown table: {spec['table']}")
            elif tables is not None and not view:
                check_table_spec(spec, tables)
            else:
                check_table_spec(spec)
        except (QueryError, A.AttributeProblem) as exception:
            message = str(exception)
            table = trim(query_attrs.get("table") or "")
            hint = ""
            known_tables = [*(tables or {}), *dict.fromkeys(view["name"] for view in declared_views)]
            if tables is not None and message.startswith("Unknown table"):
                hint = f" The tables are: {', '.join(known_tables)}." if known_tables or not views_taken else " Write a <source-view> of that name."
            elif tables is not None and table in tables and message.startswith("Unknown column"):
                hint = f" The columns of {table} are: {', '.join(tables[table])}."
            error("invalid-table-query", line, tag_name, None, f"{message}.{hint}")

    # The query of a tag on rows written in the page (<static-data>)
    def check_rows(tag_name: str, tag: dict, attrs: dict, line: int, lines: dict) -> None:
        refused = attribute_problem(tag_name, attrs)
        if refused:
            error("static-data", lines.get(refused[0], line), tag_name, refused[0], f"{refused[1]}.")
            return
        table = written_rows[trim(attrs["table"])]
        query_attrs = {"table": attrs.get("table"), "by": attrs.get("dimension")} if tag["kind"] == "filter" else attrs
        query_attrs = {key: value for key, value in query_attrs.items() if value is not None}
        multi = (tag["attributes"].get("measure") or {}).get("type") == "measures"
        try:
            spec = A.chart_query(tag_name, A.build_query_spec(query_attrs, multi=multi), query_attrs)
            if table is not None:
                check_query(trim(attrs["table"]), table, spec)
        except (StaticProblem, QueryError, A.AttributeProblem) as exception:
            error("static-data", line, tag_name, None, f"{exception}.")

    # ---- what the engine says of the queries: Python only ----

    engine_of_measures = MeasuresEngine(model, None, max_limit=max_limit) if model is not None else None
    sql_check = "ast" if checks == "engine" and _has_sqlglot() else "words"

    def engine_query(tag_name: str, tag: dict, attrs: dict, present: set, has_table: bool) -> dict | None:
        """The first query a tag sends as the page loads, or None when it sends none the validator can know."""
        kind = tag["kind"]
        if kind == "filter":
            choices = tag["attributes"].get("choices")
            dimension = trim(attrs.get("dimension") or "")
            if not dimension or "choices" in present or not (choices and trim(attrs.get("type") or "select") in (choices.get("types") or [])):
                return None
            measure = attrs.get("measure")
            spec = {"measures": [measure] if measure else [], "dimensions": [dimension], "sort_by": dimension, "sort_ascending": True}
            return {"contract": CONTRACT, "mode": "table", "table": trim(attrs["table"]), **spec} if has_table else {"contract": CONTRACT, "mode": "semantic", **spec}
        if kind not in ("chart", "value", "table"):
            return None
        # measure-option, removed in 1.8.0 (reported): no measure to check
        if "measure-option" in attrs:
            return None
        if has_table:
            return table_query(tag_name, tag, attrs)[0]
        multi = (tag["attributes"].get("measure") or {}).get("type") == "measures"
        return A.chart_query(tag_name, A.build_query_spec(attrs, multi=multi), attrs)

    def check_engine(tag_name: str, tag: dict, attrs: dict, present: set, has_table: bool, line: int) -> None:
        if has_table and tables is None and setup == "page":
            return  # a static page runs the SQL of its author: no engine to refuse it
        try:
            spec = engine_query(tag_name, tag, attrs, present, has_table)
            if spec is None:
                return
            if has_table:
                sanitize_spec(spec, max_limit=max_limit)
                # The expressions as the engine reads them: date_column included, which a Host takes from its own settings
                if spec["table"] in view_tables and not (tables is not None and spec["table"] in tables):
                    check_table_spec(spec, view_tables, check=sql_check)
                elif spec["table"] in view_names or _is_state_result(spec["table"]):
                    return  # a view whose columns the server did not give, or a result of query_data
                elif tables is not None:
                    check_table_spec(spec, tables, check=sql_check)
                elif sql_check == "ast":
                    for expression in _table_expressions(spec):
                        _parse_expression(expression)
                return
            if engine_of_measures is not None:
                engine_of_measures._check(spec)
                return
            definitions = (engine or {}).get("params")
            sanitize_spec(
                spec, max_limit=max_limit, comparisons=comparison_names or None,
                sanitize_params=(lambda params: _sanitize_params(definitions, params)) if isinstance(definitions, dict) else None,
            )
        except A.AttributeProblem:
            return  # reported by the checks of the browser
        except QueryError as exception:
            message = str(exception).rstrip(".")
            if has_table:
                error("invalid-table-query", line, tag_name, None, f"{message}.")
            else:
                error("refused-query", line, tag_name, None, f"The engine refuses the query of <{tag_name}>: {message}.")

    # ---- the views of the page, before the tags that read them: their shape is reported after the tags, as in
    # JavaScript; their SQL and columns (checks="engine") now ----

    problems: list[dict] = []
    if views_taken:
        settings = engine["views"]
        problems = _view_problems(declared_views, tables=settings.get("tables"), max_views=settings.get("max_views") or 8)
        shapeless = {problem["name"] for problem in problems}
        if checks == "engine" and (views is not None or _has_sqlglot()):
            taken: list[str] = []
            for view in declared_views:
                if view["name"] in shapeless:
                    taken.append(view["name"])
                    continue
                try:
                    if views is not None:
                        checked = views._check_one(view, taken=taken)
                        if checked["columns"] is not None:
                            view_tables[view["name"]] = checked["columns"]
                    else:
                        _check_view(view["sql"], tables=settings["tables"], dialect=settings.get("dialect") or "duckdb", name=view["name"])
                except ViewError as exception:
                    error(exception.code, view["line"], "source-view", None, str(exception))
                taken.append(view["name"])

    # ---- the tags, in the order of the document ----

    for element in _scan_html(text, raw_text=raw_text, count=(ROW,)):
        name, line = element["name"], element["line"]

        # class="bic-row" and class="bic-dashboard": tags since 1.12.0
        if element["type"] == "open":
            for word in _old_classes(element["attributes"]):
                at = next(attribute["line"] for attribute in element["attributes"] if attribute["name"] == "class")
                error("renamed", at, name, "class", f'class="{word}" was replaced in 1.12.0 by a tag: write <{OLD_CLASSES[word]}>...</{OLD_CLASSES[word]}> instead of <{name} class="{word}">...</{name}>.')
            if "-" not in name and name not in RESOURCES:
                continue

        if name in RESOURCES:
            if element["type"] == "open" and not _is_page_tag(name, element["attributes"]):
                address = next((attribute["value"] for attribute in element["attributes"] if attribute["name"] == RESOURCES[name]), None)
                address = trim(address) if address is not None else None
                if sandbox and address and not LOCAL_ADDRESS.match(address):
                    warning("external-resource", line, name, RESOURCES[name], f'<{name} {RESOURCES[name]}="{address}">: a sandboxed frame cannot load an address, unless the Host allows this one. Put the code or the styles in the page itself.')
            continue

        tag = the_manifest["tags"].get(name)
        if element["type"] == "close":
            opened = open_tags[name].pop() if open_tags.get(name) else None
            # A row of one element is a column: what it holds takes the whole width, as it would without it
            if name == ROW and opened is not None and "children" in element and element["children"] < 2:
                held = "one element" if element["children"] else "nothing"
                warning("row-children", opened, name, None, f"<{ROW}> holds {held}: it puts two elements or more side by side. Put in it the elements to show next to each other, or remove it.")
            continue
        if element["self_closed"]:
            error("self-closed-tag", line, name, None, f"<{name} ... /> does not close the tag in HTML: what follows ends up inside it and disappears. Write <{name} ...></{name}>.")
        else:
            open_tags.setdefault(name, []).append(line)
        if tag is None and _old_tag(name):
            error("renamed", line, name, None, _old_tag(name))
            unknown_tags += 1
            continue
        if tag is None and name in absent:
            held = ", ".join(f"<{current}>" for current in current_tags if the_manifest["tags"][current]["kind"] in DATA_KINDS)
            error("not-in-bundle", line, name, None, f"<{name}> is not available in this bundle: write one of its components ({held}), or build the bundle again with import 'bi-components/tags/{name}'.")
            unknown_tags += 1
            continue
        if tag is None:
            suggestion = _closest(name, current_tags)
            hint = f"If you meant a component: <{suggestion}>." if suggestion else f"The components are: {', '.join(f'<{current}>' for current in current_tags)}."
            warning("unknown-tag", line, name, None, f"<{name}> is not a component: it is left as your own custom element. {hint}")
            unknown_tags += 1
            continue
        components += 1
        output_tags += 1 if tag["kind"] == "output" else 0
        errors_before = len(errors)
        period_filter = period_filter or name == "period-filter"
        if sandbox and tag["kind"] == "source" and not (views_taken and tag.get("sandbox") == "engine"):
            unless = ", unless the engine takes views (views in its capabilities)" if tag.get("sandbox") == "engine" else ""
            error("not-allowed-in-sandbox", line, name, None, f"<{name}> does not work in a sandboxed dashboard: the frame has no network, its data comes from the Host{unless}. Remove it.")
        # <url-state>: the frame cannot read or write the address of the page. The app keeps the selection there.
        if sandbox and tag.get("sandbox") == "ignored":
            warning("ignored-in-sandbox", line, name, None, f"<{name}> has no effect in a sandboxed dashboard: the app keeps the selection in the address (readUrlState and writeUrlState). Remove it.")

        # The attributes as the components read them: the first of a name wins, as in a browser
        known = tag["attributes"]
        attrs: dict[str, str] = {}
        present: set[str] = set()
        lines: dict[str, int] = {}
        written_for: dict[str, list[str]] = {}
        for attribute in element["attributes"]:
            if attribute["name"] in attrs:
                continue
            attrs[attribute["name"]] = attribute["value"] if attribute["value"] is not None else ""
            lines[attribute["name"]] = attribute["line"]
            if attribute["name"] in known:
                present.add(attribute["name"])
        # An attribute that reads the view (_view.py), $name or $name|fallback: checked with its fallback, else not at
        # all (its value is chosen in the page); it counts as written
        for attribute_name, value in list(attrs.items()):
            reference = view_reference(value)
            if reference and reference["fallback"] is not None:
                attrs[attribute_name] = reference["fallback"]
            elif reference:
                del attrs[attribute_name]
        has_table = bool(known.get("table") and trim(attrs.get("table") or ""))
        if tag["kind"] in DATA_KINDS:
            if has_table and _is_state_result(attrs.get("table")):
                frozen_data += 1
            elif frozen_only:
                error("not-frozen", line, name, None, _not_frozen(name))
        if name in PAGE_FILTERS:
            page_filters.append((name, line))
        one_measure = (known.get("measure") or {}).get("type") == "measure"
        or_table = ', or a <data-table measure="..."> for several' if "data-table" in the_manifest["tags"] and name != "data-table" else ""
        several = f"<{name}> shows one measure. Write one <{name}> per measure{or_table}."

        for attribute, value in attrs.items():
            at = lines[attribute]
            if ALWAYS_ACCEPTED.search(attribute):
                check_param(name, attribute, at)
                continue
            if attribute not in known:
                removed = _removed_attribute(name, attribute, tag)
                if removed:
                    level, instead = removed
                    (warning if level == "warning" else error)("ignored-attribute" if level == "warning" else "renamed", at, name, attribute, f'"{attribute}" was removed from <{name}> in 1.8.0: {instead}.')
                    if attribute in STANDS_FOR:
                        present.add(STANDS_FOR[attribute])
                    continue
                if _old_attribute(attribute):
                    error("renamed", at, name, attribute, _old_attribute(attribute))
                    if attribute in STANDS_FOR:
                        present.add(STANDS_FOR[attribute])
                    continue
                suggestion = _suggest_attribute(attribute, tag)
                if suggestion:
                    written_for.setdefault(suggestion, []).append(attribute)
                    warning("unknown-attribute", at, name, attribute, f'<{name}> has no "{attribute}" attribute: it is ignored. Did you mean "{suggestion}"?')
                continue
            current, definition = attribute, known[attribute]
            if sandbox and current == "where":
                error("not-allowed-in-sandbox", at, name, attribute, '"where" is refused in a sandboxed dashboard: it is free SQL. Use a <value-filter>, or put the condition in the measure: sum(case when ... then revenue end).')
            if sandbox and current == "date-column" and trim(value) and not _COLUMN_NAME.fullmatch(trim(value)):
                # The Host takes a column name only (sanitize_spec): an expression would fail every query of the component
                error("not-allowed-in-sandbox", at, name, attribute, f'date-column="{trim(value)}" is refused in a sandboxed dashboard: write the name of a column (letters, digits and _), not an expression.')
            kind = trim(attrs.get("type") or "select")
            if definition.get("types") and kind not in definition["types"]:
                warning("ignored-attribute", at, name, attribute, f'"{attribute}" does nothing with type="{kind}" on <{name}>: remove it.')
            if definition.get("only") == "table" and not has_table:
                error("wrong-mode", at, name, attribute, f'"{attribute}" only works with table="...", where measure and by are SQL expressions. Remove it, or add table.')
            elif definition.get("only") == "semantic" and has_table:
                error("wrong-mode", at, name, attribute, f'"{attribute}" only works without table, with the measures the server knows. Remove it, or remove table.')

            trimmed = trim(value)
            wrong = None
            if definition.get("type") == "enum" and trimmed:
                words = A.split_list(trimmed) if definition.get("list") else [trimmed]
                wrong = next((word for word in words if word not in definition["values"]), None)
            if wrong and wrong in REMOVED_VALUES.get(current, {}):
                error("renamed", at, name, attribute, f'{attribute}="{wrong}" was removed in 1.8.0: write {REMOVED_VALUES[current][wrong]}.')
            elif wrong and definition.get("open") and re.fullmatch(r"\w{1,100}", wrong):
                # A name of the engine (compare="yoy_364"): checked against its capabilities when they are given
                if comparison_names is None and wrong not in COMPARISON_METHODS:
                    values = ", ".join(definition["values"])
                    warning("invalid-value", at, name, attribute, f'{attribute}="{wrong}" is not {values} nor a comparison the components know ({", ".join(COMPARISON_METHODS)}): it works only if the engine declares it. Give the capabilities of the engine to check it.')
            elif wrong and current == "variation":
                # (the words of the file of measures and of the columns of an answer: answer.py)
                error("invalid-value", at, name, attribute, variation_error(wrong))
            elif wrong:
                suggestion = _closest(wrong, definition["values"])
                mean = f'Did you mean "{suggestion}"? ' if suggestion else ""
                error("invalid-value", at, name, attribute, f'{attribute}="{value}" is not a value of "{attribute}" on <{name}>. {mean}The values are: {", ".join(definition["values"])}.')
            elif definition.get("type") == "integer" and not re.fullmatch(r"[0-9]+", trimmed):
                error("invalid-value", at, name, attribute, f'{attribute}="{value}" is not a whole number. Write for instance {attribute}="10".')
            elif definition.get("type") == "json":
                problem = _json_problem(value)
                if problem:
                    error("invalid-value", at, name, attribute, f"The value of \"{attribute}\" is not JSON ({problem}). Write for instance {attribute}='{{\"key\": \"value\"}}'.")
            elif definition.get("type") == "formats":
                check_formats(name, attribute, definition, value, at)
            elif definition.get("type") == "format":
                split = A.figure_format(value, attrs.get("measure"))
                own = split["format"]
                problem = A.currency_problem(own)
                if problem:
                    error("invalid-value", at, name, attribute, f'"{own}" in {attribute}: {problem}.')
                elif own and not A.is_number_format(own) and not A.is_pattern(own):
                    figure = next((A.display_name(one) for one in A.split_list(attrs.get("measure") or "")), "revenue")
                    last = trim(own.rsplit(":", 1)[-1])
                    other = ":" in own and (A.is_number_format(last) or A.is_pattern(last))
                    word = (last if other else _closest(last, A.NAMED_FORMATS)) or "eur"
                    error("invalid-value", at, name, attribute, f'{attribute}="{value}" is not a format of <{name}>{f", which has one measure, {figure}" if other else ""}. '
                          f'Write {attribute}="{word}" (or "{figure}:{word}"): {", ".join(A.NAMED_FORMATS)}, a currency (usd, gbp, currency:USD) or a spreadsheet pattern (#,##0.0).')
                check_rules(name, attribute, split["rules"], at)
            elif tag["kind"] == "chart" and current in CHART_SETTINGS:
                try:
                    CHART_SETTINGS[current](value)
                except A.AttributeProblem as exception:
                    error("invalid-value", at, name, attribute, str(exception))
            if name == "period-filter":
                check_period(name, attribute, current, value, at)
            if current == "link" and tag["kind"] != "output":
                check_link(name, attribute, value, attrs, at)
            if definition.get("type") == "measure" and one_measure and len(A.split_list(value)) > 1:
                error("several-measures", at, name, attribute, f'{attribute}="{value}" has {len(A.split_list(value))} measures. {several}')

            if not has_table:
                check_names(name, attribute, current, definition, value, at, "time" in attrs)

        # repeat-by: one second dimension per chart, and one measure
        if "repeat-by" in present and known.get("repeat-by"):
            measures_written = A.split_list(attrs["measure"] if attrs.get("measure") is not None else attrs.get("value"))
            if "breakdown-by" in present:
                error("conflicting-attributes", lines["repeat-by"], name, "repeat-by", f"breakdown-by and repeat-by cannot be used together on <{name}>: a chart takes one second dimension. Keep one of the two.")
            elif len(measures_written) > 1:
                error("conflicting-attributes", lines["repeat-by"], name, "repeat-by", f'repeat-by takes one measure: write one <{name}> per measure, or measure="{measures_written[0]}".')

        # type="range": its bounds are min and max, or read from the table
        if trim(attrs.get("type") or "") == "range" and known.get("min") and not has_table and not ("min" in present and "max" in present):
            error("missing-attribute", line, name, "min", f'<{name} type="range"> needs min and max, or table to read them from the data: min="0" max="1000".')

        for members in tag.get("requires") or []:
            if not any(member in present for member in members):
                example = f" As in {tag['example']}" if tag.get("example") else ""
                written = [f'"{attribute}" is not "{member}"' for member in members for attribute in written_for.get(member, [])]
                hint = f" {', '.join(written)}." if written else ""
                needs = f"one of these attributes: {', '.join(members)}" if len(members) > 1 else f'a "{members[0]}" attribute'
                error("missing-attribute", line, name, members[0], f"<{name}> needs {needs}.{hint}{example}")

        # Subtotals group the rows by the first dimensions: with one, there is no group
        if known.get("subtotals") and "subtotals" in attrs and attrs["subtotals"] != "false" and len(A.split_list(attrs.get("by"))) < 2:
            warning("subtotals-one-dimension", lines["subtotals"], name, "subtotals", f'<{name} subtotals> needs two dimensions or more in by: by="country, category". With one, it shows no subtotal.')

        # What the manifest cannot say: two measures on a scatter chart... (query.check of the component, as data)
        broken = broken_rule(((the_manifest.get("components") or {}).get(name) or {}).get("check"), attrs)
        if broken:
            error(broken["code"], line, name, None, broken["message"])

        if engine:
            check_modes(name, tag, attrs, present, has_table, line, lines)
        on_rows = has_table and trim(attrs["table"]) in written_rows
        if on_rows:
            check_rows(name, tag, attrs, line, lines)
        elif has_table and (tables is not None or setup != "page"):
            check_table_query(name, tag, attrs, line)
        if not on_rows and checks == "engine" and len(errors) == errors_before:
            check_engine(name, tag, attrs, present, has_table, line)

        # A source of the page gives its tables a date column. In a sandbox it does not run (refused above).
        source_name = trim(attrs.get("name") or "")
        if tag["kind"] == "source" and known.get("date-column") and source_name and (not sandbox or (views_taken and tag.get("sandbox") == "engine")) and source_name not in sources:
            sources[source_name] = {"tag": name, "date_column": trim(attrs.get("date-column") or "") or None}
        if has_table and known.get("date-column") and not _is_state_result(attrs.get("table")) and not on_rows:
            dated.append({"name": name, "line": line, "attrs": attrs, "lines": lines, "needs": _date_needs(tag, attrs)})

    # The date column of each tag: its own date-column, else the one of the <source-table> (or <source-view>) of its
    # table, else date_columns. A table the page does not declare is checked only with date_columns.
    checked_date_columns = set()
    for item in dated:
        name, line, attrs, lines, needs = item["name"], item["line"], item["attrs"], item["lines"], item["needs"]
        table = trim(attrs["table"])
        if trim(attrs.get("date-column") or ""):
            continue  # with tables, check_table_query checks it as an expression of the query
        source = sources.get(table)
        from_option = (trim(date_columns[table]) or None) if date_columns is not None and table in date_columns else None
        column = (source or {}).get("date_column") or from_option
        where = f'<{source["tag"]} name="{table}">' if source else "dateColumns"
        if column:
            if tables is not None and table in tables and table not in checked_date_columns:
                checked_date_columns.add(table)
                try:
                    check_expression(column, tables[table])
                except QueryError as exception:
                    which = f'date-column="{column}" on {where}' if (source or {}).get("date_column") else f'dateColumns: "{column}"'
                    error("invalid-table-query", line, name, None, f"The date column of {table} ({which}): {exception}. The columns of {table} are: {', '.join(tables[table])}.")
            continue
        if not source and date_columns is None:
            continue
        fix = f'add date-column="..." on <{name}> or on {where}' if source else f'add date-column="..." on <{name}>, or the table to dateColumns'
        if needs:
            what = [need["written"] for need in needs]
            example = f' As in <source-table name="{table}" url="..." date-column="date">.' if source and source["tag"] == "source-table" else ""
            verb = "need" if len(what) > 1 else "needs"
            error("missing-date-column", lines.get(needs[0]["attribute"]), name, needs[0]["attribute"], f'{" and ".join(what)} on <{name} table="{table}"> {verb} the date column of {table}, and none is known: {fix}.{example}')
        elif period_filter:
            warning("period-ignored", line, name, None, f'The period of the <period-filter> does not apply to <{name} table="{table}">: {table} has no date column, so it shows every date. To filter it, {fix}.')

    for line, message in static_problems:
        error("static-data", line, STATIC_TAG, None, message)
    for name in written_rows:
        if name in sources or (tables is not None and name in tables):
            warning("static-data", 1, STATIC_TAG, None, f'<static-data name="{name}"> has the name of a table: the components read the rows of the page. Give it another name.')

    for problem in problems:
        error(problem["code"], problem["line"], "source-view", None, problem["message"])

    for name, lines_open in open_tags.items():
        for line in lines_open:
            error("unclosed-tag", line, name, None, f"<{name}> is not closed: what follows ends up inside it and disappears. Add </{name}>.")
    # Frozen figures: a filter would change nothing, and a reader would think it did
    if frozen_data or frozen_only:
        for name, line in page_filters:
            error("frozen-filter", line, name, None, FROZEN_FILTER)
    if not components and not unknown_tags:
        examples = ", ".join(f"<{current}>" for current in current_tags[:3])
        warning("no-component", 1, None, None, f"The document has no component. A dashboard is HTML with tags such as {examples}.")

    # The outputs (outputs/_check.py): where their tags are, what they take, what each channel refuses or simplifies
    if output_tags or re.search(r"\sfor\s*=", text, re.IGNORECASE):
        from .outputs._check import check_outputs
        from .outputs._tree import line_of, parse_tree

        tree = parse_tree(text)
        _with_view_defaults(tree)
        for problem in check_outputs(tree, the_manifest):
            if problem["code"] == "not-in-bundle":
                continue  # said once, where the tag is
            report(errors if problem["level"] == "error" else warnings, problem["code"], line_of(text, problem["offset"]), problem["tag"], problem.get("attribute"), problem["message"])
            if problem.get("output"):
                (errors if problem["level"] == "error" else warnings)[-1]["output"] = problem["output"]

    # The dashboard script (outputs/_dashboard_script.py)
    if re.search(r"<script", text, re.IGNORECASE):
        from .outputs._dashboard_script import check_dashboard_script, check_ordinary_scripts, find_dashboard_script
        from .outputs._tree import line_of, parse_tree

        tree = parse_tree(text)
        _with_view_defaults(tree)
        refused = find_dashboard_script(tree) if frozen_only else None
        if refused:
            report(errors, "frozen-script", line_of(text, refused.offset), "script", None, FROZEN_SCRIPT)
        for problem in [] if refused else check_dashboard_script(tree):
            report(errors, problem["code"], line_of(text, problem["offset"]), problem["tag"], problem["attribute"], problem["message"])
        for problem in check_ordinary_scripts(tree):
            report(warnings, problem["code"], line_of(text, problem["offset"]), problem["tag"], None, problem["message"])

    # <bi-markdown> and <bi-value> (_markdown_check.py): where they are, and what the text holds
    if re.search(r"<bi-(markdown|value)(?![\w-])", text, re.IGNORECASE):
        from ._markdown_check import check_markdown
        from .outputs._tree import parse_tree

        for problem in check_markdown(parse_tree(text), text, manifest=the_manifest, figures=figures):
            level = problem.pop("level")
            (errors if level == "error" else warnings).append(problem)

    errors.sort(key=lambda problem: problem["line"])
    warnings.sort(key=lambda problem: problem["line"])
    return {"ok": not errors, "errors": errors, "warnings": warnings}


def _date_needs(tag: dict, attrs: dict) -> list[dict]:
    """What a tag with `table` asks of the date column of its table: [{attribute, written}]."""
    needs = []
    known = tag["attributes"]

    def written(attribute: str) -> str:
        return f'{attribute}="{attrs[attribute]}"' if attrs.get(attribute) else attribute

    time = known.get("time")
    if time and "time" in attrs and (not time.get("list") or A.split_list(attrs["time"])):
        needs.append({"attribute": "time", "written": written("time")})
    if "sparkline" in ((known.get("format") or {}).get("draws") or []):
        sparklines = [entry for entry in A.parse_format(attrs.get("format")).get("entries") if entry["sparkline"]]
        if sparklines:
            needs.append({"attribute": "format", "written": f"{sparklines[0]['column']}:sparkline in format"})
    elif known.get("sparkline") and "sparkline" in attrs:
        needs.append({"attribute": "sparkline", "written": written("sparkline")})
    if known.get("compare") and known["compare"].get("only") != "semantic" and "compare" in attrs:
        needs.append({"attribute": "compare", "written": written("compare")})
    return needs


def _json_problem(value: str) -> str | None:
    """Why a text is not JSON, as `JSON.parse` reads it (no NaN, no Infinity), or None."""
    def refuse(constant: str):
        raise ValueError(f"{constant} is not JSON")

    try:
        json.loads(value, parse_constant=refuse)
    except ValueError as exception:
        return str(exception)
    return None


def _parse_expression(expression: str) -> None:
    """An SQL expression read by sqlglot, as DuckDB SQL, when there are no tables to check its columns against."""
    import sqlglot

    from .sql import _split_alias

    sql = _split_alias(expression)["expression"]
    try:
        trees = [tree for tree in sqlglot.parse(sql, read="duckdb") if tree is not None]
    except (sqlglot.errors.ParseError, sqlglot.errors.TokenError):
        raise QueryError(f"Invalid SQL in expression: {expression}") from None
    if len(trees) != 1:
        raise QueryError(f"One expression only, with no statement, in expression: {expression}")
