"""The selectors of ``include``: src/outputs/selector.js, line for line.

type (bar-chart, section), #id, .class, [attr], [attr="value"], compounds (section.kpi, bar-chart[horizontal]) and
the descendant combinator (#detail bar-chart). No pseudo-class, no >, +, ~ nor *.
"""

from __future__ import annotations

import re

from ._tree import JS_SPACE, Node

_NAME = re.compile(r"-?[A-Za-z_][\w-]*", re.ASCII)
_S = f"[{JS_SPACE}]"
_ATTR = re.compile(f"""\\[{_S}*([A-Za-z_][\\w-]*){_S}*(?:={_S}*(?:"([^"]*)"|'([^']*)'|([\\w-]+)){_S}*)?\\]""", re.ASCII)


def _compound(text: str) -> dict:
    part = {"tag": None, "id": None, "classes": [], "attrs": []}
    rest = text
    name = _NAME.match(rest)
    if name:
        part["tag"] = name[0].lower()
        rest = rest[len(name[0]):]
    while rest and not re.match(_S, rest):
        char = rest[0]
        if char in "#.":
            word = _NAME.match(rest, 1)
            if not word:
                return {"error": f'"{char}" must be followed by a name'}
            if char == "#":
                part["id"] = word[0]
            else:
                part["classes"].append(word[0])
            rest = rest[1 + len(word[0]):]
        elif char == "[":
            match = _ATTR.match(rest)
            if not match:
                return {"error": f'"{rest[:20]}" is not [attr] or [attr="value"]'}
            value = match[2] if match[2] is not None else match[3] if match[3] is not None else match[4]
            part["attrs"].append({"name": match[1].lower(), "value": value})
            rest = rest[len(match[0]):]
        else:
            return {"error": f'"{char}" is not supported'}
    if not part["tag"] and not part["id"] and not part["classes"] and not part["attrs"]:
        return {"error": "an empty selector"}
    return {"compound": part, "rest": rest}


def _selector(text: str) -> dict:
    parts = []
    rest = text.strip()
    while rest:
        if rest[0] in ">+~*:":
            return {"error": f'"{rest[0]}" is not supported'}
        read = _compound(rest)
        if "error" in read:
            return read
        parts.append(read["compound"])
        rest = read["rest"].strip()
    return {"selector": parts} if parts else {"error": "an empty selector"}


def parse_selectors(value: str | None) -> dict:
    """The list of ``include``: {selectors: [{text, parts}], error: None} or {selectors: [], error: {text, reason}}."""
    source = "" if value is None else str(value)
    texts = [text.strip() for text in source.split(",")]
    if not any(texts):
        return {"selectors": [], "error": {"text": source, "reason": "an empty list"}}
    selectors = []
    for text in texts:
        read = _selector(text) if text else {"error": "an empty selector"}
        if "error" in read:
            return {"selectors": [], "error": {"text": text, "reason": read["error"]}}
        selectors.append({"text": text, "parts": read["selector"]})
    return {"selectors": selectors, "error": None}


def _matches_compound(node: Node | None, part: dict) -> bool:
    if node is None or node.tag in ("#root", "#text"):
        return False
    if part["tag"] and node.tag != part["tag"]:
        return False
    if part["id"] and node.attrs.get("id") != part["id"]:
        return False
    classes = str(node.attrs.get("class") or "").split()
    if any(name not in classes for name in part["classes"]):
        return False
    return all(attr["name"] in node.attrs and (attr["value"] is None or node.attrs[attr["name"]] == attr["value"]) for attr in part["attrs"])


def matches(node: Node, selector: dict) -> bool:
    """Does ``node`` match the selector (parts read right to left, each ancestor tried for the parts before)?"""
    parts = selector["parts"]
    if not _matches_compound(node, parts[-1]):
        return False
    index = len(parts) - 2
    parent = node.parent
    while index >= 0 and parent is not None and parent.tag != "#root":
        if _matches_compound(parent, parts[index]):
            index -= 1
        parent = parent.parent
    return index < 0
