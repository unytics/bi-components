"""The engine of the Python examples: the measures of `measures.yaml`, on the orders of the documentation.

The browser side (embedDashboard) already checks what the sandboxed dashboard asks. The server checks it
again, because the page runs in the viewer's browser and cannot be trusted either. The engine of the Python
package (`pip install "bi-components[yaml]"`) does it all: `validate_spec`, the names of the file,
`restrict_filters` for the rights of the viewer, and SQL where every value is a query parameter.
"""

from __future__ import annotations

from pathlib import Path

import duckdb
from bi_components import load_measures

MODEL = load_measures(Path(__file__).with_name("measures.yaml"))

# Queries the dashboard can only ask by name: their definition stays on the server.
NAMED_QUERIES = {
    "category_mix": {"metrics": ["revenue", "orders", "avg_order_value"], "dimensions": ["category"], "sort_by": "revenue"},
}


def semantic_engine(csv_path: Path | str):
    """An engine over orders.csv: `.query(spec, row_level_filters)`, `.dictionary`, `.connection`."""
    connection = duckdb.connect(":memory:")
    # The dataset has no discount column: one is derived, so that the example has a ratio metric
    # and a business parameter (exclude_discounts) to show.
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
    return MODEL.duckdb(connection, named_queries=NAMED_QUERIES)
