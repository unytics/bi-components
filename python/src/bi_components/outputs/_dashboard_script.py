"""The static checks of the dashboard script (<script type="dashboard">) and of ``from``:
checkDashboardScript of src/dashboard_script.js, message for message. The script itself runs in the page and in the renderer."""

from __future__ import annotations

import re

from ._kinds import component_name, has_answer, is_data
from ._tree import JS_SPACE, Node, elements

SCRIPT_TYPE = "dashboard"

# What an ordinary script writes in the page: writesPage of src/dashboard_script.js, the same patterns
_FOUND = r"document\s*\.\s*(?:body\b|(?:getElementById|querySelector)\s*\([^()]*\))"
_WRITES = r"\s*[?!]?\.\s*(?:(textContent|innerHTML|innerText|outerHTML)\s*\+?=(?!=)|(append|prepend|appendChild|insertBefore|insertAdjacentHTML|insertAdjacentElement|replaceChildren|replaceWith|remove)\s*\()"
_ORDINARY = {"", "module", "text/javascript", "application/javascript"}


def _words(text: str | None) -> list[str]:
    return [word for word in re.split(f"[{JS_SPACE},]+", text or "") if word]


def _is_script(node: Node) -> bool:
    return node.tag == "script" and (node.attrs.get("type") or "").strip().lower() == SCRIPT_TYPE


def check_dashboard_script(root: Node, manifest: dict | None = None) -> list[dict]:
    """The problems: [{code, offset, tag, attribute, message}]."""
    problems: list[dict] = []

    def add(node: Node, attribute: str | None, message: str) -> None:
        problems.append({"code": "dashboard-script", "offset": node.offset, "tag": node.tag, "attribute": attribute, "message": message})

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
    for node in nodes:
        if "from" in node.attrs and is_data(node.tag, manifest):
            add(node, "from", f'from="{node.attrs["from"]}" on {component_name(node)}: only a component the dashboard script adds reuses the answer of another. Here, write its own query.')
    return problems


def _writes_page(code: str) -> str | None:
    own = re.search(_FOUND + _WRITES, code, re.ASCII)
    if own:
        return own[1] or own[2]
    for name in re.findall(r"(?:const|let|var)\s+(\w+)\s*=\s*" + _FOUND + r"\s*(?:;|\n|$)", code, re.ASCII):
        later = re.search(r"(?:^|[^\w.$])" + name + _WRITES, code, re.ASCII)
        if later:
            return later[1] or later[2]
    return None


def check_ordinary_scripts(root: Node) -> list[dict]:
    """The ordinary scripts of a page with an output that change what it shows (warnings): its outputs do not run them."""
    nodes = list(elements(root))
    if not any(node.tag.startswith("output-") for node in nodes):
        return []
    found = []
    for node in nodes:
        if node.tag != "script" or "src" in node.attrs or (node.attrs.get("type") or "").strip().lower() not in _ORDINARY:
            continue
        name = _writes_page("".join(child.text or "" for child in node.children))
        if name:
            found.append({
                "code": "script-not-in-outputs", "offset": node.offset, "tag": "script",
                "message": f'This <script> changes the page ({name}): its outputs (email, Slack, Excel...) will not show that change. Write it in <script type="{SCRIPT_TYPE}">, which the page and its outputs both run.',
            })
    return found
