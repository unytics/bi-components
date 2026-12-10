"""The dbt Semantic Layer (dbt's hosted MetricFlow) answering the queries (`pip install "bi-components[dbt]"`).

On only when the server has DBT_SL_TOKEN and DBT_SL_ENVIRONMENT_ID (and DBT_SL_HOST outside the US): the token stays
on the server. The dbt project of that environment is docs/examples/metricflow, or has its names. Delete this file
if you do not use dbt Cloud.
"""

from __future__ import annotations

import logging
import os
from typing import Any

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
    """(the engine, None), or (None, why it cannot run here). Nothing is asked of dbt until the first query."""
    if not (os.environ.get("DBT_SL_TOKEN") and os.environ.get("DBT_SL_ENVIRONMENT_ID")):
        return None, "Off on this server: it needs DBT_SL_TOKEN and DBT_SL_ENVIRONMENT_ID"
    try:
        from bi_components.dbt_semantic_layer import dbt_semantic_layer_engine as engine
    except ImportError:
        return None, 'Off on this server: pip install "bi-components[dbt]"'
    try:
        return engine(metrics=METRICS, params=PARAMS, named_queries=NAMED_QUERIES, transport=transport), None
    except Exception:  # noqa: BLE001 - a wrong environment id: the server runs without it
        logging.getLogger("bi_components").exception("The dbt Semantic Layer engine could not be built")
        return None, "Off on this server: its settings are wrong"
