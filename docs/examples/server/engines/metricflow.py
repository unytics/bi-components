"""MetricFlow, the semantic layer of dbt, answering the queries on the orders (`pip install "bi-components[metricflow]"`).

The dbt project of the examples, docs/examples/metricflow, describes the same names as measures.yaml;
semantic_manifest.json is what `dbt parse` writes: no dbt at run time. Delete this file if you do not use MetricFlow.
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

from .duckdb import NAMED_QUERIES

SEMANTIC_MANIFEST = Path(__file__).resolve().parents[2] / "metricflow" / "semantic_manifest.json"

# The params of measures.yaml, for MetricFlow: a filter of MetricFlow names a dimension of the manifest
PARAMS = {
    "exclude_discounts": {"type": "boolean", "where": "NOT {{ Dimension('order__has_discount') }}", "description": "Leaves out the orders with a discount."},
}


def metricflow_engine(connection: Any, manifest: Path = SEMANTIC_MANIFEST) -> tuple[Any, str | None]:
    """(the engine, None), or (None, None) when MetricFlow or the manifest is missing: then it is not offered."""
    try:
        from bi_components.metricflow import metricflow_engine as engine
    except ImportError:
        return None, None
    if not manifest.is_file():
        return None, None
    try:
        return engine(manifest, connection, params=PARAMS, named_queries=NAMED_QUERIES), None
    except Exception:  # noqa: BLE001 - another version of MetricFlow: the server runs without it
        logging.getLogger("bi_components").exception("MetricFlow could not load the semantic manifest")
        return None, None
