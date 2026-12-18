"""Where a query comes from: what the library serves when it calls your engine, for your measures.

    from bi_components import query_origin

    class MeasuredEngine(Engine):
        def query(self, spec, *, rights, options=None):
            origin = query_origin()          # None when the library serves no call (your own code calls the engine)
            started = time.monotonic()
            try:
                return self.inner.query(spec, rights=rights, options=options)
            finally:
                log(duration=time.monotonic() - started, **(origin.to_dict() if origin else {}))

The library sets it around each call it serves, in the thread where your engine runs (a `ContextVar`: it follows
`run_in_threadpool`, `asyncio.to_thread`, `anyio.to_thread` and the thread of a `HostTool`):

| `kind` | Served by | `tool` | `artifact`, `version` |
|---|---|---|---|
| `"tool"` | a tool of the MCP server: `query_data`, `run_queries` (a Claude artifact), a `HostTool` of yours | its name | None |
| `"page"` | `api/queries` of the chat app (a saved artifact in the panel), `bi_components.streamlit.dashboard` | None | what the page says it shows, when it says it |
| `"render"` | `Artifact.render` and `Plan.answers` (outputs, scheduled sends) | the tool that renders, if a tool does | the artifact rendered, with `Artifact.render` |

It holds neither the rights nor anything of the query: your engine has them. `artifact` and `version` of a page are
what the browser sends (`{"artifact": {"id", "version"}}` next to the queries): for your measures only, never for
access, which the rights decide. `with query_origin_set(QueryOrigin(...))` sets it around a call of your own (your
own endpoint of `<source-api>`, a job).

Extension points: none (a value, read with `query_origin()`).
"""

from __future__ import annotations

from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import asdict, dataclass
from typing import Any, Iterator

__all__ = ["QueryOrigin", "query_origin", "query_origin_set"]

KINDS = ("tool", "page", "render")

_ORIGIN: ContextVar[QueryOrigin | None] = ContextVar("bi_components_query_origin", default=None)


@dataclass(frozen=True)
class QueryOrigin:
    """Where the queries of a call come from: `kind` ("tool", "page" or "render"), the `tool` that sent them, the
    `artifact` and its `version` they are the figures of. See the module."""

    kind: str
    tool: str | None = None
    artifact: str | None = None
    version: int | None = None

    def __post_init__(self) -> None:
        if self.kind not in KINDS:
            raise ValueError(f"The kind of a query origin is one of {', '.join(KINDS)}, got {self.kind!r}")
        if self.tool is not None and not isinstance(self.tool, str):
            raise TypeError("tool is the name of a tool, a text")
        if self.artifact is not None and not isinstance(self.artifact, str):
            raise TypeError("artifact is the id of an artifact, a text")
        if self.version is not None and (isinstance(self.version, bool) or not isinstance(self.version, int)):
            raise TypeError("version is the number of a version, an int")

    def to_dict(self) -> dict[str, Any]:
        """`{"kind", "tool", "artifact", "version"}`, for a line of your log."""
        return asdict(self)


def query_origin() -> QueryOrigin | None:
    """The origin of the call the library is serving in this thread; None outside of one."""
    return _ORIGIN.get()


@contextmanager
def query_origin_set(origin: QueryOrigin | None) -> Iterator[QueryOrigin | None]:
    """Sets the origin around a block: `with query_origin_set(QueryOrigin("page")): engine.answer(...)`."""
    if origin is not None and not isinstance(origin, QueryOrigin):
        raise TypeError("query_origin_set takes a QueryOrigin, or None")
    token = _ORIGIN.set(origin)
    try:
        yield origin
    finally:
        _ORIGIN.reset(token)


def _serving(kind: str, *, tool: str | None = None, artifact: str | None = None, version: int | None = None) -> Any:
    """The origin of a call of the library, inside the one it may serve already: a render keeps the tool that asked
    for it; a render inside a render keeps the artifact of the outer one."""
    outer = _ORIGIN.get()
    if outer is not None and outer.kind == kind == "render" and artifact is None:
        return query_origin_set(outer)
    inherited = outer.tool if outer is not None and tool is None else tool
    return query_origin_set(QueryOrigin(kind, tool=inherited, artifact=artifact, version=version))
