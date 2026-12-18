"""The MCP server of this example: the tools of the Python package (`bi_components.mcp`), on the engine, the stores
and the identity of server.py. The MCP endpoint and the model of the playground (agent.py) both call `mcp_server`:
there is no second set of tools.

The tools, their checks and their limits are in the package (`create_mcp_server`): bi_components_reference,
describe_data, query_data, show_dashboard, run_queries (for a Claude artifact, not the model) and save_artifact;
get_skill and save_skill when named in `tools`. Each reads `caller(request)` once per call: a `Caller` of the package,
with the rights of whoever calls and their stores. Add a tool of your application to `tools` (a `HostTool`, which gets
the caller too).
"""

from __future__ import annotations

from typing import Any, Callable, Iterable

from bi_components.mcp import DEFAULT_TOOLS, create_mcp_server
from fastmcp import FastMCP

TOOLS = (*DEFAULT_TOOLS, "save_artifact")


def mcp_server(*, engine: Any, results: Any, caller: Callable[[Any], Any], public_url: str, instructions: str = "",
               artifact_url: Callable[[Any], str] | None = None, result_secret: bytes | None = None,
               clock: Callable[[], str] | None = None, tools: Iterable[Any] = TOOLS) -> FastMCP:
    """The MCP server on `engine`, keeping the results of query_data in `results` (a ResultStore), for whoever
    `caller(request)` says (a `Caller`: their rights, where save_artifact keeps their dashboards, their skills).
    `public_url` is the public address of the MCP endpoint: the interface loads the library from PUBLIC_URL/static/,
    and a saved artifact is at PUBLIC_URL/artifacts/{id} unless `artifact_url(saved)` says otherwise (the playground
    gives its own page). `result_secret`: the key that signs the names of the results, the same for every server on
    `results` (random by default). `clock()`: the time a result is computed at, now by default (record.py fixes it).
    `tools`: those of the package (with get_skill and save_skill for the skills of the caller), and HostTools of
    yours. `instructions`: what the model must know of the data and of the page, after the instructions of the tools."""
    return create_mcp_server(
        engine,
        caller=caller,
        results=results,
        tools=list(tools),
        artifact_url=artifact_url or (lambda saved: f"{public_url}/artifacts/{saved.id}"),
        script=f"{public_url}/static/bi-components-host.js",
        instructions=instructions,
        result_secret=result_secret,
        clock=clock,
    )
