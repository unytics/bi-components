"""What an MCP server of dashboards writes, without any MCP library: the page of its MCP App and the reference
its model reads. `create_mcp_server` (bi_components.mcp) serves both; the functions here are its internals.

The page of the interface (`_mcp_app_page`, the `ui://` resource) loads `bi-components-host.js` and calls
`showMcpDashboard`, which shows the dashboard of each result of `show_dashboard` (frozen figures, whose rows the
server wrote in it) in the sandboxed frame of `embedDashboard` (src/mcp_app.js). A live dashboard is a Claude
artifact (`_artifact_text`, `_artifact_problems`). The client lets the page load files from the origins of
`_resource_domains` only. `_reference_text` is what the tool bi_components_reference answers, `_data_text` what
describe_data answers. Pure: no dependency.
"""

from __future__ import annotations

import json
import re
from typing import Any, Iterable
from urllib.parse import urlsplit

from ._attributes import COMPARISONS, split_list
from .prompt import _components_reference
from .measures import _measures_text
from .sql import _split_alias
from ._state import _is_state_result
from .validate import LIBRARY_SCRIPT, _load_manifest, _scan_html
from .views import extract_views

__all__: list[str] = []

RESOURCE_URI = "ui://bi-components/dashboard.html"
# Where the published versions of the library are: a result of show_dashboard is shown with the version that checked
# it (_mcp_app_page, version=...), loaded from there
CDN_ORIGIN = "https://cdn.jsdelivr.net"
MCP_APP_MIME_TYPE = "text/html;profile=mcp-app"


def _origin(url: Any, label: str) -> str:
    parts = urlsplit(url) if isinstance(url, str) else None
    if parts is None or not parts.scheme or not parts.netloc:
        raise ValueError(f"{label} must be a full address, got {str(url)[:100]}")
    if parts.scheme not in ("http", "https"):
        raise ValueError(f"{label} must be an http(s) address, got {str(url)[:100]}")
    return f"{parts.scheme}://{parts.netloc}"


def _bundle_url(url: Any) -> str:
    """The address of a bundle of your own (`bi-components bundle`) that a client loads: https, and a file the
    validator knows as the library (bi-components-acme.js), so that a page that loads it is checked as one that loads
    bi-components.js. Raises ValueError, which says what to give."""
    parts = urlsplit(url) if isinstance(url, str) else None
    if parts is None or parts.scheme != "https" or not parts.netloc:
        raise ValueError(f"bundle_url is the https address of your bundle, served with CORS (https://cdn.jsdelivr.net/npm/<package>@<version>/bi-components-acme.js), not {str(url)[:100]}")
    if not LIBRARY_SCRIPT.search(parts.path):
        raise ValueError(f"bundle_url is the address of the file bi-components bundle wrote, named bi-components-<name>.js, not {str(url)[:100]}")
    return url


def _resource_domains(script: str, resources: Iterable[str] = (), *, versions: bool = False) -> list[str]:
    """The origins the page of the interface loads from: `bi-components-host.js` (and the bi-components.js and
    layout.css next to it, which its frames load), and the stylesheets and fonts every dashboard gets. A client of
    MCP Apps lets the page load scripts, stylesheets, images and fonts from these origins (`resourceDomains`).
    `versions=True` adds jsDelivr, where the interface loads the version of the library a result was checked with
    (`_mcp_app_page(..., version=...)`)."""
    origins = [_origin(script, "script"), *(_origin(resource, "A resource") for resource in resources)]
    return list(dict.fromkeys([*origins, *([CDN_ORIGIN] if versions else [])]))


def _in_script(value: Any) -> str:
    """JSON in a <script>: nothing in it can close the element."""
    return json.dumps(value, ensure_ascii=False).replace("<", "\\u003c").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")


def _mcp_app_page(script: str, *, resources: Iterable[str] = (), css: str = "", lang: str = "en", host_styles: bool = True, version: str | None = None,
                  components: str | None = None) -> str:
    """The HTML of the `ui://` resource: a page that loads `script` (the address of bi-components-host.js, of a
    pinned version or served by your server) and shows the dashboard of each result of show_dashboard.

    `resources`: stylesheets (.css), scripts (.js) and fonts (.woff2) every dashboard gets, in its frame, besides
    layout.css. `host_styles=False` keeps the look of the library and of these resources rather than the colours and
    the font of the client; the theme of the client, light or dark, applies either way.

    `version`: the version of the library `script` belongs to (_library_version(), for the files the server serves).
    A result of show_dashboard that carries another version (`structuredContent.version`) is shown with that one,
    from jsDelivr (give `_resource_domains(..., versions=True)`), so that an old visual renders as it was written; with
    the files of the server when it carries none, or when jsDelivr cannot give it.

    `components`: the address of a bundle of your own (`_bundle_url`), which every frame loads in place of the
    bi-components.js next to `script` (give its origin to `_resource_domains`). Its results carry no version: they are
    shown with it."""
    if not isinstance(script, str) or not re.search(r"\.m?js$", urlsplit(script).path):
        raise ValueError("The page of the MCP App needs script: the address of bi-components-host.js")
    resources = list(resources)
    _resource_domains(script, resources)  # full http(s) addresses only
    if components is not None:
        _bundle_url(components)
    options = {"resources": resources, "css": css, "lang": lang, **({} if host_styles else {"hostStyles": False}), **({"version": str(version)} if version else {}),
               **({"components": components} if components else {})}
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


def _rules_text(tools: Iterable[str] = ("query_data", "show_dashboard")) -> str:
    """The rules of the frame and of the tools, for the model: a visual of the conversation cites results of
    query_data, and only them; a live dashboard is an artifact. Of the tools of `tools` only."""
    tools = set(tools)
    show, query = "show_dashboard" in tools, "query_data" in tools
    lines: list[str] = []
    if show:
        lines += [
            "## Where the dashboard runs",
            "",
            "show_dashboard shows an HTML fragment of these tags (no <html>, <head> or <body>) in the conversation, in a",
            "sandboxed frame with no network. The server checks it: when it answers with errors, fix them and call it again.",
            "",
        ]
    if query:
        lines += ["## Figures you read, then draw" if show else "## Figures you read", ""]
        lines += [
            "- To answer with figures, call query_data first: it gives you an extract of the result (at most 20 rows, its",
            "  totals, its number of rows) and its name, q_ followed by 8 hexadecimal digits. Write your figures from it only.",
        ]
        if show:
            lines += [
                '- To draw that result, cite it: table="q_...", with by and measure naming its columns as they are. A result is',
                "  never aggregated again: by names every text or date column of the result (a score-card cites a result of",
                "  one row). The server writes its rows in the dashboard: it shows the same figures each time, with no query.",
                '  A label of your own: measure="ca_2025 as CA 2025"; format and sort-by name the label or the column.',
            ]
        lines += [
            "- For any change against a previous period, give query_data compare: each measure m gets m_prev and",
            "  m_variation, computed by the engine. Cite m_variation as it is (the engine may compute it on another base",
            "  than m_prev). Never compare two results of query_data yourself.",
        ]
        if show:
            lines += [
                "- A tag that cites the measure of such a result shows its comparison: a chart draws the previous period, a",
                "  data-table a column Δ, a score-card or a bi-value the change with compare (the word alone).",
                '- show_dashboard shows frozen figures only: every component cites a result (table="q_..."), with no filter tag',
                "  (<period-filter>, <value-filter>, <option-filter>) and no time. Nothing in it is clickable.",
                "- A live dashboard (named measures, filters, to explore or keep) is never shown by show_dashboard: only when",
                "  asked, as an artifact.",
            ]
        lines.append("")
    lines += [
        "## Layout",
        "",
        "- No where attribute, no external script, style, image or font.",
        "- The tags in reading order, no CSS and no class: the frame lays them out. <bi-row> puts its children side by",
        "  side; <tab-group> holds <section>s, one tab each, named by their first <h2>.",
        "- To comment on what the figures mean, write a <bi-markdown> after the components it comments on, with a",
        "  <bi-value> for every figure (it computes it), never a number typed in the text. The server warns of one.",
    ]
    return "\n".join(lines)


def _library_version() -> str:
    """The version of the library this package carries (its manifest, written from package.json at the build)."""
    return str(_load_manifest()["version"])


def _artifact_script(version: str | None = None) -> str:
    """The address of bi-components.js a Claude artifact loads: jsDelivr, at an exact version (this package's by
    default), so that a saved artifact keeps working when the library changes."""
    return f"https://cdn.jsdelivr.net/npm/bi-components@{version or _library_version()}/dist/bi-components.js"


def _artifact_text(script: str | None = None, tool: str | None = "run_queries", save_tool: str | None = None) -> str:
    """A live dashboard, for the model: a page whose figures are given to whoever opens it, with their own rights. In
    a Claude artifact, through the tool `tool` of this connector (None: the server of a chat page, which has no
    Claude artifact and opens the dashboards saved with `save_tool` in its panel). The page is the tags and, in Claude,
    one script line first (`script`, _artifact_script() by default, or the address of a bundle of your own; none in a
    chat page, whose frame has the library): bi-components.js asks the first connector of the page that has `tool`
    (src/connectors/claude-mcp.js). `save_tool`: the tool that saves the artifact in the application, when the
    server has one."""
    script = script or _artifact_script()
    if tool:
        lines = [
            "## A live dashboard in a Claude artifact",
            "",
            "Only when asked for a dashboard to explore, keep or share: a page with no figure in it, whose components ask",
            f"this connector when it is opened, with the rights of the viewer. The page calls {tool}: you do not.",
        ]
    else:
        lines = [
            "## A live dashboard",
            "",
            "Only when asked for a dashboard to filter, explore or keep: a page with no figure in it, whose components ask",
            "the server when it is opened, with the rights of the viewer. There is no Claude artifact in this page.",
        ]
    if tool:
        lines += [
            'Named measures, no table="q_...", and this line first, with no source tag:',
            "",
            f'<script src="{script}" defer></script>',
            "",
        ]
        lines.append(f'Declare the capability {{"mcp": {{"servers": [{{"server": "NAME", "tools": ["{tool}"]}}]}}}}, NAME: this connector as named in Claude.')
    else:
        lines.append('The tags only: named measures, no table="q_...", no source tag, no <script> that loads the library (the page has it).')
    lines += [
        "A <source-view> only for what the measures cannot say (its SQL is checked at each run), with no date in it.",
        'The period: a <period-filter> with the relative default of the question (default="this_month" for "this month";',
        'this_year, 30d, 90d, 365d); two dates (default="2026-11-01, 2026-11-30") only for a fixed period it names.',
    ]
    if save_tool and tool:
        lines.append(f"To save it in the application, only when the person asks: {save_tool}, with the same HTML.")
    elif save_tool:
        lines.append(f"Write it and save it with {save_tool}: the page opens it in its panel, next to the conversation.")
    return "\n".join(lines)


def _engine_text(capabilities: dict | None, *, query: bool = True) -> str:
    """What the engine accepts, for the model: its measures and dimensions, the tables a <source-view> may read, its
    comparisons. A port of `engineText` of the former server in JavaScript. `query`: the server has query_data."""
    capabilities = capabilities if isinstance(capabilities, dict) else {}
    sections: list[str] = []
    dictionary = capabilities.get("dictionary") if isinstance(capabilities.get("dictionary"), dict) else {}
    params = capabilities.get("params") if isinstance(capabilities.get("params"), dict) else {}
    if dictionary.get("measures") or dictionary.get("dimensions"):
        sections += ["## Measures and dimensions", "", _measures_text({"measures": dictionary.get("measures") or [], "dimensions": dictionary.get("dimensions") or [], "params": params})]
    tables = capabilities.get("tables") if isinstance(capabilities.get("tables"), dict) else {}
    if tables:
        sections += ["", "## Tables", "", *(f"- {table}: {', '.join(columns)}" for table, columns in tables.items())]
    views = capabilities.get("views") if isinstance(capabilities.get("views"), dict) else {}
    if isinstance(views.get("tables"), dict) and views["tables"]:
        dialect = views.get("dialect") or "SQL"
        reader = "query_data(sql=...) and a <source-view>" if query else "a <source-view>"
        sections += ["", f"## What {reader} may read ({dialect} SQL, one SELECT)", "", *(f"- {table}: {', '.join(columns)}" for table, columns in views["tables"].items())]
    comparisons = capabilities.get("comparisons")
    if isinstance(comparisons, list):
        words = {name: word for word, name in COMPARISONS.items()}
        items = [item if isinstance(item, dict) else {"name": item} for item in comparisons]
        labelled = lambda text, item: f"{text} ({item['label']})" if item.get("label") else text  # noqa: E731
        # year, month, previous for the usual ones; another one by its name (compare="yoy_364", a comparison of the
        # engine, with what it says of it)
        described = lambda text, item: f"{text}: {item['description']}" if item.get("description") else text  # noqa: E731
        known = [described(labelled(f'compare="{words.get(item["name"], item["name"])}"', item), item) for item in items if isinstance(item.get("name"), str)]
        where = "in query_data and a live dashboard" if query else "in a live dashboard"
        sections += ["", f"Comparisons, {where}: {'; '.join(known)}." if known else "The engine knows no comparison: no compare."]
    return "\n".join(sections).strip()


def _data_text(capabilities: dict | None, *, query: bool = True) -> str:
    """The text of `describe_data`: the measures and dimensions of the engine, the tables its SQL may read, its
    comparisons (`_engine_text`). `query`: the server has query_data."""
    return _engine_text(capabilities, query=query) or "This engine declares no measure and no dimension."


def _reference_text(capabilities: dict | None, *, tools: Iterable[str] = ("query_data", "show_dashboard"), artifact: bool | str = False,
                    save_tool: str | None = None, components: Any = None) -> str:
    """The text of `bi_components_reference`: the tags the engine accepts in a sandbox (`capabilities` leaves out what
    it refuses; never its names, which describe_data gives), and the rules of the frame and of the tools of `tools`
    (the tools of the server). `artifact`: True (or the address of bi-components.js, or of a bundle) adds how to write a live dashboard
    (_artifact_text: in a Claude artifact when `tools` has run_queries), and `save_tool` the tool that saves it in the
    application. `components`: those the pages define outside the library (_components.py), listed with the others."""
    tools = set(tools)
    run_tool = "run_queries" if "run_queries" in tools else None
    artifact_part = _artifact_text(artifact if isinstance(artifact, str) else None, tool=run_tool, save_tool=save_tool) if artifact else ""
    parts = [_components_reference(capabilities=capabilities, setup="sandbox", components=components).rstrip(), _rules_text(tools), artifact_part]
    return "\n\n".join(part for part in parts if part) + "\n"


def _column_of(columns: dict, name: str) -> str | None:
    """The column of a result a name of a tag reads: the column itself, or "column as Label" (split_alias), whose label
    is shown. None when it names none (`columnOf` of src/state_results.js)."""
    if name in columns:
        return name
    parts = _split_alias(name)
    expression = parts["expression"].strip()
    return expression if parts["alias"] and expression in columns else None


def _result_problems(html: Any, entries: dict[str, dict]) -> list[dict[str, Any]]:
    """What the tags that cite a result of query_data ask that its rows cannot give, as the browser would say it
    (src/state_results.js): `[{"line", "message"}]`. A column the result does not have (`column as Label` reads the
    column and shows the label), a `by` shorter than its grain (a result is never aggregated again), `time` on a
    result. Results missing from `entries` are not checked."""
    problems: list[dict[str, Any]] = []
    for item in _scan_html(html):
        attrs = {attribute["name"]: attribute["value"] for attribute in item.get("attributes") or []}
        table = (attrs.get("table") or "").strip()
        if item["type"] != "open" or not _is_state_result(table) or table not in entries:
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
        # compare on a tag that cites a result shows the comparison of the engine the result holds: none to show
        # without one (the page never computes it from two results)
        compared = {column.get("of") for column in columns.values() if column.get("role") in ("previous", "variation")}
        uncompared = [name for name in measures if name not in compared]
        if "compare" in attrs and uncompared:
            problems.append({"line": item["line"], "message": f'{where}: {table} holds no comparison of {", ".join(uncompared)}. Ask query_data with compare, then cite its result: the tag shows the change the engine computed.'})
            continue
        grain = [name for name, column in columns.items() if column.get("type") in ("text", "date")]
        missing = [name for name in grain if name not in by]
        if measures and missing:
            problems.append({"line": item["line"], "message": f'{where}: {table} has one row per {", ".join(grain)}: by must name {", ".join(missing)} too (a result is never aggregated again). For a total, ask query_data for it.'})
    return problems


# A date written in SQL: '2026-11-01', '2026-11', '2026-11-01 08:00:00'
_DATE_LITERAL = re.compile(r"'(\d{4}-\d{2}(?:-\d{2})?(?:[ T][0-9:.]+)?)'")


def _artifact_problems(html: Any) -> list[dict[str, Any]]:
    """What a live dashboard (a Claude artifact, saved with save_artifact) may not hold, besides what
    `Artifact.validate` says: `[{"line", "message"}]`. A tag that cites a result of query_data (`table="q_..."`):
    frozen figures, whose rows an artifact does not have; a date written in the SQL of a `<source-view>`: its period
    would never move, a `<period-filter>` applies to its date column instead."""
    problems: list[dict[str, Any]] = []
    for item in _scan_html(html):
        attrs = {attribute["name"]: attribute["value"] for attribute in item.get("attributes") or []}
        table = (attrs.get("table") or "").strip()
        if item["type"] == "open" and _is_state_result(table):
            problems.append({"line": item["line"], "message": f'<{item["name"]} table="{table}">: a live dashboard reads no result of query_data. Use named measures and dimensions (or a <source-view>), which it asks when it is opened.'})
    for view in extract_views(html)[1]:
        dates = list(dict.fromkeys(_DATE_LITERAL.findall(view["sql"])))
        if dates:
            problems.append({"line": view["line"], "message": f'<source-view name="{view["name"]}"> writes the dates {", ".join(dates)} in its SQL: its period would never move. Remove them, give the view date-column="...", and put a <period-filter default="..."> in the page.'})
    return problems
