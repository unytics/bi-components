"""The static checks of the outputs of a document: src/outputs/check.js, message for message.

Where the output tags are, their attributes, what their ``include`` selects, ``for``, ``attach``, the components a
channel refuses or simplifies, the filters a static output cannot ask for. Artifact.validate adds what this
returns to its errors and warnings.
"""

from __future__ import annotations

import re
from functools import lru_cache

from ._kinds import (
    FILE_KINDS, FILTER_TAGS, KINDS, LIMITS, ONE_PER_DOCUMENT, OUTPUT_TAGS, block_of, component_name, draws_natively, has_parts,
    is_chart, is_data, is_layout, output_name, problems_of, verdict_of,
)
from ._select import for_elements, parse_for, read_outputs, selected, selection
from ._tree import JS_SPACE, Node, elements

PLACEHOLDERS = ["period", "as_of", "title"]
_TEMPLATE_ATTRIBUTES = ["subject", "title", "text", "file-name", "preheader"]
_PLACES = {"#root", "html", "body", "bi-dashboard"}
_CHANNEL = {"email": "the email", "teams": "Teams", "slack": "Slack", "google_chat": "Google Chat", "xlsx": "the Excel file", "png": "the PNG files"}
# A figure written in a subject or a title: digits with a unit or a currency ("1.2 M€", "4 %", "$5k")
_LITERAL_FIGURE = re.compile(f"(?:[\u20ac$\u00a3][{JS_SPACE}]?[0-9])|(?:[0-9][0-9.,\u00a0 ]*[{JS_SPACE}]?(?:%|\u20ac|\\$|\u00a3|k\u20ac|M\u20ac|\\bk\\b|\\bM\\b))", re.ASCII)


def _edit_distance(a: str, b: str) -> int:
    previous = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        current = [i]
        for j in range(1, len(b) + 1):
            current.append(min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (0 if a[i - 1] == b[j - 1] else 1)))
        previous = current
    return previous[len(b)]


def _closest_id(text: str, ids: list[str]) -> str | None:
    if not text.startswith("#"):
        return None
    wanted = text[1:]
    best = None
    distance = 3
    for identifier in ids:
        found = _edit_distance(wanted, identifier)
        if found < distance:
            best = identifier
            distance = found
    return None if best is None else f"#{best}"


def placeholders(value: str | None) -> dict:
    """The placeholders written in a text: {unknown: ['{date}'], rest: text without placeholders}."""
    unknown: list[str] = []

    def replace(match: re.Match) -> str:
        if match[1].strip() not in PLACEHOLDERS:
            unknown.append(match[0])
        return " "

    rest = re.sub(r"\{([^{}]*)\}", replace, "" if value is None else str(value))
    return {"unknown": unknown, "rest": rest}


@lru_cache(maxsize=1)
def _zones() -> dict:
    from zoneinfo import available_timezones

    return {zone.lower(): zone for zone in available_timezones()} | {"utc": "UTC"}


def _is_time_zone(zone: str) -> bool:
    from zoneinfo import ZoneInfo

    if not zone or zone != zone.strip():
        return False
    try:
        ZoneInfo(zone)
        return True
    except Exception:  # noqa: BLE001 - any refusal of the name
        return zone.lower() in _zones()


def _is_https_link(value: str | None) -> bool:
    return re.match(f"^https://[^{JS_SPACE}/@]+(/[^{JS_SPACE}]*)?$", str(value or "").strip(), re.IGNORECASE) is not None


def check_outputs(root: Node, manifest: dict | None = None) -> list[dict]:
    """Each problem: {level, code, offset, tag, attribute?, message, output?}. `manifest`: the one of the package by
    default, or with the components of a page (_components.py)."""
    if manifest is None:
        from ..validate import _load_manifest

        manifest = _load_manifest()
    problems: list[dict] = []
    outputs = read_outputs(root)
    # The components of the library a bundle of your own does not hold (_components.py)
    absent = set((manifest.get("bundle") or {}).get("absent") or [])

    def add(level: str, code: str, node: Node | None, message: str, attribute: str | None = None, output: str | None = None) -> None:
        problem = {"level": level, "code": code, "offset": node.offset if node is not None else 0, "tag": node.tag if node is not None else None}
        if attribute:
            problem["attribute"] = attribute
        problem["message"] = message
        if output:
            problem["output"] = output
        problems.append(problem)

    every = list(elements(root))
    ids = [node.attrs["id"] for node in every if node.attrs.get("id")]
    # A fragment: output tags and nothing else to select (an example of the reference)
    fragment = not any(node.tag not in OUTPUT_TAGS and node.tag not in _PLACES and node.tag != "head" for node in every)

    # `for`: words that name no output of the document
    declared = {output["kind"] for output in outputs}
    output_ids = {output["id"] for output in outputs if output["id"]}
    for node in for_elements(root):
        words = parse_for(node.attrs["for"])
        for word in words["unknown"]:
            add("warning", "output-for-unknown", node, f'for="{node.attrs["for"]}": "{word}" is not an output ({", ".join([*KINDS, "dashboard"])}, or the #id of one).', attribute="for")
        for kind in [kind for kind in words["kinds"] if kind != "dashboard" and kind not in declared]:
            add("warning", "output-for-unknown", node, f'for="{node.attrs["for"]}": the document has no <output-{kind}>.', attribute="for")
        for identifier in [identifier for identifier in words["ids"] if identifier not in output_ids]:
            add("warning", "output-for-unknown", node, f'for="{node.attrs["for"]}": no output has id="{identifier}".', attribute="for")
    if not outputs:
        return problems

    # Where the tags are, how many, their ids
    seen_kinds: dict[str, list[dict]] = {}
    seen_ids: dict[str, dict] = {}
    for output in outputs:
        node, tag, kind = output["node"], output["tag"], output["kind"]
        parent_tag = node.parent.tag if node.parent is not None else None
        if parent_tag not in _PLACES:
            add("error", "output-placement", node, f"<{tag}> must be a direct child of the page (or of <bi-dashboard>), after the content: not inside <{parent_tag}>.", output=output["name"])
        if any(child.tag != "#text" or (child.text or "").strip() for child in node.children):
            add("error", "output-placement", node, f"<{tag}> has no content: write <{tag} ...></{tag}>.", output=output["name"])
        if kind in ONE_PER_DOCUMENT and kind in seen_kinds:
            add("error", "output-duplicate", node, f"Two <{tag}>: one per document.", output=output["name"])
        seen_kinds.setdefault(kind, []).append(output)
        if output["id"]:
            if output["id"] in seen_ids:
                add("error", "output-id", node, f'id="{output["id"]}" is used by two outputs: each needs its own.', attribute="id", output=output["name"])
            seen_ids[output["id"]] = output
    for kind in FILE_KINDS:
        many = seen_kinds.get(kind, [])
        if len(many) > 1:
            for output in [one for one in many if not one["id"]]:
                add("error", "output-id", output["node"], f'Two <{output["tag"]}> need an id each: id="..." names the file in attach and in for.', attribute="id", output=output["name"])

    # Attributes
    for output in outputs:
        node, tag, kind, attrs, name = output["node"], output["tag"], output["kind"], output["attrs"], output["name"]
        for attribute in [one for one in _TEMPLATE_ATTRIBUTES if one in attrs]:
            found = placeholders(attrs[attribute])
            for word in found["unknown"]:
                add("error", "output-placeholder", node, f"{attribute} of <{tag}>: {word} is not a placeholder: write {{period}}, {{as_of}} or {{title}}.", attribute=attribute, output=name)
            if attribute != "file-name" and _LITERAL_FIGURE.search(found["rest"]):
                add("warning", "output-literal-figure", node, f"{attribute} of <{tag}> writes a figure: the engine did not answer it, and it will not change. Use {{period}}, {{as_of}} or {{title}} there, and the figures in the content.", attribute=attribute, output=name)
        if "link" in attrs and not _is_https_link(attrs["link"]):
            add("error", "output-attribute", node, f'link of <{tag}> is an https address: link="https://example.com/dashboards/sales".', attribute="link", output=name)
        if "timezone" in attrs and not _is_time_zone(attrs["timezone"]):
            add("error", "output-attribute", node, f'timezone="{attrs["timezone"]}" of <{tag}> is not a time zone: an IANA name such as Europe/Paris.', attribute="timezone", output=name)
        if "max-rows" in attrs and not re.match(r"^[1-9]\d{0,5}$", attrs["max-rows"].strip(), re.ASCII):
            add("error", "output-attribute", node, f'max-rows of <{tag}> is a number of rows: max-rows="20".', attribute="max-rows", output=name)
        if kind == "png" and "width" in attrs:
            width = _integer(attrs["width"])
            if width is None or width < LIMITS["pngMinWidth"] or width > LIMITS["pngMaxWidth"]:
                add("error", "output-attribute", node, f'width of <{tag}> is a number of pixels from {LIMITS["pngMinWidth"]} to {LIMITS["pngMaxWidth"]}: width="1200".', attribute="width", output=name)
        if kind == "email" and "attach" in attrs:
            words = [word for word in re.split(f"[{JS_SPACE},]+", attrs["attach"]) if word]
            if not words:
                add("error", "output-attach", node, f'attach of <{tag}> is a list of ids of file outputs: attach="#data, #chart".', attribute="attach", output=name)
            for word in words:
                target = next((one for one in outputs if one["id"] == word[1:]), None) if word.startswith("#") else None
                if not word.startswith("#"):
                    add("error", "output-attach", node, f'attach="{attrs["attach"]}": "{word}" is not an id. Give the id of an <output-xlsx> or an <output-png>: attach="#data".', attribute="attach", output=name)
                elif target is None and not fragment:
                    add("error", "output-attach", node, f'attach="{attrs["attach"]}": no output has id="{word[1:]}".', attribute="attach", output=name)
                elif target is not None and target["kind"] not in FILE_KINDS:
                    add("error", "output-attach", node, f'attach="{attrs["attach"]}": {word} is an <{target["tag"]}>: only <output-xlsx> and <output-png> can be attached.', attribute="attach", output=name)

    # Filters a static output cannot freeze: required, with no default
    for node in every:
        if node.tag in FILTER_TAGS and "required" in node.attrs and node.attrs["required"] != "false" and not (node.attrs.get("default") or "").strip():
            what = "a period" if node.tag == "period-filter" else "a value"
            add("error", "output-required-filter", node, f"{component_name(node)} is required and has no default: a static output cannot ask for {what}. Give it a default.", attribute="default", output=", ".join(output_name(output) for output in outputs))

    # What each output takes
    for output in outputs:
        output_node, tag, kind, name = output["node"], output["tag"], output["kind"], output["name"]
        channel = _CHANNEL[kind]
        chosen = selection(root, output)
        for problem in chosen["problems"]:
            if problem["code"] == "output-selector":
                add("error", "output-selector", output_node, f'include of <{tag}>: "{problem["selector"]}": {problem["reason"]}. A selector is a type, #id, .class, [attr] or [attr="value"], or several separated by spaces (#detail bar-chart).', attribute="include", output=name)
            elif problem["code"] == "output-selector-empty":
                if fragment:
                    continue
                suggestion = _closest_id(problem["selector"], ids)
                hint = f' (did you mean "{suggestion}"?)' if suggestion else ""
                add("error", "output-selector-empty", output_node, f'include of <{tag}>: "{problem["selector"]}" matches nothing in the document{hint}.', attribute="include", output=name)
            else:
                blocker = problem["blocker"]
                words = parse_for(blocker.attrs["for"])
                what = ", ".join([*words["kinds"], *[f"#{identifier}" for identifier in words["ids"]]]) or "no output"
                add("error", "output-for-conflict", output_node, f'include of <{tag}>: "{problem["selector"]}" is for {what} only (for="{blocker.attrs["for"]}" on {component_name(blocker)}): take it out of include, or add {kind} to its for.', attribute="include", output=name)
        named = {id(node) for node in chosen["nodes"]}
        charts = slack_charts = teams_charts = components = 0
        for node in selected(chosen["nodes"], output):
            if node.tag in absent:
                add("error", "not-in-bundle", node, f"{component_name(node)} is not available in this bundle: no output draws it.", output=name)
                continue
            verdict = verdict_of(node, kind, manifest)
            if not verdict:
                continue
            # An output of PNG files takes the charts of what it selects, and says nothing of the rest
            if kind == "png" and verdict["level"] == "refused" and id(node) not in named:
                continue
            if verdict["level"] == "refused":
                add("error", "output-refused", node, f"{component_name(node)} {verdict['reason']}.", output=name)
                continue
            if verdict["level"] == "simplified":
                add("warning", "output-simplified", node, f"{component_name(node)} {verdict['reason']}.", output=name)
            # A chart, or a component drawn as charts (its parts)
            if is_chart(node.tag, manifest) or has_parts(node.tag, manifest):
                charts += 1
            # A component of the card: not a layout, not a figure in a text
            if block_of(node.tag, manifest) != "value" if is_data(node.tag, manifest) else not is_layout(node.tag, manifest):
                components += 1
            # What no static output can draw (outputs.problems of its definition)
            for problem in problems_of(node, manifest):
                add("error", "output-refused", node, f"{component_name(node)} {problem['reason'].replace('{channel}', channel)}.", attribute=problem["attribute"], output=name)
            if kind == "slack" and draws_natively(node.tag, manifest):
                slack_charts += 1
                if slack_charts > LIMITS["slackCharts"]:
                    add("error", "output-limit", node, f'{component_name(node)}: Slack shows {LIMITS["slackCharts"]} charts per message. Take this one out of include of <{tag}>: its link "Open the dashboard" leads to it.', output=name)
            if kind == "teams" and draws_natively(node.tag, manifest):
                teams_charts += 1
        if kind == "png" and not charts and not fragment:
            add("error", "output-refused", output_node, f'<{tag}> draws charts, and its selection has none: include a chart (include="#countries").', attribute="include", output=name)
        if kind == "teams" and components > LIMITS["teamsComponents"]:
            add("warning", "output-limit", output_node, f'<{tag}> takes {components} components: a Teams card reads best with {LIMITS["teamsComponents"]} at most, and holds 28 KB.', output=name)
        if kind == "slack" and slack_charts:
            add("warning", "output-experimental", output_node, "Slack charts (data_visualization) are experimental: their blocks follow the documentation, their rendering is not verified yet.", output=name)
        if kind == "teams" and teams_charts:
            add("warning", "output-experimental", output_node, "Teams charts on mobile are experimental: their rendering in the iOS and Android apps is not verified yet; each has a text fallback.", output=name)
    return problems


def _integer(value: str) -> int | None:
    """Number(value) of JavaScript, when it is an integer."""
    text = str(value).strip()
    if "_" in text:
        return None
    if text == "":
        return 0
    try:
        number = float(text) if not re.match(r"^0[xob]", text, re.IGNORECASE) else int(text, 0)
    except ValueError:
        return None
    return int(number) if float(number).is_integer() else None
