"""The outputs of a document, as data: src/outputs/kinds.js.

The six tags, what each channel does with each component (its verdicts, read from the manifest: the table of
docs/reference/outputs.md), the limits of each channel.
"""

from __future__ import annotations

from typing import Any

from ._tree import Node

OUTPUT_TAGS = {
    "output-email": "email",
    "output-teams": "teams",
    "output-slack": "slack",
    "output-google-chat": "google_chat",
    "output-xlsx": "xlsx",
    "output-png": "png",
}
KINDS = ["email", "teams", "slack", "google_chat", "xlsx", "png"]
FILE_KINDS = ["xlsx", "png"]
ONE_PER_DOCUMENT = ["email", "teams", "slack", "google_chat"]
KIND_LABELS = {"dashboard": "Dashboard", "email": "Email", "teams": "Teams", "slack": "Slack", "google_chat": "Google Chat", "xlsx": "Excel", "png": "PNG"}
FOR_WORDS = ["dashboard", *KINDS]

# Rows of each <data-table> per output, unless max-rows says otherwise (capped by the channel)
DEFAULT_ROWS = {"email": 25, "teams": 10, "slack": 20, "google_chat": 10}
CHANNEL_ROWS = {"email": 500, "teams": 50, "slack": 100, "google_chat": 50}

LIMITS = {
    "emailHtmlWarning": 90 * 1024,
    "emailHtml": 100 * 1024,
    "attachments": 10 * 1024 * 1024,
    "teamsCard": 28 * 1024,
    "teamsComponents": 6,
    "teamsColumns": 6,
    "slackBlocks": 50,
    "slackCharts": 2,
    "slackSeries": 12,
    "slackPoints": 20,
    "slackLabel": 20,
    "slackTitle": 50,
    "slackTableRows": 100,
    "slackTableColumns": 20,
    "slackTableCharacters": 10000,
    "slackText": 3000,
    "slackFields": 10,
    "googleChatBytes": 32000,
    "googleChatWidgets": 100,
    "googleChatGridColumns": 3,
    "googleChatBars": 10,
    "pngMinWidth": 300,
    "pngMaxWidth": 2000,
    "graphAttachment": 3 * 1024 * 1024,
}

_NOT_CONTENT = {"script", "style", "template", "url-state", "head", "meta", "link", "title", "noscript", "example-bar"}


def is_content(node: Node) -> bool:
    """What is not content: output tags, sources, scripts, the state in the address."""
    tag = node.tag
    return tag not in ("#text", "#root") and tag not in OUTPUT_TAGS and not tag.startswith("source-") and tag not in _NOT_CONTENT


FILTER_TAGS = ["period-filter", "value-filter", "option-filter"]
# The shapes of chart that Slack (data_visualization) and Teams (Chart.*) draw themselves
NATIVE_SHAPES = ["bars", "lines", "areas", "pie", "doughnut", "bins", "horizontal-bars"]
_DATA_KINDS = ("chart", "value", "table", "explore")
# The names of the channels in a verdict ({channel}, src/verdicts.js)
CHANNEL_NAMES = {"email": "the email", "teams": "Teams", "slack": "Slack", "google_chat": "Google Chat", "xlsx": "the file", "png": "the image"}

# A component a document defines (its block of JSON, _definition_blocks.py): the outputs draw a table of its data, never an
# image (tableOnly of src/outputs/kinds.js)
_INLINE = "is defined in a script of the page"
INLINE_VERDICTS = {
    **{kind: {"simplified": f"{_INLINE}: {{channel}} shows a table of its data"} for kind in KINDS if kind not in ("xlsx", "png")},
    "xlsx": "pass",
    "png": {"refused": f"{_INLINE}: <output-png> draws the charts of the library and of the components it loads"},
}

# What the outputs do with each component is data: "components" of the manifest (bi-components.manifest.json, from
# the declarations of src/components/<tag>/ and src/outputs/kinds.js), with those of a page (_components.py). Nothing here
# names a tag of the library.


def _manifest(manifest: dict | None) -> dict:
    if manifest is not None:
        return manifest
    from ..validate import _load_manifest

    return _load_manifest()


def _component(tag: str, manifest: dict | None) -> dict | None:
    return (_manifest(manifest).get("components") or {}).get(tag)


def _kind(tag: str, manifest: dict | None) -> str | None:
    entry = _manifest(manifest)["tags"].get(tag)
    return entry.get("kind") if isinstance(entry, dict) else None


def is_chart(tag: str, manifest: dict | None = None) -> bool:
    """A chart: a tag of kind chart."""
    return _kind(tag, manifest) == "chart"


def is_data(tag: str, manifest: dict | None = None) -> bool:
    """A component that asks the engine: a chart, a key figure, a table, an exploration."""
    return _kind(tag, manifest) in _DATA_KINDS and _component(tag, manifest) is not None


def has_answer(tag: str, manifest: dict | None = None) -> bool:
    """A component with one answer of its own: not one made of others (<bar-chart-grid>)."""
    return is_data(tag, manifest) and (_component(tag, manifest) or {}).get("asks") is not False


def is_layout(tag: str, manifest: dict | None = None) -> bool:
    return (_component(tag, manifest) or {}).get("type") == "layout"


def block_of(tag: str, manifest: dict | None = None) -> str | None:
    """Its block in the outputs: "kpi", "value", "table", "chart", or None."""
    return (_component(tag, manifest) or {}).get("block")


def has_parts(tag: str, manifest: dict | None = None) -> bool:
    """Drawn as other components in the outputs (a <bar-chart> per dimension of a <bar-chart-grid>)."""
    return bool((_component(tag, manifest) or {}).get("parts"))


def draws_natively(tag: str, manifest: dict | None = None) -> bool:
    """A chart Slack and Teams draw themselves, by its shape."""
    return (_component(tag, manifest) or {}).get("shape") in NATIVE_SHAPES


def _has(attrs: dict, name: str) -> bool:
    return name in attrs and attrs[name] is not None and attrs[name] != "false"


def _holds(attrs: dict, condition: str | list | None) -> bool:
    words = [] if condition is None else [condition] if isinstance(condition, str) else condition
    return all(not _has(attrs, word[1:]) if word.startswith("!") else _has(attrs, word) for word in words)


def verdict_in(entry: Any, attrs: dict, kind: str) -> dict:
    """The verdict of one channel from its entry (verdictIn of src/verdicts.js): {level, reason?}."""
    named = lambda text: text.replace("{channel}", CHANNEL_NAMES[kind])  # noqa: E731
    if entry == "pass":
        return {"level": "pass"}
    if isinstance(entry, dict) and isinstance(entry.get("refused"), str):
        return {"level": "refused", "reason": named(entry["refused"])}
    simplified = entry.get("simplified") if isinstance(entry, dict) else None
    reasons: list[str] = []
    for item in [] if simplified is None else simplified if isinstance(simplified, list) else [simplified]:
        reason = None
        if isinstance(item, str):
            reason = item
        elif isinstance(item, dict) and item.get("drops"):
            found = [name for name in item["drops"] if _has(attrs, name)]
            reason = f"drops {' and '.join(found)} in {{channel}}" if found else None
        elif isinstance(item, dict) and _holds(attrs, item.get("if")):
            reason = item.get("reason")
        if reason and named(reason) not in reasons:
            reasons.append(named(reason))
    return {"level": "simplified", "reason": "; ".join(reasons)} if reasons else {"level": "pass"}


def verdict_of(node: Node, kind: str, manifest: dict | None = None) -> dict | None:
    """The verdict of a component in an output of this kind, or None for an element that is not a component."""
    entry = _component(node.tag, manifest)
    return verdict_in(entry["verdicts"].get(kind), node.attrs or {}, kind) if entry else None


def problems_of(node: Node, manifest: dict | None = None) -> list[dict]:
    """What no static output can draw, whatever its channel: [{attribute, reason}] ({channel} left in the reason)."""
    attrs = node.attrs or {}
    problems = (_component(node.tag, manifest) or {}).get("problems") or []
    return [{"attribute": problem["needs"], "reason": problem["reason"]} for problem in problems if _holds(attrs, problem.get("if")) and not str(attrs.get(problem["needs"]) or "").strip()]


def verdict_table(manifest: dict | None = None) -> dict:
    """The table as data: tag -> kind -> level."""
    components = _manifest(manifest).get("components") or {}
    return {tag: {kind: verdict_in(entry["verdicts"].get(kind), {}, kind)["level"] for kind in KINDS} for tag, entry in components.items()}


def component_name(node: Node) -> str:
    """The name of a component in a message: <bar-chart id="countries">, or <bar-chart>."""
    return f'<{node.tag} id="{node.attrs["id"]}">' if node.attrs.get("id") else f"<{node.tag}>"


def output_name(output: dict) -> str:
    return output["id"] or output["kind"]
