"""DuckDB: named measures (a file of measures) and views (one SELECT a model writes), on a DuckDB database.

The engines of the Python package do the checks: `sanitize_spec`, the names of the file, `restrict_filters` for the
rights of the viewer, values that never become SQL of the page, and the check of `ViewRegistry` on the SQL of each view, at each
run. `PlaygroundEngine` only puts them together:

    engine = PlaygroundEngine(connection, Measures.load("measures.yaml"))
    engine.query({"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["region"]}, rights=rights)

Delete this file if your data is not in DuckDB: write an `Engine` with `query` and `capabilities` (see
engines/__init__.py), or use another engine of the package (metricflow.py, dbt_semantic_layer.py).
"""

from __future__ import annotations

import secrets
from pathlib import Path
from typing import Any

from bi_components import MeasuresEngine, Engine, Measures, Rights
from bi_components.views import ViewRegistry

# The measures of the orders, which the MCP tools and the playground read: what the engine answers, what a model is told
ORDERS_MEASURES = Measures.load(Path(__file__).with_name("measures.yaml"))
# Queries a dashboard can only ask by name: their definition stays on the server
NAMED_QUERIES = {
    "category_mix": {"measures": ["revenue", "orders", "avg_order_value"], "dimensions": ["category"], "sort_by": "revenue"},
}


def measures_engine(connection: Any, measures=ORDERS_MEASURES):
    """The file of measures alone, on `connection`: the engine of the package (`MeasuresEngine`), no view."""
    return MeasuresEngine(measures, connection, named_queries=NAMED_QUERIES)


class PlaygroundEngine(Engine):
    """The measures of `measures` (a file loaded by `Measures.load`), and the views of a dashboard, on `connection`.

    - `query(spec, rights=..., options=...)`: a query of a component. A table-mode query reads a view: its SQL comes with
      the query (`view`, as a saved artifact or a Claude artifact sends it), or with a token the server signed
      (`options={"views": token}`, as the playground sends it). The view is checked again at each run; the rights
      apply to each table it reads.
    - `check_select(sql)` and `select(sql, rights=...)`: one SELECT, checked by `registry.check_sql` (the tables of the
      database only, no table function), with the rights applied to each table it reads, for `query_data(sql=...)` of
      the MCP tools.
    - `secret`: the key that signs the views a server gives back as a token (the same for every instance). A random
      one by default: the tokens last as long as the process.
    - `max_rows`: the rows a query may return; one more than a result may hold, so that a bigger one is refused,
      not cut (tools.MAX_ROWS)."""

    def __init__(self, connection: Any, measures, *, named_queries: dict | None = None, secret: str | None = None, max_rows: int = 2001):
        self.connection = connection
        self.measures = measures
        self.max_rows = max_rows
        names = [row[0] for row in connection.execute("select table_name from information_schema.tables where table_schema = 'main' order by 1").fetchall()]
        self.tables = {name: [row[0] for row in connection.execute(f'describe "{name}"').fetchall()] for name in names}
        self.registry = ViewRegistry.for_duckdb(connection, self.tables, secret=secret or secrets.token_hex(32))
        self._engine = self.registry.engine(MeasuresEngine(measures, connection, max_limit=max_rows, named_queries=named_queries), connection, max_limit=max_rows)

    @property
    def dictionary(self) -> dict[str, Any]:
        return self._engine.dictionary

    def capabilities(self) -> dict[str, Any]:
        return self._engine.capabilities()

    def validation_options(self) -> dict[str, Any]:
        """As the engine checks a dashboard (`Artifact.validate`): its measures, and each view with the database."""
        return self._engine.validation_options()

    def prompt_text(self) -> str:
        return self._engine.prompt_text()

    def query(self, spec: Any, *, rights: Rights, options: dict | None = None) -> dict[str, Any]:
        return self._engine.query(spec, rights=rights, options=options)

    def rights_key(self, rights: Rights) -> str:
        # The rights go to the engine it wraps: the key is that engine's
        return self._engine.rights_key(rights)

    def check_select(self, sql: Any) -> str:
        """The SELECT as it runs: checked by `registry.check_sql`, written by sqlglot. Raises a ViewError (a QueryError)."""
        return self._engine.check_select(sql)

    def select(self, sql: Any, *, rights: Rights) -> tuple[list[str], list[tuple]]:
        """(the names of the columns, the rows) of one checked SELECT, at most `max_rows` rows, with `rights`."""
        return self._engine.select(sql, rights=rights)
