"""BI Components for a Python server: the queries of the components, checked, compiled and answered.

    from bi_components import answer_batch, validate_spec, restrict_filters, compile_sql

- `validate_spec` rebuilds a clean query from what a page sent;
- `restrict_filters` applies the rights of the user (row-level security);
- `compile_sql` turns a table-mode query into DuckDB SQL (or another dialect, and checked on its syntax tree, with sqlglot);
- `answer_batch` answers a request of `<source-api>`, and `answer_queries` the same with the `Limits` of a page;
- `capabilities` says what your engine accepts, for `{"mode": "capabilities"}` (`bi_components.contract`);
- `load_measures` reads a file of measures: an engine for named measures, a dictionary, a text for a model;
- `validate_dashboard(html, measures=...)` checks a dashboard before it is shown: the rules of the JavaScript
  validator, and its queries as the engine would check them;
- `components_reference` tells a model the tags of BI Components (`bi_components.conversation`, with the other
  helpers of a conversation loop; `bi_components.mcp_app` for the tools of an MCP server);
- `bi_components.mcp.create_mcp_server(engine, ...)` is an MCP server whose answers are dashboards, with FastMCP
  (`pip install "bi-components[mcp]"`): its tools, their checks and their limits;
- `bi_components.agent.run_turn(model, messages, server)` is the loop of a conversation over that server, for the
  model of your choice, and answers typed parts (text, tool, visual, artifact); `python -m bi_components chat` serves
  it with the chat kit (`pip install "bi-components[chat]"`);
- `static_dir()` is the folder of the JavaScript library the package carries, at its version: mount it in FastAPI
  (`app.mount("/bi", StaticFiles(directory=static_dir()))`) and pages load the library from your own origin;
- `bi_components.streamlit.dashboard` shows a sandboxed dashboard in a Streamlit app, and
  `bi_components.streamlit.visual` the frozen figures of a conversation, each in a frame of its own;
- `bi_components.metricflow.metricflow_engine` answers the queries with MetricFlow, the semantic layer of dbt
  (`pip install "bi-components[metricflow]"`), `bi_components.cube.cube_engine` with Cube, and
  `bi_components.dbt_semantic_layer.dbt_semantic_layer_engine` with the dbt Semantic Layer
  (`pip install "bi-components[dbt]"`);
- `FileSystemArtifactStore` and `FileSystemConversationStore` keep the artifacts (versioned HTML) and the
  conversations of an application in a folder (`bi_components.store`: `ArtifactStore`, `ConversationStore`, the
  base classes of another storage), and `MemoryResultStore` the results of `query_data` (`ResultStore`);
- `bi_components.outputs` plans, answers and renders the outputs a dashboard declares (an email with its images and
  attachments, cards for Teams, Slack and Google Chat, Excel, PNG): `render_with_engine(html, engine)`. It renders,
  the host sends.
- `bi_components.channels` is the host's side: `SlackWebhook`, `TeamsWebhook`, `GoogleChatWebhook`, `SendGridEmail`
  and `SmtpEmail` send those outputs (`render_and_send(html, engine, deliveries)`), and never show their address.

No dependency (PyYAML for a file of measures in YAML: `pip install "bi-components[yaml]"`; sqlglot for
`compile_sql(..., check="ast", dialect=...)` and the SQL of `validate_dashboard`: `pip install "bi-components[sqlglot]"`). The first three are ports of the JavaScript of the library (`src/connectors/`), and run the
same test cases. See https://unytics.io/bi-components/reference/python/
"""

from importlib.metadata import PackageNotFoundError, version as _version

from ._js import QueryError
from .batch import Limits, answer_batch, answer_queries
from .contract import CONTRACT, capabilities
from .conversation import components_reference, correction_message, dictionary_text, extract_html, system_prompt
from .measures import MeasuresError, Model, combine_engines, load_measures
from .spec import restrict_filters, sanitize_date_range, sanitize_filters, validate_spec
from .sql import (
    applicable_filters,
    check_expression,
    check_table_spec,
    compile_sql,
    validate_expression,
    validate_table_spec,
)
from .syntax_tree import validate_expression_tree  # imports sqlglot only when it is called
from .validate import static_dir, validate_dashboard
from .store import (
    ArtifactStore,
    ArtifactSummary,
    ArtifactVersion,
    Conversation,
    ConversationStore,
    ConversationSummary,
    FileSystemArtifactStore,
    FileSystemConversationStore,
    MemoryResultStore,
    Page,
    ResultStore,
)
from . import outputs  # noqa: E402 - plan, answers and render of the output tags (email, Teams, Slack, Chat, Excel, PNG)
from .outputs import render_with_engine  # noqa: E402

try:
    __version__ = _version("bi-components")
except PackageNotFoundError:  # the folder is used without being installed
    __version__ = "0.0.0"

__all__ = [
    "QueryError",
    "answer_batch", "answer_queries", "Limits",
    "CONTRACT", "capabilities",
    "load_measures", "Model", "MeasuresError", "combine_engines",
    "validate_spec", "restrict_filters", "sanitize_filters", "sanitize_date_range",
    "compile_sql", "check_table_spec", "validate_table_spec", "validate_expression", "check_expression", "applicable_filters",
    "validate_expression_tree",
    "system_prompt", "components_reference", "dictionary_text", "extract_html", "correction_message", "validate_dashboard",
    "static_dir",
    "outputs", "render_with_engine",
    "ArtifactStore", "ArtifactVersion", "ArtifactSummary", "FileSystemArtifactStore",
    "Conversation", "ConversationStore", "ConversationSummary", "FileSystemConversationStore", "Page",
    "ResultStore", "MemoryResultStore",
]
