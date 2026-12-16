"""The MCP server of this example: the tools of the Python package (`bi_components.mcp`), on the engine, the stores
and the identity of server.py. The MCP endpoint and the model of the playground (agent.py) both call `mcp_server`:
there is no second set of tools.

The tools, their checks and their limits are in the package (`create_mcp_server`): bi_components_reference,
query_data, show_dashboard, run_queries (for a Claude artifact, not the model) and save_artifact; get_skill and
save_skill with `skills`. Leave one out with
`tools=`; add one of your application with `@mcp.tool` on the server this function returns.
"""

from __future__ import annotations

from typing import Any, Callable

from bi_components.mcp import create_mcp_server
from fastmcp import FastMCP


def mcp_server(*, engine: Any, results: Any, artifacts: Any, identity: Any, public_url: str, context: str = "",
               artifact_url: Callable[[Any], str] | None = None, result_secret: bytes | None = None,
               clock: Callable[[], str] | None = None, skills: Any = None) -> FastMCP:
    """The MCP server on `engine`, keeping the results of query_data in `results` (a ResultStore) and the saved
    artifacts in `artifacts` (an ArtifactStore), with the rights of `identity` (identity.py). `public_url` is the public
    address of the MCP endpoint: the interface loads the library from PUBLIC_URL/static/, and a saved artifact is at
    PUBLIC_URL/artifacts/{id} unless `artifact_url(saved)` says otherwise (the playground gives its own page).
    `result_secret`: the key that signs the names of the results, the same for every server on `results` (random
    by default). `clock()`: the time a result is computed at, now by default (record.py fixes it). `skills`: the skills
    the model may read and save (a `Skills` of bi_components: get_skill, save_skill), none by default."""
    return create_mcp_server(
        engine,
        rights=identity.session_rights,
        author=identity.author,
        results=results,
        artifacts=artifacts,
        artifact_url=artifact_url or (lambda saved: f"{public_url}/artifacts/{saved.id}"),
        script=f"{public_url}/static/bi-components-host.js",
        context=context,
        result_secret=result_secret,
        clock=clock,
        skills=skills,
    )
