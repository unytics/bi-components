"""The dbt Semantic Layer (dbt's hosted MetricFlow) answering the queries (`pip install "bi-components[dbt]"`).

On only when the server has DBT_SL_TOKEN and DBT_SL_ENVIRONMENT_ID (and DBT_SL_HOST outside the US): the token stays
on the server. The dbt project of that environment is docs/examples/metricflow, or has its names. Delete this file
if you do not use dbt Cloud.
"""

from __future__ import annotations

import importlib.util
import logging
import os
from typing import Any

from . import LazyEngine
from .duckdb import NAMED_QUERIES
from .metricflow import PARAMS

# The dbt Semantic Layer bills each metric queried: a page may ask the metrics of measures.yaml, no other.
# Formats and the parts of the ratios are what dbt's metadata does not say.
METRICS = {
    "revenue": {"format": "eur"},
    "net_revenue": {"format": "eur"},
    "orders": {"format": "int"},
    "units": {"format": "int"},
    "discounts": {"format": "eur"},
    "avg_order_value": {"format": "eur", "parts": {"ratio": ["revenue", "orders"]}},
    "discount_rate": {"format": "pct", "parts": {"ratio": ["discounts", "revenue"]}},
}


def dbt_semantic_layer_engine(transport=None) -> tuple[Any, str | None]:
    """(the engine, None), or (None, why it cannot run here). Nothing is asked of dbt until the first query, and the
    SDK of dbt, half a second to import, is imported then (LazyEngine)."""
    if not (os.environ.get("DBT_SL_TOKEN") and os.environ.get("DBT_SL_ENVIRONMENT_ID")):
        return None, "Off on this server: it needs DBT_SL_TOKEN and DBT_SL_ENVIRONMENT_ID"
    if importlib.util.find_spec("dbtsl") is None:
        return None, 'Off on this server: pip install "bi-components[dbt]"'
    if not os.environ["DBT_SL_ENVIRONMENT_ID"].strip().isdigit():
        return None, "Off on this server: its settings are wrong"

    # Read now, as the server starts: the engine is built later
    settings = {"environment_id": os.environ["DBT_SL_ENVIRONMENT_ID"], "token": os.environ["DBT_SL_TOKEN"], "host": os.environ.get("DBT_SL_HOST")}

    def build() -> Any:
        from bi_components.dbt_semantic_layer import dbt_semantic_layer_engine as engine
        try:
            return engine(**settings, metrics=METRICS, params=PARAMS, named_queries=NAMED_QUERIES, transport=transport)
        except Exception:
            logging.getLogger("bi_components").exception("The dbt Semantic Layer engine could not be built")
            raise

    return LazyEngine(build, "The dbt Semantic Layer could not be set up on this server: its settings are wrong"), None
