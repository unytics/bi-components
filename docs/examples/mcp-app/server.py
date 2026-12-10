"""An MCP server whose answers are dashboards, drawn in the conversation by clients of MCP Apps (Claude, ChatGPT...).

    pip install -r requirements.txt          # from this folder, with dist/ built at the root (npm run build)
    uvicorn server:app --port 8080            # http://localhost:8080/mcp

Four tools, written with FastMCP on the modules of the Python package:
- bi_components_reference (for the model): the tags, the measures and the rules;
- query_data (for the model): runs a query of named measures, or a SELECT checked by check_view, and gives the model
  an extract (at most 20 rows, the totals) and the name of the result, q_ and 8 hexadecimal digits. The whole result
  stays on the server;
- show_dashboard (for the model): checks the HTML (validate_dashboard), then writes in it one entry of state per
  result it cites (table="q_..."): the visual shows those figures, now and when the conversation is reopened, with
  no query. A dashboard of measures only is live: its interface asks run_queries;
- run_queries (for the dashboards, not the model): the queries of a live dashboard, checked and answered
  (answer_batch). Visible to the model too, so that a Claude artifact with source-claude-mcp can call it: an
  artifact is not an MCP App, and does not see a tool kept for the app.

One ASGI app serves the MCP endpoint and, under it, the files of the library the interface loads (dist/: built in
the image, no Node.js when it runs), and Inter, the font of the playground. The dashboards look as in the playground:
layout.css and that font, in the light or dark theme of the client, not its colours. The data:
docs/examples/data/sales.csv, fake sales that never change, in DuckDB.

PUBLIC_URL is the public address of the MCP endpoint (http://localhost:8080/mcp by default): its path is where the
endpoint is served, and the interface loads PUBLIC_URL/static/bi-components-host.js from there.
"""

from __future__ import annotations

import datetime
import hashlib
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
from fastapi import FastAPI, Response
from fastapi.staticfiles import StaticFiles
from fastmcp import FastMCP
from fastmcp.apps import AppConfig, ResourceCSP
from fastmcp.tools.base import ToolResult
from mcp.types import TextContent, ToolAnnotations
from pydantic import Field

from bi_components import answer_batch, load_measures, validate_dashboard
from bi_components.mcp_app import RESOURCE_URI, mcp_app_page, reference_text, resource_domains, result_problems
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

MAX_ROWS = 2000                 # rows of a result of query_data
MAX_BYTES = 256 * 1024          # its size, as JSON
EXTRACT_ROWS = 20               # the rows the model reads
MAX_HTML = 200_000
MAX_QUERIES = 100
MAX_BATCH_BYTES = 1024 * 1024   # the answers of one call of run_queries, as JSON
MAX_RESULTS = 200               # results kept in memory (their specs: ten times more)
MODEL_WARNINGS = ("unknown-tag", "unknown-attribute", "external-resource", "no-component")

# --- the data and the engine ---

connection = duckdb.connect(":memory:")
connection.execute("create table sales as select * from read_csv(?, header = true, columns = {'date': 'DATE', 'region': 'VARCHAR', 'store': 'VARCHAR', 'revenue': 'BIGINT', 'tickets': 'BIGINT'})", [str(DATA / "sales.csv")])
TABLES = {"sales": [row[0] for row in connection.execute("select column_name from information_schema.columns where table_name = 'sales' order by ordinal_position").fetchall()]}
model = load_measures(DATA / "sales_measures.json")
# No signature in this version: the registry checks the SQL of a view (check_view) at each run, and its secret only
# lives as long as the process. Nothing signed leaves the server.
registry = ViewRegistry(TABLES, secret=secrets.token_hex(32), describe=duckdb_describe(connection))
engine = views_engine(model.duckdb(connection, max_limit=MAX_ROWS + 1), connection, registry, max_limit=MAX_ROWS + 1)
CAPABILITIES = engine.capabilities
LAST_DAY = connection.execute("select max(date) from sales").fetchone()[0].isoformat()
MONTHS = [row[0] for row in connection.execute("select distinct strftime(date, '%Y-%m') from sales order by 1").fetchall()]
CONTEXT = f"## The data\n\nFake sales of twelve stores, one row per store and per day, for the months {', '.join(MONTHS)}. Today is {LAST_DAY}, the last day of the data, which never changes."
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
# whole result, and the query. A shortcut of this example, whose data never changes: when the result is no longer in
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
    if len(json.dumps(entry, ensure_ascii=False)) > MAX_BYTES:
        raise ValueError(f"The result is more than {MAX_BYTES // 1024} KB: aggregate more, or ask for fewer columns.")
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
    """The entry of a result: in memory, or computed again from its query (data that never changes, see above)."""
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
        "and draw the result with show_dashboard (table=\"q_...\"). A live dashboard, of named measures, only when asked."
    ),
)
READ_ONLY = ToolAnnotations(readOnlyHint=True)


@mcp.resource(
    RESOURCE_URI, name="dashboard", title="Dashboard",
    app=AppConfig(csp=ResourceCSP(resource_domains=resource_domains(SCRIPT, RESOURCES)), prefers_border=False),
)
def dashboard_page() -> str:
    """The interface of the dashboards: it shows the result of show_dashboard, and asks run_queries for live data.
    The look of the library (host_styles=False): layout.css and Inter, in the theme of the client."""
    return mcp_app_page(SCRIPT, resources=RESOURCES, host_styles=False)


@mcp.tool(title="How to write a dashboard", annotations=READ_ONLY)
def bi_components_reference() -> str:
    """Read this before query_data and show_dashboard: the tags and attributes of BI Components, the measures and
    dimensions of the sales, what query_data may read, and the rules of the frame."""
    return reference_text(CAPABILITIES, context=CONTEXT, artifact=True)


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
    """Shows a dashboard in the conversation. A tag with table="q_..." draws a result of query_data, whose rows the
    server keeps in the dashboard; a dashboard of named measures only is live. When it answers with errors, fix
    them and call it again."""
    if not isinstance(html, str) or not html.strip() or len(html) > MAX_HTML:
        return refused(f"html must be the HTML of a dashboard, of at most {MAX_HTML} characters.")
    # Only the server writes the entries of state: any written in the HTML is removed, and said
    written = without_state(html)
    removed = written != html
    checked = validate_dashboard(written, setup="sandbox", capabilities=CAPABILITIES, measures=model, views=registry)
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
        return refused("The dashboard was not shown. Fix these errors and call show_dashboard again:\n" + "\n".join(lines))
    components = len(re.findall(r"<(score-card|[a-z]+-chart|data-table|value-filter|option-filter|period-filter|inline-value|metrics-explorer)\b", written))
    kind = f"its figures are those of {', '.join(cited)}, kept in it" if cited else "a live dashboard: it queries the engine when it is shown"
    summary = f"Dashboard{f' {json.dumps(str(title)[:200])}' if title else ''} shown: {components} component{'' if components == 1 else 's'}, {kind}."
    if removed:
        summary += " The entries of state written in the HTML were removed: only the server writes them."
    # For the interface only: the model does not read the HTML again
    return ToolResult(content=text(summary), structured_content={"html": with_state(written, entries)})


@mcp.tool(
    title="Run the queries of a dashboard", annotations=READ_ONLY,
    app=AppConfig(resource_uri=RESOURCE_URI, visibility=["model", "app"]),
)
def run_queries(
    queries: Annotated[dict[str, Any], Field(description="{ id: query }: the queries of the components of a dashboard")],
) -> ToolResult:
    """Called by the dashboards themselves (the interface of show_dashboard, or a Claude artifact with
    source-claude-mcp), not by the model: to read figures, call query_data. Answers each query of a batch:
    structuredContent { answers: { id: { rows, meta } | { error } } }."""
    if not isinstance(queries, dict) or len(queries) > MAX_QUERIES:
        return refused(f"queries must be an object of at most {MAX_QUERIES} queries")
    computed_at = now()

    def resolve(spec: Any) -> Any:
        # A view of the dashboard (source-view): its SQL comes with the query (the interface keeps it, never the frame),
        # and is checked again at each run (check_view) before it runs
        if isinstance(spec, dict) and spec.get("mode") == "table" and isinstance(spec.get("view"), dict):
            view = spec["view"]
            token = registry.register([{"name": spec.get("table"), "sql": view.get("sql"), "date_column": view.get("date_column")}])
            return engine.query({key: value for key, value in spec.items() if key != "view"}, RIGHTS, views=token)
        return engine.query(spec, RIGHTS)

    answers = answer_batch(queries, resolve, max_queries=MAX_QUERIES)["answers"]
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
    refused_count = sum(1 for answer in answers.values() if "error" in answer)
    return ToolResult(
        content=text(f"{len(answers) - refused_count} queries answered, {refused_count} refused."),
        structured_content={"answers": answers},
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


@app.get(f"{MCP_PATH}/static/fonts/inter.css")
def font_stylesheet() -> Response:
    return Response(FONT_CSS, media_type="text/css", headers={"Cache-Control": "public, max-age=3600"})


app.mount(f"{MCP_PATH}/static/fonts", StaticFiles(directory=FONTS, check_dir=False), name="fonts")
app.mount(f"{MCP_PATH}/static", StaticFiles(directory=STATIC), name="static")
app.mount("/", mcp_app)
