"""The static checks of the dashboard script (<script type="dashboard">):
checkDashboardScript of src/dashboard_script.js, message for message. The script itself runs in the page and in the renderer."""

from __future__ import annotations

import re

from ._tree import Node, elements

SCRIPT_TYPE = "dashboard"

# What an ordinary script writes in the page: writesPage of src/dashboard_script.js, the same patterns
_FOUND = r"document\s*\.\s*(?:body\b|(?:getElementById|querySelector)\s*\([^()]*\))"
_WRITES = r"\s*[?!]?\.\s*(?:(textContent|innerHTML|innerText|outerHTML)\s*\+?=(?!=)|(append|prepend|appendChild|insertBefore|insertAdjacentHTML|insertAdjacentElement|replaceChildren|replaceWith|remove)\s*\()"
_ORDINARY = {"", "module", "text/javascript", "application/javascript"}


def _is_script(node: Node) -> bool:
    return node.tag == "script" and (node.attrs.get("type") or "").strip().lower() == SCRIPT_TYPE


ONCE = "it runs from top to bottom, again each time the selection changes: write the code directly"
SCREEN = "the outputs have no screen: style the page with CSS"
# MEMBERS of src/dashboard_script.js, in its order: the names, how they are written, whether on `document`, why
_MEMBERS = [
    ("toLocaleString|toLocaleDateString|toLocaleTimeString|toLocaleUpperCase|toLocaleLowerCase", "call", False, "write a value with dashboard.format(value, 'eur')"),
    ("localeCompare", "call", False, "compare with <: (a < b ? -1 : 1)"),
    ("addEventListener|removeEventListener|dispatchEvent|click|focus|blur|submit", "call", False, ONCE),
    ("onclick|onchange|oninput|onsubmit|onload|onerror|onkeydown|onkeyup|onmouseover|onmouseout|onmouseenter|onmouseleave|onfocus|onblur|onpointerdown", "set", False, ONCE),
    ("getBoundingClientRect|getClientRects|scrollIntoView|scrollTo|animate|checkVisibility|attachShadow", "call", False, SCREEN),
    ("offsetWidth|offsetHeight|offsetTop|offsetLeft|offsetParent|clientWidth|clientHeight|scrollWidth|scrollHeight|scrollTop|scrollLeft", "read", False, SCREEN),
    ("write|writeln", "read", True, "add it with document.body.insertAdjacentHTML('beforeend', html)"),
    ("cookie|defaultView", "read", True, "it reads the page and the figures only"),
]
_AFTER = {"call": r"\s*\(", "set": r"\s*=(?!=)", "read": r"\b"}


def find_dashboard_script(root: Node) -> Node | None:
    """The dashboard script of a page."""
    return next((node for node in elements(root) if _is_script(node)), None)


def check_dashboard_script(root: Node) -> list[dict]:
    """The problems: [{code, offset, tag, attribute, message}]."""
    problems: list[dict] = []

    def add(node: Node, attribute: str | None, message: str, offset: int | None = None) -> None:
        problems.append({"code": "dashboard-script", "offset": node.offset if offset is None else offset, "tag": node.tag, "attribute": attribute, "message": message})

    scripts = [node for node in elements(root) if _is_script(node)]
    for node in scripts[1:]:
        add(node, None, f'Two <script type="{SCRIPT_TYPE}">: one per page. Join them in one script.')
    for node in scripts[:1]:
        if "src" in node.attrs:
            add(node, "src", f'<script type="{SCRIPT_TYPE}"> has no src: its code is written in the page.')
        code = "".join(child.text or "" for child in node.children)
        start = node.children[0].offset if node.children else node.offset
        for names, use, on_document, why in _MEMBERS:
            before = r"\bdocument\s*" if on_document else ""
            for match in re.finditer(before + r"\.\s*(" + names + ")" + _AFTER[use], code, re.ASCII):
                name = f"{'document' if on_document else ''}.{match[1]}{'()' if use == 'call' else ''}"
                add(node, None, f"{name} is not available in a dashboard script: {why}.", start + match.start())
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
