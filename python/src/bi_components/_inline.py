"""The components a dashboard defines in its own <script> (`BIComponents.define`, or `define` given to a function
pushed to `window.BIComponentsReady`), read as text, never run: the validator checks their tags and attributes, the
outputs draw a table of their data.

The same as `src/js_text.js` and `src/inline_definitions.js`, line for line (tests/fixtures/validate_dashboard.json):
what is read is what is written as values (strings, numbers, booleans, arrays and objects of them) and the attributes
the library shares (`attributes.SHAPE_CHART`, `...BIComponents.attributes.QUERY`: `attributes` of the manifest).
A definition whose tag cannot be read is in `unread`; one whose attributes cannot be read has `attributes` None.
"""

from __future__ import annotations

import re
from typing import Any


class _Unread:
    """A value written otherwise than as a value (a function, a computation, a variable): not read."""

    def __repr__(self) -> str:
        return "UNREAD"


UNREAD: Any = _Unread()

# After one of these (or at the start), a '/' starts a regular expression, not a division
_BEFORE_REGEX = set(["", "(", ",", "=", ":", "[", "!", "&", "|", "?", "{", "}", ";", "+", "-", "*", "%", "<", ">", "~", "^"])
_IDENTIFIER = re.compile(r"[A-Za-z_$][\w$]*", re.ASCII)
_NUMBER = re.compile(r"-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?", re.ASCII)
_WORD = re.compile(r"[\w$]", re.ASCII)
LEVELS = ("option", "figure", "html", "compose", "element")
KINDS = ("chart", "value", "table", "explore", "filter")
_TAG = re.compile(r"^[a-z][a-z0-9]*(-[a-z0-9]+)+$")
_OWNERS = re.compile(r"(^|[^\w$.])((window|globalThis|self)\s*\.\s*)?BIComponents\s*\.\s*$", re.ASCII)
_SHARED = re.compile(r"^(?:(?:window|globalThis|self)\.)?(?:BIComponents\.)?attributes\.([A-Za-z_$][\w$]*)$", re.ASCII)


def _at(source: str, i: int) -> str:
    return source[i] if 0 <= i < len(source) else ""


def is_comment(source: str, i: int) -> bool:
    return _at(source, i) == "/" and _at(source, i + 1) in ("/", "*")


def skip_literal(source: str, i: int, previous: str) -> int:
    """The end (exclusive) of the string, template, comment or regular expression that starts at i, or -1."""
    char = _at(source, i)
    if char == "/" and _at(source, i + 1) == "/":
        end = source.find("\n", i)
        return len(source) if end == -1 else end
    if char == "/" and _at(source, i + 1) == "*":
        end = source.find("*/", i + 2)
        return len(source) if end == -1 else end + 2
    if char in ("'", '"'):
        j = i + 1
        while j < len(source) and source[j] != char and source[j] != "\n":
            j += 2 if source[j] == "\\" else 1
        return min(j + 1, len(source))
    if char == "`":
        j = i + 1
        while j < len(source) and source[j] != "`":
            if source[j] == "\\":
                j += 2
            elif source[j] == "$" and _at(source, j + 1) == "{":
                j = skip_expression(source, j + 2, "}") + 1
            else:
                j += 1
        return min(j + 1, len(source))
    if char == "/" and previous in _BEFORE_REGEX:
        j = i + 1
        in_class = False
        while j < len(source) and source[j] != "\n" and (in_class or source[j] != "/"):
            if source[j] == "\\":
                j += 1
            elif source[j] == "[":
                in_class = True
            elif source[j] == "]":
                in_class = False
            j += 1
        j += 1
        while j < len(source) and "a" <= source[j] <= "z":
            j += 1
        return min(j, len(source))
    return -1


def after(char: str) -> str:
    """What `previous` becomes after this character."""
    return "x" if _WORD.match(char) else char


def skip_expression(source: str, i: int, stops: str) -> int:
    """The index of the first character of `stops` at depth 0 from i, or the end of the text."""
    depth = 0
    previous = ""
    j = i
    while j < len(source):
        char = source[j]
        if depth == 0 and char in stops:
            return j
        end = skip_literal(source, j, previous)
        if end != -1:
            if not is_comment(source, j):
                previous = "x"
            j = end
            continue
        if char in "([{":
            depth += 1
        elif char in ")]}":
            if depth == 0:
                return j
            depth -= 1
        if not char.isspace():
            previous = after(char)
        j += 1
    return j


# ---------------------------------------------------------------------------
# The scripts of a page
# ---------------------------------------------------------------------------

_SCRIPTS = re.compile(r"<!--[\s\S]*?(?:-->|$)|<script\b([^>]*)>([\s\S]*?)(?:</script\s*>|$)", re.IGNORECASE)
_TYPE = re.compile(r"""(?:^|\s)type\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))""", re.IGNORECASE)


def _is_code(attributes: str) -> bool:
    if re.search(r"(^|\s)src\s*=", attributes, re.IGNORECASE):
        return False
    found = _TYPE.search(attributes)
    value = ((found.group(1) if found.group(1) is not None else found.group(2) if found.group(2) is not None else found.group(3)) if found else "").strip().lower()
    return value in ("", "module") or bool(re.fullmatch(r"(text|application)/(javascript|ecmascript)", value))


def scripts_of(html: Any) -> list[dict]:
    """The scripts of a page that hold code: [{"text", "offset"}], `offset` that of the text in the page."""
    text = "" if html is None else str(html)
    scripts = []
    for match in _SCRIPTS.finditer(text):
        if match.group(0).startswith("<!--") or not _is_code(match.group(1)):
            continue
        scripts.append({"text": match.group(2), "offset": match.start() + match.group(0).index(">") + 1})
    return scripts


# ---------------------------------------------------------------------------
# Values
# ---------------------------------------------------------------------------

def _skip_space(text: str, i: int) -> int:
    j = i
    while True:
        while j < len(text) and text[j].isspace():
            j += 1
        if is_comment(text, j):
            j = skip_literal(text, j, "")
            continue
        return j


_ESCAPE = re.compile(r"\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|\r\n|[\s\S])")
_ESCAPES = {"n": "\n", "t": "\t", "r": "\r", "b": "\b", "f": "\f", "v": "\v", "0": "\0", "\n": "", "\r\n": ""}


def _string_value(raw: str) -> Any:
    quote, body = raw[0], raw[1:-1]
    if quote == "`" and "${" in body:
        return UNREAD

    def unescape(match: re.Match) -> str:
        escape = match.group(1)
        if escape[0] in ("u", "x"):
            return chr(int(re.sub(r"[ux{}]", "", escape), 16))
        return _ESCAPES.get(escape, escape)

    return _ESCAPE.sub(unescape, body)


class _Ref:
    """A reference written as a value: a.b.c."""

    def __init__(self, name: str) -> None:
        self.name = name


class _Object(dict):
    """An object read: its keys and values, the references it spreads, and whether a key is not read."""

    spreads: list
    opaque: bool = False


_REFERENCE = re.compile(r"^[A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*", re.ASCII)
_WORDS = {"true": True, "false": False, "null": None, "undefined": None}


def read_value(text: str, start: int) -> tuple[Any, int]:
    """The value written at start -> (value, end)."""
    i = _skip_space(text, start)
    char = _at(text, i)
    if char in ("'", '"', "`"):
        end = skip_literal(text, i, "")
        return _string_value(text[i:end]), end
    if char == "[":
        items: list = []
        j = _skip_space(text, i + 1)
        read = True
        while j < len(text) and text[j] != "]":
            if text.startswith("...", j):
                read = False
                value, end = UNREAD, skip_expression(text, j + 3, ",]")
            else:
                value, end = read_value(text, j)
            items.append(value)
            j = _skip_space(text, end)
            if _at(text, j) == ",":
                j = _skip_space(text, j + 1)
            elif _at(text, j) != "]":
                return UNREAD, skip_expression(text, i, ",}])")
        return (items if read else UNREAD), j + 1
    if char == "{":
        return _read_object(text, i)
    number = _NUMBER.match(text, i)
    if number and re.match(r"[\s,}\]);]", _at(text, number.end()) or " "):
        value = float(number.group(0))
        return (int(value) if value.is_integer() else value), number.end()
    reference = _REFERENCE.match(text[i:])
    if reference:
        end = _skip_space(text, i + len(reference.group(0)))
        if end >= len(text) or text[end] in ",}])":
            name = re.sub(r"\s+", "", reference.group(0))
            return (_WORDS[name] if name in _WORDS else _Ref(name)), i + len(reference.group(0))
    return UNREAD, skip_expression(text, i, ",}])")


def _read_object(text: str, i: int) -> tuple[Any, int]:
    obj = _Object()
    obj.spreads = []
    j = _skip_space(text, i + 1)
    while j < len(text) and text[j] != "}":
        if text.startswith("...", j):
            value, end = read_value(text, j + 3)
            obj.spreads.append(value.name if isinstance(value, _Ref) else None)
            j = _skip_space(text, end)
        else:
            key = None
            if text[j] in ("'", '"'):
                end = skip_literal(text, j, "")
                key = _string_value(text[j:end])
                j = end
            else:
                word = _IDENTIFIER.match(text, j)
                if word:
                    key = word.group(0)
                    j = word.end()
                    following = _skip_space(text, j)
                    if key in ("get", "set", "async", "static") and re.match(r"[A-Za-z_$\[]", _at(text, following)):
                        word = _IDENTIFIER.match(text, following)
                        key = word.group(0) if word else None
                        j = following if key is None else word.end()
                else:
                    number = _NUMBER.match(text, j)
                    if number:
                        key = number.group(0)
                        j = number.end()
            j = _skip_space(text, j)
            if key is None:
                obj.opaque = True
                j = _skip_space(text, skip_expression(text, j, ",}"))
            elif _at(text, j) == ":":
                value, end = read_value(text, j + 1)
                obj[key] = value
                j = _skip_space(text, end)
            elif _at(text, j) == "(":
                obj[key] = UNREAD
                j = _skip_space(text, skip_expression(text, j, ",}"))
            else:
                obj[key] = _Ref(key)
        if _at(text, j) == ",":
            j = _skip_space(text, j + 1)
        elif _at(text, j) != "}":
            return UNREAD, skip_expression(text, i, ",}])")
    return obj, j + 1


def _shared(reference: Any, attributes: dict) -> Any:
    found = _SHARED.match(reference) if isinstance(reference, str) else None
    name = found.group(1) if found else None
    return attributes[name] if name and attributes and name in attributes else UNREAD


def _resolve(value: Any, attributes: dict) -> Any:
    """A value with its references to the shared attributes replaced, or UNREAD when one is anything else."""
    if value is UNREAD:
        return UNREAD
    if isinstance(value, _Ref):
        return _shared(value.name, attributes)
    if isinstance(value, list):
        items = [_resolve(item, attributes) for item in value]
        return UNREAD if any(item is UNREAD for item in items) else items
    if isinstance(value, dict):
        if getattr(value, "opaque", False):
            return UNREAD
        out: dict = {}
        for reference in getattr(value, "spreads", []):
            spread = _shared(reference, attributes)
            if spread is UNREAD or not isinstance(spread, dict):
                return UNREAD
            out.update(spread)
        for key, item in value.items():
            resolved = _resolve(item, attributes)
            if resolved is UNREAD:
                return UNREAD
            out[key] = resolved
        return out
    return value


def _attributes_of(value: Any, attributes: dict) -> dict | None:
    resolved = _resolve(value, attributes)
    if not isinstance(resolved, dict):
        return None
    return resolved if all(isinstance(attribute, dict) and isinstance(attribute.get("type"), str) for attribute in resolved.values()) else None


def _definition_at(text: str, i: int) -> Any:
    at = _skip_space(text, i)
    if _at(text, at) == "{":
        return read_value(text, at)[0]
    found = re.match(r"^[A-Za-z_$][\w$]*(?=\s*\))", text[at:], re.ASCII)
    if not found:
        return UNREAD
    declared = re.compile(r"(?:const|let|var)\s+" + re.escape(found.group(0)) + r"\s*=\s*\{")
    last = None
    for last in declared.finditer(text[:at]):
        pass
    return read_value(text, last.end() - 1)[0] if last else UNREAD


def _problems_of(definition: dict, tag: str, reserved: set, taken: set) -> list[str]:
    problems: list[str] = []

    def refuse(message: str) -> None:
        problems.append(f"BIComponents.define refuses <{tag}>: {message}")

    if not _TAG.match(tag):
        problems.append(f'BIComponents.define refuses the tag "{tag}": it is not the name of a custom element, lower case words joined by "-", such as acme-gauge.')
        return problems
    prefix = tag.split("-")[0]
    if tag in taken:
        refuse("it is a tag of the library. Name yours with a prefix of your own, such as acme-.")
        return problems
    if prefix in reserved:
        refuse(f'it starts with "{prefix}-", a prefix of the library, which may add a tag of that name: start it with a prefix of your own, such as acme-{"-".join(tag.split("-")[1:])}.')
    missing = object()
    manifest = definition.get("manifest", missing)
    if manifest is not missing and manifest is not UNREAD and not isinstance(manifest, dict):
        return problems
    if manifest is missing:
        refuse("it needs manifest: { kind, summary, example, attributes }.")
    elif manifest is not UNREAD and not manifest.spreads and not manifest.opaque:
        if isinstance(manifest.get("kind"), str) and manifest["kind"] not in KINDS:
            refuse(f'manifest.kind is one of {", ".join(KINDS)}, not "{manifest["kind"]}".')
        lacks = [key for key in ("kind", "summary", "example", "attributes") if key not in manifest]
        if lacks:
            refuse(f"manifest needs {', '.join(lacks)}.")
    if not definition.spreads and not definition.opaque:
        levels = [level for level in LEVELS if level in definition]
        if len(levels) != 1:
            refuse(f"it draws with one of option (ECharts), figure (a key figure), html (HTML of its own), compose (other tags) or element (a class): it has {' and '.join(levels) if levels else 'none'}.")
    return problems


def inline_definitions(scripts: list[dict], *, attributes: dict | None = None, tags: list[str] | tuple = ()) -> dict:
    """The definitions of the scripts: {"definitions": [{tag, offset, manifest, level, multi, problems}], "unread":
    [offset]}. `attributes`: the shared attributes of the library, `tags`: the tags of the library."""
    attributes = attributes or {}
    reserved = {"bi", "source", "output", *(tag.split("-")[0] for tag in tags)}
    taken = set(tags)
    definitions: list[dict] = []
    unread: list[int] = []
    for script in scripts:
        text, offset = script["text"], script["offset"]
        previous = ""
        i = 0
        while i < len(text):
            end = skip_literal(text, i, previous)
            if end != -1:
                if not is_comment(text, i):
                    previous = "x"
                i = end
                continue
            char = text[i]
            if text.startswith("define", i) and not _WORD.match(_at(text, i - 1)) and not _WORD.match(_at(text, i + 6)):
                opening = _skip_space(text, i + 6)
                before = text[max(0, i - 80):i]
                accepted = bool(_OWNERS.search(before)) if re.search(r"\.\s*$", before) else not re.search(r"\bfunction\s*$", before)
                if _at(text, opening) == "(" and accepted:
                    definition = _definition_at(text, opening + 1)
                    tag = definition["tag"] if isinstance(definition, dict) and isinstance(definition.get("tag"), str) else None
                    if tag is None:
                        unread.append(offset + i)
                    else:
                        manifest = definition.get("manifest")
                        manifest = manifest if isinstance(manifest, dict) else None

                        def read(key: str, manifest: dict | None = manifest) -> Any:
                            return _resolve(manifest[key], attributes) if manifest is not None and key in manifest else UNREAD

                        requires = read("requires")
                        query = definition.get("query")
                        query = query if isinstance(query, dict) else None
                        multi = query.get("multi") if query is not None else None
                        definitions.append({
                            "tag": tag,
                            "offset": offset + i,
                            "manifest": {
                                "kind": read("kind") if isinstance(read("kind"), str) else None,
                                "summary": read("summary") if isinstance(read("summary"), str) else "",
                                "example": read("example") if isinstance(read("example"), str) else "",
                                "requires": requires if isinstance(requires, list) and all(isinstance(group, list) and all(isinstance(name, str) for name in group) for group in requires) else None,
                                "attributes": _attributes_of(manifest.get("attributes", UNREAD), attributes) if manifest is not None else None,
                            },
                            "level": next((level for level in LEVELS if level in definition), None),
                            "multi": multi if isinstance(multi, bool) else None,
                            "problems": _problems_of(definition, tag, reserved, taken),
                        })
                    i = opening
                    previous = "x"
                    continue
            if re.match(r"[A-Za-z_$]", char):
                word = _IDENTIFIER.match(text, i)
                i = word.end() if word else i + 1
                previous = "x"
                continue
            if not char.isspace():
                previous = after(char)
            i += 1
    return {"definitions": definitions, "unread": unread}
