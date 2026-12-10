"""The sample data of the demo, in DuckDB databases in memory. Replace: connect to your warehouse instead, and delete
this file.

- the sales (docs/examples/data/sales.csv): twelve fake stores, one row per store and per day, read by the MCP
  tools. Their dates are moved, by whole days, so that the last one is yesterday: "this month" always has data;
- the orders (docs/examples/data/orders.csv): the public sample orders of the documentation, read by the playground
  page, with a discount column and a second table, `countries`, for joins.

DEMO_TODAY (YYYY-MM-DD) sets today, for the tests.
"""

from __future__ import annotations

import datetime
import os
from pathlib import Path

import duckdb

DATA = Path(os.environ.get("DATA_DIR", Path(__file__).resolve().parents[1] / "data"))
SALES_CSV = DATA / "sales.csv"
SALES_MEASURES = DATA / "sales_measures.json"
ORDERS_CSV = DATA / "orders.csv"

SALES_COLUMNS = "{'date': 'DATE', 'region': 'VARCHAR', 'store': 'VARCHAR', 'revenue': 'BIGINT', 'tickets': 'BIGINT'}"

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


def load_sales(connection: duckdb.DuckDBPyConnection, path: Path, day: datetime.date) -> int:
    """The table sales: the rows of the file, their dates moved by whole days so that the last one is the day before
    `day`. The file never changes; the data a person explores always ends yesterday. Returns the shift, in days."""
    read = f"read_csv(?, header = true, columns = {SALES_COLUMNS})"
    last = connection.execute(f"select max(date) from {read}", [str(path)]).fetchone()[0]
    shift = (day - datetime.timedelta(days=1) - last).days
    connection.execute(f"create or replace table sales as select date + ?::integer as date, region, store, revenue, tickets from {read}", [shift, str(path)])
    return shift


def sales_connection(path: Path = SALES_CSV, day: datetime.date | None = None) -> duckdb.DuckDBPyConnection:
    """A database with the table `sales`, ending yesterday."""
    connection = duckdb.connect(":memory:")
    load_sales(connection, path, day or today())
    return connection


def orders_connection(path: Path | str = ORDERS_CSV) -> duckdb.DuckDBPyConnection:
    """A database with the tables `orders` (orders.csv, with a discount column) and `countries`.

    The dataset has no discount column: one is derived, so that the example has a ratio metric and a business
    parameter (exclude_discounts) to show. The dbt model docs/examples/metricflow/models/orders.sql writes the same
    SQL."""
    connection = duckdb.connect(":memory:")
    connection.execute(
        """
        create table orders as
        select *, round(revenue * case
            when channel = 'Marketplace' then 0.05
            when channel = 'Web' and customer_type = 'Returning' then 0.10
            else 0 end, 2) as discount
        from read_csv(?, header = true)
        """,
        [str(path)],
    )
    connection.execute("create table countries (country varchar, region varchar, population_m double)")
    connection.executemany("insert into countries values (?, ?, ?)", COUNTRIES)
    return connection
