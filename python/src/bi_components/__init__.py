"""BI Components for a Python server: engines that answer the queries of the components, and the artifacts they show.

    from bi_components import Artifact, Limits, duckdb_engine

    engine = duckdb_engine("measures.yaml", connection)        # or cube_engine, metricflow_engine, dbt_semantic_layer_engine
    engine.answer(body, user=rights, limits=Limits())          # a request of <source-api> -> {"answers": ...}
    engine.capabilities()                                      # what it accepts: {"mode": "capabilities"}
    artifact = Artifact(html=html, title="Sales")
    artifact.validate(engine)                                  # {"ok", "errors", "warnings"}, as the engine checks it
    artifact.render(engine, user=rights)                       # its outputs: email, Teams, Slack, Google Chat, Excel, PNG

- An engine (`Engine`) answers the queries of the components with the rights of the viewer (`user`,
  `{dimension: allowed values}`): `duckdb_engine` on a file of measures (`load_measures`), `cube_engine` with Cube,
  `metricflow_engine` with MetricFlow (`pip install "bi-components[metricflow]"`), `dbt_semantic_layer_engine` with the
  dbt Semantic Layer (`pip install "bi-components[dbt]"`). Your own: a subclass of `Engine` with `query` and
  `capabilities`. Each has `answer`, `capabilities`, `reference` and `prompt_text` (for a model), `render_outputs`.
- `Artifact` is a dashboard (its HTML, title, id, version): `validate`, `outputs`, `render`. `ArtifactStore` keeps
  their versions and `ConversationStore` the conversations (`Conversation`), `FileSystemArtifactStore` and
  `FileSystemConversationStore` in a folder; `ResultStore` and `MemoryResultStore` the results of `query_data`.
- `static_dir()` is the folder of the JavaScript library the package carries, at its version: mount it in FastAPI
  (`app.mount("/bi", StaticFiles(directory=static_dir()))`) and pages load the library from your own origin.

The rest is public in its module and documented in the reference: `bi_components.spec` (`validate_spec`,
`restrict_filters`), `bi_components.sql` (`compile_sql`, `validate_expression`), `bi_components.contract`
(`capabilities`), `bi_components.engine_layer` (`EngineLayer`, for a connector of yours), `bi_components.views`
(`ViewRegistry`), `bi_components.conversation` (`HtmlPrompt`, for a model without tools), `bi_components.outputs`,
`bi_components.channels` (the host's side: it renders, the host sends), `bi_components.mcp.create_mcp_server`
(`pip install "bi-components[mcp]"`), `bi_components.agent` (the loop of a model with the tools),
`bi_components.testing` (`recorded_model`), `bi_components.streamlit`. See
https://unytics.io/bi-components/reference/python/
"""

from importlib.metadata import PackageNotFoundError, version as _version
from typing import Any

from ._js import QueryError
from .batch import Limits
from .cube import cube_engine
from .engine import Engine
from .measures import duckdb_engine, load_measures
from .store import (
    Artifact,
    ArtifactStore,
    Conversation,
    ConversationStore,
    FileSystemArtifactStore,
    FileSystemConversationStore,
    MemoryResultStore,
    ResultStore,
)
from .validate import static_dir

try:
    __version__ = _version("bi-components")
except PackageNotFoundError:  # the folder is used without being installed
    __version__ = "0.0.0"

# Imported when asked: their extras (MetricFlow, the client of dbt Labs) are optional, and slow to import
_LAZY = {"metricflow_engine": "metricflow", "dbt_semantic_layer_engine": "dbt_semantic_layer"}


def __getattr__(name: str) -> Any:
    if name in _LAZY:
        from importlib import import_module

        return getattr(import_module(f".{_LAZY[name]}", __name__), name)
    raise AttributeError(f"module 'bi_components' has no attribute {name!r}")


# metricflow_engine and dbt_semantic_layer_engine are not in __all__: `import *` must not need their extras
__all__ = [
    "Engine", "duckdb_engine", "cube_engine", "load_measures",
    "Limits", "QueryError",
    "Artifact", "Conversation",
    "ArtifactStore", "FileSystemArtifactStore", "ConversationStore", "FileSystemConversationStore", "ResultStore", "MemoryResultStore",
    "static_dir",
]
