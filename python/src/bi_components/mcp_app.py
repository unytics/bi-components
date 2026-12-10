"""What an MCP server of dashboards writes, without any MCP library: the page of its MCP App and the reference
its model reads.

    from bi_components.mcp_app import RESOURCE_URI, mcp_app_page, resource_domains, reference_text

    page = mcp_app_page("https://example.com/mcp/static/bi-components-host.js")      # the ui:// resource
    domains = resource_domains("https://example.com/mcp/static/bi-components-host.js")  # _meta.ui.csp.resourceDomains
    text = reference_text(capabilities, artifact=True)                                  # bi_components_reference

The page of the interface loads `bi-components-host.js` and calls `showMcpDashboard`, which shows the dashboard
of each result of `show_dashboard` in the sandboxed frame of `embedDashboard`, and asks `run_queries` for the data of
a live dashboard (src/mcp_app.js). The client lets the page load files from the origins of `resource_domains` only.
docs/examples/mcp-app/server.py serves both with FastMCP. Pure: no dependency.
"""

from __future__ import annotations

import json
import re
from typing import Any, Iterable
from urllib.parse import urlsplit

from ._attributes import COMPARISONS, split_list
from .conversation import components_reference
from .measures import measures_text
from .sql import split_alias
from .state import is_state_result
from .validate import scan_html

__all__ = ["RESOURCE_URI", "MCP_APP_MIME_TYPE", "ARTIFACT_SCRIPT", "mcp_app_page", "resource_domains", "rules_text", "artifact_text", "engine_text", "reference_text", "result_problems"]

RESOURCE_URI = "ui://bi-components/dashboard.html"
# The library a Claude artifact loads (artifact_text)
ARTIFACT_SCRIPT = "https://cdn.jsdelivr.net/npm/bi-components@1/dist/bi-components.js"
MCP_APP_MIME_TYPE = "text/html;profile=mcp-app"


def _origin(url: Any, label: str) -> str:
    parts = urlsplit(url) if isinstance(url, str) else None
    if parts is None or not parts.scheme or not parts.netloc:
        raise ValueError(f"{label} must be a full address, got {str(url)[:100]}")
    if parts.scheme not in ("http", "https"):
        raise ValueError(f"{label} must be an http(s) address, got {str(url)[:100]}")
    return f"{parts.scheme}://{parts.netloc}"


def resource_domains(script: str, resources: Iterable[str] = ()) -> list[str]:
    """The origins the page of the interface loads from: `bi-components-host.js` (and the bi-components.js and
    layout.css next to it, which its frames load), and the stylesheets and fonts every dashboard gets. A client of
    MCP Apps lets the page load scripts, stylesheets, images and fonts from these origins (`resourceDomains`)."""
    return list(dict.fromkeys([_origin(script, "script"), *(_origin(resource, "A resource") for resource in resources)]))


def _in_script(value: Any) -> str:
    """JSON in a <script>: nothing in it can close the element."""
    return json.dumps(value, ensure_ascii=False).replace("<", "\\u003c").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")


def mcp_app_page(script: str, *, resources: Iterable[str] = (), css: str = "", lang: str = "en", host_styles: bool = True) -> str:
    """The HTML of the `ui://` resource: a page that loads `script` (the address of bi-components-host.js, of a
    pinned version or served by your server) and shows the dashboard of each result of show_dashboard.

    `resources`: stylesheets (.css), scripts (.js) and fonts (.woff2) every dashboard gets, in its frame, besides
    layout.css. `host_styles=False` keeps the look of the library and of these resources rather than the colours and
    the font of the client; the theme of the client, light or dark, applies either way."""
    if not isinstance(script, str) or not re.search(r"\.m?js$", urlsplit(script).path):
        raise ValueError("mcp_app_page needs script: the address of bi-components-host.js")
    resources = list(resources)
    resource_domains(script, resources)  # full http(s) addresses only
    options = {"resources": resources, "css": css, "lang": lang, **({} if host_styles else {"hostStyles": False})}
    language = re.sub(r"[^\w-]", "", str(lang))
    return "\n".join([
        "<!doctype html>",
        f'<html lang="{language}">',
        "<head>",
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        "<style>html, body { margin: 0; background: transparent; } #dashboard { min-height: 2rem; border-radius: 12px; overflow: hidden; }</style>",
        "</head>",
        "<body>",
        '<div id="dashboard"></div>',
        '<script type="module">',
        f"import {{ showMcpDashboard }} from {_in_script(script)};",
        f"showMcpDashboard(document.getElementById('dashboard'), {_in_script(options)});",
        "</script>",
        "</body>",
        "</html>",
    ])


def rules_text() -> str:
    """The rules of the frame and of the tools, for the model: a visual of the conversation cites a result of
    query_data, a live dashboard asks the engine."""
    return "\n".join([
        "## Where the dashboard runs",
        "",
        "show_dashboard shows an HTML fragment of these tags (no <html>, <head> or <body>) in the conversation, in a",
        "sandboxed frame with no network. The server checks it: when it answers with errors, fix them and call it again.",
        "",
        "## Figures you read, then draw",
        "",
        "- To answer with figures, call query_data first: it gives you an extract of the result (at most 20 rows, its",
        "  totals, its number of rows) and its name, q_ followed by 8 hexadecimal digits. Write your figures from it only.",
        '- To draw that result, cite it: table="q_...", with by and measure naming its columns as they are. A result is',
        "  never aggregated again: by names every text or date column of the result (a score-card cites a result of",
        "  one row). The server writes its rows in the dashboard: it shows the same figures each time, with no query.",
        '  A label of your own: measure="ca_2025 as CA 2025"; format and sort-by name the label or the column.',
        "  Its figures are frozen: no click filters them, and no filter, compare, time or <period-filter> applies.",
        "- A live dashboard, only when asked for one (to explore, to filter, to keep): the measures and dimensions below,",
        "  without table. Its figures are computed when it is shown; filters and comparisons work.",
        "- Measures first. A <source-view> only for what the measures cannot say (a join, a window, several steps), with",
        "  no date written in its SQL: a <period-filter> applies to its date column.",
        "",
        "## Layout",
        "",
        "- No where attribute, no external script, style, image or font.",
        "- The tags in reading order, no CSS and no class: the frame lays them out. <bi-row> puts its children side by",
        "  side; <tab-group> holds <section>s, one tab each, named by their first <h2>.",
        "- Only in a live dashboard does clicking a bar, a point or a row filter the other components.",
    ])


def artifact_text(script: str = ARTIFACT_SCRIPT, tool: str = "run_queries") -> str:
    """A dashboard in a Claude artifact, for the model: a page whose figures this connector gives to whoever opens it,
    with their own rights, through the tool `tool`. The page is the HTML of show_dashboard and one script line: in
    Claude, bi-components.js asks the first connector of the page that has `tool` (src/connectors/claude-mcp.js), and
    show_dashboard accepts the script line as it is."""
    return "\n".join([
        "## A dashboard in a Claude artifact",
        "",
        "Only when asked for a dashboard to keep or share as an artifact: a page with no figure written in it, whose",
        f"components ask this connector when it is opened, with the rights of the viewer. The page calls {tool}: you do not.",
        "The same tags as a live dashboard of show_dashboard, and this line first, with no source tag:",
        "",
        f'<script src="{script}" defer></script>',
        "",
        f'Declare the capability {{"mcp": {{"servers": [{{"server": "NAME", "tools": ["{tool}"]}}]}}}}, NAME: this connector as named in Claude.',
        "Named measures first; a <source-view> as in a live dashboard (the page sends its SQL with each query, checked",
        "at each run), no table=\"q_...\". No date written in the page: a <period-filter> with a relative default (90d, mtd,",
        "last_month). Filters and clicks work as in a live dashboard.",
    ])


def engine_text(capabilities: dict | None) -> str:
    """What the engine accepts, for the model: its measures and dimensions, the tables a <source-view> may read, its
    comparisons. A port of `engineText` of the former server in JavaScript."""
    capabilities = capabilities if isinstance(capabilities, dict) else {}
    sections: list[str] = []
    dictionary = capabilities.get("dictionary") if isinstance(capabilities.get("dictionary"), dict) else {}
    params = capabilities.get("params") if isinstance(capabilities.get("params"), dict) else {}
    if dictionary.get("measures") or dictionary.get("dimensions"):
        sections += ["## Measures and dimensions", "", measures_text({"measures": dictionary.get("measures") or [], "dimensions": dictionary.get("dimensions") or [], "params": params})]
    tables = capabilities.get("tables") if isinstance(capabilities.get("tables"), dict) else {}
    if tables:
        sections += ["", "## Tables", "", *(f"- {table}: {', '.join(columns)}" for table, columns in tables.items())]
    views = capabilities.get("views") if isinstance(capabilities.get("views"), dict) else {}
    if isinstance(views.get("tables"), dict) and views["tables"]:
        dialect = views.get("dialect") or "SQL"
        sections += ["", f"## What query_data(sql=...) and a <source-view> may read ({dialect} SQL, one SELECT)", "", *(f"- {table}: {', '.join(columns)}" for table, columns in views["tables"].items())]
    comparisons = capabilities.get("comparisons")
    if isinstance(comparisons, list):
        words = {name: word for word, name in COMPARISONS.items()}
        items = [item if isinstance(item, dict) else {"name": item} for item in comparisons]
        labelled = lambda text, item: f"{text} ({item['label']})" if item.get("label") else text  # noqa: E731
        known = [labelled(f'compare="{words[item["name"]]}"', item) for item in items if item.get("name") in words]
        sections += ["", f"Comparisons, in a live dashboard: {', '.join(known)}." if known else "The engine knows no comparison: no compare attribute."]
    return "\n".join(sections).strip()


def reference_text(capabilities: dict | None, *, context: str = "", artifact: bool | str = False) -> str:
    """The text of `bi_components_reference`: the tags the engine accepts in a sandbox, the rules of the frame and
    of the tools, the names of the engine, then `context` (the scope of the user, say). `artifact`: True (or the
    address of bi-components.js) adds how to write a dashboard in a Claude artifact (artifact_text)."""
    artifact_part = artifact_text(artifact if isinstance(artifact, str) else ARTIFACT_SCRIPT) if artifact else ""
    parts = [components_reference(capabilities=capabilities, setup="sandbox").rstrip(), rules_text(), artifact_part, engine_text(capabilities), context.strip()]
    return "\n\n".join(part for part in parts if part) + "\n"


def _column_of(columns: dict, name: str) -> str | None:
    """The column of a result a name of a tag reads: the column itself, or "column as Label" (split_alias), whose label
    is shown. None when it names none (`columnOf` of src/state_results.js)."""
    if name in columns:
        return name
    parts = split_alias(name)
    expression = parts["expression"].strip()
    return expression if parts["alias"] and expression in columns else None


def result_problems(html: Any, entries: dict[str, dict]) -> list[dict[str, Any]]:
    """What the tags that cite a result of query_data ask that its rows cannot give, as the browser would say it
    (src/state_results.js): `[{"line", "message"}]`. A column the result does not have (`column as Label` reads the
    column and shows the label), a `by` shorter than its grain (a result is never aggregated again), `time` on a
    result. Results missing from `entries` are not checked."""
    problems: list[dict[str, Any]] = []
    for item in scan_html(html):
        attrs = {attribute["name"]: attribute["value"] for attribute in item.get("attributes") or []}
        table = (attrs.get("table") or "").strip()
        if item["type"] != "open" or not is_state_result(table) or table not in entries:
            continue
        columns = {column["name"]: column for column in entries[table].get("columns") or [] if isinstance(column, dict)}
        by_written = [*split_list(attrs.get("by") or attrs.get("dimension") or ""), *split_list(attrs.get("breakdown-by") or "")]
        measures_written = split_list(attrs.get("measure") or "")
        read = {name: _column_of(columns, name) for name in [*by_written, *measures_written]}
        by = [read[name] for name in by_written]
        measures = [read[name] for name in measures_written]
        where = f"<{item['name']} table=\"{table}\">"
        unknown = [name for name in [*by_written, *measures_written] if read[name] is None]
        if unknown:
            problems.append({"line": item["line"], "message": f"{where}: {table} has no column {', '.join(unknown)}. Its columns: {', '.join(columns)}."})
            continue
        if "time" in attrs:
            problems.append({"line": item["line"], "message": f'{where}: time="..." cannot regroup a result. Ask query_data for a result by period (time), then cite its column date in by.'})
            continue
        grain = [name for name, column in columns.items() if column.get("type") in ("text", "date")]
        missing = [name for name in grain if name not in by]
        if measures and missing:
            problems.append({"line": item["line"], "message": f'{where}: {table} has one row per {", ".join(grain)}: by must name {", ".join(missing)} too (a result is never aggregated again). For a total, ask query_data for it.'})
    return problems
