"""What each output of a document takes: src/outputs/select.js, line for line."""

from __future__ import annotations

import re
from typing import Iterator

from ._kinds import FOR_WORDS, OUTPUT_TAGS, is_content
from ._selector import matches, parse_selectors
from ._tree import JS_SPACE, Node, ancestors, elements


def read_outputs(root: Node) -> list[dict]:
    """The output tags of a document, in its order: [{node, tag, kind, id, attrs, name}]."""
    outputs = []
    for node in elements(root):
        if node.tag in OUTPUT_TAGS:
            identifier = (node.attrs.get("id") or "").strip() or None
            kind = OUTPUT_TAGS[node.tag]
            outputs.append({"node": node, "tag": node.tag, "kind": kind, "id": identifier, "attrs": node.attrs, "name": identifier or kind})
    return outputs


def parse_for(value: str | None) -> dict:
    """The words of ``for="xlsx, #data"``: {kinds: ['xlsx'], ids: ['data'], unknown: []}."""
    words = [word for word in re.split(f"[{JS_SPACE},]+", "" if value is None else str(value)) if word]
    is_id = lambda word: word.startswith("#") and len(word) > 1  # noqa: E731
    return {
        "kinds": [word.lower() for word in words if word.lower() in FOR_WORDS],
        "ids": [word[1:] for word in words if is_id(word)],
        "unknown": [word for word in words if word.lower() not in FOR_WORDS and not is_id(word)],
    }


def _takes_for(node: Node) -> bool:
    # `for` on a native element means something else (<label for="...">)
    return node.tag not in ("label", "output") and "for" in (node.attrs or {})


def blocked_by(node: Node, output: dict) -> Node | None:
    """The element whose ``for`` keeps ``node`` out of this output, or None."""
    for element in [node, *ancestors(node)]:
        if _takes_for(element):
            words = parse_for(element.attrs["for"])
            if output["kind"] not in words["kinds"] and not (output.get("id") and output["id"] in words["ids"]):
                return element
    return None


def allowed_in(node: Node, output: dict) -> bool:
    return blocked_by(node, output) is None


def for_elements(root: Node) -> list[Node]:
    return [node for node in elements(root) if _takes_for(node)]


_WRAPPERS = {"html", "body", "bi-dashboard"}


def top_content(root: Node) -> list[Node]:
    """The content of the document at its top: the children of the root, of <html>, <body> and <bi-dashboard>."""
    out: list[Node] = []

    def walk(node: Node) -> None:
        for child in node.children:
            if child.tag == "#text":
                if (child.text or "").strip() and node is not root:
                    out.append(child)
            elif child.tag in _WRAPPERS:
                walk(child)
            elif is_content(child):
                out.append(child)

    walk(root)
    return out


def _hidden(node: Node) -> bool:
    return any(not is_content(parent) and parent.tag not in _WRAPPERS for parent in ancestors(node))


def selection(root: Node, output: dict) -> dict:
    """The elements an output takes, in document order, and the problems of its ``include``."""
    include = output["attrs"].get("include")
    problems: list[dict] = []
    if include is None:
        return {"nodes": [node for node in top_content(root) if node.tag == "#text" or allowed_in(node, output)], "problems": problems}
    parsed = parse_selectors(include)
    if parsed["error"]:
        problems.append({"code": "output-selector", "selector": parsed["error"]["text"], "reason": parsed["error"]["reason"]})
        return {"nodes": [], "problems": problems}
    candidates = [node for node in elements(root) if is_content(node) and node.tag not in _WRAPPERS and not _hidden(node)]
    chosen: set[int] = set()
    for selector in parsed["selectors"]:
        found = [node for node in candidates if matches(node, selector)]
        if not found:
            problems.append({"code": "output-selector-empty", "selector": selector["text"]})
            continue
        for node in found:
            blocker = blocked_by(node, output)
            if blocker is not None:
                problems.append({"code": "output-for-conflict", "selector": selector["text"], "node": node, "blocker": blocker})
            else:
                chosen.add(id(node))
    nodes = [node for node in candidates if id(node) in chosen and not any(id(parent) in chosen for parent in ancestors(node))]
    return {"nodes": nodes, "problems": problems}


def selected(nodes: list[Node], output: dict) -> Iterator[Node]:
    """Every element of a selection and their descendants that the output keeps, in document order."""
    for node in nodes:
        if node.tag == "#text" or not allowed_in(node, output):
            continue
        yield node
        for child in elements(node):
            if is_content(child) and allowed_in(child, output) and not any(parent is not node and not is_content(parent) for parent in ancestors(child)):
                yield child
