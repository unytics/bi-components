"""An MCP server whose answers are dashboards, with FastMCP: `pip install "bi-components[mcp]"`.

    from bi_components.mcp import create_mcp_server

    def caller(request):                        # the HTTP request of the tool call (None in stdio)
        user = request.user                     # as the OAuth token of the session sets it
        return Caller(user=user.email, rights=rights_of(user), artifacts=artifact_store_for(user))

    mcp = create_mcp_server(engine, caller=caller, tools=[*DEFAULT_TOOLS, "save_artifact"],
                            artifact_url=lambda saved: f"https://example.com/artifacts/{saved.id}")
    app = mcp.http_app(path="/mcp", stateless_http=True, json_response=True)   # an ASGI app

The tools, which `bi_components_reference` teaches to the model by these names:

- `bi_components_reference` (the model): the tags, the measures and dimensions of the engine, the rules;
- `query_data` (the model): a query of named measures, or one SELECT the engine checks; the model reads an extract
  (`ToolLimits.extract_rows` rows, the totals) and the name of the result, `q_` and 8 hexadecimal digits: a
  signature of the query and of the rights of the caller, with the key of the server (`result_secret`). The whole
  result stays on the server, in a `ResultStore`, bound to those rights. With `compare` (year, month, previous, or a
  comparison of the engine), the engine compares the period: its `<m>_prev` and `<m>_variation` are kept with their
  roles, never recomputed;
- `show_dashboard` (the model, and the interface of the MCP App): checks the HTML (`Artifact.validate`, frozen
  figures only), then writes in it one entry of state per result it cites: the visual shows those figures, with no
  query, now and when the conversation is reopened;
- `run_queries` (the dashboards of Claude artifacts, not the model): the queries of a live dashboard, answered by
  `engine.answer` with the `limits`;
- `save_artifact` (the model, only when the person asks), when named in `tools`: keeps the HTML of a Claude artifact,
  or a new version of an artifact, in the store of the caller (`Caller.artifacts`), and gives its address
  (`artifact_url`);
- `get_skill` (the model), when named in `tools`: the markdown of a skill of the caller (`Caller.skills`,
  `bi_components.skills`), a document that teaches a kind of analysis, by id; without an id, the list of their skills;
- `save_skill` (the model, when the person asks), when named in `tools`: keeps a skill in the store of the caller;
- the tools of the host (`host_tools`, `HostTool`): each called with the arguments the model gives and the caller;

and the `ui://` resource of the interface (`_mcp_app_page`). Every tool reads `caller(request)` once (a `Caller`, see
`bi_components.caller`: who calls, their rights, their stores), and reads data with `caller.rights`, handed to the
engine as they are; a result of query_data is shown only to a caller whose rights have the
same key (`engine.rights_key(rights)`): another caller who cites its name gets "not a result of query_data". The
engine is an `Engine` (one of this package, or yours with `query(spec, *, rights, options=None)` and `capabilities()`,
and `rights_key(rights)` when its rights are not a dict; see `docs/examples/server/engines/`); when it implements
`Engine.check_select(sql)` and `Engine.select(sql, *, rights)`, `query_data` also takes a SELECT. A dashboard is
checked by `Artifact(html=html).validate(engine)`. The tools are synchronous: FastMCP runs them in a thread.

The server is a `FastMCP`: choose its tools (`tools=`), add those of your application (`host_tools=`: they get the
caller, as these do), and keep the artifacts and skills where you choose (the stores of `Caller`). What a store
refuses (`Forbidden`, `NotFound`, `Invalid`) is told to the model, which can react: save a copy of an artifact it may
not write. Any other failure goes to the log, never to the model.
"""

from __future__ import annotations

import datetime
import hashlib
import logging
import hmac
import json
import secrets
import weakref
import re
from dataclasses import asdict, dataclass, replace
from typing import Annotated, Any, Callable, Iterable

try:
    from fastmcp import FastMCP
    from fastmcp.apps import AppConfig, ResourceCSP
    from fastmcp.server.middleware import Middleware
    from fastmcp.tools.base import Tool, ToolResult
    from mcp.types import TextContent, ToolAnnotations
    from pydantic import Field
except ImportError as error:  # pragma: no cover - the extra is not installed
    raise ImportError('bi_components.mcp needs FastMCP: pip install "bi-components[mcp]"') from error

from .answer import DATE, check_answer
from ._attributes import COMPARISONS
from .contract import CONTRACT
from .errors import QueryError
from ._rights import rights_key
from .batch import Limits
from .engine import Engine
from ._mcp_app import RESOURCE_URI, _artifact_problems, _library_version, _mcp_app_page, _reference_text, _resource_domains, _result_problems
from ._state import _cited_results, _with_state, _without_state
from .caller import Caller
from .origin import _serving
from .errors import ArtifactError, BIComponentsError, Forbidden, NotFound, SkillError
from .skills import Skill, skill_lines, skills_instructions
from .store import Artifact, MemoryResultStore, ResultStore, _now

__all__ = ["create_mcp_server", "caller_instructions", "HostTool", "ToolLimits", "TOOLS", "DEFAULT_TOOLS", "SKILL_TOOLS",
           "INSTRUCTIONS", "TOOL_WARNINGS"]

log = logging.getLogger("bi_components")

TOOLS = ("bi_components_reference", "query_data", "show_dashboard", "run_queries", "save_artifact", "get_skill", "save_skill")
# The tools of a server by default: those that read data, which need no store
DEFAULT_TOOLS = ("bi_components_reference", "query_data", "show_dashboard", "run_queries")
# The tools a model calls: run_queries is for the dashboards themselves (a Claude artifact)
MODEL_TOOLS = ("bi_components_reference", "query_data", "show_dashboard", "save_artifact")
# The tools of the skills (the store of the caller: `Caller.skills`)
SKILL_TOOLS = ("get_skill", "save_skill")
INSTRUCTIONS = (
    "To answer with figures: call bi_components_reference once, then query_data, write your answer from its extract, "
    "and draw the result with show_dashboard (table=\"q_...\"): frozen figures only. For a change against a previous "
    "period, give query_data compare and cite its m_variation as it is: never compare two results yourself. A live "
    "dashboard, of named measures, only when asked: a Claude artifact, saved with save_artifact only when the person asks."
)
# The warnings of the validator a tool refuses a dashboard for (`bi_components.prompt.MODEL_WARNINGS`, and two more)
TOOL_WARNINGS = ("unknown-tag", "unknown-attribute", "external-resource", "no-component", "markdown-figure")


@dataclass(frozen=True)
class ToolLimits(Limits):
    """The `Limits` of `Engine.answer` (`max_rows` also bounds a result of `query_data`), and those of the tools:

    - `max_html`: the characters of the HTML given to show_dashboard and save_artifact;
    - `max_shown`: the characters of a result of show_dashboard (its text and structuredContent, as JSON). Claude
      shows no widget whose tool result is more than about 150,000;
    - `max_state_bytes`: the characters of one result of query_data, which show_dashboard writes in the dashboard;
    - `extract_rows`: the rows of a result the model reads.
    Extension points: none (a value)."""

    max_html: int = 200_000
    max_shown: int = 120_000
    max_state_bytes: int = 100_000
    extract_rows: int = 20


@dataclass(frozen=True)
class HostTool:
    """A tool of the host, which the server registers next to its own (`host_tools=`):

    - `name`, `description` (what the model reads to choose it) and `input_schema`, the JSON Schema of its arguments
      (an object);
    - `run(arguments, *, caller)`: synchronous, run in a thread, with the arguments the model gives (a dict, as they
      come: check them) and the `Caller` of the request, the same object the tools of the package get. It returns a
      text, or a JSON object (a dict: the model reads it as JSON, and it is the structuredContent of the result);
    - `title`, and `read_only` (True: the tool changes nothing).
    An exception of the package (`BIComponentsError`: `Forbidden`, `NotFound`, `QueryError`...) or a `ValueError` is
    told to the model, its message as it is; any other goes to the log, and the model is told the tool failed.
    Extension points: none (a value); `run` is yours."""

    name: str
    description: str
    input_schema: dict
    run: Callable[..., Any]
    title: str | None = None
    read_only: bool = False

    def __post_init__(self) -> None:
        if not isinstance(self.name, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", self.name):
            raise ValueError("The name of a tool is 1 to 64 letters, digits, '_' and '-'")
        if not isinstance(self.description, str) or not self.description.strip():
            raise ValueError(f"The tool {self.name} needs a description: the model reads it to choose the tool")
        if not isinstance(self.input_schema, dict) or self.input_schema.get("type") != "object":
            raise ValueError(f"The input_schema of {self.name} is a JSON Schema of an object: {{\"type\": \"object\", \"properties\": ...}}")
        if not callable(self.run):
            raise TypeError(f"run of {self.name} is a function run(arguments, *, caller)")


def _caller_of(caller: Callable[[Any], Caller]) -> Callable[[], Caller]:
    """The caller of the tool being called: `caller(request)`, the HTTP request of the call (None outside HTTP: stdio,
    the in-memory client of `Agent`). Called once per tool call."""
    from fastmcp.server.dependencies import get_http_request

    def current() -> Caller:
        try:
            request = get_http_request()
        except RuntimeError:  # no HTTP request: stdio, or the in-memory client of Agent
            request = None
        found = caller(request)
        if not isinstance(found, Caller):
            raise TypeError(f"caller(request) returns a Caller(rights=..., user=..., artifacts=..., skills=...), not {type(found).__name__}")
        return found
    return current


# --- the results of query_data ---
#
# The name of a result is a signature (HMAC) of its query, normalized, and of the key of the rights of the caller
# (`engine.rights_key`), with the key of the server: the same question by the same viewer gives the same name,
# another viewer gets another name, and nobody can write the name of a result they did not ask. The store keeps the
# whole result with the key of its rights (never the rights), and the query. When the result is no longer kept
# (another instance, a restart), show_dashboard computes it again from its query with the rights of the caller, only
# when the name is the signature of that query with the key of those rights: right
# for data that do not change while the server runs. With live data, give a ResultStore that keeps the results as
# long as a conversation, shared by the instances (which then share result_secret).


def _comparisons(capabilities: Any) -> list[dict]:
    """The comparisons an engine declares (`capabilities().comparisons`), each as `{name, label?, description?}`."""
    found = capabilities.get("comparisons") if isinstance(capabilities, dict) else None
    items = [item if isinstance(item, dict) else {"name": item} for item in found or []] if isinstance(found, list) else []
    return [item for item in items if isinstance(item.get("name"), str)]


def _compare_words(comparisons: list[dict]) -> list[str]:
    """What query_data(compare=...) takes for these comparisons, as the `compare` attribute of the tags: year, month
    and previous for yoy, mom and prev_period, the name of any other one (yoy_364, a comparison of the engine)."""
    words = {method: word for word, method in COMPARISONS.items()}
    return list(dict.fromkeys(words.get(item["name"], item["name"]) for item in comparisons))


def _comparison_method(compare: Any, comparisons: list[dict]) -> str:
    """The `period_comparison_method` of query_data(compare=...): a word of the `compare` attribute (year, month,
    previous) or the name of a comparison the engine declares, as the tags take them. Raises QueryError, with the
    accepted values, for one the engine does not offer."""
    word = compare.strip() if isinstance(compare, str) else ""
    method = COMPARISONS.get(word, word)
    if method and method in [item["name"] for item in comparisons]:
        return method
    accepted = _compare_words(comparisons)
    shown = json.dumps(compare, ensure_ascii=False, default=str)[:60]
    if not accepted:
        raise QueryError(f"compare={shown}: this engine compares no period. Leave compare out.")
    raise QueryError(f"compare={shown} is not a comparison of this engine. Write one of: {', '.join(accepted)}.")


def _sort_text(value: Any) -> str:
    """The sort of query_data, without the quotes a model may put around it: "\"revenue desc\"" is revenue desc."""
    text = str(value or "").strip()
    while len(text) >= 2 and text[0] == text[-1] and text[0] in "\"'":
        text = text[1:-1].strip()
    return text


def _normalized(engine: Any, request: dict, comparisons: list[dict] | None = None) -> dict:
    """The query of query_data as the server runs it: a SELECT checked by the engine, or a query of named measures.
    `comparisons`: those the engine declares (`_comparisons(engine.capabilities())` by default), which `compare` names."""
    if request.get("sql"):
        check = getattr(engine, "check_select", None)
        try:
            if check is None:
                raise NotImplementedError
            return {"sql": check(request["sql"])}
        except NotImplementedError:
            raise QueryError("This server answers named measures only: give measures, not sql.") from None
    spec = {"contract": CONTRACT, "mode": "semantic", "measures": list(request.get("measures") or [])}
    for key, name in (("dimensions", "by"), ("filters", "filters"), ("date_range", "period"), ("date_granularity", "time"), ("limit", "limit")):
        if request.get(name):
            spec[key] = request[name]
    if request.get("compare"):
        if comparisons is None:
            comparisons = _comparisons(engine.capabilities())
        spec["period_comparison_method"] = _comparison_method(request["compare"], comparisons)
    sort = _sort_text(request.get("sort")).split()
    if sort:
        spec["sort_by"] = sort[0]
        spec["sort_ascending"] = len(sort) < 2 or sort[1].lower() != "desc"
    return spec


def _result_id(spec: dict, bound: str, key: bytes) -> str:
    """The name of the result of a normalized query for rights of this key (`engine.rights_key(rights)`): `q_` and 8
    hexadecimal digits of the HMAC of the query and the key of the rights, with the key of the server."""
    signed = json.dumps(spec, sort_keys=True, separators=(",", ":")) + "\n" + bound
    return "q_" + hmac.new(key, signed.encode(), hashlib.sha256).hexdigest()[:8]


# A date in a result: a day, optionally followed by a time and a time zone ("2026-03-15", "2026-03-15T13:45:30Z").
# The same pattern as `isDateText` in src/format.js.
_DATE_TEXT = re.compile(r"\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?)?)?")


def _column_type(value: Any) -> str:
    if isinstance(value, bool) or value is None:
        return "text"
    if isinstance(value, (int, float)):
        return "number"
    return "date" if isinstance(value, str) and _DATE_TEXT.fullmatch(value) else "text"


def _plain(value: Any) -> Any:
    if isinstance(value, datetime.datetime) and value.time() == datetime.time():
        return value.date().isoformat()
    if isinstance(value, (datetime.date, datetime.datetime)):
        return value.isoformat()
    if hasattr(value, "__float__") and not isinstance(value, (int, float, bool)):
        return float(value)
    return value


def _compute(engine: Any, spec: dict, rights: Any, limits: ToolLimits, clock: Callable[[], str] = _now) -> dict:
    """The whole result of a query: { contract, columns, rows, meta }. Raises ValueError (a QueryError) to refuse it."""
    if "sql" in spec:
        names, found = engine.select(spec["sql"], rights=rights)
        rows = [dict(zip(names, (_plain(value) for value in row))) for row in found]
        columns = [{"name": name, "type": _column_type(next((row[name] for row in rows if row[name] is not None), None))} for name in names]
        meta: dict[str, Any] = {"certified": False}
    else:
        answer = check_answer(spec, engine.query(spec, rights=rights))
        rows = answer["rows"]
        # The columns of the entry, from those of the answer: the periods (`date`) are dates, the measures numbers,
        # the others text (the grain of the result, which a tag reading it must group by)
        measures = set(spec.get("measures") or [])

        def column_type(column: dict) -> str:
            if column["name"] == DATE and spec.get("date_granularity"):
                return "date"
            return "number" if column["name"] in measures or column.get("role") in ("previous", "variation") else "text"

        # As the answer describes them: a column of the period compared with (`role` previous) or of the variation
        # the engine computed (`role` variation, shown as it is) keeps its role and its measure (`of`), and a measure
        # how its variation reads (`variation`: ratio or absolute), and a comparison what the engine says of it (`note`,
        # shown on hover by the frozen visuals)
        columns = [
            {"name": column["name"], "type": column_type(column),
             **{key: column[key] for key in ("label", "format", "role", "of", "variation", "note") if column.get(key) is not None}}
            for column in answer["columns"]
        ]
        meta = {"certified": True}
    if len(rows) > limits.max_rows:
        raise QueryError(f"The result has more than {limits.max_rows} rows: aggregate more (fewer dimensions, a coarser time, a limit).")
    # Kept with the conversation and read again by the page, maybe of another version: it says its contract
    entry = {"contract": CONTRACT, "columns": columns, "rows": rows, "meta": {**meta, "computed_at": clock(), "row_count": len(rows)}}
    if len(json.dumps(entry, ensure_ascii=False)) > limits.max_state_bytes:
        raise QueryError(f"The result is more than {limits.max_state_bytes:,} characters: aggregate more (fewer dimensions, a coarser time, a limit), or ask for fewer columns.")
    return entry


def _totals(engine: Any, spec: dict, rights: Any) -> dict | None:
    """The measures over the whole selection, as the engine computes them (an average basket is not a sum). With a
    comparison, the engine compares the whole selection too: the totals hold its previous values and, when it writes
    them, its variations, never one computed from two totals."""
    if "sql" in spec or not (spec.get("dimensions") or spec.get("date_granularity")):
        return None
    whole = {key: value for key, value in spec.items() if key not in ("dimensions", "date_granularity", "sort_by", "sort_ascending", "limit")}
    rows = check_answer(whole, engine.query(whole, rights=rights))["rows"]
    return rows[0] if rows else None


def _text(value: str) -> list[TextContent]:
    return [TextContent(type="text", text=value)]


def _refused(message: str) -> ToolResult:
    return ToolResult(content=_text(message), is_error=True)


def _problem_lines(problems: list[dict]) -> list[str]:
    return [f"line {problem['line']}: {problem['message']}" if problem.get("line") else problem["message"] for problem in problems]


def create_mcp_server(
    engine: Engine,
    *,
    caller: Callable[[Any], Caller],
    results: ResultStore | None = None,
    result_secret: bytes | str | None = None,
    artifact_url: Callable[[Any], str] | None = None,
    host_tools: Iterable[HostTool] = (),
    script: str | None = None,
    context: str = "",
    limits: Limits | None = None,
    tools: Iterable[str] | None = None,
    clock: Callable[[], str] | None = None,
    name: str = "bi-components-dashboards",
    version: str = "1.0.0",
    instructions: str | None = INSTRUCTIONS,
    **server_options: Any,
) -> FastMCP:
    """A FastMCP server with the tools of dashboards on `engine`, and the ui:// resource of their interface.

    - `caller(request)`: who calls a tool, a `Caller` (`bi_components.caller`), read once per tool call from the HTTP
      request of the call (a Starlette `Request`: `request.user`, as the OAuth token of the session sets it; None
      outside HTTP, in stdio or with the in-memory client of `Agent`). Required. Its `rights` are handed to the
      engine as they are (opaque: `None` reads every row with the engines of this package; a user object, a token
      for an engine of yours, which then defines `rights_key(rights)`): each tool that reads data calls
      `engine.rights_key` first, and the results of query_data and their names are bound to that key. Its
      `artifacts` and `skills` are the stores save_artifact, get_skill and save_skill use; its `user` is the author
      of what they save.
    - `results`: where the results of query_data are kept (a `ResultStore`), each bound to the rights of its
      caller (the key `engine.rights_key(rights)`, never the rights); a `MemoryResultStore` by default.
    - `result_secret`: the key that signs the names of the results (bytes or text, 32 characters or more); random
      for each process by default. Give the same one to the instances that share a `ResultStore`.
    - `artifact_url(saved)`: the address save_artifact gives of a saved artifact; required with save_artifact.
    - `host_tools`: the tools of the host (`HostTool`), each called with its arguments and the caller.
    - `script`: the address of `bi-components-host.js` the interface loads: jsDelivr at the version of this package
      by default; your server's (`static_dir()`) to load it from your origin.
    - `context`: what the model is told of the data, at the end of the reference.
    - `limits`: `ToolLimits` (or the `Limits` of `Engine.answer`), the defaults otherwise.
    - `tools`: the tools to register, among `TOOLS`: `DEFAULT_TOOLS` by default (those that read data); name
      save_artifact, get_skill and save_skill to have them (they use the stores of the caller, and refuse, with a
      message, for a caller without one). The resource comes with show_dashboard.
    - `clock()`: the time a result of query_data is computed at (its `computed_at`, ISO 8601 in UTC to the second,
      `2026-12-13T09:30:00Z`); now by default. Give your own for fixed times (tests, recordings).
    - `name`, `version`, `instructions` and `server_options` (`website_url`, `icons`, `auth`...) go to `FastMCP`.
    """
    limits = limits if isinstance(limits, ToolLimits) else ToolLimits(**asdict(limits)) if limits else ToolLimits()
    clock = clock or _now
    chosen = set(DEFAULT_TOOLS if tools is None else tools)
    unknown = chosen - set(TOOLS)
    if unknown:
        raise ValueError(f"Unknown tools: {', '.join(sorted(unknown))}. The tools are {', '.join(TOOLS)}.")
    if "save_artifact" in chosen and artifact_url is None:
        raise ValueError("save_artifact needs artifact_url(saved): the address of a saved artifact")
    if not callable(caller):
        raise TypeError("caller is a function: caller(request) gives the Caller of a request (Caller(rights=None) reads every row)")
    host_tools = list(host_tools)
    for tool in host_tools:
        if not isinstance(tool, HostTool):
            raise TypeError("host_tools are HostTool(name=..., description=..., input_schema=..., run=...)")
        if tool.name in TOOLS:
            raise ValueError(f"{tool.name} is a tool of the package: give yours another name")
    if len({tool.name for tool in host_tools}) != len(host_tools):
        raise ValueError("Two host tools have the same name")
    current_caller = _caller_of(caller)

    def session_rights() -> tuple[Any, str]:
        """The rights of the caller, and their key: computed first, so an engine without `rights_key` for the rights
        it receives fails at the first call of a tool, before any query."""
        rights = current_caller().rights
        return rights, rights_key(engine, rights)

    if result_secret is None:
        result_key = secrets.token_bytes(32)
    else:
        result_key = result_secret.encode() if isinstance(result_secret, str) else result_secret
        if not isinstance(result_key, bytes) or len(result_key) < 32:
            raise ValueError("result_secret is a key of 32 characters or more, the same for every instance of the server")
    results = results if results is not None else MemoryResultStore()
    script = script or f"https://cdn.jsdelivr.net/npm/bi-components@{_library_version()}/dist/bi-components-host.js"
    current = _library_version()   # the version of the library of this package: script, unless given another
    capabilities = engine.capabilities()
    # What a refusal of query_data says of the data: the names the engine declares, and the tables its SQL may read
    dictionary = capabilities.get("dictionary") or {}
    measure_names = ", ".join(item["name"] for item in dictionary.get("measures", [])[:12])
    tables = ", ".join((capabilities.get("views") or {}).get("tables", {})) or "no table"
    save_tool = "save_artifact" if "save_artifact" in chosen else None
    comparisons = _comparisons(capabilities)
    compare_words = _compare_words(comparisons)

    def stored(result: str, caller: Any, bound: str) -> dict | None:
        """The entry of a result for this caller (`bound`: the key of their rights): kept for their rights, or
        computed again from its query when the name is theirs (see above). None for a result of another caller."""
        entry = results.get(result, rights_key=bound)
        if entry is not None:
            return entry
        spec = results.spec(result)
        if spec is None or not hmac.compare_digest(_result_id(spec, bound, result_key), result):
            return None
        entry = _compute(engine, spec, caller, limits, clock)
        results.save(result, spec, entry, rights_key=bound)
        return entry

    base = instructions
    if "get_skill" in chosen:   # the skills of each caller: listed in the prompt of Agent (caller_instructions)
        instructions = _with_skills(base, skills_instructions(None, writable="save_skill" in chosen))

    mcp = FastMCP(name, version=version, instructions=instructions, **server_options)
    mcp.add_middleware(_ToolOrigin())   # query_origin(): the tool that sends each query to the engine
    read_only = ToolAnnotations(readOnlyHint=True)

    if "show_dashboard" in chosen:
        @mcp.resource(
            RESOURCE_URI, name="dashboard", title="Dashboard",
            app=AppConfig(csp=ResourceCSP(resource_domains=_resource_domains(script, versions=True)), prefers_border=False),
        )
        def dashboard_page() -> str:
            """The interface of the visuals of the conversation: it shows the result of show_dashboard, frozen figures with
            their rows. The look of the library (host_styles=False): layout.css and Inter, in the theme of the client."""
            return _mcp_app_page(script, host_styles=False, version=current)

    if "bi_components_reference" in chosen:
        # As run_queries: its description names only the tools this server registers
        before = " and ".join(tool for tool in ("query_data", "show_dashboard") if tool in chosen) or "writing a dashboard"
        readable = "what query_data may read" if "query_data" in chosen else "what a <source-view> may read"

        @mcp.tool(
            title="How to write a dashboard", annotations=read_only,
            description=(f"Read this before {before}: the tags and attributes of BI Components, the measures and dimensions "
                         f"of the data, {readable}, and the rules of the frame and of an artifact."),
        )
        def bi_components_reference() -> str:
            """The reference of the tags for the model (description: above)."""
            return _reference_text(engine.capabilities(), context=context, artifact=True, save_tool=save_tool)

    if "query_data" in chosen:
        # Its description says the comparisons of the engine, as compare takes them
        compared = (f"compare takes: {', '.join(compare_words)}." if compare_words else "This engine compares no period: no compare.")

        @mcp.tool(title="Read figures", annotations=read_only, description=(
            "Runs a query on the data and gives you an extract of its result: the columns, at most 20 rows, the totals, "
            "the number of rows, and its name (q_ and 8 hexadecimal digits). Write your figures from this extract only. To "
            'draw the result, cite its name in show_dashboard: table="q_...", by and measure naming its columns. '
            "For any change against a previous period, give compare: cite m_variation as it is (the engine may compute it "
            f"on another base than m_prev), and never compare two results of query_data yourself. {compared}"))
        def query_data(
            measures: Annotated[list[str], Field(description="Named measures, as bi_components_reference lists them")] = [],  # noqa: B006
            by: Annotated[list[str], Field(description="Dimensions, as bi_components_reference lists them")] = [],  # noqa: B006
            time: Annotated[str | None, Field(description="day, week, month, quarter or year: one row per period (a column date)")] = None,
            period: Annotated[list[str] | None, Field(description="[first day, last day], as YYYY-MM-DD")] = None,
            filters: Annotated[dict[str, Any] | None, Field(description="{dimension: value or [values]}")] = None,
            sort: Annotated[str | None, Field(description='A measure or a dimension, then asc or desc: "revenue desc"')] = None,
            limit: Annotated[int | None, Field(description="The number of rows")] = None,
            compare: Annotated[str | None, Field(description=(
                "For any change against a previous period: year, month, previous, or a comparison of the engine, as this "
                "description and bi_components_reference list them. Each measure m gets m_prev and m_variation, computed by the engine"))] = None,
            sql: Annotated[str | None, Field(description="Instead of measures: one SELECT (DuckDB) on the tables bi_components_reference lists, for what the measures cannot say")] = None,
        ) -> ToolResult:
            """A query of the model, kept as a result of query_data (description: above)."""
            caller, bound = session_rights()
            request = {"measures": measures, "by": by, "time": time, "period": period, "filters": filters, "sort": sort, "limit": limit, "compare": compare, "sql": sql}
            try:
                if sql and (measures or by or time or period or filters or compare):
                    raise QueryError("Give sql, or measures with by, time, period, filters and compare: not both.")
                if not sql and not measures:
                    raise QueryError(f"Give measures ({measure_names}), or sql: one SELECT on {tables}.")
                spec = _normalized(engine, request, comparisons)
                entry = _compute(engine, spec, caller, limits, clock)
                whole = _totals(engine, spec, caller)
                result = _result_id(spec, bound, result_key)
                results.save(result, spec, entry, rights_key=bound)
            except QueryError as error:  # a refusal, written to be shown
                return _refused(f"query_data refused: {str(error)[:500]}")
            except Exception:  # noqa: BLE001 - the detail goes to the log, never to the model
                log.exception("query_data failed")
                return _refused("query_data failed: the engine could not answer this query.")
            extract = {
                "id": result,
                "columns": entry["columns"],
                "row_count": len(entry["rows"]),
                "rows": entry["rows"][:limits.extract_rows],
                **({"totals": whole} if whole else {}),
                "computed_at": entry["meta"]["computed_at"],
            }
            more = f" The extract holds the first {limits.extract_rows} of {len(entry['rows'])} rows." if len(entry["rows"]) > limits.extract_rows else ""
            note = f'To draw it: show_dashboard with table="{result}", by and measure naming its columns.{more}'
            if spec.get("period_comparison_method"):
                note += (" Each m_variation is the change the engine computed: cite it as it is, never recomputed from m_prev."
                         " A tag citing the measure shows the comparison too (a score-card or a bi-value with compare).")
            return ToolResult(content=_text(f"{json.dumps(extract, ensure_ascii=False)}\n{note}"))

    if "show_dashboard" in chosen:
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
            caller, bound = session_rights()
            if not isinstance(html, str) or not html.strip() or len(html) > limits.max_html:
                return _refused(f"html must be the HTML of a dashboard, of at most {limits.max_html} characters.")
            # Only the server writes the entries of state: any written in the HTML is removed, and said
            written = _without_state(html)
            removed = written != html
            checked = Artifact(html=written).validate(engine, setup="sandbox", frozen_only=True, figures=True)
            problems = [*checked["errors"], *(warning for warning in checked["warnings"] if warning["code"] in TOOL_WARNINGS)]
            cited = _cited_results(written)
            entries: dict[str, dict] = {}
            for result in cited:
                try:
                    entry = stored(result, caller, bound)
                except QueryError as error:
                    problems.append({"line": None, "message": f"{result}: {error}"})
                    continue
                except Exception:  # noqa: BLE001 - the detail goes to the log, never to the model
                    log.exception("A result of query_data could not be computed again")
                    problems.append({"line": None, "message": f"{result}: the engine could not answer its query."})
                    continue
                if entry is None:
                    problems.append({"line": None, "message": f'table="{result}" is not a result of query_data on this server: call query_data, then cite the name it gives.'})
                else:
                    entries[result] = entry
            if not problems:
                problems = _result_problems(written, entries)
            if problems:
                live = any(problem.get("code") in ("not-frozen", "frozen-filter") for problem in problems)
                hint = ("\nshow_dashboard shows frozen figures only: call query_data, then cite its result (table=\"q_...\"). "
                        "For a live dashboard (named measures, filters), write a Claude artifact instead.") if live else ""
                return _refused("The dashboard was not shown. Fix these errors and call show_dashboard again:\n" + "\n".join(_problem_lines(problems)) + hint)
            components = len(re.findall(r"<(score-card|[a-z]+-chart|data-table|bi-value)\b", written))
            summary = f"Dashboard{f' {json.dumps(str(title)[:200])}' if title else ''} shown: {components} component{'' if components == 1 else 's'}, its figures are those of {', '.join(cited)}, kept in it."
            if removed:
                summary += " The entries of state written in the HTML were removed: only the server writes them."
            # For the interface only: the model does not read the HTML again. The version of the library that checked
            # it: the interface shows it with that version, even once the library has changed
            shown = {"html": _with_state(written, entries), "version": current}
            size = len(json.dumps({"content": [{"type": "text", "text": summary}], "structuredContent": shown}, ensure_ascii=False))
            if size > limits.max_shown:
                return _refused(f"The dashboard was not shown: its result would be {size:,} characters, more than {limits.max_shown:,}, which a client does not show. "
                                "Cite fewer results, or smaller ones: ask query_data for more aggregated figures (fewer dimensions, a coarser time, a limit).")
            return ToolResult(content=_text(summary), structured_content=shown)

    if "run_queries" in chosen:
        # Its description names another tool only when this server registers it: a host that leaves query_data out
        # (tools=) and reads figures with a tool of its own must not send the model to a tool it does not have
        reader = "to read figures, call query_data" if "query_data" in chosen else "do not call it to read figures"

        @mcp.tool(
            title="Run the queries of a dashboard", annotations=read_only,
            description=(f"Called by the dashboards themselves (a Claude artifact), not by the model: {reader}. Answers each "
                         "query of a batch: structuredContent { answers: { id: { contract, columns, rows, meta } | { contract, error } } }."),
        )
        def run_queries(
            queries: Annotated[dict[str, Any], Field(description="{ id: query }: the queries of the components of a dashboard")],
        ) -> ToolResult:
            """The queries of a live dashboard, answered with the rights of the caller (description: above)."""
            caller, _ = session_rights()
            try:
                answers = engine.answer(queries, rights=caller, limits=limits)["answers"]
            except ValueError as error:
                return _refused(str(error))
            refused_count = sum(1 for answer in answers.values() if "error" in answer)
            return ToolResult(
                content=_text(f"{len(answers) - refused_count} queries answered, {refused_count} refused."),
                structured_content={"answers": answers},
            )

    if "save_artifact" in chosen:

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
            who = current_caller()
            store = who.artifacts
            if store is None:
                return _refused("No artifact is kept here for this person: the dashboard stays in the conversation.")
            title = str(title or "").strip()[:200]
            if not title:
                return _refused("save_artifact needs a title.")
            if not isinstance(html, str) or not html.strip() or len(html) > limits.max_html:
                return _refused(f"html must be the HTML of the artifact, of at most {limits.max_html} characters.")
            written = _without_state(html)
            checked = Artifact(html=written).validate(engine, setup="sandbox", figures=True)
            problems = [*checked["errors"], *(warning for warning in checked["warnings"] if warning["code"] in TOOL_WARNINGS), *_artifact_problems(written)]
            if problems:
                return _refused("The artifact was not saved. Fix these errors and call save_artifact again:\n" + "\n".join(_problem_lines(problems)))
            try:
                if artifact is not None and store.get(artifact) is None:
                    raise NotFound(f"No artifact {str(artifact)[:40]} is saved here for this person: leave artifact out to save a new one.")
                saved = store.save(Artifact(html=written, title=title, author=who.user, id=artifact))
            except Forbidden as error:
                copy = " Leave artifact out to save a copy of it of your own." if artifact is not None else ""
                return _refused(f"The artifact was not saved: {str(error)[:1000]}{copy}")
            except (ArtifactError, ValueError) as error:
                return _refused(f"The artifact was not saved: {str(error)[:1000]}")
            except Exception:  # noqa: BLE001 - the detail goes to the log, never to the model
                log.exception("save_artifact failed")
                return _refused("save_artifact failed: the artifact could not be saved.")
            url = artifact_url(saved)
            # What each output of the dashboard simplifies (a chart drawn as text bars in Google Chat...): saved all
            # the same, told to the model so that it can say so or choose another component
            notes = _problem_lines([warning for warning in checked["warnings"] if warning.get("output")])
            return ToolResult(
                content=_text(f"Artifact {json.dumps(title)} saved, version {saved.version}: {url}"
                              + ("\nOutputs:\n" + "\n".join(notes) if notes else "")),
                structured_content={"id": saved.id, "version": saved.version, "url": url},
            )

    if "get_skill" in chosen or "save_skill" in chosen:
        _skill_tools(mcp, current_caller, chosen)
    for tool in host_tools:
        mcp.add_tool(_HostToolAdapter.of(tool, current_caller))
    _SERVERS[mcp] = (base, current_caller, "get_skill" in chosen, "save_skill" in chosen)
    return mcp


# The servers made here: their instructions without the skills, the caller of a tool call, and whether they have
# get_skill and save_skill. `Agent` tells the model the skills of whoever calls at each turn (`caller_instructions`)
_SERVERS: weakref.WeakKeyDictionary[FastMCP, tuple[str | None, Callable[[], Caller], bool, bool]] = weakref.WeakKeyDictionary()


def _with_skills(instructions: str | None, told: str) -> str:
    return f"{instructions}\n\n{told}" if instructions else told


def caller_instructions(server: Any) -> str | None:
    """The instructions of `server` for whoever calls now: with get_skill, their skills (`Caller.skills`), read now
    (name, id, label, description); otherwise `server.instructions`, unchanged."""
    found = _SERVERS.get(server) if isinstance(server, FastMCP) else None
    if found is None or not found[2]:
        return getattr(server, "instructions", None)
    base, current_caller, _, writable = found
    store = current_caller().skills
    if store is None:
        return base
    return _with_skills(base, skills_instructions(store.list(), writable=writable and not store.read_only))


def _listing(store: Any) -> str:
    """What get_skill gives without an id: the skills of the caller, one per line."""
    return "\n".join(skill_lines(store.list())) or "No skill yet."


def _skill_tools(mcp: FastMCP, current_caller: Callable[[], Caller], chosen: set[str]) -> None:
    """get_skill and save_skill: each reads the store of whoever calls (`Caller.skills`)."""

    if "get_skill" in chosen:
        @mcp.tool(title="Read a skill", annotations=ToolAnnotations(readOnlyHint=True), app=AppConfig(visibility=["model"]))
        def get_skill(
            id: Annotated[str | None, Field(description="The id of the skill, as the instructions or the list give it")] = None,
        ) -> ToolResult:
            """Reads a skill: a document, in markdown, that teaches a specific kind of analysis. Call it before such an
            analysis, with the id of the skill that fits, and follow it. Without an id: the list of the skills."""
            store = current_caller().skills
            if store is None:
                return _refused("No skill is kept here for this person.")
            try:
                if id is None or not str(id).strip():
                    return ToolResult(content=_text(_listing(store)))
                skill = store.get(str(id).strip())
                if skill is None:
                    raise NotFound(f"There is no skill of id {str(id)[:80]!r}.")
            except SkillError as error:
                return _refused(f"get_skill refused: {str(error)[:500]}\nThe skills:\n{_listing(store)}")
            except Exception:  # noqa: BLE001 - the detail goes to the log, never to the model
                log.exception("get_skill failed")
                return _refused("get_skill failed: the skills could not be read.")
            return ToolResult(content=_text(skill.markdown))

    if "save_skill" in chosen:
        @mcp.tool(
            title="Save a skill",
            annotations=ToolAnnotations(readOnlyHint=False, destructiveHint=True, idempotentHint=False, openWorldHint=False),
            app=AppConfig(visibility=["model"]),
        )
        def save_skill(
            name: Annotated[str, Field(description="A slug: lowercase letters, digits and hyphens (churn-analysis)")],
            description: Annotated[str, Field(description="When to use the skill, in one or two sentences")],
            markdown: Annotated[str, Field(description="The instructions of the skill, in markdown, without front matter")],
            id: Annotated[str | None, Field(description="The id of a skill of the person, to replace it; leave it out to save a new one")] = None,
        ) -> ToolResult:
            """Call only when the person asks to keep a way of analysing for later: saves it as a new skill of theirs,
            or replaces the skill `id`. A skill they may not write is refused: save it as a new one. Gives { id, name,
            updated_at }."""
            who = current_caller()
            store = who.skills
            if store is None or store.read_only:
                return _refused("No skill can be saved here for this person.")
            try:
                skill_id = str(id).strip() if id is not None and str(id).strip() else None
                if skill_id is not None and store.get(skill_id) is None:
                    raise NotFound(f"There is no skill of id {skill_id[:80]!r}: leave id out to save a new one.")
                written = Skill.write(str(name or "").strip(), str(description or ""), str(markdown or ""), id=skill_id)
                saved = store.save(replace(written, owner=who.user))
            except Forbidden as error:
                return _refused(f"The skill was not saved: {str(error)[:500]} Leave id out to save it as a new skill of your own.")
            except SkillError as error:
                return _refused(f"The skill was not saved: {str(error)[:500]}")
            except Exception:  # noqa: BLE001 - the detail goes to the log, never to the model
                log.exception("save_skill failed")
                return _refused("save_skill failed: the skill could not be saved.")
            return ToolResult(content=_text(f"Skill {saved.name} saved, id {saved.id}: get_skill(id={json.dumps(saved.id)}) reads it."),
                              structured_content={"id": saved.id, "name": saved.name, "updated_at": saved.updated_at})


class _ToolOrigin(Middleware):
    """Sets `query_origin()` around each call of a tool, of the package or of the host: `QueryOrigin("tool", tool=name)`."""

    async def on_call_tool(self, context: Any, call_next: Any) -> Any:
        with _serving("tool", tool=context.message.name):
            return await call_next(context)


class _HostToolAdapter(Tool):
    """A `HostTool` as FastMCP registers it: its JSON Schema as it is, and `run` in a thread with the caller."""

    host_run: Any = None
    current_caller: Any = None

    @classmethod
    def of(cls, tool: HostTool, current_caller: Callable[[], Caller]) -> _HostToolAdapter:
        return cls(name=tool.name, title=tool.title, description=tool.description, parameters=tool.input_schema,
                   annotations=ToolAnnotations(readOnlyHint=tool.read_only), host_run=tool.run, current_caller=current_caller)

    async def run(self, arguments: dict[str, Any]) -> ToolResult:
        import anyio

        def call() -> Any:
            return self.host_run(dict(arguments or {}), caller=self.current_caller())

        try:
            answer = await anyio.to_thread.run_sync(call)
            if isinstance(answer, str):
                return ToolResult(content=_text(answer))
            if isinstance(answer, dict):
                return ToolResult(content=_text(json.dumps(answer, ensure_ascii=False, default=str)), structured_content=answer)
            raise TypeError(f"{self.name} returned a {type(answer).__name__}: a tool of the host returns a text or a dict")
        except (BIComponentsError, ValueError) as error:
            return _refused(f"{self.name} refused: {str(error)[:1000]}")
        except Exception:  # noqa: BLE001 - the detail goes to the log, never to the model
            log.exception("The host tool %s failed", self.name)
            return _refused(f"{self.name} failed.")
