"""The engines of the Python examples, on the orders of the documentation: the measures of `measures.yaml`,
and MetricFlow, the semantic layer of dbt, when it is installed.

The browser side (embedDashboard) already checks what the sandboxed dashboard asks. The server checks it
again, because the page runs in the viewer's browser and cannot be trusted either. The engines of the Python
package do it all: `validate_spec`, the names of the file or of the semantic manifest, `restrict_filters` for
the rights of the viewer, and values that never become SQL of the page.

- `semantic_engine`: the measures of `measures.yaml`, on DuckDB (`pip install "bi-components[yaml]"`).
- `metricflow_engine`: the same names, described by the dbt project docs/examples/metricflow and answered by
  MetricFlow (`pip install "bi-components[metricflow]"`). None when MetricFlow or the semantic manifest of
  the project is missing: the playground then offers the measures engine alone.
- `dbt_semantic_layer_engine`: the same names, answered by the dbt Semantic Layer of a dbt account that deploys
  docs/examples/metricflow (`pip install "bi-components[dbt]"`). Only when the server has `DBT_SL_TOKEN` and
  `DBT_SL_ENVIRONMENT_ID` in its environment (and `DBT_SL_HOST` outside the US): the token stays on the server.
"""

from __future__ import annotations

import logging
import os
from pathlib import Path

import duckdb
from bi_components import load_measures

MODEL = load_measures(Path(__file__).with_name("measures.yaml"))
# The dbt project of the examples. semantic_manifest.json is what `dbt parse` writes: no dbt at run time.
SEMANTIC_MANIFEST = Path(__file__).resolve().parents[2] / "metricflow" / "semantic_manifest.json"

# Queries the dashboard can only ask by name: their definition stays on the server.
NAMED_QUERIES = {
    "category_mix": {"metrics": ["revenue", "orders", "avg_order_value"], "dimensions": ["category"], "sort_by": "revenue"},
}

# The params of measures.yaml, for MetricFlow: a filter of MetricFlow names a dimension of the manifest
METRICFLOW_PARAMS = {
    "exclude_discounts": {"type": "boolean", "where": "NOT {{ Dimension('order__has_discount') }}", "description": "Leaves out the orders with a discount."},
}


def orders_connection(csv_path: Path | str):
    """A DuckDB database in memory with the table `orders`: orders.csv, with a discount column.

    The dataset has no discount column: one is derived, so that the example has a ratio metric and a
    business parameter (exclude_discounts) to show. The dbt model docs/examples/metricflow/models/orders.sql
    writes the same SQL."""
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
        [str(csv_path)],
    )
    return connection


def semantic_engine(csv_path: Path | str, connection=None):
    """An engine over orders.csv: `.query(spec, row_level_filters)`, `.dictionary`, `.connection`."""
    return MODEL.duckdb(connection or orders_connection(csv_path), named_queries=NAMED_QUERIES)


def metricflow_engine(csv_path: Path | str, connection=None):
    """MetricFlow over orders.csv, with the same names and named queries; None when it cannot run here."""
    try:
        from bi_components.metricflow import metricflow_engine as engine
    except ImportError:
        return None
    if not SEMANTIC_MANIFEST.is_file():
        return None
    try:
        return engine(SEMANTIC_MANIFEST, connection or orders_connection(csv_path), params=METRICFLOW_PARAMS, named_queries=NAMED_QUERIES)
    except Exception:  # noqa: BLE001 - another version of MetricFlow: the playground runs without it
        logging.getLogger("bi_components").exception("MetricFlow could not load the semantic manifest")
        return None


# The dbt Semantic Layer bills each metric queried: a page may ask the metrics of measures.yaml, no other.
# Formats and the parts of the ratios are what dbt's metadata does not say.
DBT_SL_METRICS = {
    "revenue": {"format": "eur"},
    "net_revenue": {"format": "eur"},
    "orders": {"format": "int"},
    "units": {"format": "int"},
    "discounts": {"format": "eur"},
    "avg_order_value": {"format": "eur", "parts": {"ratio": ["revenue", "orders"]}},
    "discount_rate": {"format": "pct", "parts": {"ratio": ["discounts", "revenue"]}},
}


def dbt_semantic_layer_engine(transport=None):
    """(the engine, None), or (None, why it cannot run here): the dbt Semantic Layer is offered only when the
    server has its token. Nothing is asked of dbt until the first query."""
    if not (os.environ.get("DBT_SL_TOKEN") and os.environ.get("DBT_SL_ENVIRONMENT_ID")):
        return None, "Off on this server: it needs DBT_SL_TOKEN and DBT_SL_ENVIRONMENT_ID"
    try:
        from bi_components.dbt_semantic_layer import dbt_semantic_layer_engine as engine
    except ImportError:
        return None, 'Off on this server: pip install "bi-components[dbt]"'
    try:
        return engine(metrics=DBT_SL_METRICS, params=METRICFLOW_PARAMS, named_queries=NAMED_QUERIES, transport=transport), None
    except Exception:  # noqa: BLE001 - a wrong environment id: the playground runs without it
        logging.getLogger("bi_components").exception("The dbt Semantic Layer engine could not be built")
        return None, "Off on this server: its settings are wrong"
