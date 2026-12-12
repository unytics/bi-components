"""The Markdown of <bi-markdown>: the reader of src/markdown.js, line for line.

The validator reads the same tree as the component and the outputs. ``tests/fixtures/markdown.json`` holds cases
both languages check. The source is the text of the block, each <bi-value> written as one U+FFFC (``VALUE``).
"""

from __future__ import annotations

import re
import unicodedata
from typing import Iterator

VALUE = "￼"
# The most characters of a block, after its common indentation is taken off
MAX_CHARS = 20000
# The longest address of a link
MAX_LINK = 2048
# Bold and italic nest one inside the other, no deeper
_MAX_DEPTH = 2

# The white space of JavaScript's \s, for the same matches in both languages
_JS_SPACE = set("\t\n\v\f\r       　﻿") | {chr(code) for code in range(0x2000, 0x200B)}
_PUNCTUATION = "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~"
_UNSAFE = re.compile("[\u0000- \u007f-\u009f\\\\]")
_AUTHORITY = re.compile(r"[A-Za-z0-9.-]+(:[0-9]{1,5})?")


def _is_space(char: str | None) -> bool:
    return char is None or char in _JS_SPACE


def _is_word(char: str | None) -> bool:
    return char is not None and (char == VALUE or unicodedata.category(char)[0] in ("L", "N"))


def _count_spaces(line: str) -> int:
    count = 0
    while count < len(line) and line[count] == " ":
        count += 1
    return count


def _is_blank(line: str) -> bool:
    return _count_spaces(line) == len(line)


def _trim_end_spaces(line: str) -> str:
    end = len(line)
    while end > 0 and line[end - 1] == " ":
        end -= 1
    return line[:end]


def _expand_tabs(line: str) -> str:
    if "\t" not in line:
        return line
    out = []
    column = 0
    for char in line:
        if char == "\t":
            width = 4 - (column % 4)
            out.append(" " * width)
            column += width
        else:
            out.append(char)
            column += 1
    return "".join(out)


def _count_values(text: str) -> int:
    return text.count(VALUE)


def source_lines(source: str | None) -> tuple[list[str], int]:
    """The lines of a source and the line of the source of the first one (see sourceLines in src/markdown.js)."""
    raw = [_expand_tabs(line) for line in re.sub(r"\r\n?", "\n", "" if source is None else str(source)).split("\n")]
    rest = raw[1:]
    indent = None
    for line in rest:
        if not _is_blank(line):
            indent = _count_spaces(line) if indent is None else min(indent, _count_spaces(line))
    lines = [raw[0][_count_spaces(raw[0]):], *["" if _is_blank(line) else line[indent:] for line in rest]]
    start = 0
    while start < len(lines) and _is_blank(lines[start]):
        start += 1
    end = len(lines)
    while end > start and _is_blank(lines[end - 1]):
        end -= 1
    return lines[start:end], start


def _heading_of(content: str) -> dict | None:
    level = 0
    while level < len(content) and content[level] == "#":
        level += 1
    if level == 0 or level > 6 or (level < len(content) and content[level] != " "):
        return None
    text = _trim_end_spaces(content[level + _count_spaces(content[level:]):])
    hashes = 0
    while hashes < len(text) and text[len(text) - 1 - hashes] == "#":
        hashes += 1
    if hashes == len(text):
        text = ""
    elif hashes and text[len(text) - 1 - hashes] == " ":
        text = _trim_end_spaces(text[: len(text) - hashes])
    return {"level": level, "text": text}


def _item_of(line: str) -> dict | None:
    indent = _count_spaces(line)
    position = indent
    ordered = False
    number = None
    if position < len(line) and line[position] in "-*+":
        position += 1
    else:
        digits = 0
        while digits < 9 and position + digits < len(line) and line[position + digits] in "0123456789":
            digits += 1
        if not digits or position + digits >= len(line) or line[position + digits] not in ".)":
            return None
        ordered = True
        number = int(line[position : position + digits])
        position += digits + 1
    spaces = _count_spaces(line[position:])
    if not spaces:
        return None
    return {"indent": indent, "ordered": ordered, "number": number, "content": position + (1 if spaces > 4 else spaces), "text": line[position + spaces:]}


def _starts_block(line: str, quoted: bool) -> bool:
    content = line[_count_spaces(line):]
    if not quoted and (_heading_of(content) or content.startswith(">")):
        return True
    item = _item_of(line)
    return bool(item and (not item["ordered"] or item["number"] == 1))


def _join_lines(lines: list[str]) -> str:
    text = []
    for index, written in enumerate(lines):
        line = written[_count_spaces(written):]
        if index == len(lines) - 1:
            text.append(_trim_end_spaces(line))
            continue
        backslashes = 0
        while backslashes < len(line) and line[len(line) - 1 - backslashes] == "\\":
            backslashes += 1
        if backslashes % 2 == 1:
            text.append(line[:-1] + "\n")
        elif line.endswith("  "):
            text.append(_trim_end_spaces(line) + "\n")
        else:
            text.append(_trim_end_spaces(line) + " ")
    return "".join(text)


def _is_table_line(line: str) -> bool:
    content = _trim_end_spaces(line[_count_spaces(line):])
    return len(content) > 1 and content.startswith("|") and content.endswith("|")


def read_markdown(source: str | None) -> dict:
    """The tree of a source: ``{blocks, length, truncated, notes}`` (see readMarkdown in src/markdown.js)."""
    lines, start = source_lines(source)
    whole = "\n".join(lines)
    length = len(whole)
    truncated = length > MAX_CHARS
    if truncated:
        lines = whole[:MAX_CHARS].split("\n")
    bases = []
    count = 0
    for line in lines:
        bases.append(count)
        count += _count_values(line)
    notes: list[dict] = []
    ctx = {"notes": notes, "start": start}
    blocks = _read_blocks(lines, bases, 0, False, ctx)
    return {"blocks": blocks, "length": length, "truncated": truncated, "notes": notes}


def _values_of(lines: list[str], bases: list[int], indexes: list[int]) -> list[int]:
    values = []
    for index in indexes:
        for k in range(_count_values(lines[index])):
            values.append(bases[index] + k)
    return values


def _read_blocks(lines: list[str], bases: list[int], offset: int, quoted: bool, ctx: dict) -> list[dict]:
    blocks: list[dict] = []

    def line_of(index: int) -> int:
        return ctx["start"] + offset + index

    i = 0
    while i < len(lines):
        line = lines[i]
        if _is_blank(line):
            i += 1
            continue
        content = line[_count_spaces(line):]
        heading = None if quoted else _heading_of(content)
        if heading:
            blocks.append({"type": "heading", "level": heading["level"], "line": line_of(i), "inlines": read_inline(heading["text"], _values_of(lines, bases, [i]), line_of(i), ctx)})
            i += 1
            continue
        if not quoted and content.startswith(">"):
            inner = []
            first = i
            while i < len(lines) and lines[i][_count_spaces(lines[i]):].startswith(">"):
                after = lines[i][_count_spaces(lines[i]) + 1:]
                inner.append(after[1:] if after.startswith(" ") else after)
                i += 1
            blocks.append({"type": "quote", "line": line_of(first), "blocks": _read_blocks(inner, bases[first:i], offset + first, True, ctx)})
            continue
        if _item_of(line):
            block, i = _read_list(lines, bases, i, offset, ctx)
            blocks.append(block)
            continue
        first = i
        indexes = [i]
        i += 1
        while i < len(lines) and not _is_blank(lines[i]) and not _starts_block(lines[i], quoted):
            indexes.append(i)
            i += 1
        if any(_is_table_line(lines[index]) for index in indexes):
            ctx["notes"].append({"code": "markdown-table", "line": line_of(first)})
        blocks.append({"type": "paragraph", "line": line_of(first), "inlines": read_inline(_join_lines([lines[index] for index in indexes]), _values_of(lines, bases, indexes), line_of(first), ctx)})
    return blocks


def _read_list(lines: list[str], bases: list[int], start_at: int, offset: int, ctx: dict) -> tuple[dict, int]:
    first = _item_of(lines[start_at])
    items: list[dict] = []
    current: dict | None = None
    sub: dict | None = None
    sub_item: dict | None = None
    i = start_at

    def belongs(index: int) -> bool:
        item = _item_of(lines[index])
        indent = _count_spaces(lines[index])
        if item:
            return item["indent"] >= current["indent"] + 2 or item["ordered"] == first["ordered"]
        return indent >= (sub_item["content"] if sub_item and indent >= sub_item["content"] else current["content"])

    while i < len(lines):
        line = lines[i]
        if _is_blank(line):
            following = i + 1
            while following < len(lines) and _is_blank(lines[following]):
                following += 1
            if following >= len(lines) or not belongs(following):
                break
            i = following
            continue
        item = _item_of(line)
        if item and current and item["indent"] >= current["indent"] + 2:
            if not sub:
                sub = {"type": "list", "ordered": item["ordered"], "start": item["number"] if item["ordered"] else None, "items": []}
                current["sub"] = sub
            sub_item = {"indexes": [i], "texts": [item["text"]], "content": item["content"], "indent": item["indent"]}
            sub["items"].append(sub_item)
            i += 1
            continue
        if item:
            if item["ordered"] != first["ordered"]:
                break
            current = {"indexes": [i], "texts": [item["text"]], "content": item["content"], "indent": item["indent"], "sub": None}
            items.append(current)
            sub = None
            sub_item = None
            i += 1
            continue
        indent = _count_spaces(line)
        target = sub_item if sub_item and indent >= sub_item["content"] else current if indent >= current["content"] else None
        if target is None:
            break
        target["indexes"].append(i)
        target["texts"].append(line)
        i += 1
    line_number = ctx["start"] + offset + start_at

    def read(item: dict) -> list[dict]:
        return read_inline(_join_lines(item["texts"]), _values_of(lines, bases, item["indexes"]), line_number, ctx)

    block = {
        "type": "list",
        "ordered": first["ordered"],
        "start": first["number"] if first["ordered"] else None,
        "line": line_number,
        "items": [
            {
                "inlines": read(item),
                "list": {"type": "list", "ordered": item["sub"]["ordered"], "start": item["sub"]["start"], "items": [{"inlines": read(one), "list": None} for one in item["sub"]["items"]]} if item["sub"] else None,
            }
            for item in items
        ],
    }
    return block, i


# ---- Inline ----


class _Node:
    __slots__ = ("type", "text", "index", "char", "count", "can_open", "can_close", "children", "href", "depth", "prev", "next", "previous_delimiter", "next_delimiter")

    def __init__(self, type_: str, **fields):
        self.type = type_
        self.text = None
        self.index = None
        self.char = None
        self.count = 0
        self.can_open = False
        self.can_close = False
        self.children = None
        self.href = None
        self.depth = 0
        self.prev = None
        self.next = None
        self.previous_delimiter = None
        self.next_delimiter = None
        for name, value in fields.items():
            setattr(self, name, value)


def read_inline(text: str, values: list[int] | None = None, line: int = 0, ctx: dict | None = None) -> list[dict]:
    """The inline tree of a text (see readInline in src/markdown.js)."""
    values = values or []
    ctx = ctx if ctx is not None else {"notes": []}
    chars = text
    n = len(chars)
    value_index = 0
    stop = [n] * (n + 1)
    for k in range(n - 1, -1, -1):
        stop[k] = k if chars[k] == ")" or chars[k] == VALUE or _is_space(chars[k]) else stop[k + 1]

    state = {"head": None, "tail": None, "last": None}

    def append(node: _Node) -> _Node:
        node.prev = state["tail"]
        node.next = None
        if state["tail"]:
            state["tail"].next = node
        else:
            state["head"] = node
        state["tail"] = node
        return node

    def remove(node: _Node) -> None:
        if node.prev:
            node.prev.next = node.next
        else:
            state["head"] = node.next
        if node.next:
            node.next.prev = node.prev
        else:
            state["tail"] = node.prev

    buffer: list[str] = []

    def flush() -> None:
        if buffer:
            append(_Node("text", text="".join(buffer)))
            buffer.clear()

    def drop_delimiter(delimiter: _Node) -> None:
        if delimiter.previous_delimiter:
            delimiter.previous_delimiter.next_delimiter = delimiter.next_delimiter
        if delimiter.next_delimiter:
            delimiter.next_delimiter.previous_delimiter = delimiter.previous_delimiter
        else:
            state["last"] = delimiter.previous_delimiter

    def emphasis(bottom: _Node | None) -> None:
        closer = state["last"]
        if not closer or closer is bottom:
            return
        while closer.previous_delimiter and closer.previous_delimiter is not bottom:
            closer = closer.previous_delimiter
        openers_bottom = {"*": bottom, "_": bottom}
        while closer:
            if not closer.can_close:
                closer = closer.next_delimiter
                continue
            opener = closer.previous_delimiter
            found = False
            while opener and opener is not bottom and opener is not openers_bottom[closer.char]:
                if opener.char == closer.char and opener.can_open:
                    found = True
                    break
                opener = opener.previous_delimiter
            if found:
                inner = []
                depth = 0
                node = opener.next
                while node is not closer:
                    inner.append(node)
                    depth = max(depth, node.depth or 0)
                    node = node.next
                if depth < _MAX_DEPTH:
                    use = 1 if opener.count >= 3 and closer.count >= 3 else 2 if opener.count >= 2 and closer.count >= 2 else 1
                    opener.count -= use
                    closer.count -= use
                    between = closer.previous_delimiter
                    while between and between is not opener:
                        drop_delimiter(between)
                        between = between.previous_delimiter
                    wrapped = _Node("strong" if use == 2 else "em", children=inner, depth=depth + 1)
                    opener.next = wrapped
                    wrapped.prev = opener
                    wrapped.next = closer
                    closer.prev = wrapped
                    if opener.count == 0:
                        drop_delimiter(opener)
                        remove(opener)
                    if closer.count == 0:
                        following = closer.next_delimiter
                        drop_delimiter(closer)
                        remove(closer)
                        closer = following
                    continue
            openers_bottom[closer.char] = closer.previous_delimiter
            following = closer.next_delimiter
            if not closer.can_open:
                drop_delimiter(closer)
            closer = following
        while state["last"] and state["last"] is not bottom:
            drop_delimiter(state["last"])

    brackets: list[dict] = []
    serial = 0
    active_from = 0

    i = 0
    while i < n:
        char = chars[i]
        if char == "\\" and i + 1 < n and chars[i + 1] in _PUNCTUATION:
            buffer.append(chars[i + 1])
            i += 2
        elif char == "\n":
            flush()
            append(_Node("break"))
            i += 1
        elif char == VALUE:
            flush()
            append(_Node("value", index=values[value_index] if value_index < len(values) else value_index))
            value_index += 1
            i += 1
        elif char in "*_":
            end = i
            while end < n and chars[end] == char:
                end += 1
            before = chars[i - 1] if i > 0 else None
            after = chars[end] if end < n else None
            can_open = not _is_space(after)
            can_close = not _is_space(before)
            if char == "_":
                can_open = can_open and not _is_word(before)
                can_close = can_close and not _is_word(after)
            flush()
            delimiter = append(_Node("delimiter", char=char, count=end - i, can_open=can_open, can_close=can_close, previous_delimiter=state["last"]))
            if state["last"]:
                state["last"].next_delimiter = delimiter
            state["last"] = delimiter
            i = end
        elif char == "[" or (char == "!" and i + 1 < n and chars[i + 1] == "["):
            flush()
            image = char == "!"
            brackets.append({"node": append(_Node("text", text="![" if image else "[")), "image": image, "bottom": state["last"], "serial": serial})
            serial += 1
            i += 2 if image else 1
        elif char == "]" and brackets:
            opener = brackets.pop()
            start = i + 2
            end = stop[start] if start <= n else n
            active = opener["image"] or opener["serial"] >= active_from
            flush()
            empty = opener["node"] is state["tail"]
            if not active or i + 1 >= n or chars[i + 1] != "(" or end >= n or chars[end] != ")" or end == start or (empty and not opener["image"]):
                buffer.append("]")
                i += 1
                continue
            href = chars[start:end]
            emphasis(opener["bottom"])
            if opener["image"]:
                ctx["notes"].append({"code": "markdown-image", "line": line})
                remove(opener["node"])
            else:
                children = []
                depth = 0
                node = opener["node"].next
                while node:
                    children.append(node)
                    depth = max(depth, node.depth or 0)
                    node = node.next
                opener["node"].next = None
                state["tail"] = opener["node"]
                remove(opener["node"])
                append(_Node("link", href=href, children=children, depth=depth))
                active_from = serial
            i = end + 1
        else:
            buffer.append(char)
            i += 1
    flush()
    emphasis(None)
    nodes = []
    node = state["head"]
    while node:
        nodes.append(node)
        node = node.next
    return _plain(nodes)


def _plain(nodes: list[_Node]) -> list[dict]:
    out: list[dict] = []
    for node in nodes:
        text = node.char * node.count if node.type == "delimiter" else node.text if node.type == "text" else None
        if text is not None:
            if not text:
                continue
            if out and out[-1]["type"] == "text":
                out[-1]["text"] += text
            else:
                out.append({"type": "text", "text": text})
        elif node.type == "value":
            out.append({"type": "value", "index": node.index})
        elif node.type == "break":
            out.append({"type": "break"})
        elif node.type == "link":
            out.append({"type": "link", "href": node.href, "children": _plain(node.children)})
        else:
            out.append({"type": node.type, "children": _plain(node.children)})
    return out


# ---- Links ----


def is_safe_markdown_link(href: str | None) -> bool:
    """An address a link of <bi-markdown> may go to: http, https or mailto (see isSafeMarkdownLink)."""
    text = "" if href is None else str(href)
    if not text or len(text) > MAX_LINK or _UNSAFE.search(text) or any(char in _JS_SPACE for char in text) or VALUE in text:
        return False
    lower = text.lower()
    if lower.startswith("mailto:"):
        address = text[7:].split("?")[0]
        at = address.find("@")
        return at > 0 and at == address.rfind("@") and at < len(address) - 1
    scheme = 8 if lower.startswith("https://") else 7 if lower.startswith("http://") else 0
    if not scheme:
        return False
    rest = text[scheme:]
    end = 0
    while end < len(rest) and rest[end] not in "/?#":
        end += 1
    authority = rest[:end]
    return bool(_AUTHORITY.fullmatch(authority)) and bool(re.search(r"[A-Za-z0-9]", authority.split(":")[0]))


# ---- Reading a tree ----


def inlines_of(blocks: list[dict]) -> Iterator[tuple[dict, dict]]:
    """Every inline node of a list of blocks, in order, with the block it is in."""
    for block in blocks:
        if block["type"] == "quote":
            yield from inlines_of(block["blocks"])
        elif block["type"] == "list":
            for item in block["items"]:
                yield from _walk(item["inlines"], block)
                if item["list"]:
                    yield from inlines_of([{**item["list"], "line": block["line"]}])
        else:
            yield from _walk(block["inlines"], block)


def _walk(inlines: list[dict], block: dict) -> Iterator[tuple[dict, dict]]:
    for node in inlines:
        yield node, block
        if node.get("children"):
            yield from _walk(node["children"], block)
