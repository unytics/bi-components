"""The static checks of the page script (<script type="text/bi-page">), of its slots and of ``from``:
checkPageScript of src/page_script.js, message for message. The script itself runs in the page and in the renderer."""

from __future__ import annotations

import re

from ._kinds import component_name, has_answer, is_data
from ._tree import JS_SPACE, Node, elements

SCRIPT_TYPE = "text/bi-page"
SLOT = "script-slot"


def _words(text: str | None) -> list[str]:
    return [word for word in re.split(f"[{JS_SPACE},]+", text or "") if word]


def _is_script(node: Node) -> bool:
    return node.tag == "script" and (node.attrs.get("type") or "").strip().lower() == SCRIPT_TYPE


def check_page_script(root: Node, manifest: dict | None = None) -> list[dict]:
    """The problems: [{level, code, offset, tag, attribute, message}]."""
    problems: list[dict] = []

    def add(node: Node, attribute: str | None, message: str, level: str = "error") -> None:
        problems.append({"level": level, "code": "page-script", "offset": node.offset, "tag": node.tag, "attribute": attribute, "message": message})

    nodes = list(elements(root))
    scripts = [node for node in nodes if _is_script(node)]
    for node in scripts[1:]:
        add(node, None, f'Two <script type="{SCRIPT_TYPE}">: one per page. Join them in one script.')
    for node in scripts[:1]:
        if "src" in node.attrs:
            add(node, "src", f'<script type="{SCRIPT_TYPE}"> has no src: its code is written in the page.')
        for name in _words(node.attrs.get("reads")):
            target = next((one for one in nodes if one.attrs.get("id") == name), None)
            if target is None:
                add(node, "reads", f'reads="{node.attrs["reads"]}": no component has id="{name}".')
            elif not has_answer(target.tag, manifest):
                add(node, "reads", f'reads="{node.attrs["reads"]}": {component_name(target)} has no answer of its own to read: name a chart, a table or a key figure.')
    slots: set[str] = set()
    for node in nodes:
        name = node.attrs.get("id")
        if node.tag == SLOT:
            if not name:
                add(node, "id", f"<{SLOT}> needs an id: the page script fills it by its id.")
            elif name in slots:
                add(node, "id", f'id="{name}" is used by two <{SLOT}>: each needs its own.')
            elif not scripts:
                add(node, None, f'{component_name(node)} stays empty: the page has no <script type="{SCRIPT_TYPE}"> to fill it.', "warning")
            slots.add(name or "")
        if "from" in node.attrs and is_data(node.tag, manifest):
            add(node, "from", f'from="{node.attrs["from"]}" on {component_name(node)}: only a component the page script writes in a <{SLOT}> reuses the answer of another. Here, write its own query.')
    return problems
