"""DuckDB: named measures (a file of measures) and views (one SELECT a model writes), on a DuckDB database.

The engines of the Python package do the checks: `validate_spec`, the names of the file, `restrict_filters` for the
rights of the viewer, values that never become SQL of the page, and the check of `ViewRegistry` on the SQL of each view, at each
run. `DuckDBEngine` only puts them together:

    engine = DuckDBEngine(connection, load_measures("measures.yaml"))
    engine.query({"mode": "semantic", "metrics": ["revenue"], "dimensions": ["region"]}, rights)

Delete this file if your data is not in DuckDB: write an `Engine` with `query` and `capabilities` (see
engines/__init__.py), or use another engine of the package (metricflow.py, dbt_semantic_layer.py).
"""

from __future__ import annotations

import secrets
from pathlib import Path
from typing import Any

from bi_components import Engine, duckdb_engine, load_measures
from bi_components.views import ViewRegistry, views_engine

# The measures of the orders, which the MCP tools and the playground read: what the engine answers, what a model is told
ORDERS_MEASURES = load_measures(Path(__file__).with_name("measures.yaml"))
# Queries a dashboard can only ask by name: their definition stays on the server
NAMED_QUERIES = {
    "category_mix": {"metrics": ["revenue", "orders", "avg_order_value"], "dimensions": ["category"], "sort_by": "revenue"},
}


def measures_engine(connection: Any, measures=ORDERS_MEASURES):
    """The file of measures alone, on `connection`: the engine of the package (`duckdb_engine`), no view."""
    return duckdb_engine(measures, connection, named_queries=NAMED_QUERIES)


class DuckDBEngine(Engine):
    """The measures of `measures` (a file loaded by `load_measures`), and the views of a dashboard, on `connection`.

    - `query(spec, user)`: a query of a component. A table-mode query reads a view: its SQL comes with the query
      (`view`, as a saved artifact or a Claude artifact sends it), or with a token the server signed (`views=`, as
      the playground sends it). The view is checked again at each run; the rights apply to each table it reads.
    - `select(sql)`: one SELECT, checked by `registry.check_sql` (the tables of the database only, no table function), for
      `query_data(sql=...)` of the MCP tools.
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
        self._engine = views_engine(duckdb_engine(measures, connection, max_limit=max_rows, named_queries=named_queries), connection, self.registry, max_limit=max_rows)

    @property
    def dictionary(self) -> dict[str, Any]:
        return self._engine.dictionary

    def capabilities(self) -> dict[str, Any]:
        return self._engine.capabilities()

    def _validate_dashboard(self, html: Any, **options: Any) -> dict[str, Any]:
        """As the engine checks a dashboard (`Artifact.validate`): its measures, and each view with the database."""
        return self._engine._validate_dashboard(html, **options)

    def prompt_text(self) -> str:
        return self._engine.prompt_text()

    def query(self, spec: Any, user: dict | None = None, *, views: Any = None, options: dict | None = None) -> dict[str, Any]:
        return self._engine.query(spec, user, views=views, options=options)

    def check_select(self, sql: Any) -> str:
        """The SELECT as it runs: checked by `registry.check_sql`, written by sqlglot. Raises a ViewError (a ValueError)."""
        return self.registry.check_sql(sql)["sql"]

    def select(self, sql: Any) -> tuple[list[str], list[tuple]]:
        """(the names of the columns, the rows) of one checked SELECT, at most `max_rows` rows."""
        cursor = self.connection.cursor().execute(f"select * from (\n{self.check_select(sql)}\n) as result limit {self.max_rows}")
        return [column[0] for column in cursor.description], cursor.fetchall()
