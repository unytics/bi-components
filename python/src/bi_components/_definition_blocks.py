"""The components a dashboard defines itself: what the validator reads of one is a block of JSON,
`<script type="application/json" data-bi-definition>` (its tag, its manifest, the data of its query), joined in the
page by tag to `BIComponents.define({ tag, option })` in a script, which is never read here.

The same as `src/definition_blocks.js`, line for line (tests/fixtures/validate_dashboard.json). docs/reference/define.md.
"""

from __future__ import annotations

import json
import math
import re
from typing import Any

from ._checks import check_problem
from ._definition_shape import DATA_KEYS as _SHAPE_KEYS, QUERY_DATA as _SHAPE_QUERY, ShapeError, from_shape

_TAG = re.compile(r"[a-z][a-z0-9]*(-[a-z0-9]+)+", re.ASCII)
_KINDS = ["chart", "value", "table", "explore", "filter"]
_QUERY_DATA = ["multi", "breakdownLimit", "check"]
_SCRIPT = re.compile(r"<!--[\s\S]*?(?:-->|$)|<script\b([^>]*)>([\s\S]*?)(?:</script\s*>|$)", re.IGNORECASE)
_TYPE = re.compile(r"""(?:^|\s)type\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))""", re.IGNORECASE)

OLD_DEFINITION = (
    "This script defines a component with its manifest in the code, which the validators do not read. Write its tag, manifest "
    'and query as JSON in a <script type="application/json" data-bi-definition> before it: {"tag": "my-gauge", "manifest": {"kind": '
    '"chart", "summary": "...", "example": "...", "attributes": {...}}}, and keep in define({ tag: \'my-gauge\', option }) what draws it '
    "(docs/reference/define.md)."
)


def _type_of(attributes: str) -> str:
    found = _TYPE.search(attributes)
    if not found:
        return ""
    value = next(group for group in found.groups() if group is not None)
    return value.strip().lower()


def _scripts_of(html: Any) -> list[dict]:
    text = "" if html is None else str(html)
    return [{"attributes": match.group(1), "text": match.group(2), "offset": match.start()}
            for match in _SCRIPT.finditer(text) if not match.group(0).startswith("<!--")]


def definition_blocks(html: Any) -> list[dict]:
    """The blocks of definition of a page: [{"text", "offset"}]."""
    return [script for script in _scripts_of(html)
            if _type_of(script["attributes"]) == "application/json" and re.search(r"(^|\s)data-bi-definition(\s|=|$)", script["attributes"], re.IGNORECASE)]


def old_definitions(html: Any) -> list[int]:
    """The scripts of code that define a component with its manifest in the code (an earlier form): their offsets."""
    return [script["offset"] for script in _scripts_of(html)
            if not re.search(r"(^|\s)src\s*=", script["attributes"], re.IGNORECASE)
            and re.fullmatch(r"|module|(text|application)/(java|ecma)script", _type_of(script["attributes"]))
            and re.search(r"\bBIComponents", script["text"], re.ASCII) and re.search(r"\bmanifest\s*:", script["text"], re.ASCII)]


def _is_group(value: Any) -> bool:
    return isinstance(value, dict) and not isinstance(value.get("type"), str) and all(isinstance(item, dict) for item in value.values())


def block_attributes(attributes: Any, shared: dict) -> Any:
    """The attributes of a block: an object, or a list of names of groups of `shared` and objects, merged in order."""
    if not isinstance(attributes, list):
        return attributes
    merged: dict = {}
    for item in attributes:
        if isinstance(item, dict):
            merged.update(item)
            continue
        if not isinstance(item, str) or not _is_group(shared.get(item)):
            groups = ", ".join(name for name, value in shared.items() if _is_group(value))
            raise ValueError(f"{json.dumps(item, separators=(',', ':'), ensure_ascii=False)} is not a group of BIComponents.attributes: {groups}.")
        merged.update(shared[item])
    return merged


def _reject_constant(name: str):
    raise ValueError(name)


def _is_whole(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and value == int(value)


def read_block(text: str, *, attributes: dict | None = None, tags: list[str] | tuple = ()) -> dict:
    """A block read: {"tag", "definition": {"tag", "manifest", "query"} (None with a problem), "problems": [message]}."""
    attributes = attributes or {}
    try:
        block = json.loads(text, parse_constant=_reject_constant)
    except ValueError:
        return {"tag": None, "definition": None, "problems": ['A <script type="application/json" data-bi-definition> is not JSON: write its tag, manifest and query as JSON, names and texts in double quotes, no comment and no trailing comma.']}
    if not isinstance(block, dict) or not isinstance(block.get("tag"), str):
        return {"tag": None, "definition": None, "problems": ['A <script type="application/json" data-bi-definition> holds one object with its tag: {"tag": "my-gauge", "manifest": {...}, "query": {...}}.']}
    tag, manifest = block["tag"], block.get("manifest")
    problems: list[str] = []

    def refuse(message: str) -> None:
        problems.append(f"BIComponents.define refuses <{tag}>: {message}")

    prefix = tag.split("-")[0]
    if not _TAG.fullmatch(tag):
        refuse('its tag is not the name of a custom element: lower case words joined by "-", such as acme-gauge.')
    elif tag in tags:
        refuse("it is a tag of the library. Name yours with a prefix of your own, such as acme-.")
    elif prefix in ["bi", "source", "output", *(one.split("-")[0] for one in tags)]:
        refuse(f'it starts with "{prefix}-", a prefix of the library, which may add a tag of that name: start it with a prefix of your own, such as acme-{"-".join(tag.split("-")[1:])}.')
    # PROTOTYPE: a block of the short shape, {"tag", "type", "summary", "attributes"...} (_definition_shape.py)
    if "type" in block:
        return _read_shape_block(block, attributes, problems, refuse)
    for key in [key for key in block if key not in ("tag", "manifest", "query")]:
        refuse(f"its block holds tag, manifest and query: write {key} in define({{ tag: '{tag}', {key} }}) of its script.")
    resolved = None
    if not isinstance(manifest, dict):
        refuse('it needs manifest: {"kind", "summary", "example", "attributes"}.')
    else:
        kind = manifest.get("kind")
        if kind not in _KINDS:
            refuse(f"manifest.kind is one of {', '.join(_KINDS)}{f', not {chr(34)}{kind}{chr(34)}' if isinstance(kind, str) else ''}.")
        lacks = [key for key in ("summary", "example") if not isinstance(manifest.get(key), str) or not manifest[key]] + (["attributes"] if "attributes" not in manifest else [])
        if lacks:
            refuse(f"manifest needs {', '.join(lacks)}.")
        requires = manifest.get("requires")
        if "requires" in manifest and not (isinstance(requires, list) and all(isinstance(group, list) and group and all(isinstance(name, str) for name in group) for group in requires)):
            refuse('manifest.requires is a list of groups of attributes, one of each group required: [["measure"], ["by"]].')
        if "attributes" in manifest:
            try:
                resolved = block_attributes(manifest["attributes"], attributes)
                wrong = "" if not isinstance(resolved, dict) else next((name for name, value in resolved.items() if not isinstance(value, dict) or not isinstance(value.get("type"), str)), None)
                if wrong is not None:
                    refuse(f'manifest.attributes is {{"name": {{"type", "description"}}}}, or a list of groups of BIComponents.attributes and such objects{f": {chr(34)}{wrong}{chr(34)} has no type" if wrong else ""}.')
            except ValueError as error:
                refuse(f"manifest.attributes: {error}")
    query = block.get("query", {})
    if query is None:
        query = {}
    if not isinstance(query, dict):
        refuse('query is {"multi", "breakdownLimit", "check"}.')
    else:
        for key in [key for key in query if key not in _QUERY_DATA]:
            refuse(f"query.{key} is code: write it in define({{ tag: '{tag}', query: {{ {key} }} }}) of its script.")
        if "multi" in query and not isinstance(query["multi"], bool):
            refuse("query.multi is true or false: several measures or one.")
        if "breakdownLimit" in query and not (_is_whole(query["breakdownLimit"]) and query["breakdownLimit"] > 0):
            refuse("query.breakdownLimit is a whole number above 0.")
        if "check" in query and check_problem(query["check"]):
            refuse(check_problem(query["check"]))  # type: ignore[arg-type]
    definition = None if problems else {"tag": tag, "manifest": {**manifest, "attributes": resolved}, "query": query}  # type: ignore[dict-item]
    return {"tag": tag, "definition": definition, "problems": problems}


def _read_shape_block(block: dict, attributes: dict, problems: list[str], refuse) -> dict:
    tag = block["tag"]
    for key in [key for key in block if key not in _SHAPE_KEYS]:
        refuse(f"its block holds {', '.join(_SHAPE_KEYS)}: write {key} in define({{ tag: '{tag}', {key} }}) of its script.")
    query = block.get("query")
    if "query" in block and query is not False:
        if not isinstance(query, dict):
            refuse('query is false (no query of its own), or {"multi", "breakdownLimit"}.')
        else:
            for key in [key for key in query if key not in _SHAPE_QUERY]:
                refuse(f"query.{key} is code: write it in define({{ tag: '{tag}', query: {{ {key} }} }}) of its script.")
    if "check" in block and check_problem(block["check"]):
        refuse(check_problem(block["check"]))  # type: ignore[arg-type]
    shaped = None
    if not problems:
        try:
            shaped = from_shape(block, attributes)
        except ShapeError as error:
            refuse(re.sub(r"^<[^>]+>: ", "", str(error)))
    definition = None if problems or shaped is None else {"tag": tag, "manifest": shaped["manifest"], "query": shaped["query"]}
    return {"tag": tag, "definition": definition, "problems": problems}
