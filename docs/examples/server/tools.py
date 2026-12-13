"""The MCP tools, written with FastMCP on the modules of the Python package, and `answer_queries`, the one function
that answers the queries of a live dashboard: run_queries (a Claude artifact), /api/queries (the page of a saved
artifact, the playground page) and nothing else.

- bi_components_reference (for the model): the tags, the measures and the rules;
- query_data (for the model): runs a query of named measures, or a SELECT checked by check_view, and gives the model
  an extract (at most 20 rows, the totals) and the name of the result, q_ and 8 hexadecimal digits. The whole result
  stays on the server (stores.py);
- show_dashboard (for the model): checks the HTML (validate_dashboard, frozen_only), then writes in it one entry of
  state per result it cites (table="q_..."): the visual shows those figures, now and when the conversation is
  reopened, with no query. Frozen figures only: a live dashboard is a Claude artifact;
- run_queries (for the artifacts, not the model): the queries of a live dashboard, checked and answered. Visible to
  the model, so that a Claude artifact (bi-components.js in a page of claude.ai) can call it: an artifact is not an
  MCP App, and does not see a tool kept for the app;
- save_artifact (for the model, when the person asks): keeps the HTML of a Claude artifact, as a version of an
  artifact. Its page, PUBLIC_URL/artifacts/{id}, is a Host (artifact_page.py).

Every tool reads only: the engine answers with the rights of the session (identity.py), and refuses what is not a
query of a component. Delete a tool by deleting its function below.
"""

from __future__ import annotations

import datetime
import hashlib
import json
import re
from typing import Annotated, Any, Callable

from bi_components import answer_batch, validate_dashboard
from bi_components.mcp_app import RESOURCE_URI, artifact_problems, library_version, mcp_app_page, reference_text, resource_domains, result_problems
from bi_components.state import cited_results, with_state, without_state
from fastmcp import FastMCP
from fastmcp.apps import AppConfig, ResourceCSP
from fastmcp.tools.base import ToolResult
from mcp.types import TextContent, ToolAnnotations
from pydantic import Field

from stores import now

MAX_ROWS = 2000                 # rows of a result of query_data, and of an answer of answer_queries
MAX_BYTES = 256 * 1024          # the size of one answer of answer_queries, as JSON
# A result of show_dashboard is at most this many characters (its text and structuredContent, as JSON): Claude never
# shows a widget whose tool result is more than about 150,000 (https://claude.com/docs/connectors/building/mcp-apps/
# troubleshooting.md). A result of query_data, which show_dashboard writes in it, is at most MAX_STATE_BYTES.
MAX_SHOWN = 120_000
MAX_STATE_BYTES = 100_000
EXTRACT_ROWS = 20               # the rows the model reads
MAX_HTML = 200_000
MAX_QUERIES = 100
MAX_BATCH_BYTES = 1024 * 1024   # the answers of one batch, as JSON
MODEL_WARNINGS = ("unknown-tag", "unknown-attribute", "external-resource", "no-component", "markdown-figure")
VERSION = library_version()     # the version of the library of this server: dist/ and the package are one build


def answer_queries(queries: Any, resolve: Callable[[dict], dict]) -> dict[str, dict]:
    """The answers of a batch of queries of a live dashboard, `{ id: query }` -> `{ id: { rows, meta } | { error } }`.
    `resolve(spec)` is the engine, with the rights of the viewer. A query refused does not refuse the others; the
    detail of an error that is not a refusal goes to the log, never to the page. Raises ValueError for a batch that
    is not one. A view of the dashboard (source-view) comes with its query (`view`), or as the token of the
    playground: the engine checks it again at each run (check_view) before it runs."""
    if not isinstance(queries, dict) or len(queries) > MAX_QUERIES:
        raise ValueError(f"queries must be an object of at most {MAX_QUERIES} queries")
    computed_at = now()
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
    return answers


# --- the results of query_data ---
#
# The name of a result is a hash of its query, normalized: the same question gives the same name. The server keeps the
# whole result, and the query. A shortcut of this example, whose data do not change while it runs: when the result is
# no longer in memory (another instance, a restart), show_dashboard computes it again from its query. With live data,
# a server refuses instead ("call query_data again"): the figures the model read would not be those drawn.


def normalized(engine: Any, request: dict) -> dict:
    """The query of query_data as the server runs it: a SELECT checked by the engine (the SQL sqlglot writes), or a
    query of named measures with its keys sorted."""
    if request.get("sql"):
        if not hasattr(engine, "check_select"):
            raise ValueError("This server answers named measures only: give measures, not sql.")
        return {"sql": engine.check_select(request["sql"])}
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


def column_type(value: Any) -> str:
    if isinstance(value, bool) or value is None:
        return "text"
    if isinstance(value, (int, float)):
        return "number"
    return "date" if isinstance(value, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", value) else "text"


def compute(engine: Any, spec: dict, rights: dict | None) -> dict:
    """The whole result of a query: { columns, rows, meta }. Raises ValueError (a QueryError) to refuse it."""
    if "sql" in spec:
        names, found = engine.select(spec["sql"])
        rows = [dict(zip(names, (plain(value) for value in row))) for row in found]
        columns = [{"name": name, "type": column_type(next((row[name] for row in rows if row[name] is not None), None))} for name in names]
        meta: dict[str, Any] = {"certified": False}
    else:
        answer = engine.query(spec, rights)
        rows, given = answer["rows"], answer["meta"]
        keys = [*([given["time_col"]] if given.get("time_col") else []), *spec.get("dimensions", [])]
        labels, formats = given.get("labels", {}), given.get("formats", {})
        columns = [
            *({"name": name, "type": "date" if name == given.get("time_col") else "text", **({"label": labels[name]} if name in labels else {})} for name in keys),
            *({"name": name, "type": "number", **({"label": labels[name]} if name in labels else {}), **({"format": formats[name]} if name in formats else {})} for name in spec["metrics"]),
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


def totals(engine: Any, spec: dict, rights: dict | None) -> dict | None:
    """The measures over the whole selection, as the engine computes them (an average basket is not a sum)."""
    if "sql" in spec or not (spec.get("dimensions") or spec.get("date_granularity")):
        return None
    whole = {key: value for key, value in spec.items() if key not in ("dimensions", "date_granularity", "sort_by", "sort_ascending", "limit")}
    rows = engine.query(whole, rights)["rows"]
    return rows[0] if rows else None


def text(value: str) -> list[TextContent]:
    return [TextContent(type="text", text=value)]


def refused(message: str) -> ToolResult:
    return ToolResult(content=text(message), is_error=True)


def problem_lines(problems: list[dict]) -> list[str]:
    return [f"line {problem['line']}: {problem['message']}" if problem.get("line") else problem["message"] for problem in problems]


def mcp_server(*, engine: Any, results: Any, artifacts: Any, identity: Any, public_url: str, context: str = "",
               artifact_url: Callable[[Any], str] | None = None) -> FastMCP:
    """The MCP server: its tools and the ui:// resource of its interface, on `engine`, keeping the results of
    query_data in `results` and the saved artifacts in `artifacts` (an ArtifactStore of bi_components, stores.py). `public_url` is the public address of
    the MCP endpoint: the interface loads the library from PUBLIC_URL/static/. `context` tells the model the data.
    `artifact_url(saved)`: the address save_artifact gives for a saved artifact, PUBLIC_URL/artifacts/{id} by default
    (the playground gives its own page: playground.py)."""
    script = f"{public_url}/static/bi-components-host.js"
    measures = getattr(engine, "measures", None)
    views = getattr(engine, "registry", None)
    # What a refusal of query_data says of the data: the names the engine declares, and the tables its SQL may read
    dictionary = engine.capabilities.get("dictionary") or {}
    measure_names = ", ".join(item["name"] for item in dictionary.get("measures", [])[:12])
    tables = ", ".join((engine.capabilities.get("views") or {}).get("tables", {})) or "no table"

    def stored(result: str) -> dict | None:
        """The entry of a result: in memory, or computed again from its query (data that do not change, see above)."""
        entry = results.get(result)
        if entry is None and results.spec(result) is not None:
            entry = compute(engine, results.spec(result), identity.session_rights())
            results.save(result, results.spec(result), entry)
        return entry

    mcp = FastMCP(
        "bi-components-dashboards",
        version="1.0.0",
        instructions=(
            "To answer with figures: call bi_components_reference once, then query_data, write your answer from its extract, "
            "and draw the result with show_dashboard (table=\"q_...\"): frozen figures only. A live dashboard, of named "
            "measures, only when asked: a Claude artifact, saved with save_artifact only when the person asks."
        ),
    )
    read_only = ToolAnnotations(readOnlyHint=True)

    @mcp.resource(
        RESOURCE_URI, name="dashboard", title="Dashboard",
        app=AppConfig(csp=ResourceCSP(resource_domains=resource_domains(script, versions=True)), prefers_border=False),
    )
    def dashboard_page() -> str:
        """The interface of the visuals of the conversation: it shows the result of show_dashboard, frozen figures with
        their rows. The look of the library (host_styles=False): layout.css and Inter, in the theme of the client."""
        return mcp_app_page(script, host_styles=False, version=VERSION)

    @mcp.tool(title="How to write a dashboard", annotations=read_only)
    def bi_components_reference() -> str:
        """Read this before query_data and show_dashboard: the tags and attributes of BI Components, the measures and
        dimensions of the data, what query_data may read, and the rules of the frame and of an artifact."""
        return reference_text(engine.capabilities, context=context, artifact=True, save_tool="save_artifact")

    @mcp.tool(title="Read figures", annotations=read_only)
    def query_data(
        measures: Annotated[list[str], Field(description="Named measures, as bi_components_reference lists them")] = [],  # noqa: B006
        by: Annotated[list[str], Field(description="Dimensions, as bi_components_reference lists them")] = [],  # noqa: B006
        time: Annotated[str | None, Field(description="day, week, month, quarter or year: one row per period (a column date)")] = None,
        period: Annotated[list[str] | None, Field(description="[first day, last day], as YYYY-MM-DD")] = None,
        filters: Annotated[dict[str, Any] | None, Field(description="{dimension: value or [values]}")] = None,
        sort: Annotated[str | None, Field(description='A measure or a dimension, then asc or desc: "revenue desc"')] = None,
        limit: Annotated[int | None, Field(description="The number of rows")] = None,
        sql: Annotated[str | None, Field(description="Instead of measures: one SELECT (DuckDB) on the tables bi_components_reference lists, for what the measures cannot say")] = None,
    ) -> ToolResult:
        """Runs a query on the data and gives you an extract of its result: the columns, at most 20 rows, the totals,
        the number of rows, and its name (q_ and 8 hexadecimal digits). Write your figures from this extract only. To
        draw the result, cite its name in show_dashboard: table="q_...", by and measure naming its columns."""
        request = {"measures": measures, "by": by, "time": time, "period": period, "filters": filters, "sort": sort, "limit": limit, "sql": sql}
        rights = identity.session_rights()
        try:
            if sql and (measures or by or time or period or filters):
                raise ValueError("Give sql, or measures with by, time, period and filters: not both.")
            if not sql and not measures:
                raise ValueError(f"Give measures ({measure_names}), or sql: one SELECT on {tables}.")
            spec = normalized(engine, request)
            entry = compute(engine, spec, rights)
            whole = totals(engine, spec, rights)
        except ValueError as error:
            return refused(f"query_data refused: {str(error)[:500]}")
        name = result_id(spec)
        results.save(name, spec, entry)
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
        title="Show a dashboard", annotations=read_only,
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
        checked = validate_dashboard(written, setup="sandbox", capabilities=engine.capabilities, measures=measures, views=views, frozen_only=True, figures=True)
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
            live = any(problem.get("code") in ("not-frozen", "frozen-filter") for problem in problems)
            hint = ("\nshow_dashboard shows frozen figures only: call query_data, then cite its result (table=\"q_...\"). "
                    "For a live dashboard (named measures, filters), write a Claude artifact instead.") if live else ""
            return refused("The dashboard was not shown. Fix these errors and call show_dashboard again:\n" + "\n".join(problem_lines(problems)) + hint)
        components = len(re.findall(r"<(score-card|[a-z]+-chart|data-table|bi-value)\b", written))
        summary = f"Dashboard{f' {json.dumps(str(title)[:200])}' if title else ''} shown: {components} component{'' if components == 1 else 's'}, its figures are those of {', '.join(cited)}, kept in it."
        if removed:
            summary += " The entries of state written in the HTML were removed: only the server writes them."
        # For the interface only: the model does not read the HTML again. The version of the library that checked it:
        # the interface shows it with that version, even once the library has changed
        shown = {"html": with_state(written, entries), "version": VERSION}
        size = len(json.dumps({"content": [{"type": "text", "text": summary}], "structuredContent": shown}, ensure_ascii=False))
        if size > MAX_SHOWN:
            return refused(f"The dashboard was not shown: its result would be {size:,} characters, more than {MAX_SHOWN:,}, which a client does not show. "
                           "Cite fewer results, or smaller ones: ask query_data for more aggregated figures (fewer dimensions, a coarser time, a limit).")
        return ToolResult(content=text(summary), structured_content=shown)

    @mcp.tool(title="Run the queries of a dashboard", annotations=read_only)
    def run_queries(
        queries: Annotated[dict[str, Any], Field(description="{ id: query }: the queries of the components of a dashboard")],
    ) -> ToolResult:
        """Called by the dashboards themselves (a Claude artifact), not by the model: to read figures, call
        query_data. Answers each query of a batch: structuredContent { answers: { id: { rows, meta } | { error } } }."""
        rights = identity.session_rights()
        try:
            answers = answer_queries(queries, lambda spec: engine.query(spec, rights))
        except ValueError as error:
            return refused(str(error))
        refused_count = sum(1 for answer in answers.values() if "error" in answer)
        return ToolResult(
            content=text(f"{len(answers) - refused_count} queries answered, {refused_count} refused."),
            structured_content={"answers": answers},
        )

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
        checked = validate_dashboard(written, setup="sandbox", capabilities=engine.capabilities, measures=measures, views=views, figures=True)
        problems = [*checked["errors"], *(warning for warning in checked["warnings"] if warning["code"] in MODEL_WARNINGS), *artifact_problems(written)]
        if problems:
            return refused("The artifact was not saved. Fix these errors and call save_artifact again:\n" + "\n".join(problem_lines(problems)))
        try:
            known = artifact is None or artifacts.get(artifact) is not None
        except ValueError:  # not an id
            known = False
        if not known:
            return refused(f"No artifact {str(artifact)[:40]} was saved on this server: leave artifact out to save a new one.")
        saved = artifacts.save(written, title=title, author=identity.author(), artifact_id=artifact)
        url = artifact_url(saved) if artifact_url else f"{public_url}/artifacts/{saved.id}"
        # What each output of the dashboard simplifies (a chart drawn as text bars in Google Chat...): saved all the
        # same, told to the model so that it can say so or choose another component
        notes = problem_lines([warning for warning in checked["warnings"] if warning.get("output")])
        return ToolResult(
            content=text(f"Artifact {json.dumps(title)} saved, version {saved.version}: {url}"
                         + ("\nOutputs:\n" + "\n".join(notes) if notes else "")),
            structured_content={"id": saved.id, "version": saved.version, "url": url},
        )

    return mcp
