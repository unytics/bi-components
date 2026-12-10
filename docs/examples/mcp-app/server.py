"""An MCP server whose answers are dashboards, drawn in the conversation by clients of MCP Apps (Claude, ChatGPT...).

    pip install -r requirements.txt          # from this folder, with dist/ built at the root (npm run build)
    uvicorn server:app --port 8080            # http://localhost:8080/mcp

Five tools, written with FastMCP on the modules of the Python package:
- bi_components_reference (for the model): the tags, the measures and the rules;
- query_data (for the model): runs a query of named measures, or a SELECT checked by check_view, and gives the model
  an extract (at most 20 rows, the totals) and the name of the result, q_ and 8 hexadecimal digits. The whole result
  stays on the server;
- show_dashboard (for the model): checks the HTML (validate_dashboard, frozen_only), then writes in it one entry of
  state per result it cites (table="q_..."): the visual shows those figures, now and when the conversation is
  reopened, with no query. Frozen figures only: a live dashboard is a Claude artifact;
- run_queries (for the artifacts, not the model): the queries of a live dashboard, checked and answered
  (answer_batch). Visible to the model, so that a Claude artifact (bi-components.js in a page of claude.ai) can
  call it: an artifact is not an MCP App, and does not see a tool kept for the app;
- save_artifact (for the model, when the person asks): keeps the HTML of a Claude artifact in the application, as a
  version of an artifact. Its page, PUBLIC_URL/artifacts/{id}, is a Host (artifact.js): it shows the HTML in the
  sandboxed frame of embedDashboard, where the scripts of the model run as in a Claude artifact, and answers the
  queries of the frame through PUBLIC_URL/api/queries, with the rights of whoever opens it.

One ASGI app serves the MCP endpoint and, under it, the files of the library the interface loads (dist/: built in
the image, no Node.js when it runs), Inter, the font of the playground, the page of the saved artifacts and the HTTP
API of their queries (the same function as run_queries). The dashboards look as in the playground:
layout.css and that font, in the light or dark theme of the client, not its colours. The data:
docs/examples/data/sales.csv, fake sales, in DuckDB, moved in time when the server starts so that their last day is
yesterday (DEMO_TODAY, YYYY-MM-DD, sets today: for the tests).

PUBLIC_URL is the public address of the MCP endpoint (http://localhost:8080/mcp by default): its path is where the
endpoint is served, and the interface loads PUBLIC_URL/static/bi-components-host.js from there.
"""

from __future__ import annotations

import datetime
import hashlib
import html as html_text
import json
import mimetypes
import os
import re
import secrets
from collections import OrderedDict
from pathlib import Path
from typing import Annotated, Any
from urllib.parse import urlsplit

import duckdb
from fastapi import Body, FastAPI, HTTPException, Response
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from fastmcp import FastMCP
from fastmcp.apps import AppConfig, ResourceCSP
from fastmcp.server.dependencies import get_access_token
from fastmcp.tools.base import ToolResult
from mcp.types import TextContent, ToolAnnotations
from pydantic import Field

from bi_components import answer_batch, load_measures, validate_dashboard
from bi_components.mcp_app import RESOURCE_URI, artifact_problems, library_version, mcp_app_page, reference_text, resource_domains, result_problems
from bi_components.state import cited_results, with_state, without_state
from bi_components.views import ViewRegistry, check_view, duckdb_describe, views_engine

HERE = Path(__file__).resolve().parent
DATA = Path(os.environ.get("DATA_DIR", HERE.parent / "data"))
# The files of the library: dist/ of the repository, or of the image
STATIC = Path(os.environ.get("STATIC_DIR", HERE.parents[2] / "dist"))
PUBLIC_URL = os.environ.get("PUBLIC_URL", "http://localhost:8080/mcp").rstrip("/")
MCP_PATH = urlsplit(PUBLIC_URL).path or "/mcp"
SCRIPT = f"{PUBLIC_URL}/static/bi-components-host.js"
# Inter (SIL Open Font License), served by this server: the file of the npm package @fontsource-variable/inter (a
# devDependency of the repository, copied in the image). Latin: the accents of French, and the euro sign.
FONTS = Path(os.environ.get("FONTS_DIR", HERE.parents[2] / "node_modules" / "@fontsource-variable" / "inter" / "files"))
FONT_FILE = "inter-latin-wght-normal.woff2"
# The type of the file, whatever the system knows: python:3.13-slim has no /etc/mime.types, and Python 3.13 no woff2
mimetypes.add_type("font/woff2", ".woff2")
FONT_CSS = (
    '@font-face { font-family: "Inter"; font-style: normal; font-weight: 100 900; font-display: swap; '
    f'src: url("{FONT_FILE}") format("woff2"); }}\n'
    ':root { --bic-font: "Inter", system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }\n'
)
# What every dashboard gets, in its frame, besides layout.css: the font (its stylesheet, and the file it loads, which
# the policy of the frame must name too)
RESOURCES = [f"{PUBLIC_URL}/static/fonts/inter.css", f"{PUBLIC_URL}/static/fonts/{FONT_FILE}"]

MAX_ROWS = 2000                 # rows of a result of query_data, and of an answer of run_queries
MAX_BYTES = 256 * 1024          # the size of an answer of run_queries, as JSON
# A result of show_dashboard is at most this many characters (its text and structuredContent, as JSON): Claude never
# shows a widget whose tool result is more than about 150,000 (https://claude.com/docs/connectors/building/mcp-apps/
# troubleshooting.md). A result of query_data, which show_dashboard writes in it, is at most MAX_STATE_BYTES.
MAX_SHOWN = 120_000
MAX_STATE_BYTES = 100_000
EXTRACT_ROWS = 20               # the rows the model reads
MAX_HTML = 200_000
MAX_QUERIES = 100
MAX_BATCH_BYTES = 1024 * 1024   # the answers of one call of run_queries, as JSON
MAX_RESULTS = 200               # results kept in memory (their specs: ten times more)
MAX_ARTIFACTS = 500             # artifacts kept in memory, every version of each
MODEL_WARNINGS = ("unknown-tag", "unknown-attribute", "external-resource", "no-component")

# --- the data and the engine ---

SALES_COLUMNS = "{'date': 'DATE', 'region': 'VARCHAR', 'store': 'VARCHAR', 'revenue': 'BIGINT', 'tickets': 'BIGINT'}"


def load_sales(connection: duckdb.DuckDBPyConnection, path: Path, today: datetime.date) -> int:
    """The table sales: the rows of the file, their dates moved by whole days so that the last one is yesterday.
    The file never changes; the data a person explores always ends yesterday. Returns the shift, in days."""
    read = f"read_csv(?, header = true, columns = {SALES_COLUMNS})"
    last = connection.execute(f"select max(date) from {read}", [str(path)]).fetchone()[0]
    shift = (today - datetime.timedelta(days=1) - last).days
    connection.execute(f"create or replace table sales as select date + ?::integer as date, region, store, revenue, tickets from {read}", [shift, str(path)])
    return shift


VERSION = library_version()     # the version of the library of this server: dist/ and the package are one build
TODAY = datetime.date.fromisoformat(os.environ["DEMO_TODAY"]) if os.environ.get("DEMO_TODAY") else datetime.datetime.now(datetime.timezone.utc).date()
connection = duckdb.connect(":memory:")
SHIFT = load_sales(connection, DATA / "sales.csv", TODAY)
TABLES = {"sales": [row[0] for row in connection.execute("select column_name from information_schema.columns where table_name = 'sales' order by ordinal_position").fetchall()]}
model = load_measures(DATA / "sales_measures.json")
# No signature in this version: the registry checks the SQL of a view (check_view) at each run, and its secret only
# lives as long as the process. Nothing signed leaves the server.
registry = ViewRegistry(TABLES, secret=secrets.token_hex(32), describe=duckdb_describe(connection))
engine = views_engine(model.duckdb(connection, max_limit=MAX_ROWS + 1), connection, registry, max_limit=MAX_ROWS + 1)
CAPABILITIES = engine.capabilities
LAST_DAY = connection.execute("select max(date) from sales").fetchone()[0].isoformat()
MONTHS = [row[0] for row in connection.execute("select distinct strftime(date, '%Y-%m') from sales order by 1").fetchall()]
CONTEXT = f"## The data\n\nFake sales of twelve stores, one row per store and per day, for the months {', '.join(MONTHS)}. Today is {TODAY.isoformat()}: the data end yesterday, {LAST_DAY}."
# The user of every session sees every store: a real server takes the rights from the authentication of the session
RIGHTS: dict[str, list[str]] | None = None


def now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def text(value: str) -> list[TextContent]:
    return [TextContent(type="text", text=value)]


def refused(message: str) -> ToolResult:
    return ToolResult(content=text(message), is_error=True)


# --- the results of query_data ---
#
# The name of a result is a hash of its query, normalized: the same question gives the same name. The server keeps the
# whole result, and the query. A shortcut of this example, whose data do not change while it runs: when the result is no longer in
# memory (another instance, a restart), show_dashboard computes it again from its query. With live data, a server
# refuses instead ("call query_data again"): the figures the model read would not be those drawn.

results: OrderedDict[str, dict] = OrderedDict()   # id -> entry { columns, rows, meta }
specs: OrderedDict[str, dict] = OrderedDict()     # id -> the normalized query


def remember(store: OrderedDict, key: str, value: Any, size: int) -> None:
    store[key] = value
    store.move_to_end(key)
    while len(store) > size:
        store.popitem(last=False)


def normalized(request: dict) -> dict:
    """The query of query_data as the server runs it: a SELECT checked by check_view (the SQL sqlglot writes), or a
    query of named measures with its keys sorted."""
    if request.get("sql"):
        return {"sql": check_view(request["sql"], tables=TABLES)["sql"]}
    spec = {"mode": "semantic", "metrics": list(request.get("measures") or [])}
    for key, name in (("dimensions", "by"), ("filters", "filters"), ("date_range", "period"), ("date_granularity", "time"), ("limit", "limit")):
        if request.get(name):
            spec[key] = request[name]
    sort = (request.get("sort") or "").split()
    if sort:
        spec["sort_by"] = sort[0]
        spec["sort_ascending"] = len(sort) < 2 or sort[1].lower() != "desc"
    return spec


def result_id(spec: dict) -> str:
    return "q_" + hashlib.sha256(json.dumps(spec, sort_keys=True, separators=(",", ":")).encode()).hexdigest()[:8]


def column_type(value: Any, declared: str | None = None) -> str:
    if declared:
        return declared
    if isinstance(value, bool) or value is None:
        return "text"
    if isinstance(value, (int, float)):
        return "number"
    return "date" if isinstance(value, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", value) else "text"


def compute(spec: dict) -> dict:
    """The whole result of a query: { columns, rows, meta }. Raises ValueError (a QueryError) to refuse it."""
    if "sql" in spec:
        cursor = connection.cursor().execute(f"select * from (\n{spec['sql']}\n) as result limit {MAX_ROWS + 1}")
        names = [column[0] for column in cursor.description]
        rows = [dict(zip(names, (plain(value) for value in row))) for row in cursor.fetchall()]
        columns = [{"name": name, "type": column_type(next((row[name] for row in rows if row[name] is not None), None))} for name in names]
        meta: dict[str, Any] = {"certified": False}
    else:
        answer = engine.query(spec, RIGHTS)
        rows, given = answer["rows"], answer["meta"]
        keys = [*([given["time_col"]] if given.get("time_col") else []), *spec.get("dimensions", [])]
        columns = [
            *({"name": name, "type": "date" if name == given.get("time_col") else "text", **({"label": given["labels"][name]} if name in given.get("labels", {}) else {})} for name in keys),
            *({"name": name, "type": "number", **({"label": given["labels"][name]} if name in given.get("labels", {}) else {}), **({"format": given["formats"][name]} if name in given.get("formats", {}) else {})} for name in spec["metrics"]),
        ]
        meta = {"certified": True}
    if len(rows) > MAX_ROWS:
        raise ValueError(f"The result has more than {MAX_ROWS} rows: aggregate more (fewer dimensions, a coarser time, a limit).")
    entry = {"columns": columns, "rows": rows, "meta": {**meta, "computed_at": now(), "row_count": len(rows)}}
    if len(json.dumps(entry, ensure_ascii=False)) > MAX_STATE_BYTES:
        raise ValueError(f"The result is more than {MAX_STATE_BYTES:,} characters: aggregate more (fewer dimensions, a coarser time, a limit), or ask for fewer columns.")
    return entry


def plain(value: Any) -> Any:
    if isinstance(value, datetime.datetime) and value.time() == datetime.time():
        return value.date().isoformat()
    if isinstance(value, (datetime.date, datetime.datetime)):
        return value.isoformat()
    if hasattr(value, "__float__") and not isinstance(value, (int, float, bool)):
        return float(value)
    return value


def totals(spec: dict) -> dict | None:
    """The measures over the whole selection, as the engine computes them (an average basket is not a sum)."""
    if "sql" in spec or not (spec.get("dimensions") or spec.get("date_granularity")):
        return None
    whole = {key: value for key, value in spec.items() if key not in ("dimensions", "date_granularity", "sort_by", "sort_ascending", "limit")}
    rows = engine.query(whole, RIGHTS)["rows"]
    return rows[0] if rows else None


def stored(result: str) -> dict | None:
    """The entry of a result: in memory, or computed again from its query (data that do not change, see above)."""
    if result in results:
        return results[result]
    if result in specs:
        remember(results, result, compute(specs[result]), MAX_RESULTS)
        return results[result]
    return None


# --- the MCP server ---

mcp = FastMCP(
    "bi-components-dashboards",
    version="1.0.0",
    instructions=(
        "To answer with figures: call bi_components_reference once, then query_data, write your answer from its extract, "
        "and draw the result with show_dashboard (table=\"q_...\"): frozen figures only. A live dashboard, of named "
        "measures, only when asked: a Claude artifact, saved with save_artifact only when the person asks."
    ),
)
READ_ONLY = ToolAnnotations(readOnlyHint=True)


@mcp.resource(
    RESOURCE_URI, name="dashboard", title="Dashboard",
    app=AppConfig(csp=ResourceCSP(resource_domains=resource_domains(SCRIPT, RESOURCES, versions=True)), prefers_border=False),
)
def dashboard_page() -> str:
    """The interface of the visuals of the conversation: it shows the result of show_dashboard, frozen figures with
    their rows. The look of the library (host_styles=False): layout.css and Inter, in the theme of the client."""
    return mcp_app_page(SCRIPT, resources=RESOURCES, host_styles=False, version=VERSION)


@mcp.tool(title="How to write a dashboard", annotations=READ_ONLY)
def bi_components_reference() -> str:
    """Read this before query_data and show_dashboard: the tags and attributes of BI Components, the measures and
    dimensions of the sales, what query_data may read, and the rules of the frame and of an artifact."""
    return reference_text(CAPABILITIES, context=CONTEXT, artifact=True, save_tool="save_artifact")


@mcp.tool(title="Read figures", annotations=READ_ONLY)
def query_data(
    measures: Annotated[list[str], Field(description="Named measures: revenue, tickets, basket")] = [],  # noqa: B006
    by: Annotated[list[str], Field(description="Dimensions: region, store")] = [],  # noqa: B006
    time: Annotated[str | None, Field(description="day, week, month, quarter or year: one row per period (a column date)")] = None,
    period: Annotated[list[str] | None, Field(description="[first day, last day], as YYYY-MM-DD")] = None,
    filters: Annotated[dict[str, Any] | None, Field(description='{dimension: value or [values]}, e.g. {"region": "North"}')] = None,
    sort: Annotated[str | None, Field(description='A measure or a dimension, then asc or desc: "revenue desc"')] = None,
    limit: Annotated[int | None, Field(description="The number of rows")] = None,
    sql: Annotated[str | None, Field(description="Instead of measures: one SELECT on the table sales (DuckDB), for what the measures cannot say")] = None,
) -> ToolResult:
    """Runs a query on the sales and gives you an extract of its result: the columns, at most 20 rows, the totals,
    the number of rows, and its name (q_ and 8 hexadecimal digits). Write your figures from this extract only. To
    draw the result, cite its name in show_dashboard: table="q_...", by and measure naming its columns."""
    request = {"measures": measures, "by": by, "time": time, "period": period, "filters": filters, "sort": sort, "limit": limit, "sql": sql}
    try:
        if sql and (measures or by or time or period or filters):
            raise ValueError("Give sql, or measures with by, time, period and filters: not both.")
        if not sql and not measures:
            raise ValueError("Give measures (revenue, tickets, basket), or sql: one SELECT on sales.")
        spec = normalized(request)
        entry = compute(spec)
        whole = totals(spec)
    except ValueError as error:
        return refused(f"query_data refused: {str(error)[:500]}")
    name = result_id(spec)
    remember(specs, name, spec, MAX_RESULTS * 10)
    remember(results, name, entry, MAX_RESULTS)
    extract = {
        "id": name,
        "columns": entry["columns"],
        "row_count": len(entry["rows"]),
        "rows": entry["rows"][:EXTRACT_ROWS],
        **({"totals": whole} if whole else {}),
        "computed_at": entry["meta"]["computed_at"],
    }
    more = f" The extract holds the first {EXTRACT_ROWS} of {len(entry['rows'])} rows." if len(entry["rows"]) > EXTRACT_ROWS else ""
    note = f'To draw it: show_dashboard with table="{name}", by and measure naming its columns.{more}'
    return ToolResult(content=text(f"{json.dumps(extract, ensure_ascii=False)}\n{note}"))


@mcp.tool(
    title="Show a dashboard", annotations=READ_ONLY,
    app=AppConfig(resource_uri=RESOURCE_URI, visibility=["model", "app"]),
)
def show_dashboard(
    html: Annotated[str, Field(description="The HTML of the dashboard: BI Components tags (call bi_components_reference first)")],
    title: Annotated[str | None, Field(description="A short title")] = None,
) -> ToolResult:
    """Shows frozen figures in the conversation: every tag cites a result of query_data (table="q_..."), whose rows
    the server keeps in the dashboard; no filter. A live dashboard (named measures, filters) is a Claude artifact,
    not this tool. When it answers with errors, fix them and call it again."""
    if not isinstance(html, str) or not html.strip() or len(html) > MAX_HTML:
        return refused(f"html must be the HTML of a dashboard, of at most {MAX_HTML} characters.")
    # Only the server writes the entries of state: any written in the HTML is removed, and said
    written = without_state(html)
    removed = written != html
    checked = validate_dashboard(written, setup="sandbox", capabilities=CAPABILITIES, measures=model, views=registry, frozen_only=True)
    problems = [*checked["errors"], *(warning for warning in checked["warnings"] if warning["code"] in MODEL_WARNINGS)]
    cited = cited_results(written)
    entries: dict[str, dict] = {}
    for result in cited:
        try:
            entry = stored(result)
        except ValueError as error:
            problems.append({"line": None, "message": f"{result}: {error}"})
            continue
        if entry is None:
            problems.append({"line": None, "message": f'table="{result}" is not a result of query_data on this server: call query_data, then cite the name it gives.'})
        else:
            entries[result] = entry
    if not problems:
        problems = result_problems(written, entries)
    if problems:
        lines = [f"line {problem['line']}: {problem['message']}" if problem.get("line") else problem["message"] for problem in problems]
        live = any(problem.get("code") in ("not-frozen", "frozen-filter") for problem in problems)
        hint = ("\nshow_dashboard shows frozen figures only: call query_data, then cite its result (table=\"q_...\"). "
                "For a live dashboard (named measures, filters), write a Claude artifact instead.") if live else ""
        return refused("The dashboard was not shown. Fix these errors and call show_dashboard again:\n" + "\n".join(lines) + hint)
    components = len(re.findall(r"<(score-card|[a-z]+-chart|data-table|inline-value)\b", written))
    summary = f"Dashboard{f' {json.dumps(str(title)[:200])}' if title else ''} shown: {components} component{'' if components == 1 else 's'}, its figures are those of {', '.join(cited)}, kept in it."
    if removed:
        summary += " The entries of state written in the HTML were removed: only the server writes them."
    # For the interface only: the model does not read the HTML again. The version of the library that checked it: the
    # interface shows it with that version, even once the library has changed
    shown = {"html": with_state(written, entries), "version": VERSION}
    size = len(json.dumps({"content": [{"type": "text", "text": summary}], "structuredContent": shown}, ensure_ascii=False))
    if size > MAX_SHOWN:
        return refused(f"The dashboard was not shown: its result would be {size:,} characters, more than {MAX_SHOWN:,}, which a client does not show. "
                       "Cite fewer results, or smaller ones: ask query_data for more aggregated figures (fewer dimensions, a coarser time, a limit).")
    return ToolResult(content=text(summary), structured_content=shown)


def answer_queries(queries: Any) -> dict[str, dict]:
    """The answers of a batch of queries of a live dashboard: { id: { rows, meta } | { error } }. run_queries (a
    Claude artifact) and /api/queries (a saved artifact) are this one function. Raises ValueError for a batch that
    is not one."""
    if not isinstance(queries, dict) or len(queries) > MAX_QUERIES:
        raise ValueError(f"queries must be an object of at most {MAX_QUERIES} queries")
    computed_at = now()

    # A view of the dashboard (source-view): its SQL comes with the query, as `view` (the page keeps it), and
    # views_engine checks it again at each run (check_view) before it runs
    answers = answer_batch(queries, lambda spec: engine.query(spec, RIGHTS), max_queries=MAX_QUERIES)["answers"]
    # The same limits as a result of query_data, and one for the whole batch: a page, not an export
    size = 0
    for name, answer in answers.items():
        if "rows" not in answer:
            continue
        answer["meta"] = {**answer["meta"], "computed_at": computed_at}
        if len(answer["rows"]) > MAX_ROWS:
            answers[name] = {"error": f"The result has more than {MAX_ROWS} rows: aggregate more (fewer dimensions, a coarser time, a limit)."}
            continue
        weight = len(json.dumps(answer, ensure_ascii=False, default=str))
        if weight > MAX_BYTES:
            answers[name] = {"error": f"The result is more than {MAX_BYTES // 1024} KB: aggregate more, or ask for fewer columns."}
        elif size + weight > MAX_BATCH_BYTES:
            answers[name] = {"error": f"The answers of this batch are more than {MAX_BATCH_BYTES // 1024} KB: fewer components, or more aggregated figures."}
        else:
            size += weight
    return answers


@mcp.tool(title="Run the queries of a dashboard", annotations=READ_ONLY)
def run_queries(
    queries: Annotated[dict[str, Any], Field(description="{ id: query }: the queries of the components of a dashboard")],
) -> ToolResult:
    """Called by the dashboards themselves (a Claude artifact), not by the model: to read figures, call
    query_data. Answers each query of a batch: structuredContent { answers: { id: { rows, meta } | { error } } }."""
    try:
        answers = answer_queries(queries)
    except ValueError as error:
        return refused(str(error))
    refused_count = sum(1 for answer in answers.values() if "error" in answer)
    return ToolResult(
        content=text(f"{len(answers) - refused_count} queries answered, {refused_count} refused."),
        structured_content={"answers": answers},
    )


# --- the artifacts saved in the application ---
#
# A seam: a real server keeps them in its database, with the same three methods. In memory here, as the results of
# query_data: lost when the server restarts (the online server runs one instance at most).


class ArtifactStore:
    """The versions of each artifact: { id, version, title, html, author, created_at }. Saving under the id of an
    artifact adds a version; the latest is the one shown."""

    def __init__(self, size: int = MAX_ARTIFACTS):
        self.size = size
        self.artifacts: OrderedDict[str, list[dict]] = OrderedDict()

    def save(self, *, title: str, html: str, author: str | None, artifact: str | None = None) -> dict:
        if artifact is None:
            artifact = secrets.token_hex(8)
            while artifact in self.artifacts:
                artifact = secrets.token_hex(8)
            versions: list[dict] = []
        elif artifact not in self.artifacts:
            raise KeyError(artifact)
        else:
            versions = self.artifacts[artifact]
        saved = {"id": artifact, "version": len(versions) + 1, "title": title, "html": html, "author": author, "created_at": now()}
        remember(self.artifacts, artifact, [*versions, saved], self.size)
        return saved

    def get(self, artifact: str, version: int | None = None) -> dict | None:
        versions = self.artifacts.get(artifact) or []
        if version is None:
            return versions[-1] if versions else None
        return versions[version - 1] if 0 < version <= len(versions) else None

    def versions(self, artifact: str) -> list[dict]:
        return list(self.artifacts.get(artifact) or [])


artifacts = ArtifactStore()


def author() -> str | None:
    """Who calls the tool, from the token of the session when the server checks one (OAuth); none in this example."""
    try:
        token = get_access_token()
    except Exception:  # noqa: BLE001 - no request, no authentication
        return None
    if token is None:
        return None
    claims = getattr(token, "claims", None) or {}
    return claims.get("email") or claims.get("sub") or getattr(token, "client_id", None)


def artifact_url(artifact: str) -> str:
    return f"{PUBLIC_URL}/artifacts/{artifact}"


@mcp.tool(
    title="Save an artifact in the application",
    annotations=ToolAnnotations(readOnlyHint=False, destructiveHint=False, idempotentHint=False, openWorldHint=False),
    app=AppConfig(visibility=["model"]),
)
def save_artifact(
    title: Annotated[str, Field(description="The title of the artifact")],
    html: Annotated[str, Field(description="The same HTML as the Claude artifact: its script line and its tags")],
    artifact: Annotated[str | None, Field(description="The id of an artifact saved before, to save a new version of it")] = None,
) -> ToolResult:
    """Call only when the person asks to save the artifact in the application, with the same HTML as the Claude
    artifact: a live dashboard (named measures, source-view, filters), no table="q_...". Saves a new artifact, or a
    new version of `artifact`, and gives its address in the application: structuredContent { id, version, url }."""
    title = str(title or "").strip()[:200]
    if not title:
        return refused("save_artifact needs a title.")
    if not isinstance(html, str) or not html.strip() or len(html) > MAX_HTML:
        return refused(f"html must be the HTML of the artifact, of at most {MAX_HTML} characters.")
    written = without_state(html)
    checked = validate_dashboard(written, setup="sandbox", capabilities=CAPABILITIES, measures=model, views=registry)
    problems = [*checked["errors"], *(warning for warning in checked["warnings"] if warning["code"] in MODEL_WARNINGS), *artifact_problems(written)]
    if problems:
        lines = [f"line {problem['line']}: {problem['message']}" if problem.get("line") else problem["message"] for problem in problems]
        return refused("The artifact was not saved. Fix these errors and call save_artifact again:\n" + "\n".join(lines))
    try:
        saved = artifacts.save(title=title, html=written, author=author(), artifact=artifact)
    except KeyError:
        return refused(f"No artifact {str(artifact)[:40]} was saved on this server: leave artifact out to save a new one.")
    url = artifact_url(saved["id"])
    return ToolResult(
        content=text(f"Artifact {json.dumps(title)} saved, version {saved['version']}: {url}"),
        structured_content={"id": saved["id"], "version": saved["version"], "url": url},
    )


# --- the ASGI app: the MCP endpoint, and the files of the library under it ---

mcp_app = mcp.http_app(path=MCP_PATH, stateless_http=True, json_response=True)
app = FastAPI(lifespan=mcp_app.lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.middleware("http")
async def no_trailing_slash(request, call_next):
    # The address of the endpoint with a slash at the end is the endpoint too: no redirect, whose address a proxy in
    # front of the server would get wrong
    if request.scope["path"] == f"{MCP_PATH}/":
        request.scope["path"] = MCP_PATH
    return await call_next(request)


@app.middleware("http")
async def library_headers(request, call_next):
    response = await call_next(request)
    # The interface imports bi-components-host.js as a module, from a frame of the client: it needs CORS
    if request.url.path.startswith(f"{MCP_PATH}/static/"):
        response.headers["Access-Control-Allow-Origin"] = "*"
    return response


@app.get("/health")
def health() -> dict:
    return {"ok": True}


@app.post(f"{MCP_PATH}/api/queries")
def api_queries(body: Annotated[dict[str, Any], Body()]) -> dict:
    """The queries of the page of a saved artifact (artifact.js), with the protocol of the source-api tag: the same
    function, engine and rights as run_queries. A real server takes the viewer from the session of the request."""
    try:
        return {"answers": answer_queries(body.get("queries"))}
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from None


# The page of a saved artifact is a Host, as every page of the examples that shows HTML written by a model: it shows
# the artifact in the sandboxed frame of embedDashboard (artifact.js), where the scripts of the model run, with no
# access to this origin, its cookies or its API, and answers the queries of the frame through /api/queries with the
# rights of whoever opens the page. The HTML of the artifact is data of the page (JSON), never its markup.
HOST_SCRIPT = HERE / "artifact.js"
# The policy of the Host page. Scripts: the files of this server, and inline scripts, which the page itself has
# none of: a frame whose document is given inline (srcdoc) inherits the policy of its parent, and the frame of
# embedDashboard runs the inline scripts of the dashboard (its own policy, buildCsp, keeps them from the network).
HOST_POLICY = "; ".join([
    "default-src 'none'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
    "font-src 'self' data:", "connect-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
])


def in_script(value: Any) -> str:
    """JSON in a <script type="application/json">: nothing in it can close the element or open a comment."""
    return json.dumps(value, ensure_ascii=False).replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")


def artifact_page(saved: dict, versions: int) -> str:
    """The Host page of a saved artifact: its title and version, and artifact.js, which shows the HTML (given as
    JSON) in the sandboxed frame of embedDashboard, and sends its queries to /api/queries."""
    title = html_text.escape(saved["title"])
    latest = saved["version"] == versions
    version = f"Version {saved['version']} of {versions}" + ("" if latest else f' · <a href="{MCP_PATH}/artifacts/{saved["id"]}">the latest</a>')
    data = {
        "title": saved["title"],
        "html": saved["html"],
        "queries": f"{MCP_PATH}/api/queries",
        "resources": [f"{MCP_PATH}/static/fonts/inter.css", f"{MCP_PATH}/static/fonts/{FONT_FILE}"],
    }
    return "\n".join([
        "<!doctype html>",
        '<html lang="en">',
        "<head>",
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        f"<title>{title}</title>",
        f'<link rel="stylesheet" href="{MCP_PATH}/static/fonts/inter.css">',
        "<style>",
        "body { margin: 0; font-family: var(--bic-font, system-ui, sans-serif); color: #1f2937; background: #fff; }",
        "header { padding: 16px 24px 8px; } h1 { margin: 0 0 4px; font-size: 1.25rem; } header p { margin: 0; color: #6b7280; font-size: 0.875rem; }",
        "#artifact { padding: 0 8px 16px; } #artifact iframe { width: 100%; border: 0; }",
        "</style>",
        f'<script type="module" src="{MCP_PATH}/artifact.js"></script>',
        "</head>",
        "<body>",
        "<header>",
        f"<h1>{title}</h1>",
        f'<p>{version} · saved {html_text.escape(saved["created_at"])}<span id="computed"></span></p>',
        "</header>",
        '<main id="artifact"></main>',
        f'<script type="application/json" id="artifact-data">{in_script(data)}</script>',
        "</body>",
        "</html>",
    ]) + "\n"


@app.get(f"{MCP_PATH}/artifacts/{{artifact}}")
def artifact_route(artifact: str, version: int | None = None) -> HTMLResponse:
    saved = artifacts.get(artifact, version)
    if saved is None:
        raise HTTPException(status_code=404, detail="No such artifact")
    page = artifact_page(saved, len(artifacts.versions(artifact)))
    return HTMLResponse(page, headers={"Content-Security-Policy": HOST_POLICY, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})


@app.get(f"{MCP_PATH}/artifact.js")
def artifact_script_route() -> FileResponse:
    return FileResponse(HOST_SCRIPT, media_type="text/javascript", headers={"Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff"})


@app.get(f"{MCP_PATH}/static/fonts/inter.css")
def font_stylesheet() -> Response:
    return Response(FONT_CSS, media_type="text/css", headers={"Cache-Control": "public, max-age=3600"})


app.mount(f"{MCP_PATH}/static/fonts", StaticFiles(directory=FONTS, check_dir=False), name="fonts")
app.mount(f"{MCP_PATH}/static", StaticFiles(directory=STATIC), name="static")
app.mount("/", mcp_app)
