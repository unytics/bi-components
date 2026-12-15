"""The tree of a document, for the outputs: the parser of src/outputs/tree.js, line for line.

Elements with their attributes, their children and where they start (``offset``, for the line of a message).
Comments left out, an element not closed is closed by its parent or at the end, the text of <script>, <style>
and <source-view> kept as it is. The validator gives the same messages in both languages
(tests/fixtures/validate_dashboard.json).
"""

from __future__ import annotations

import re
from typing import Iterator

# The white space of JavaScript's \s, for the same matches in both languages
JS_SPACE = "\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}
RAW = {"script", "style", "source-view", "textarea", "title"}
_OPEN = re.compile(f"<([A-Za-z][^{JS_SPACE}/>]*)")
_CLOSE = re.compile(f"</([A-Za-z][^{JS_SPACE}/>]*)[^>]*>")
_PAIR = re.compile(f"""([^{JS_SPACE}/>=]+)(?:[{JS_SPACE}]*=[{JS_SPACE}]*(?:"([^"]*)"|'([^']*)'|([^{JS_SPACE}>]*)))?""")
_STOP = re.compile(f"[{JS_SPACE}/=]")


class Node:
    """An element (``tag``, ``attrs``, ``children``) or a text (``tag == "#text"``, ``text``)."""

    __slots__ = ("tag", "attrs", "children", "offset", "parent", "text")

    def __init__(self, tag: str, offset: int, parent: "Node | None", attrs: dict | None = None, text: str | None = None):
        self.tag = tag
        self.attrs = attrs if attrs is not None else {}
        self.children: list[Node] = []
        self.offset = offset
        self.parent = parent
        self.text = text

    def __repr__(self) -> str:  # pragma: no cover
        return f"Node({self.tag!r}, {self.attrs!r})"


def _decode(value: str) -> str:
    from ..validate import _decode_entities

    return _decode_entities(value)


def parse_tree(html: str | None) -> Node:
    text = "" if html is None else str(html)
    root = Node("#root", 0, None)
    stack = [root]

    def add_text(value: str, offset: int) -> None:
        if value:
            stack[-1].children.append(Node("#text", offset, stack[-1], text=_decode(value)))

    position = 0
    length = len(text)
    while position < length:
        start = text.find("<", position)
        if start == -1:
            add_text(text[position:], position)
            break
        if text.startswith("<!--", start):
            add_text(text[position:start], position)
            end = text.find("-->", start + 2)
            position = length if end == -1 else end + 3
            continue
        if text.startswith("<!", start) or text.startswith("<?", start):
            add_text(text[position:start], position)
            end = text.find(">", start)
            position = length if end == -1 else end + 1
            continue
        close = _CLOSE.match(text, start)
        if close:
            add_text(text[position:start], position)
            name = close[1].lower()
            tags = [item.tag for item in stack]
            index = len(tags) - 1 - tags[::-1].index(name) if name in tags else -1
            if index > 0:
                del stack[index:]
            position = close.end()
            continue
        opened = _OPEN.match(text, start)
        if not opened:
            # A "<" of the text: kept with it
            following = text.find("<", start + 1)
            add_text(text[position:length if following == -1 else following], position)
            position = length if following == -1 else following
            continue
        add_text(text[position:start], position)
        tag = opened[1].lower()
        node = Node(tag, start, stack[-1])
        cursor = opened.end()
        self_closed = False
        while cursor < length:
            char = text[cursor]
            if char == ">":
                cursor += 1
                break
            if char == "/" and text[cursor + 1:cursor + 2] == ">":
                self_closed = True
                cursor += 2
                break
            pair = None if _STOP.match(char) else _PAIR.match(text, cursor)
            if not pair:
                cursor += 1
                continue
            name = pair[1].lower()
            value = pair[2] if pair[2] is not None else pair[3] if pair[3] is not None else pair[4]
            if name not in node.attrs:
                node.attrs[name] = "" if value is None else _decode(value)
            cursor = pair.end()
        position = cursor
        stack[-1].children.append(node)
        if tag in VOID or self_closed:
            continue
        if tag in RAW:
            closing = re.compile(f"</{re.escape(tag)}(?![\\w-])[^>]*>", re.IGNORECASE | re.ASCII)
            end = closing.search(text, position)
            content = text[position:end.start() if end else length]
            if content:
                node.children.append(Node("#text", position, node, text=content if tag in ("script", "style") else _decode(content)))
            position = end.end() if end else length
            continue
        stack.append(node)
    return root


def elements(node: Node) -> Iterator[Node]:
    """The elements of a tree, in document order (the root left out)."""
    for child in node.children:
        if child.tag != "#text":
            yield child
            yield from elements(child)


def ancestors(node: Node) -> Iterator[Node]:
    """The ancestors of a node, the closest first (the root left out)."""
    parent = node.parent
    while parent is not None and parent.tag != "#root":
        yield parent
        parent = parent.parent


def text_of(node: Node) -> str:
    """The text of a node and its descendants."""
    if node.tag == "#text":
        return node.text or ""
    if node.tag in ("script", "style", "template"):
        return ""
    return "".join(text_of(child) for child in node.children)


def clean(text: str | None) -> str:
    return re.sub(f"[{JS_SPACE}]+", " ", "" if text is None else str(text)).strip()


def line_of(html: str, offset: int) -> int:
    """Line of an offset, counted from 1."""
    return 1 + str(html or "").count("\n", 0, max(offset, 0))
