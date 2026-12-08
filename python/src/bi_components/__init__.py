"""BI Components for a Python server: the queries of the components, checked, compiled and answered.

    from bi_components import answer_batch, validate_spec, restrict_filters, compile_sql

- `validate_spec` rebuilds a clean query from what a page sent;
- `restrict_filters` applies the rights of the user (row-level security);
- `compile_sql` turns a table-mode query into DuckDB SQL;
- `answer_batch` answers a request of `<source-api>`;
- `capabilities` says what your engine accepts, for `{"mode": "capabilities"}` (`bi_components.contract`);
- `load_measures` reads a file of measures: an engine for named measures, a dictionary, a text for a model;
- `bi_components.streamlit.dashboard` shows a sandboxed dashboard in a Streamlit app.

No dependency (PyYAML for a file of measures in YAML: `pip install "bi-components[yaml]"`). The first three are ports of the JavaScript of the library (`src/connectors/`), and run the
same test cases. See https://unytics.io/bi-components/guides/python/
"""

from importlib.metadata import PackageNotFoundError, version as _version

from ._js import QueryError
from .batch import answer_batch
from .contract import CONTRACT, capabilities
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

try:
    __version__ = _version("bi-components")
except PackageNotFoundError:  # the folder is used without being installed
    __version__ = "0.0.0"

__all__ = [
    "QueryError",
    "answer_batch",
    "CONTRACT", "capabilities",
    "load_measures", "Model", "MeasuresError", "combine_engines",
    "validate_spec", "restrict_filters", "sanitize_filters", "sanitize_date_range",
    "compile_sql", "check_table_spec", "validate_table_spec", "validate_expression", "check_expression", "applicable_filters",
]
