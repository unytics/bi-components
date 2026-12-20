"""The components a dashboard defines itself: what the validator reads of one is a block of JSON,
`<script type="application/json" data-bi-definition>` (its tag, type, summary, attributes, check...), joined in the
page by tag to `BIComponents.define({ tag, render })` in a script, which is never read here.

The same as `src/definition_blocks.js`, line for line (tests/fixtures/validate_dashboard.json). docs/reference/define.md.
"""

from __future__ import annotations

import json
import re
from typing import Any

from ._checks import check_problem
from ._definition_shape import DATA_KEYS, QUERY_DATA, ShapeError, old_shape, read_shape

_TAG = re.compile(r"[a-z][a-z0-9]*(-[a-z0-9]+)+", re.ASCII)
_SCRIPT = re.compile(r"<!--[\s\S]*?(?:-->|$)|<script\b([^>]*)>([\s\S]*?)(?:</script\s*>|$)", re.IGNORECASE)
_TYPE = re.compile(r"""(?:^|\s)type\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))""", re.IGNORECASE)

OLD_DEFINITION = (
    "This script defines a component with its data in the code, which the validators do not read. Write its data as JSON in a "
    '<script type="application/json" data-bi-definition> before it: {"tag": "my-gauge", "type": "echarts", "summary": "...", '
    '"attributes": {"measure": {"required": true}}}, and keep in define({ tag: \'my-gauge\', render }) what draws it '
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
    """The scripts of code that define a component with its data written in the code (its summary, or the manifest of an
    earlier shape): their offsets."""
    return [script["offset"] for script in _scripts_of(html)
            if not re.search(r"(^|\s)src\s*=", script["attributes"], re.IGNORECASE)
            and re.fullmatch(r"|module|(text|application)/(java|ecma)script", _type_of(script["attributes"]))
            and re.search(r"\bBIComponents", script["text"], re.ASCII) and re.search(r"\b(manifest|summary)\s*:", script["text"], re.ASCII)]


def _reject_constant(name: str):
    raise ValueError(name)


def read_block(text: str, *, attributes: dict | None = None, tags: list[str] | tuple = ()) -> dict:
    """A block read: {"tag", "definition": {"tag", "type", "manifest", "query"} (None with a problem), "problems": [message]}.
    `attributes`: the attributes of the library ({"LIBRARY", "VALUE_LIBRARY"} of the manifest)."""
    attributes = attributes or {}
    try:
        block = json.loads(text, parse_constant=_reject_constant)
    except ValueError:
        return {"tag": None, "definition": None, "problems": ['A <script type="application/json" data-bi-definition> is not JSON: write its data as JSON, names and texts in double quotes, no comment and no trailing comma.']}
    if not isinstance(block, dict) or not isinstance(block.get("tag"), str):
        return {"tag": None, "definition": None, "problems": ['A <script type="application/json" data-bi-definition> holds one object with its tag: {"tag": "my-gauge", "type": "echarts", "summary": "...", "attributes": {...}}.']}
    tag = block["tag"]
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
    old = old_shape(block)
    if old:
        refuse(old)
        return {"tag": tag, "definition": None, "problems": problems}
    for key in [key for key in block if key not in DATA_KEYS]:
        refuse(f"its block holds {', '.join(DATA_KEYS)}: write {key} in define({{ tag: '{tag}', {key} }}) of its script.")
    query = block.get("query")
    if "query" in block and query is not False:
        if not isinstance(query, dict):
            refuse('query is false (no query of its own), or {"breakdownLimit"}.')
        else:
            for key in [key for key in query if key not in QUERY_DATA]:
                refuse(f"query.{key} is code: write it in define({{ tag: '{tag}', query: {{ {key} }} }}) of its script.")
    if "check" in block and check_problem(block["check"]):
        refuse(check_problem(block["check"]))  # type: ignore[arg-type]
    read = None
    if not problems:
        try:
            read = read_shape(block, attributes)
        except ShapeError as error:
            refuse(re.sub(r"^<[^>]+>: ", "", str(error)))
    definition = None if problems or read is None else {"tag": tag, "type": block["type"], "manifest": read["manifest"], "query": read["query"]}
    return {"tag": tag, "definition": definition, "problems": problems}
