"""The outputs of a document, as data: src/outputs/kinds.js, verdict for verdict.

The six tags, what each channel does with each component (the table of docs/reference/outputs.md), the limits of
each channel.
"""

from __future__ import annotations

from typing import Callable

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
CHART_TAGS = ["bar-chart", "line-chart", "area-chart", "pie-chart", "doughnut-chart", "scatter-chart", "histogram-chart", "heatmap-chart", "funnel-chart", "waterfall-chart"]
DATA_TAGS = [*CHART_TAGS, "bar-chart-grid", "score-card", "bi-value", "data-table"]
# (and the definitions whose outputs.shape is horizontal-bars: funnel-chart, leaderboard-table, as src/outputs/kinds.js)
SLACK_CHARTS = ["bar-chart", "line-chart", "area-chart", "pie-chart", "doughnut-chart", "histogram-chart", "funnel-chart", "leaderboard-table"]
TEAMS_CHARTS = ["bar-chart", "line-chart", "area-chart", "pie-chart", "doughnut-chart", "histogram-chart", "funnel-chart", "leaderboard-table"]


def _has(attrs: dict, name: str) -> bool:
    return name in attrs and attrs[name] != "false"


PASS = {"level": "pass"}


def _simplified(*reasons: str | None) -> dict:
    kept = [reason for reason in reasons if reason]
    return {"level": "simplified", "reason": "; ".join(kept)} if kept else PASS


def _refused(reason: str) -> dict:
    return {"level": "refused", "reason": reason}


def _cannot(channel: str, instead: str | None = None) -> dict:
    return _refused(f"cannot be drawn in {channel}: take it out of include{f', or use {instead}' if instead else ''}")


def _dropped(attrs: dict, names: list[str], channel: str) -> str | None:
    found = [name for name in names if _has(attrs, name)]
    return f"drops {' and '.join(found)} in {channel}" if found else None


_DROPPED = ["reference", "annotations"]
_TEXT_BARS = _simplified("is drawn as text bars in Google Chat, 10 at most")
_SPARKLINE_TEXT = _simplified("is drawn as a sparkline of text in Google Chat, with its first and last values")
_ALL_FILES = {"email": PASS, "xlsx": PASS, "png": PASS}
_NOT_A_CHART = _refused("is not a chart: <output-png> draws charts only")


def _bar(attrs: dict) -> dict:
    return {
        **_ALL_FILES,
        "teams": _simplified(
            "is drawn with stacked bars in Teams (no horizontal grouped bars)" if _has(attrs, "horizontal") and _has(attrs, "breakdown-by") and not _has(attrs, "stacked") else None,
            "draws its comparison as a second series in Teams" if _has(attrs, "compare") else None,
            _dropped(attrs, _DROPPED, "Teams"),
        ),
        "slack": _simplified(
            "is drawn with vertical bars in Slack (its charts have no orientation)" if _has(attrs, "horizontal") else None,
            _dropped(attrs, _DROPPED, "Slack"),
        ),
        "google_chat": _TEXT_BARS,
    }


def _sparkline(attrs: dict, name: str) -> str | None:
    return f"loses its sparkline in {name}" if _has(attrs, "sparkline") else None


def _data_table(attrs: dict) -> dict:
    pivot = _has(attrs, "breakdown-by") or _has(attrs, "subtotals")
    flat = "is flattened: breakdown-by becomes a column, subtotals are left out" if pivot else None
    return {
        "email": _simplified(flat),
        "teams": _simplified(flat),
        "slack": _simplified(flat),
        "google_chat": _simplified("is written as a grid of 10 rows and 3 columns at most in Google Chat"),
        "xlsx": _simplified("is written without its subtotals" if _has(attrs, "subtotals") else None),
        "png": _NOT_A_CHART,
    }


def _everywhere(reason: str) -> Callable[[dict], dict]:
    return lambda attrs: {kind: _refused(reason) for kind in KINDS}


_TABLE: dict[str, Callable[[dict], dict]] = {
    "bar-chart": _bar,
    "line-chart": lambda attrs: {**_ALL_FILES, "teams": _simplified(_dropped(attrs, _DROPPED, "Teams")), "slack": _simplified(_dropped(attrs, _DROPPED, "Slack")), "google_chat": _SPARKLINE_TEXT},
    "area-chart": lambda attrs: {
        **_ALL_FILES,
        "teams": _simplified("is drawn as a line in Teams (no filled areas)", _dropped(attrs, _DROPPED, "Teams")),
        "slack": _simplified(_dropped(attrs, _DROPPED, "Slack")),
        "google_chat": _SPARKLINE_TEXT,
    },
    "pie-chart": lambda attrs: {**_ALL_FILES, "teams": PASS, "slack": PASS, "google_chat": _simplified("is drawn as text bars of shares in Google Chat")},
    "doughnut-chart": lambda attrs: {**_ALL_FILES, "teams": PASS, "slack": _simplified("is drawn as a pie in Slack"), "google_chat": _simplified("is drawn as text bars of shares in Google Chat")},
    "scatter-chart": lambda attrs: {**_ALL_FILES, "teams": _cannot("Teams", "a data-table"), "slack": _cannot("Slack", "a data-table"), "google_chat": _cannot("Google Chat", "a data-table")},
    "heatmap-chart": lambda attrs: {**_ALL_FILES, "teams": _cannot("Teams", "a data-table"), "slack": _cannot("Slack", "a data-table"), "google_chat": _cannot("Google Chat", "a data-table")},
    "histogram-chart": lambda attrs: {
        **_ALL_FILES,
        "teams": _simplified("is drawn as vertical bars in Teams, its bins as categories"),
        "slack": _simplified("is drawn as bars in Slack, its bins as categories (20 at most)"),
        "google_chat": _TEXT_BARS,
    },
    "funnel-chart": lambda attrs: {
        **_ALL_FILES,
        "teams": _simplified("is drawn as horizontal bars of its steps in Teams"),
        "slack": _simplified("is drawn as bars of its steps in Slack"),
        "google_chat": _simplified("is drawn as text bars with shares in Google Chat"),
    },
    "waterfall-chart": lambda attrs: {
        **_ALL_FILES,
        "teams": _simplified("is written as a table of its steps in Teams"),
        "slack": _simplified("is written as a table of its steps in Slack"),
        "google_chat": _simplified("is written as a grid of its steps in Google Chat"),
    },
    "score-card": lambda attrs: {
        "email": _simplified(_sparkline(attrs, "the email")),
        "teams": _simplified(_sparkline(attrs, "Teams")),
        "slack": _simplified(_sparkline(attrs, "Slack")),
        "google_chat": _simplified(_sparkline(attrs, "Google Chat")),
        "xlsx": PASS,
        "png": _NOT_A_CHART,
    },
    "bi-value": lambda attrs: {"email": PASS, "teams": PASS, "slack": PASS, "google_chat": PASS, "xlsx": PASS, "png": _NOT_A_CHART},
    # Commentary: its text in every message, its values only in the file
    "bi-markdown": lambda attrs: {
        "email": PASS, "teams": PASS, "slack": PASS, "google_chat": PASS,
        "xlsx": _simplified('leaves its text out of the file: its values are in "Key figures"'),
        "png": _NOT_A_CHART,
    },
    "data-table": _data_table,
    "bar-chart-grid": lambda attrs: {
        "email": PASS, "xlsx": PASS, "png": PASS,
        "teams": _cannot("Teams", "a bar-chart per dimension"),
        "slack": _cannot("Slack", "a bar-chart per dimension"),
        "google_chat": _cannot("Google Chat", "a bar-chart per dimension"),
    },
    "leaderboard-table": lambda attrs: {
        **_ALL_FILES,
        "teams": _simplified("is drawn as horizontal bars of its values in Teams, without its shares and changes"),
        "slack": _simplified("is drawn as bars of its values in Slack, without its shares and changes"),
        "google_chat": _simplified("is drawn as text bars in Google Chat"),
    },
    "period-table": _everywhere("is a table of the page only, for now"),
    "active-filters": _everywhere("is a control of the live page: the outputs say the filters in their own header"),
    "measures-explorer": _everywhere("is an exploration of the live page: a static output cannot draw it"),
    "tables-list": _everywhere("describes the tables of the page: a static output cannot draw it"),
    "table-columns": _everywhere("describes the tables of the page: a static output cannot draw it"),
    "tab-group": lambda attrs: {
        "email": _simplified("is drawn as stacked sections in the email"),
        "slack": _simplified("is drawn as stacked sections in Slack"),
        "teams": PASS, "google_chat": PASS, "xlsx": PASS, "png": PASS,
    },
}


def verdict_of(node: Node, kind: str) -> dict | None:
    """The verdict of a component in an output of this kind, or None for an element that is not a component."""
    entry = _TABLE.get(node.tag)
    return entry(node.attrs or {})[kind] if entry else None


def verdict_table() -> dict:
    """The table as data: tag -> kind -> level."""
    return {tag: {kind: entry({})[kind]["level"] for kind in KINDS} for tag, entry in _TABLE.items()}


def component_name(node: Node) -> str:
    """The name of a component in a message: <bar-chart id="countries">, or <bar-chart>."""
    return f'<{node.tag} id="{node.attrs["id"]}">' if node.attrs.get("id") else f"<{node.tag}>"


def output_name(output: dict) -> str:
    return output["id"] or output["kind"]
