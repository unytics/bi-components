"""The sample data of the demo, in a DuckDB database in memory. Replace: connect to your warehouse instead, and delete
this file.

One dataset for every part of the server, the MCP tools as the playground: the sample orders of the documentation
(docs/examples/data/orders.csv), one row per order, with a discount column, and a second table, `countries`, for
joins. Their dates are moved, by whole days, so that the last one is yesterday: "this month" always has data, in
Claude as in the playground. The file never changes.

Cube and the dbt Semantic Layer keep their own copy of the file, with its dates (from 2025-06-01 to 2026-11-30): the
server does not hold their rows (engines/cube.py, engines/dbt_semantic_layer.py).

DEMO_TODAY (YYYY-MM-DD) sets today, for the tests: 2026-12-01 leaves the dates of the file.
"""

from __future__ import annotations

import datetime
import os
from pathlib import Path

import duckdb

DATA = Path(os.environ.get("DATA_DIR", Path(__file__).resolve().parents[1] / "data"))
ORDERS_CSV = DATA / "orders.csv"

# The countries of the orders, their region and their population (millions): a second table, for joins
COUNTRIES = [
    ("Belgium", "North-West", 11.8),
    ("France", "North-West", 68.4),
    ("Germany", "Central", 84.5),
    ("Italy", "South", 59.0),
    ("Spain", "South", 48.6),
]


def today() -> datetime.date:
    """DEMO_TODAY, or the date of the server (UTC)."""
    if os.environ.get("DEMO_TODAY"):
        return datetime.date.fromisoformat(os.environ["DEMO_TODAY"])
    return datetime.datetime.now(datetime.timezone.utc).date()


def orders_connection(path: Path | str = ORDERS_CSV, day: datetime.date | None = None) -> duckdb.DuckDBPyConnection:
    """A database with the tables `orders` (orders.csv, with a discount column) and `countries`.

    With `day`, every date is moved by the same number of whole days, so that the last one is the day before `day`:
    the data a person explores always end yesterday (`orders_connection(day=today())`, as server.py does). Without
    it, the dates of the file, as Cube and the dbt project read it.

    The dataset has no discount column: one is derived, so that the example has a ratio metric and a business
    parameter (exclude_discounts) to show. The dbt model docs/examples/metricflow/models/orders.sql writes the same
    SQL."""
    connection = duckdb.connect(":memory:")
    read = "read_csv(?, header = true)"
    shift = 0
    if day is not None:
        last = connection.execute(f"select max(date) from {read}", [str(path)]).fetchone()[0]
        shift = (day - datetime.timedelta(days=1) - last).days
    connection.execute(
        f"""
        create table orders as
        select * replace (date + ?::integer as date), round(revenue * case
            when channel = 'Marketplace' then 0.05
            when channel = 'Web' and customer_type = 'Returning' then 0.10
            else 0 end, 2) as discount
        from {read}
        """,
        [shift, str(path)],
    )
    connection.execute("create table countries (country varchar, region varchar, population_m double)")
    connection.executemany("insert into countries values (?, ?, ?)", COUNTRIES)
    return connection



def data_dates(connection: duckdb.DuckDBPyConnection) -> tuple[datetime.date, datetime.date]:
    """(the first day, the last day) of the orders of `connection`."""
    return connection.execute("select min(date), max(date) from orders").fetchone()
