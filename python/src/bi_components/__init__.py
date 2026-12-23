"""BI Components for a Python server: engines that answer the queries of the components, and the artifacts they show.

    from bi_components import Artifact, MeasuresEngine, Limits

    engine = MeasuresEngine("measures.yaml", connection)         # or CubeEngine, MetricFlowEngine, DbtSemanticLayerEngine
    engine.answer(body, rights=rights, limits=Limits())        # a request of <source-api> -> {"answers": ...}
    engine.capabilities()                                      # what it accepts: {"mode": "capabilities"}
    artifact = Artifact(html=html, title="Sales")
    artifact.validate(engine)                                  # {"ok", "errors", "warnings"}, as the engine checks it
    artifact.render(engine, rights=rights)                     # its outputs: email, Teams, Slack, Google Chat, Excel, PNG

- An engine (`Engine`) answers the queries of the components with the rights it is given (`rights`, a `Rights`:
  required wherever data is read, opaque to the library, which hands them to the engine and keys what it keeps with
  `engine.rights_key(rights)`; the engines of this package read `{dimension: allowed values}`, `rights=None` every
  row): `MeasuresEngine` on a file of measures (`Measures`, `pip install "bi-components[duckdb]"`), `CubeEngine`
  with Cube, `MetricFlowEngine` with MetricFlow (`pip install "bi-components[metricflow]"`), `DbtSemanticLayerEngine`
  with the dbt Semantic Layer (`pip install "bi-components[dbt]"`). Your own: a subclass of `Engine` with `query` and
  `capabilities` (and `rights_key` for rights that are not a dict). Each has `answer`, `capabilities`, `reference` and
  `prompt_text`.
- `Artifact` is a dashboard (its HTML, title, id, version): `validate`, `outputs`, `plan`, `render`. `ArtifactStore`
  keeps their versions and `ConversationStore` the conversations (`Conversation`), on the file system
  (`FileSystemArtifactStore`, `FileSystemConversationStore`) or in memory (`MemoryArtifactStore`,
  `MemoryConversationStore`); `list()` gives a `Page` of `ArtifactSummary` or `ConversationSummary`. `ResultStore`
  and `MemoryResultStore` keep the results of `query_data`, each bound to the key of the rights of its caller.
- `Skill` is a markdown document that teaches the model a kind of analysis (a SKILL.md: `name`, `description`, then
  its instructions), by id; `SkillStore` keeps them, in a folder (`FileSystemSkillStore`: read-only for one kept in
  Git) or in memory (`MemorySkillStore`); `LayeredSkillStore` reads several as one (read-only layers, then a
  writable one).
- `Caller` is who sends a request: their `rights` (opaque, for the engine), `user`, and the stores of what they see
  (`artifacts`, `skills`). The host makes one per request (`caller(request)`) for `create_chat_app` and
  `create_mcp_server`, which hand it to every tool. Its `Policy` decides what they may do with each artifact and
  skill (edit, share, transfer...); `ArtifactAccess(caller)` and `SkillAccess(caller)` read the stores through it.
- `DestinationStore`, `PersonalDestination`, `send_artifact`, `SendLog`: where the outputs of an artifact are sent,
  a send, and its log.
- `query_origin()` tells your engine where the query it answers comes from, a `QueryOrigin`: the tool, the page (and
  the artifact it shows) or the render (and its artifact) the library is serving; None outside of a call of the
  library (`bi_components.origin`).
- An answer of rows (`{"contract", "columns", "rows", "meta"}`) describes its columns in `columns`: `columns_for(spec)`
  writes them for a server of its own, next to `compile_sql(spec)`; `label_of(answer, column)` and
  `format_of(answer, column)` read a label or a format; `check_answer(spec, answer)` refuses an answer that does not
  describe its rows (`bi_components.answer`).
- `static_dir()` is the folder of the JavaScript library the package carries, at its version (a `Path`): mount it in
  FastAPI (`app.mount("/bi", StaticFiles(directory=static_dir()))`) and pages load the library from your own origin.

The rest is public in its module and documented in the reference: `bi_components.errors` (every exception of the
package, each a `BIComponentsError`), `bi_components.spec` (`sanitize_spec`,
`restrict_filters`), `bi_components.sql` (`compile_sql`, `check_expression`), `bi_components.contract`
(`build_capabilities`), `bi_components.engine_layer` (`EngineLayer`, for a connector of yours), `bi_components.views`
(`ViewRegistry`), `bi_components.prompt` (`HtmlPrompt`, for a model without tools), `bi_components.outputs`,
`bi_components.channels` (an optional brick that sends: rendering never touches the network),
`bi_components.mcp.create_mcp_server` (`pip install "bi-components[mcp]"`), `bi_components.agent` (`Agent`, the loop
of a model with the tools), `bi_components.chat`, `bi_components.testing` (`recorded_model`),
`bi_components.streamlit`. See https://unytics.io/bi-components/reference/python/
"""

from importlib.metadata import PackageNotFoundError, version as _version
from typing import Any

from .errors import BIComponentsError, QueryError
from ._rights import Rights
from .answer import check_answer, columns_for, format_of, label_of
from .batch import Limits
from .cube import CubeEngine
from .engine import Engine
from .measures import MeasuresEngine, Measures
from .store import (
    Artifact,
    ArtifactStore,
    ArtifactSummary,
    Conversation,
    ConversationStore,
    ConversationSummary,
    FileSystemArtifactStore,
    FileSystemConversationStore,
    MemoryArtifactStore,
    MemoryConversationStore,
    MemoryResultStore,
    Page,
    ResultStore,
    Share,
    Sharing,
)
from .caller import Caller
from .policy import ArtifactAccess, Level, Policy, SkillAccess
from .destinations import (
    Destination,
    DestinationAccess,
    DestinationStore,
    FernetVault,
    FileSystemDestinationStore,
    FileSystemSendLog,
    MemoryDestinationStore,
    MemorySendLog,
    PersonalDestination,
    SendLog,
    SendRecord,
    send_artifact,
)
from .schedules import (
    FileSystemScheduleStore,
    MemoryScheduleStore,
    Schedule,
    ScheduleAccess,
    ScheduleRun,
    ScheduleStore,
    run_due_schedules,
    run_schedule,
)
from .origin import QueryOrigin, query_origin, query_origin_set
from .skills import FileSystemSkillStore, LayeredSkillStore, MemorySkillStore, Skill, SkillStore, SkillSummary
from .usage import FileSystemUsageLog, MemoryUsageLog, ModelUsage, Quota, UsageLog, check_chat_quota
from .validate import static_dir

try:
    __version__ = _version("bi-components")
except PackageNotFoundError:  # the folder is used without being installed
    __version__ = "0.0.0"

# Imported when asked: their extras (MetricFlow, the client of dbt Labs) are optional, and slow to import
_LAZY = {"MetricFlowEngine": "metricflow", "DbtSemanticLayerEngine": "dbt_semantic_layer"}


def __getattr__(name: str) -> Any:
    if name in _LAZY:
        from importlib import import_module

        return getattr(import_module(f".{_LAZY[name]}", __name__), name)
    raise AttributeError(f"module 'bi_components' has no attribute {name!r}")


# MetricFlowEngine and DbtSemanticLayerEngine are not in __all__: `import *` must not need their extras
__all__ = [
    "Engine", "MeasuresEngine", "CubeEngine", "Measures",
    "Limits", "QueryError", "BIComponentsError", "Rights",
    "Artifact", "Conversation", "ArtifactSummary", "ConversationSummary", "Page",
    "ArtifactStore", "FileSystemArtifactStore", "MemoryArtifactStore",
    "ConversationStore", "FileSystemConversationStore", "MemoryConversationStore",
    "ResultStore", "MemoryResultStore",
    "Skill", "SkillSummary", "SkillStore", "FileSystemSkillStore", "MemorySkillStore", "LayeredSkillStore", "Caller",
    "Policy", "Level", "Share", "Sharing", "ArtifactAccess", "SkillAccess",
    "Destination", "DestinationStore", "FileSystemDestinationStore", "MemoryDestinationStore", "FernetVault", "PersonalDestination", "DestinationAccess",
    "SendLog", "SendRecord", "FileSystemSendLog", "MemorySendLog", "send_artifact",
    "Schedule", "ScheduleStore", "FileSystemScheduleStore", "MemoryScheduleStore", "ScheduleAccess", "ScheduleRun", "run_schedule", "run_due_schedules",
    "Quota", "check_chat_quota", "UsageLog", "ModelUsage", "FileSystemUsageLog", "MemoryUsageLog",
    "QueryOrigin", "query_origin", "query_origin_set",
    "static_dir",
    "columns_for", "label_of", "format_of", "check_answer",
]
