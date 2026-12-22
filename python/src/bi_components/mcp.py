"""An MCP server whose answers are dashboards, with FastMCP: `pip install "bi-components[mcp]"`.

    from bi_components.mcp import create_mcp_server

    def caller(request):                        # the HTTP request of the tool call (None in stdio)
        user = request.user                     # as the OAuth token of the session sets it
        return Caller(user=user.email, rights=rights_of(user), artifacts=artifact_store_for(user))

    mcp = create_mcp_server(engine, caller=caller,
                            artifact_url=lambda saved: f"https://example.com/artifacts/{saved.id}",
                            instructions="The orders of the shop, one row per order, since 2025.")
    app = mcp.http_app(path="/mcp", stateless_http=True, json_response=True)   # an ASGI app

The tools, one list (`tools=`): the names of tools of the library (`TOOLS`) and the tools of the host (`HostTool`),
registered in that order; without it, describe_data, bi_components_reference, query_data and show_dashboard. How a
live dashboard is shown depends on the entry point, never on that list: `create_mcp_server` always has run_queries
(a client such as claude.ai shows a live dashboard as a Claude artifact, which loads its figures through it), and
save_artifact when `artifact_url` is given; the server of a chat page (`bi_components.chat.create_chat_server`, which
`create_chat_app` uses) never has run_queries (its panel asks api/queries) and always has save_artifact (a saved
dashboard opens in its panel). They come after the tools of the list. The instructions of the server and the descriptions of the tools are written from the tools it
has: they never send the model to a tool the server does not have.

- `describe_data` (the model): the measures and dimensions of the engine (`engine.capabilities()`), the tables a SELECT
  may read, the comparisons; the model calls it before any query_data. A `HostTool(replaces="describe_data")` plays
  its role instead (one tool per role);
- `bi_components_reference` (the model): the tags and their rules, read before writing a visual or a dashboard;
- `query_data` (the model): a query of named measures, or one SELECT the engine checks; the model reads an extract
  (`ToolLimits.extract_rows` rows, the totals) and the name of the result, `q_` and 8 hexadecimal digits: a
  signature of the query and of the rights of the caller, with the key of the server (`result_secret`). The whole
  result stays on the server, in a `ResultStore`, bound to those rights. With `compare` (year, month, previous, or a
  comparison of the engine), the engine compares the period: its `<m>_prev` and `<m>_variation` are kept with their
  roles, never recomputed;
- `show_dashboard` (the model, and the interface of the MCP App; needs query_data): checks the HTML
  (`Artifact.validate`, frozen figures only), then writes in it one entry of state per result it cites: the visual
  shows those figures, with no query, now and when the conversation is reopened;
- `run_queries` (the dashboards of Claude artifacts, not the model; `create_mcp_server` only): the queries of a live
  dashboard, answered by `engine.answer` with the `limits`;
- `save_artifact` (the model; with `artifact_url`): keeps the HTML of a live dashboard, or a new version of an
  artifact, in the store of the caller (`Caller.artifacts`), and gives its address (`artifact_url`). In
  `create_mcp_server`, a Claude artifact, only when the person asks; in the chat app, the way a live dashboard is
  shown: the page opens it in its panel;
- `get_skill` (the model): the markdown of a skill of the caller (`Caller.skills`, `bi_components.skills`), a
  document that teaches a kind of analysis, by id; without an id, the list of their skills;
- `save_skill` (the model, when the person asks; needs get_skill): keeps a skill in the store of the caller;
- the tools of the host (`HostTool`): each called with the arguments the model gives, checked against its
  `input_schema`, and the caller;

and the `ui://` resource of the interface (`_mcp_app_page`). Every tool reads `caller(request)` once (a `Caller`, see
`bi_components.caller`: who calls, their rights, their stores), and reads data with `caller.rights`, handed to the
engine as they are; a result of query_data is shown only to a caller whose rights have the
same key (`engine.rights_key(rights)`): another caller who cites its name gets "not a result of query_data". The
engine is an `Engine` (one of this package, or yours with `query(spec, *, rights, options=None)` and `capabilities()`,
and `rights_key(rights)` when its rights are not a dict; see `docs/examples/server/engines/`); when it implements
`Engine.check_select(sql)` and `Engine.select(sql, *, rights)`, `query_data` also takes a SELECT. A dashboard is
checked by `Artifact(html=html).validate(engine)`. The tools are synchronous: FastMCP runs them in a thread.

The server is a `FastMCP`: choose its tools and add those of your application (`tools=`: they get the caller, as these
do), say what the model must know of your data and your page (`instructions=`, after the instructions the tools
write), and keep the artifacts and skills where you choose (the stores of `Caller`). What a store refuses
(`Forbidden`, `NotFound`, `Invalid`) is told to the model, which can react: save a copy of an artifact it may not
write. Any other failure goes to the log, never to the model.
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
from ._components import read_components
from ._mcp_app import RESOURCE_URI, _artifact_problems, _bundle_url, _data_text, _library_version, _mcp_app_page, _reference_text, _resource_domains, _result_problems
from ._state import _cited_results, _with_state, _without_state
from .validate import _without_page_tags
from .caller import Caller
from .origin import _serving
from .errors import ArtifactError, BIComponentsError, Conflict, Forbidden, NotFound, SkillError
from .policy import ArtifactAccess, SkillAccess
from .skills import Skill, skill_lines, skills_instructions
from .store import Artifact, MemoryResultStore, ResultStore, _now

__all__ = ["create_mcp_server", "caller_instructions", "HostTool", "ToolLimits", "TOOLS", "SKILL_TOOLS", "ROLES", "TOOL_WARNINGS"]

log = logging.getLogger("bi_components")

# The tools that read data: those of a server without tools=
_DATA_TOOLS = ("describe_data", "bi_components_reference", "query_data", "show_dashboard")
# The tools of the skills (the store of the caller: `Caller.skills`)
SKILL_TOOLS = ("get_skill", "save_skill")
# The tools of the library tools= may name. run_queries and save_artifact are not among them: the entry point decides
# (create_mcp_server, the chat app)
TOOLS = (*_DATA_TOOLS, *SKILL_TOOLS)
# The tools of a live dashboard, which the entry point registers, after those of tools=
_LIVE_TOOLS = ("run_queries", "save_artifact")
# The roles a tool of the host may play instead of a tool of the library (`HostTool(replaces=...)`): one tool per role.
# describe_data: what the model reads of the data before any query_data, named by the instructions
ROLES = ("describe_data",)
# What a tool of the library needs on the same server
_NEEDS = {"show_dashboard": "query_data", "save_skill": "get_skill"}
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
    """A tool of the host, which the server registers next to its own, in the order of `tools=`:

    - `name`, `description` (what the model reads to choose it) and `input_schema`, the JSON Schema of its arguments
      (an object);
    - `run(arguments, *, caller)`: synchronous, run in a thread, with the arguments the model gives (a dict, valid
      for `input_schema`) and the `Caller` of the request, the same object the tools of the package get. It returns a
      text, or a JSON object (a dict: the model reads it as JSON, and it is the structuredContent of the result);
    - `title`, and `read_only` (True: the tool changes nothing);
    - `replaces`: the role of a tool of the library it plays instead (`ROLES`: "describe_data", the tool that tells
      the model the measures and dimensions of the data); the instructions then name it. None: a tool of its own.
    The arguments are checked against `input_schema` before `run` (JSON Schema, draft 2020-12, with `jsonschema`): the
    model is told what is wrong (`{name} refused: {field}: {message}`), and `run` is not called. The schema itself is
    checked when the HostTool is made (ValueError).
    An exception of the package (`BIComponentsError`: `Forbidden`, `NotFound`, `QueryError`...) or a `ValueError` is
    told to the model, its message as it is; any other goes to the log, and the model is told the tool failed.
    Extension points: none (a value); `run` is yours."""

    name: str
    description: str
    input_schema: dict
    run: Callable[..., Any]
    title: str | None = None
    read_only: bool = False
    replaces: str | None = None

    def __post_init__(self) -> None:
        if not isinstance(self.name, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", self.name):
            raise ValueError("The name of a tool is 1 to 64 letters, digits, '_' and '-'")
        if not isinstance(self.description, str) or not self.description.strip():
            raise ValueError(f"The tool {self.name} needs a description: the model reads it to choose the tool")
        if not isinstance(self.input_schema, dict) or self.input_schema.get("type") != "object":
            raise ValueError(f"The input_schema of {self.name} is a JSON Schema of an object: {{\"type\": \"object\", \"properties\": ...}}")
        if not callable(self.run):
            raise TypeError(f"run of {self.name} is a function run(arguments, *, caller)")
        if self.replaces is not None and self.replaces not in ROLES:
            raise ValueError(f"replaces={self.replaces!r}: a tool of the host replaces one of {', '.join(ROLES)}, or None")
        from jsonschema import Draft202012Validator
        from jsonschema.exceptions import SchemaError

        try:
            Draft202012Validator.check_schema(self.input_schema)
        except SchemaError as error:
            raise ValueError(f"The input_schema of {self.name} is not a JSON Schema: {error.message}") from None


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


# Why tools= does not name run_queries or save_artifact, by entry point: what to write instead
_DECIDED = {
    ("mcp", "run_queries"): ("run_queries is not named in tools: create_mcp_server always has it (a Claude artifact loads "
                             "the figures of a live dashboard through it). Leave it out: tools=[] is a server with run_queries only"),
    ("mcp", "save_artifact"): ("save_artifact is not named in tools: create_mcp_server has it when artifact_url is given "
                               "(the address of a saved artifact). Leave it out of tools and give artifact_url(saved)"),
    ("chat", "run_queries"): ("run_queries is not named in tools: the chat app never has it (its panel asks api/queries "
                              "for the figures of a saved dashboard). Leave it out of tools"),
    ("chat", "save_artifact"): ("save_artifact is not named in tools: the chat app always has it (a saved dashboard opens "
                                "in its panel). Leave it out of tools"),
}


def _chosen_tools(tools: Any, entry: str) -> list[str | HostTool]:
    """The tools of a server, as `tools=` lists them (the tools of data when None): checked, in their order. `entry`:
    "mcp" (create_mcp_server) or "chat" (the chat app), which decides run_queries and save_artifact. Raises TypeError
    for what is not a list of names and HostTools, ValueError for an unknown name, run_queries or save_artifact, a
    name twice, a tool of the host named as a tool of the library or as another, a tool without the tool it needs,
    two tools of one role."""
    if tools is None:
        tools = _DATA_TOOLS
    if isinstance(tools, (str, HostTool)) or not isinstance(tools, Iterable):
        raise TypeError('tools is a list: names of tools of the library (TOOLS) and HostTools, ["describe_data", "query_data", HostTool(...)]')
    chosen = list(tools)
    names: list[str] = []
    for item in chosen:
        if isinstance(item, HostTool):
            if item.name in TOOLS:
                raise ValueError(f"The HostTool {item.name} has the name of a tool of the library: give yours another name "
                                 f"(to replace the tool of the library, leave {item.name} out of tools)")
            if item.name in _LIVE_TOOLS:
                raise ValueError(f"The HostTool {item.name} has the name of a tool of the library, which the entry point "
                                 "registers: give yours another name")
        elif isinstance(item, str):
            if (entry, item) in _DECIDED:
                raise ValueError(_DECIDED[entry, item])
            if item not in TOOLS:
                raise ValueError(f"Unknown tool: {item[:80]}. The tools of the library are {', '.join(TOOLS)}; a tool of yours is a HostTool.")
        else:
            raise TypeError(f"An item of tools is the name of a tool of the library or a HostTool, not {type(item).__name__}")
        names.append(item.name if isinstance(item, HostTool) else item)
    twice = sorted({name for name in names if names.count(name) > 1})
    if twice:
        raise ValueError(f"Two tools have the name {', '.join(twice)}: list each tool once")
    for tool, needed in _NEEDS.items():
        if tool in names and needed not in names:
            raise ValueError(f"{tool} needs {needed}: add {needed} to tools, or leave {tool} out")
    for role in ROLES:
        playing = [name for name in names if name == role] + [item.name for item in chosen if isinstance(item, HostTool) and item.replaces == role]
        if len(playing) > 1:
            raise ValueError(f"{' and '.join(playing)} both play the role {role}: keep one of them in tools")
    return chosen


def _data_tool(chosen: list[str | HostTool]) -> str | None:
    """The name of the tool that tells the model the measures and dimensions: describe_data, or the HostTool that
    replaces it; None when the server has neither."""
    for item in chosen:
        if item == "describe_data" or (isinstance(item, HostTool) and item.replaces == "describe_data"):
            return item if isinstance(item, str) else item.name
    return None


def _instructions(names: set[str], data: str | None) -> str:
    """What the model is told of the tools of the library this server has (`names`), the tool of the data named `data`:
    never a tool the server does not have. A live dashboard: a Claude artifact with run_queries (create_mcp_server),
    saved with save_artifact and opened in the panel of the page without it (the chat app)."""
    lines = []
    if data:
        before = " or ".join(["query_data"] * ("query_data" in names) + ["live dashboard"])
        lines.append(f"Call {data} first, before any {before}: it gives the measures and dimensions of the data.")
    if "query_data" in names:
        drawn = ', and draw the result with show_dashboard (table="q_..."): frozen figures only' if "show_dashboard" in names else ""
        lines.append(f"To answer with figures: call query_data and write your answer from its extract{drawn}. For a change "
                     "against a previous period, give query_data compare and cite its m_variation as it is: never compare two results yourself.")
    if "bi_components_reference" in names:
        written = " or ".join(["a visual (show_dashboard)"] * ("show_dashboard" in names) + ["a live dashboard"])
        lines.append(f"Call bi_components_reference only before writing {written}: the tags and their rules.")
    # Next to show_dashboard, a live dashboard is the exception; without it, the only way to draw
    if "run_queries" in names:
        when = ", of named measures, only when asked" if "show_dashboard" in names else ""
        saved = ", saved with save_artifact only when the person asks" if "save_artifact" in names else ""
        lines.append(f"A live dashboard{when}: a Claude artifact{saved}.")
    else:
        when = " (named measures, filters), only when asked for a dashboard to filter, explore or keep" if "show_dashboard" in names else ""
        lines.append(f"There is no Claude artifact in this page. A live dashboard{when}: write it and save it with save_artifact, "
                     "which the page opens in its panel; to change it, save_artifact again with its id (artifact): a new version.")
    return " ".join(lines)


# What is no longer an option of create_mcp_server and create_chat_app, and what to write instead. Refused: it would
# otherwise reach FastMCP (server_options), which would say something else
_GONE = {
    "host_tools": 'host_tools= is gone: put each HostTool in tools=, after the tools of the library: tools=["describe_data", "query_data", HostTool(...)]',
    "context": "context= is gone: write what the model must know of the data in instructions=, which the server adds after the instructions of its tools",
    "system": "system= is gone: write the prompt in instructions=, the instructions of the MCP server, which the model reads as its system prompt",
}


def _refuse_gone(options: dict) -> None:
    for option, message in _GONE.items():
        if option in options:
            raise TypeError(message)


def create_mcp_server(
    engine: Engine,
    *,
    caller: Callable[[Any], Caller],
    tools: Iterable[str | HostTool] | None = None,
    instructions: str = "",
    results: ResultStore | None = None,
    result_secret: bytes | str | None = None,
    artifact_url: Callable[[Any], str] | None = None,
    script: str | None = None,
    limits: Limits | None = None,
    clock: Callable[[], str] | None = None,
    name: str = "bi-components-dashboards",
    version: str = "1.0.0",
    components: Any = None,
    bundle_url: str | None = None,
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
    - `tools`: the tools of the server, in their order: names of tools of the library (`TOOLS`) and tools of yours
      (`HostTool`), each called with its arguments and the caller. By default, those that read data: describe_data,
      bi_components_reference, query_data, show_dashboard; to add one, `[*TOOLS, my_tool]` (with the skills); to
      replace one of the library, leave it out and put yours (`HostTool(replaces="describe_data")` for the tool of
      the data); `[]`: none of them. Checked here (ValueError): an unknown name, run_queries or save_artifact (not
      chosen here, see below), a name twice, a HostTool named as another tool, show_dashboard without query_data,
      save_skill without get_skill, two tools of one role. The resource comes with show_dashboard. After them, always
      run_queries (a client such as claude.ai shows a live dashboard as a Claude artifact, which loads its figures
      through it), then save_artifact when `artifact_url` is given.
    - `instructions`: what the model must know of your data and your page (its period, its words, its rules), after
      the instructions the tools write (always about the tools the server has); then, with get_skill, a word of the
      skills (`caller_instructions` adds those of whoever calls). The `instructions` of the FastMCP server: the
      system prompt of `Agent`.
    - `results`: where the results of query_data are kept (a `ResultStore`), each bound to the rights of its
      caller (the key `engine.rights_key(rights)`, never the rights); a `MemoryResultStore` by default.
    - `result_secret`: the key that signs the names of the results (bytes or text, 32 characters or more); random
      for each process by default. Give the same one to the instances that share a `ResultStore`.
    - `artifact_url(saved)`: the address save_artifact gives of a saved artifact; given, the server has save_artifact.
    - `script`: the address of `bi-components-host.js` the interface loads: jsDelivr at the version of this package
      by default; your server's (`static_dir()`) to load it from your origin.
    - `limits`: `ToolLimits` (or the `Limits` of `Engine.answer`), the defaults otherwise.
    - `clock()`: the time a result of query_data is computed at (its `computed_at`, ISO 8601 in UTC to the second,
      `2026-12-13T09:30:00Z`); now by default. Give your own for fixed times (tests, recordings).
    - `components`: the components the pages of your application define outside the library (`BIComponents.define`):
      the file of `bi-components manifest --components file.mjs` (its path, or its JSON). bi_components_reference
      lists them, and save_artifact checks a dashboard with them. Or the manifest of a bundle of your own, with
      `bundle_url`.
    - `bundle_url`: the https address of a bundle of your own (`bi-components bundle`, `bi-components-acme.js`), its
      manifest in `components` (both or neither). The interface loads it in place of bi-components.js (its origin is
      added to the resource domains), show_dashboard checks a visual with its components, and the reference tells
      the model to write it as the script line of a Claude artifact. claude.ai lets an artifact load scripts from a
      few public CDNs only: publish the bundle as a public npm package and give its jsDelivr address.
    - `name`, `version` and `server_options` (`website_url`, `icons`, `auth`...) go to `FastMCP`.
    """
    return _server(engine, "mcp", caller=caller, tools=tools, instructions=instructions, results=results, result_secret=result_secret,
                   artifact_url=artifact_url, script=script, limits=limits, clock=clock, name=name, version=version, components=components,
                   bundle_url=bundle_url, **server_options)


def _server(
    engine: Engine,
    entry: str,
    *,
    caller: Callable[[Any], Caller],
    tools: Iterable[str | HostTool] | None = None,
    instructions: str = "",
    results: ResultStore | None = None,
    result_secret: bytes | str | None = None,
    artifact_url: Callable[[Any], str] | None = None,
    script: str | None = None,
    limits: Limits | None = None,
    clock: Callable[[], str] | None = None,
    name: str = "bi-components-dashboards",
    version: str = "1.0.0",
    components: Any = None,
    bundle_url: str | None = None,
    **server_options: Any,
) -> FastMCP:
    """The server of `create_mcp_server` (`entry` "mcp") or of a chat page ("chat": `bi_components.chat.create_chat_server`),
    which decides run_queries and save_artifact (see `_chosen_tools`). The manifest of a bundle in `components` (it
    has `builtins`): the visuals are drawn with that bundle, and show_dashboard checks them with its components; with
    `bundle_url` (its address, "mcp" only), which the interface loads and a Claude artifact writes."""
    _refuse_gone(server_options)
    if "instructions" in server_options or not isinstance(instructions, str):
        raise TypeError("instructions is a text: what the model must know of your data and your page")
    limits = limits if isinstance(limits, ToolLimits) else ToolLimits(**asdict(limits)) if limits else ToolLimits()
    clock = clock or _now
    # The components of the pages of the application, read once (a file of another contract is refused here)
    components = read_components(components) if components is not None else None
    # A bundle draws the visuals: its manifest (builtins) and, for the interface of the client, its address
    bundled = components is not None and "builtins" in components
    if bundle_url is not None:
        bundle_url = _bundle_url(bundle_url)
        if not bundled:
            raise ValueError("bundle_url needs the manifest of the bundle in components=: the bi-components-<name>.manifest.json bi-components bundle wrote beside it")
    elif bundled and entry == "mcp":
        raise ValueError("components= is the manifest of a bundle (it has builtins): give its https address in bundle_url=, which the interface "
                         "and the Claude artifacts load, else its components are accepted and never drawn")
    listed = _chosen_tools(tools, entry)
    # The tools of a live dashboard, decided by the entry point, after those of the list
    listed += ["run_queries"] * (entry == "mcp") + ["save_artifact"] * (artifact_url is not None)
    chosen = {item for item in listed if isinstance(item, str)}
    data_tool = _data_tool(listed)
    if not callable(caller):
        raise TypeError("caller is a function: caller(request) gives the Caller of a request (Caller(rights=None) reads every row)")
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

    base = "\n\n".join(part for part in (_instructions(chosen, data_tool), instructions.strip()) if part)
    told = _with_skills(base, skills_instructions(None, writable="save_skill" in chosen)) if "get_skill" in chosen else base

    mcp = FastMCP(name, version=version, instructions=told or None, **server_options)
    mcp.add_middleware(_ToolOrigin())   # query_origin(): the tool that sends each query to the engine
    read_only = ToolAnnotations(readOnlyHint=True)
    registered: dict[str, Callable[[], None]] = {}

    def tool(add: Callable[[], None]) -> Callable[[], None]:
        registered[add.__name__] = add
        return add

    @tool
    def describe_data() -> None:
        read = "the tables query_data(sql=...) may read, " if "query_data" in chosen else ""
        before = " or ".join(["query_data"] * ("query_data" in chosen) + ["writing a live dashboard"])

        @mcp.tool(name="describe_data", title="Describe the data", annotations=read_only, description=(
            f"The measures and dimensions of the data, with their labels, formats and synonyms, {read}and the comparisons "
            f"of the engine. Call it before {before}: use only these names."))
        def describe() -> str:
            """The dictionary of the engine (description: above)."""
            return _data_text(engine.capabilities(), query="query_data" in chosen) + "\n"

    @tool
    def bi_components_reference() -> None:
        # Its description names only the tools this server registers
        written = " or ".join(["a visual (show_dashboard)"] * ("show_dashboard" in chosen) + ["a live dashboard (an artifact)"])
        names = f" The names of the data come from {data_tool}." if data_tool else ""

        @mcp.tool(name="bi_components_reference", title="How to write a dashboard", annotations=read_only, description=(
            f"Read this only before writing {written}, once: the tags and attributes of BI Components and "
            f"the rules of the frame and of an artifact.{names}"))
        def reference() -> str:
            """The reference of the tags for the model (description: above)."""
            return _reference_text(engine.capabilities(), tools=chosen, artifact=bundle_url or True, save_tool=save_tool, components=components)

    @tool
    def query_data() -> None:
        # Its description says the comparisons of the engine, as compare takes them
        compared = (f"compare takes: {', '.join(compare_words)}." if compare_words else "This engine compares no period: no compare.")
        names = f"Use the names {data_tool} gives. " if data_tool else ""
        drawn = ('To draw the result, cite its name in show_dashboard: table="q_...", by and measure naming its columns. '
                 if "show_dashboard" in chosen else "")

        @mcp.tool(name="query_data", title="Read figures", annotations=read_only, description=(
            f"Runs a query on the data and gives you an extract of its result: the columns, at most {limits.extract_rows} rows, "
            f"the totals, the number of rows, and its name (q_ and 8 hexadecimal digits). {names}Write your figures from this "
            f"extract only. {drawn}For any change against a previous period, give compare: cite m_variation as it is (the "
            f"engine may compute it on another base than m_prev), and never compare two results of query_data yourself. {compared}"))
        def read_figures(
            measures: Annotated[list[str], Field(description="Named measures of the data")] = [],  # noqa: B006
            by: Annotated[list[str], Field(description="Dimensions of the data")] = [],  # noqa: B006
            time: Annotated[str | None, Field(description="day, week, month, quarter or year: one row per period (a column date)")] = None,
            period: Annotated[list[str] | None, Field(description="[first day, last day], as YYYY-MM-DD")] = None,
            filters: Annotated[dict[str, Any] | None, Field(description="{dimension: value or [values]}")] = None,
            sort: Annotated[str | None, Field(description='A measure or a dimension, then asc or desc: "revenue desc"')] = None,
            limit: Annotated[int | None, Field(description="The number of rows")] = None,
            compare: Annotated[str | None, Field(description=(
                "For any change against a previous period: year, month, previous, or a comparison of the engine, as the "
                "description of this tool lists them. Each measure m gets m_prev and m_variation, computed by the engine"))] = None,
            sql: Annotated[str | None, Field(description="Instead of measures: one SELECT (DuckDB) on the tables of the data, for what the measures cannot say")] = None,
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
            more = f"The extract holds the first {limits.extract_rows} of {len(entry['rows'])} rows." if len(entry["rows"]) > limits.extract_rows else ""
            notes = [f'To draw it: show_dashboard with table="{result}", by and measure naming its columns.' if "show_dashboard" in chosen else "", more]
            if spec.get("period_comparison_method"):
                notes.append("Each m_variation is the change the engine computed: cite it as it is, never recomputed from m_prev.")
                if "show_dashboard" in chosen:
                    notes.append("A tag citing the measure shows the comparison too (a score-card or a bi-value with compare).")
            note = " ".join(part for part in notes if part)
            return ToolResult(content=_text(json.dumps(extract, ensure_ascii=False) + (f"\n{note}" if note else "")))

    @tool
    def show_dashboard() -> None:
        @mcp.resource(
            RESOURCE_URI, name="dashboard", title="Dashboard",
            app=AppConfig(csp=ResourceCSP(resource_domains=_resource_domains(script, [bundle_url] if bundle_url else [], versions=True)), prefers_border=False),
        )
        def dashboard_page() -> str:
            """The interface of the visuals of the conversation: it shows the result of show_dashboard, frozen figures with
            their rows. The look of the library (host_styles=False): layout.css and Inter, in the theme of the client.
            With a bundle, every frame loads it, and its results carry no version."""
            return _mcp_app_page(script, host_styles=False, version=None if bundle_url else current, components=bundle_url)

        reference = " (call bi_components_reference first)" if "bi_components_reference" in chosen else ""
        artifact = (" A live dashboard (named measures, filters) is a Claude artifact, not this tool." if "run_queries" in chosen
                    else " A live dashboard (named measures, filters) is saved with save_artifact, not this tool.")

        @mcp.tool(
            name="show_dashboard", title="Show a dashboard", annotations=read_only,
            app=AppConfig(resource_uri=RESOURCE_URI, visibility=["model", "app"]),
            description=(f'Shows frozen figures in the conversation{reference}: every tag cites a result of query_data (table="q_..."), '
                         f"whose rows the server keeps in the dashboard; no filter.{artifact} When it answers with errors, fix them "
                         "and call it again."),
        )
        def show(
            html: Annotated[str, Field(description="The HTML of the dashboard: BI Components tags")],
            title: Annotated[str | None, Field(description="A short title")] = None,
        ) -> ToolResult:
            """Shows frozen figures in the conversation (description: above)."""
            caller, bound = session_rights()
            if not isinstance(html, str) or not html.strip() or len(html) > limits.max_html:
                return _refused(f"html must be the HTML of a dashboard, of at most {limits.max_html} characters.")
            # Only the server writes the entries of state: any written in the HTML is removed, and said
            written = _without_state(html)
            removed = written != html
            checked = Artifact(html=written).validate(engine, setup="sandbox", frozen_only=True, figures=True, components=components if bundled else None)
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
                live_asked = any(problem.get("code") in ("not-frozen", "frozen-filter") for problem in problems)
                elsewhere = (" For a live dashboard (named measures, filters), write a Claude artifact instead." if "run_queries" in chosen
                             else " For a live dashboard (named measures, filters), save it with save_artifact instead." if "save_artifact" in chosen else "")
                hint = f"\nshow_dashboard shows frozen figures only: call query_data, then cite its result (table=\"q_...\").{elsewhere}" if live_asked else ""
                return _refused("The dashboard was not shown. Fix these errors and call show_dashboard again:\n" + "\n".join(_problem_lines(problems)) + hint)
            own = "".join(f"|{re.escape(tag)}" for tag in (components["tags"] if bundled else ()))
            count = len(re.findall(rf"<(score-card|[a-z]+-chart|data-table|bi-value{own})\b", written))
            summary = f"Dashboard{f' {json.dumps(str(title)[:200])}' if title else ''} shown: {count} component{'' if count == 1 else 's'}, its figures are those of {', '.join(cited)}, kept in it."
            if removed:
                summary += " The entries of state written in the HTML were removed: only the server writes them."
            # For the interface only: the model does not read the HTML again. The version of the library that checked
            # it: the interface shows it with that version, even once the library has changed
            # (none with a bundle: the interface shows every result with it)
            shown = {"html": _with_state(written, entries), **({} if bundle_url else {"version": current})}
            size = len(json.dumps({"content": [{"type": "text", "text": summary}], "structuredContent": shown}, ensure_ascii=False))
            if size > limits.max_shown:
                return _refused(f"The dashboard was not shown: its result would be {size:,} characters, more than {limits.max_shown:,}, which a client does not show. "
                                "Cite fewer results, or smaller ones: ask query_data for more aggregated figures (fewer dimensions, a coarser time, a limit).")
            return ToolResult(content=_text(summary), structured_content=shown)

    @tool
    def run_queries() -> None:
        # Its description names another tool only when this server registers it: a host that leaves query_data out
        # and reads figures with a tool of its own must not send the model to a tool it does not have
        reader = "to read figures, call query_data" if "query_data" in chosen else "do not call it to read figures"

        @mcp.tool(
            name="run_queries", title="Run the queries of a dashboard", annotations=read_only,
            description=(f"Called by the dashboards themselves (a Claude artifact), not by the model: {reader}. Answers each "
                         "query of a batch: structuredContent { answers: { id: { contract, columns, rows, meta } | { contract, error } } }."),
        )
        def answer_batch(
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

    @tool
    def save_artifact() -> None:
        reference = " (as bi_components_reference says)" if "bi_components_reference" in chosen else ""
        # With run_queries, the live dashboard is a Claude artifact, saved on demand; without it (the chat app), there
        # is no Claude artifact: saving it is how the page shows it, in its panel
        if "run_queries" in chosen:
            when = ("Call only when the person asks to save a live dashboard in the application, with the same HTML as the "
                    f'artifact: named measures, source-view, filters, no table="q_..."{reference}. Saves a new artifact, or a '
                    "new version of `artifact`, and gives its address in the application")
        else:
            when = ("There is no Claude artifact in this page: call it when the person asks for a dashboard to filter, explore or "
                    f'keep, with the HTML of a live dashboard: named measures, source-view, filters, no table="q_..."{reference}. '
                    "Saves a new artifact, or a new version of `artifact` (to change it), which the page opens in its panel, and "
                    "gives its address")

        @mcp.tool(
            name="save_artifact", title="Save an artifact in the application",
            annotations=ToolAnnotations(readOnlyHint=False, destructiveHint=False, idempotentHint=False, openWorldHint=False),
            app=AppConfig(visibility=["model"]),
            description=f"{when}: structuredContent {{ id, version, url }}.",
        )
        def save(
            title: Annotated[str, Field(description="The title of the artifact")],
            html: Annotated[str, Field(description="The HTML of the live dashboard")],
            artifact: Annotated[str | None, Field(description="The id of an artifact saved before, to save a new version of it")] = None,
            expected_version: Annotated[int | None, Field(description="With artifact: the version this HTML was written from (the `version` "
                                                                      "of its last save)")] = None,
        ) -> ToolResult:
            """Saves a live dashboard in the store of the caller (description: above)."""
            who = current_caller()
            if who.artifacts is None:
                return _refused("No artifact is kept here for this person: the dashboard stays in the conversation.")
            title = str(title or "").strip()[:200]
            if not title:
                return _refused("save_artifact needs a title.")
            if not isinstance(html, str) or not html.strip() or len(html) > limits.max_html:
                return _refused(f"html must be the HTML of the artifact, of at most {limits.max_html} characters.")
            # A chat page opens it in a frame that has the library: the line that loads one, of the version of the day, is not kept
            written = _without_state(html) if "run_queries" in chosen else _without_page_tags(_without_state(html))
            checked = Artifact(html=written).validate(engine, setup="sandbox", figures=True, components=components)
            problems = [*checked["errors"], *(warning for warning in checked["warnings"] if warning["code"] in TOOL_WARNINGS), *_artifact_problems(written)]
            if problems:
                return _refused("The artifact was not saved. Fix these errors and call save_artifact again:\n" + "\n".join(_problem_lines(problems)))
            try:
                store = ArtifactAccess(who)
                if artifact is not None and expected_version is None:
                    latest = store.summary(artifact).version
                    return _refused(f"expected_version is missing: the version of the artifact this HTML was written from (its latest is {latest}).")
                saved = store.save(Artifact(html=written, title=title, id=artifact), expected_version=expected_version if artifact is not None else None)
            except Conflict as error:
                # Someone else saved it: the model gets their page, to make the change on it
                return _refused(f"The artifact was not saved: {error}. Make the change again on this HTML, then save it with "
                                f"expected_version={error.version}:\n{store.get(artifact, error.version).html}")
            except NotFound:
                return _refused(f"The artifact was not saved: No artifact {str(artifact)[:40]} is saved here for this person: leave artifact out to save a new one.")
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

    @tool
    def get_skill() -> None:
        _get_skill(mcp, current_caller)

    @tool
    def save_skill() -> None:
        _save_skill(mcp, current_caller)

    for item in listed:
        if isinstance(item, HostTool):
            mcp.add_tool(_HostToolAdapter.of(item, current_caller))
        else:
            registered[item]()
    _SERVERS[mcp] = (base or None, current_caller, "get_skill" in chosen, "save_skill" in chosen)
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
    who = current_caller()
    if who.skills is None:
        return base
    return _with_skills(base, skills_instructions(SkillAccess(who).list(), writable=writable and not who.skills.read_only))


def _listing(store: Any) -> str:
    """What get_skill gives without an id: the skills of the caller, one per line."""
    return "\n".join(skill_lines(store.list())) or "No skill yet."


def _get_skill(mcp: FastMCP, current_caller: Callable[[], Caller]) -> None:
    """get_skill: reads the store of whoever calls (`Caller.skills`)."""

    @mcp.tool(title="Read a skill", annotations=ToolAnnotations(readOnlyHint=True), app=AppConfig(visibility=["model"]))
    def get_skill(
        id: Annotated[str | None, Field(description="The id of the skill, as the instructions or the list give it")] = None,
    ) -> ToolResult:
        """Reads a skill: a document, in markdown, that teaches a specific kind of analysis. Call it before such an
        analysis, with the id of the skill that fits, and follow it. Without an id: the list of the skills."""
        who = current_caller()
        if who.skills is None:
            return _refused("No skill is kept here for this person.")
        store = SkillAccess(who)
        try:
            if id is None or not str(id).strip():
                return ToolResult(content=_text(_listing(store)))
            skill = store.get(str(id).strip())
        except NotFound:
            return _refused(f"get_skill refused: There is no skill of id {str(id)[:80]!r}.\nThe skills:\n{_listing(store)}")
        except SkillError as error:
            return _refused(f"get_skill refused: {str(error)[:500]}\nThe skills:\n{_listing(store)}")
        except Exception:  # noqa: BLE001 - the detail goes to the log, never to the model
            log.exception("get_skill failed")
            return _refused("get_skill failed: the skills could not be read.")
        return ToolResult(content=_text(skill.markdown))


def _save_skill(mcp: FastMCP, current_caller: Callable[[], Caller]) -> None:
    """save_skill: writes in the store of whoever calls (`Caller.skills`)."""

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
        if who.skills is None or who.skills.read_only:
            return _refused("No skill can be saved here for this person.")
        try:
            skill_id = str(id).strip() if id is not None and str(id).strip() else None
            written = Skill.write(str(name or "").strip(), str(description or ""), str(markdown or ""), id=skill_id)
            saved = SkillAccess(who).save(written)
        except NotFound:
            return _refused(f"The skill was not saved: There is no skill of id {skill_id[:80]!r}: leave id out to save a new one.")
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


def _schema_error(schema: dict, arguments: dict) -> str | None:
    """What is wrong with `arguments` for the JSON Schema of a tool of the host, as the model reads it: the path of the
    field (the arguments themselves for a property missing or unknown), then the message of jsonschema. None when
    they are valid."""
    from jsonschema import Draft202012Validator
    from jsonschema.exceptions import best_match

    error = best_match(Draft202012Validator(schema).iter_errors(arguments))
    if error is None:
        return None
    path = ".".join(str(part) for part in error.absolute_path) or "arguments"
    return f"{path}: {error.message[:500]}"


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

        arguments = dict(arguments or {})
        wrong = _schema_error(self.parameters, arguments)
        if wrong:   # run is never called with arguments its schema refuses
            return _refused(f"{self.name} refused: {wrong}")

        def call() -> Any:
            return self.host_run(arguments, caller=self.current_caller())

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
