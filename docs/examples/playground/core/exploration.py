"""Exploration: the file of measures, and views the model writes, run on DuckDB by this server.

A question the measures cannot answer (the top categories of each region, a moving average, the share of a country
within its region) needs a join, a window or a CTE. With this engine, the model writes a view in its dashboard:

    <source-view name="top_categories" date-column="date">select ... from orders join countries using (country)</source-view>
    <bar-chart table="top_categories" measure="sum(revenue)" by="category"></bar-chart>

The server takes the view out of the dashboard, checks its SQL (`bi_components.views`: one SELECT, on orders and
countries only, no table function, no unknown function), and gives the page a token: the checked views, signed.
The frame only ever sends `table="top_categories"` and SQL expressions, never the SQL of the view. Each query runs
with the view as a CTE, and the rights of the viewer apply to each table the view reads (the countries of their
profile). The answers carry `meta.certified: false`: the components show them as exploratory.

Needs sqlglot (`pip install "bi-components[sqlglot]"`): without it the engine is offered disabled, with the reason.
"""

from __future__ import annotations

import hashlib
import os

from bi_components.views import ViewRegistry, duckdb_describe, views_engine

# A second table, for joins: the countries of the orders, their region and their population (millions)
COUNTRIES = [
    ("Belgium", "North-West", 11.8),
    ("France", "North-West", 68.4),
    ("Germany", "Central", 84.5),
    ("Italy", "South", 59.0),
    ("Spain", "South", 48.6),
]

# The key that signs the views of the dashboards. Set BIC_VIEWS_SECRET on the server, the same for every instance.
# Without it, a key derived from a public text: the views of a token are checked again whenever it is read
# (ViewRegistry.resolve), so a token written by someone else runs no more than a model could write, on the public
# sample orders. An application with data of its own sets its own secret.
def _secret() -> str:
    return os.environ.get("BIC_VIEWS_SECRET") or hashlib.sha256(b"bi-components playground: public sample orders").hexdigest()


def add_countries(connection) -> None:
    """The table `countries` next to `orders`, in the DuckDB database of the engines."""
    connection.execute("create table if not exists countries (country varchar, region varchar, population_m double)")
    if not connection.execute("select count(*) from countries").fetchone()[0]:
        connection.executemany("insert into countries values (?, ?, ?)", COUNTRIES)


def exploration_engine(connection, engine):
    """(the engine, None), or (None, why it cannot run here). `engine` answers every query that is not on a view."""
    try:
        import sqlglot  # noqa: F401
    except ImportError:
        return None, 'Off on this server: pip install "bi-components[sqlglot]"'
    add_countries(connection)
    tables = {}
    for table in ("orders", "countries"):
        tables[table] = [row[0] for row in connection.execute(f"describe {table}").fetchall()]
    registry = ViewRegistry(tables, secret=_secret(), dialect="duckdb", describe=duckdb_describe(connection))
    return views_engine(engine, connection, registry), None


VIEWS_PROMPT = """## Views: for what the measures cannot answer

The measures above are certified. For a question they cannot answer (a top N within each group, a moving average,
a share within a group, a join with the countries), write a view: one SELECT in DuckDB SQL, then components with
table="its name", whose measure and by are SQL expressions on the columns of the view. The server checks and runs
the view; its components are marked exploratory. Never recompute a measure of the dictionary in a view.

<source-view name="NAME" date-column="date">select ... from orders join countries using (country) ...</source-view>
<bar-chart table="NAME" measure="sum(revenue)" by="region"></bar-chart>

- date-column: the date column of the view, for the period, time="month" and compare. Keep the dates in the view
  (no filter on the period): the page filters them.
- Only these tables, and standard SQL functions (no read_csv, no file):
{tables}
- One view per dataset, at most 8; a view reads tables, not another view.
"""


def views_prompt(engine) -> str:
    """What the model is told of the views: the tables it may read, with their columns."""
    tables = engine.registry.tables
    return VIEWS_PROMPT.format(tables="\n".join(f"  {name}: {', '.join(columns)}" for name, columns in tables.items()))
