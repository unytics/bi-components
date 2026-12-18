"""The sample data of the demo, in a DuckDB database in memory. Replace: connect to your warehouse instead, and delete
this file.

One dataset for the MCP tools and the playground: the orders of an online optician, one row per order, generated
from 2025-01-01 to yesterday, and a second table, `countries`, for joins. The rows of a day depend only on that day
and on SEED: generated today or in a year, the rows of a past day are the same, byte for byte (`hashlib`, never
`random`). A conversation that froze the figures of a closed period (data/conversations/) still agrees with the live
dashboards, while "this month" always has data.

What the rows hold, to be found again by a question:
- a season: more orders in November and December, fewer in January, February and August; sunglasses in summer;
- the week: Saturday is the busiest day; on Sunday the stores sell little and the Web more;
- a mild growth: about 10% more orders a year;
- the promotion of Black Friday, from the Friday to the Monday after: about three times the orders, mostly on the
  Web, and more new customers;
- an incident of the Web checkout, from 2026-09-08 to 2026-09-21: the Web gets a third of its orders, and the
  revenue of September 2026 drops ("why did revenue drop in September 2026?").

The schema is that of docs/examples/data/orders.csv (date, country, category, channel, customer_type, quantity,
revenue), with the same derived discount column: engines/measures.yaml, the views and the dbt project read both.
That file is still the data of the documentation, of the tests, of Cube and of the dbt Semantic Layer, which keep
their own copy of it, with its dates, from 2025-06-01 to 2026-11-30 (`file_orders_connection`, engines/cube.py,
engines/dbt_semantic_layer.py).

    python docs/examples/server/demo_data.py 2026-12-13 > orders.csv    # the rows up to that day, as CSV
"""

from __future__ import annotations

import datetime
import hashlib
import os
from pathlib import Path

import duckdb

DATA = Path(os.environ.get("DATA_DIR", Path(__file__).resolve().parents[1] / "data"))
ORDERS_CSV = DATA / "orders.csv"

COLUMNS = ("date", "country", "category", "channel", "customer_type", "quantity", "revenue")
START = datetime.date(2025, 1, 1)   # the first day of the generated orders
SEED = "bi-components demo orders v1"

# The countries of the orders: their region and population (millions), a second table for joins, and their share
COUNTRIES = [
    ("Belgium", "North-West", 11.8),
    ("France", "North-West", 68.4),
    ("Germany", "Central", 84.5),
    ("Italy", "South", 59.0),
    ("Spain", "South", 48.6),
]
COUNTRY_WEIGHTS = {"Belgium": 1.0, "France": 5.0, "Germany": 3.0, "Italy": 2.0, "Spain": 2.0}
CHANNEL_WEIGHTS = {"Store": 6.0, "Web": 3.0, "Marketplace": 1.0}
CATEGORY_PRICES = {"Glasses": 180.0, "Sunglasses": 120.0, "Lenses": 60.0, "Accessories": 25.0}
CATEGORY_WEIGHTS = {"Glasses": 5.0, "Sunglasses": 3.0, "Lenses": 4.0, "Accessories": 2.0}
CUSTOMER_WEIGHTS = {"New": 2.0, "Returning": 3.0}

BASE_ORDERS = 6.0                                                             # a day of January 2025, before the factors
MONTHS = (0.80, 0.82, 0.95, 1.00, 1.05, 1.08, 1.05, 0.88, 1.00, 1.03, 1.15, 1.30)   # January to December
SUNGLASSES = (0.4, 0.5, 0.8, 1.2, 1.6, 2.0, 2.1, 1.8, 1.0, 0.6, 0.4, 0.5)          # their weight, by month
WEEKDAYS = (0.90, 0.92, 0.95, 1.00, 1.10, 1.30, 0.75)                               # Monday to Sunday
GROWTH = 0.10                                                                       # more orders each year
WEB_INCIDENT = (datetime.date(2026, 9, 8), datetime.date(2026, 9, 21))              # the Web checkout fails


def black_friday(year: int) -> datetime.date:
    """The day after the fourth Thursday of November."""
    first = datetime.date(year, 11, 1)
    thursday = first + datetime.timedelta(days=(3 - first.weekday()) % 7 + 21)
    return thursday + datetime.timedelta(days=1)


def _uniforms(*key: object) -> list[float]:
    """Eight numbers in [0, 1), from a hash of `key` and SEED: the same on any machine, at any date."""
    digest = hashlib.blake2b("|".join((SEED, *map(str, key))).encode(), digest_size=32).digest()
    return [int.from_bytes(digest[i:i + 4], "big") / 2**32 for i in range(0, 32, 4)]


def _pick(weights: dict[str, float], u: float) -> str:
    total = sum(weights.values())
    left = u * total
    for name, weight in weights.items():
        left -= weight
        if left < 0:
            return name
    return name


def day_rows(day: datetime.date) -> list[tuple]:
    """The orders of `day`: (date, country, category, channel, customer_type, quantity, revenue). They depend only on
    `day` and SEED."""
    promotion = black_friday(day.year) <= day <= black_friday(day.year) + datetime.timedelta(days=3)
    incident = WEB_INCIDENT[0] <= day <= WEB_INCIDENT[1]
    sunday = day.weekday() == 6
    mean = (BASE_ORDERS * MONTHS[day.month - 1] * WEEKDAYS[day.weekday()]
            * (1 + GROWTH * (day - START).days / 365.25) * (3.0 if promotion else 1.0))
    channels = dict(CHANNEL_WEIGHTS)
    if sunday:
        channels.update(Store=channels["Store"] * 0.3, Web=channels["Web"] * 1.6)
    if promotion:
        channels["Web"] *= 2.5
    if incident:  # the Web loses most of its orders; the other channels keep theirs
        before = sum(channels.values())
        channels["Web"] *= 0.3
        mean *= sum(channels.values()) / before
    categories = {**CATEGORY_WEIGHTS, "Sunglasses": CATEGORY_WEIGHTS["Sunglasses"] * SUNGLASSES[day.month - 1]}
    customers = {**CUSTOMER_WEIGHTS, "New": CUSTOMER_WEIGHTS["New"] * (1.8 if promotion else 1.0)}
    first, second, *_ = _uniforms(day.isoformat(), "day")
    count = int(mean * (0.8 + 0.4 * first) + second)
    rows = []
    for number in range(count):
        u = _uniforms(day.isoformat(), number)
        category = _pick(categories, u[2])
        quantity = 1 + int(u[4] * 4)
        revenue = round(quantity * CATEGORY_PRICES[category] * (0.8 + 0.5 * u[5]), 2)
        rows.append((day, _pick(COUNTRY_WEIGHTS, u[0]), category, _pick(channels, u[1]), _pick(customers, u[3]), quantity, revenue))
    return rows


def yesterday() -> datetime.date:
    """The day before the date of the server (UTC): the last day of the generated orders."""
    return datetime.datetime.now(datetime.timezone.utc).date() - datetime.timedelta(days=1)


def generate(start: datetime.date = START, until: datetime.date | None = None) -> list[tuple]:
    """The orders from `start` to `until` (yesterday by default), day by day."""
    until = until or yesterday()
    rows: list[tuple] = []
    for offset in range((until - start).days + 1):
        rows.extend(day_rows(start + datetime.timedelta(days=offset)))
    return rows


# The discount of an order, derived from its channel and its customer: the example then has a ratio measure and a
# business parameter (exclude_discounts) to show. The dbt model docs/examples/metricflow/models/orders.sql writes
# the same SQL.
DISCOUNT = """round(revenue * case
    when channel = 'Marketplace' then 0.05
    when channel = 'Web' and customer_type = 'Returning' then 0.10
    else 0 end, 2)"""


def _with_countries(connection: duckdb.DuckDBPyConnection) -> duckdb.DuckDBPyConnection:
    connection.execute("create table countries (country varchar, region varchar, population_m double)")
    connection.executemany("insert into countries values (?, ?, ?)", COUNTRIES)
    return connection


def orders_connection(until: datetime.date | None = None) -> duckdb.DuckDBPyConnection:
    """A database with the tables `orders` (generated up to `until`, yesterday by default, with a discount column)
    and `countries`: the data of the MCP tools and of the playground (server.py)."""
    connection = duckdb.connect(":memory:")
    columns = [list(column) for column in zip(*generate(until=until))]
    connection.execute(
        f"""
        create table orders as
        select *, {DISCOUNT} as discount from (
            select unnest($1::date[]) as date, unnest($2::varchar[]) as country, unnest($3::varchar[]) as category,
                   unnest($4::varchar[]) as channel, unnest($5::varchar[]) as customer_type,
                   unnest($6::bigint[]) as quantity, unnest($7::double[]) as revenue
        )
        """,
        columns,
    )
    return _with_countries(connection)


def file_orders_connection(path: Path | str = ORDERS_CSV) -> duckdb.DuckDBPyConnection:
    """The same tables from orders.csv, with the dates of the file: the rows of Cube and of the dbt project, which
    keep their own copy of it (and of the tests on the file)."""
    connection = duckdb.connect(":memory:")
    connection.execute(f"create table orders as select *, {DISCOUNT} as discount from read_csv(?, header = true)", [str(path)])
    return _with_countries(connection)


def data_dates(connection: duckdb.DuckDBPyConnection) -> tuple[datetime.date, datetime.date]:
    """(the first day, the last day) of the orders of `connection`."""
    return connection.execute("select min(date), max(date) from orders").fetchone()


def data_instructions(first_day: datetime.date, last_day: datetime.date, cube_dates: tuple[datetime.date, datetime.date]) -> tuple[str, str]:
    """What the model is told of the data, in the instructions of the MCP server (`instructions=`, after those of its
    tools): of the MCP endpoint, and of the playground, which also offers Cube."""
    today = last_day + datetime.timedelta(days=1)
    context = (f"## The data\n\nThe sample orders of an online optician, one row per order, from {first_day.isoformat()} to "
               f"{last_day.isoformat()}, in five countries. Today is {today.isoformat()}: the data end yesterday, {last_day.isoformat()}.")
    playground = (f"{context}\n\nWith Cube and the dbt Semantic Layer, which keep their own copy of the orders, the dates "
                  f"are those of the file: from {cube_dates[0].isoformat()} to {cube_dates[1].isoformat()}. A <period-filter> of a live dashboard: "
                  "presets and no default (the page opens on the last 26 weeks of the data).")
    return context, playground


if __name__ == "__main__":
    import sys

    print(",".join(COLUMNS))
    for row in generate(until=datetime.date.fromisoformat(sys.argv[1]) if len(sys.argv) > 1 else None):
        print(",".join(str(value) for value in row))
