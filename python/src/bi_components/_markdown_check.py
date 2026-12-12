"""What the validator says about <bi-markdown> and <bi-value>: src/markdown_check.js, line for line.

``check_markdown(root, html, manifest=..., figures=...)`` -> ``[{level, code, line, tag, attribute, message}]``.
"""

from __future__ import annotations

import re

from ._markdown import MAX_CHARS, VALUE, inlines_of, is_safe_markdown_link, read_markdown
from .outputs._tree import Node, ancestors, elements, line_of, text_of

_PHRASING = {"p", "h1", "h2", "h3", "h4", "h5", "h6", "span", "a", "strong", "b", "em", "i", "li", "td", "th", "label", "button", "summary", "figcaption", "dt", "dd", "caption", "code", "small", "q", "cite", "blockquote", "pre"}
_BLOCKS = {"#root", "html", "body", "bi-dashboard", "section", "div", "article", "header", "footer", "aside", "main", "nav", "details", "bi-row", "tab-group", "form"}
_ENTITIES = {"amp", "lt", "gt", "quot", "apos", "nbsp"}
_MANY_VALUES = 20
_TOO_MANY_VALUES = 100
_INSTEAD = {
    "b": "Write **bold**.", "strong": "Write **bold**.", "i": "Write *italic*.", "em": "Write *italic*.",
    "a": "Write [text](https://...).", "br": "Write a \\ at the end of the line.", "p": "Leave a blank line between paragraphs.",
    "ul": 'Start each line with "- ".', "ol": 'Start each line with "1. ".', "li": 'Start the line with "- " or "1. ".',
    "h1": 'Start the line with "# ".', "h2": 'Start the line with "## ".', "h3": 'Start the line with "### ".', "h4": 'Start the line with "#### ".',
    "h5": 'Start the line with "##### ".', "h6": 'Start the line with "###### ".', "blockquote": 'Start each line with "> ".',
}
_HIDDEN = {"script", "style", "template"}
_FIGURE = re.compile("(?:[€$£¥][   ]?)?[0-9](?:[0-9]|[.,   ](?=[0-9]))*(?:[   ]?(?:%|€|\\$|£))?")
_ENTITY = re.compile(r"&([A-Za-z][A-Za-z0-9]*);")


def source_of_node(node: Node) -> str:
    """The source of a block of the tree, as the component reads it from the page."""
    source = []
    for child in node.children:
        if child.tag == "#text":
            source.append(child.text.replace(VALUE, ""))
        elif child.tag == "bi-value":
            source.append(VALUE)
        else:
            source.append(text_of(child).replace(VALUE, ""))
    return "".join(source)


def typed_figures(text: str) -> list[str]:
    """The figures typed in a text (see typedFigures in src/markdown_check.js)."""
    found = []
    for match in _FIGURE.finditer(text):
        written = match.group(0).strip("   ")
        before = text[match.start() - 1] if match.start() > 0 else ""
        after = text[match.end()] if match.end() < len(text) else ""
        digits = re.sub(r"[^0-9]", "", written)
        unit = bool(re.search("[€$£¥%]", written))
        integer = re.split(r"[.,]", re.sub("[€$£¥%   ]", "", written))[0]
        if re.match(r"[-/0-9]", before) or re.match(r"[-/][0-9]", text[match.end() : match.end() + 2]) or re.match("[A-Za-zÀ-ɏ]", after) or re.match("[A-Za-z]", before):
            continue
        if not unit and re.fullmatch(r"[0-9]{4}", written) and 1900 <= int(written) <= 2100:
            continue
        if unit or len(digits) >= 4 or len(integer) >= 4:
            found.append(written)
    return found


def check_markdown(root: Node, html: str, *, manifest: dict | None = None, figures: bool = False) -> list[dict]:
    problems: list[dict] = []

    def add(level: str, code: str, offset: int, tag: str | None, attribute: str | None, message: str, line: int | None = None) -> None:
        problem: dict = {"level": level, "code": code, "line": line if line is not None else line_of(html, offset)}
        if tag:
            problem["tag"] = tag
        if attribute:
            problem["attribute"] = attribute
        problem["message"] = message
        problems.append(problem)

    tags = (manifest or {}).get("tags", {})

    def component(tag: str) -> bool:
        return tag in tags and tags[tag]["kind"] != "layout"

    for node in elements(root):
        if node.tag == "bi-value":
            show = (node.attrs.get("show") or "").strip()
            if show in ("change", "previous") and "compare" not in node.attrs:
                add("error", "missing-attribute", node.offset, "bi-value", "compare", f'show="{show}" needs compare: compare="year", or show="value".')
            parent = node.parent.tag if node.parent else "#root"
            if parent in _BLOCKS:
                where = "in the page" if parent in ("#root", "body", "html") else f"in <{parent}>"
                add("warning", "value-placement", node.offset, "bi-value", None, f"<bi-value> alone {where}: a value goes in a sentence (<bi-markdown>, <p>, <li>). A <score-card> gives a figure its label.")
            continue
        if node.tag != "bi-markdown":
            continue
        holder = next((parent for parent in ancestors(node) if parent.tag in _PHRASING or parent.tag == "bi-markdown" or component(parent.tag)), None)
        if holder:
            add("error", "markdown-placement", node.offset, "bi-markdown", None, f"<bi-markdown> inside <{holder.tag}>: a block of text goes where a block goes (the page, a <section>, a tab, a <bi-row>).")
        values = 0
        for child in node.children:
            if child.tag == "#text":
                end = html.find("<", child.offset + 1)
                raw = html[child.offset : len(html) if end == -1 else end]
                for match in _ENTITY.finditer(raw):
                    if match.group(1).lower() not in _ENTITIES:
                        add("warning", "markdown-entity", child.offset + match.start(), "bi-markdown", None, f"{match.group(0)} in <bi-markdown>: write the character itself, or its number (&#...;). The outputs read six named entities only: &amp; &lt; &gt; &quot; &apos; &nbsp;.")
            elif child.tag == "bi-value":
                values += 1
            else:
                hidden = child.tag in _HIDDEN
                instead = "Write the Markdown directly in <bi-markdown>, with &lt; before a letter." if hidden else _INSTEAD.get(child.tag, "A < before a letter starts a tag: write &lt;.")
                shown = "its text is not shown" if hidden else "its text is shown"
                add("error", "markdown-tag", child.offset, child.tag, None, f"<{child.tag}> inside <bi-markdown>: only <bi-value> is read there; {shown}. {instead}")
        tree = read_markdown(source_of_node(node))
        first = node.children[0] if node.children else None
        base = line_of(html, first.offset if first else node.offset)
        if not tree["blocks"]:
            add("warning", "markdown-empty", node.offset, "bi-markdown", None, "<bi-markdown> is empty: write its text, or remove it.")
        if tree["truncated"]:
            add("error", "markdown-size", node.offset, "bi-markdown", None, f"{tree['length']:,} characters in this <bi-markdown>, {MAX_CHARS:,} at most: the rest is not shown. Split it, or say less.")
        if values > _TOO_MANY_VALUES or values > _MANY_VALUES:
            most = f", {_TOO_MANY_VALUES} at most" if values > _TOO_MANY_VALUES else ""
            add("error" if values > _TOO_MANY_VALUES else "warning", "markdown-values", node.offset, "bi-markdown", None, f"{values} <bi-value> in one <bi-markdown>{most}: each is a query. A <data-table> may say it better.")
        for note in tree["notes"]:
            message = ("A Markdown table is shown as text in <bi-markdown>: a <data-table> shows rows from the engine." if note["code"] == "markdown-table"
                       else "An image in <bi-markdown> is not shown, only its text: nothing is loaded.")
            add("warning", note["code"], 0, "bi-markdown", None, message, base + note["line"])
        for inline, block in inlines_of(tree["blocks"]):
            if inline["type"] == "link" and not is_safe_markdown_link(inline["href"]):
                text = "".join(child["text"] for child in inline["children"] if child["type"] == "text")
                href = inline["href"]
                shortened = href[:60] + ("..." if len(href) > 60 else "")
                add("error", "markdown-link", 0, "bi-markdown", None, f"[{text}]({shortened}): a link goes to https:, http: or mailto: only. It is shown as text.", base + block["line"])
            if figures and inline["type"] == "text":
                for figure in typed_figures(inline["text"]):
                    add("warning", "markdown-figure", 0, "bi-markdown", None, f'"{figure}" in the text of <bi-markdown>: a figure typed by hand goes stale. <bi-value measure="..."> asks the engine.', base + block["line"])
    return problems
