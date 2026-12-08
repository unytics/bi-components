# MetricFlow, the semantic layer of dbt

!!! note "Your project runs in dbt Cloud?"
    This page runs MetricFlow in your server, on a semantic manifest. When dbt serves the metrics (the dbt Semantic Layer), use [the dbt Semantic Layer engine](dbt-semantic-layer.md): same arguments, same answers.

Your metrics are defined in dbt, with [MetricFlow](https://docs.getdbt.com/docs/build/about-metricflow). The components ask for them by name, and the Python package answers with MetricFlow:

``` python
import duckdb
from bi_components import answer_batch
from bi_components.metricflow import metricflow_engine

engine = metricflow_engine("my_dbt_project", duckdb.connect("warehouse.duckdb"))

@app.post("/api/queries")
def queries(body: dict, user = Depends(current_user)):
    return answer_batch(body, lambda spec: engine.query(spec, row_level_filters={"country": user.countries}))
```

A page then writes `<score-card measure="revenue" compare="year">` or `<bar-chart measure="avg_order_value" by="country">`, and MetricFlow computes `revenue` and `avg_order_value` as dbt defines them. The definitions stay in dbt: no second copy to keep in sync.

The engine has the same arguments and the same answers as the [measures engine](measures.md) (`load_measures(...).duckdb(...)`). An application can switch from one to the other without changing a dashboard: the [playground](https://unytics.io/bi-components/examples/playground/) does it from its account menu.

## Set it up

``` bash
pip install "bi-components[metricflow]"
```

It installs MetricFlow 0.214 (Apache-2.0), not dbt. dbt runs once, where your project is:

``` bash
dbt parse      # writes target/semantic_manifest.json
```

`metricflow_engine(manifest, connection)` reads that file. `manifest` is the dbt project folder (its `target/semantic_manifest.json`, else a `semantic_manifest.json` in it), the path of the file, or its content as a dict. `connection` is a DuckDB connection that holds the tables the manifest names.

| Argument | |
|---|---|
| `time_column` | The name of the time column for the components: `"date"` by default. MetricFlow calls it `metric_time`. |
| `params` | The [`param-*`](query-engine.md#your-own-parameters) the engine reads: `{name: {type, where, label, description}}`, as in a file of measures. `where` is a filter of MetricFlow, for instance `"{{ Dimension('order__customer_type') }} = 'Returning'"`. |
| `dimensions` | `{name: MetricFlow name}`, to choose the names of the dimensions yourself. |
| `named_queries` | `{name: semantic query}`, as for the measures engine. |
| `max_limit` | The biggest `limit` accepted (10,000). |
| `sql_client` | A MetricFlow `SqlClient` for another warehouse than DuckDB (dbt-metricflow has one built on the dbt adapters). Only DuckDB is tested. |

`engine.query(spec, row_level_filters=None, options=None)` returns `{"rows", "meta"}`. `engine.capabilities` is the answer to `{"mode": "capabilities"}` (see [The contract](contract.md#capabilities)), `engine.dictionary` is what the validator of dashboards takes, and `engine.prompt_text()` is the text a model reads, written as for a file of measures.

## The example

[`docs/examples/metricflow`](https://github.com/unytics/bi-components/tree/main/docs/examples/metricflow) is a dbt project on the orders of the examples. It defines the measures of [`measures.json`](https://github.com/unytics/bi-components/blob/main/docs/examples/data/measures.json) and of the playground's [`measures.yaml`](https://github.com/unytics/bi-components/blob/main/docs/examples/playground/core/measures.yaml), under the same names and with the same meaning:

``` yaml
# models/orders.yml (extract)
semantic_models:
  - name: orders
    model: ref('orders')
    defaults:
      agg_time_dimension: order_date
    primary_entity: order
    dimensions:
      - name: country
        type: categorical
        label: Country
        config:
          meta:
            synonyms: [market]
    measures:
      - name: revenue
        agg: sum

metrics:
  - name: avg_order_value
    type: ratio
    label: Average order value
    type_params:
      numerator: revenue
      denominator: orders
    config:
      meta:
        format: eur
        synonyms: [aov, basket]
```

Run it from that folder:

``` bash
pip install "bi-components[metricflow]"
cd docs/examples/metricflow
```

``` python
import duckdb
from pathlib import Path
from bi_components.metricflow import metricflow_engine

connection = duckdb.connect()   # the database dbt calls "memory" (profiles.yml)
connection.execute("create table orders as " + Path("models/orders.sql").read_text())
engine = metricflow_engine(".", connection)

engine.query({"mode": "semantic", "metrics": ["revenue", "avg_order_value"], "dimensions": ["country"], "sort_by": "revenue", "limit": 3})
# {"rows": [{"country": "France", "revenue": 417942.98, "avg_order_value": 286.85}, ...],
#  "meta": {"formats": {"revenue": "eur", "avg_order_value": "eur"}, "labels": {...}}}
```

`semantic_manifest.json` in the folder is what `dbt parse --profiles-dir .` writes: the examples read it without dbt. With dbt installed (`pip install "dbt-metricflow[dbt-duckdb]"`), `dbt build --profiles-dir .` builds the two models on DuckDB.

The parity tests ([`python/tests/test_metricflow.py`](https://github.com/unytics/bi-components/blob/main/python/tests/test_metricflow.py)) send the same queries to the measures engine and to MetricFlow: totals, groups, time series at every granularity, filters, row-level security, params, the three comparisons, histograms. The rows are the same, within rounding.

In the playground, the account menu has a **Metrics engine** choice: the file of measures, or MetricFlow. The dashboards do not change. The choice appears when MetricFlow is installed; without it, the playground runs on the file of measures alone.

## Names

| MetricFlow | The components |
|---|---|
| A metric, `revenue` | A measure, `measure="revenue"`. Its `label` and `description` are those of the metric. |
| `config.meta.format`, `config.meta.synonyms` of a metric | Its format (`eur`, `pct`, `int`, `dec` or a pattern) and synonyms. MetricFlow has no field for them. |
| A categorical dimension, `order__country` | A dimension, `by="country"`: its own name when no other dimension has it, else the full name. `dimensions=` chooses the names. |
| `metric_time__month` | `time="month"`, in the column `date` (`time_column`). |
| A filter of MetricFlow (`where`) | The filters of the page and the rights of the viewer, written by the engine. The `where` of a param. |

Time dimensions other than `metric_time`, entities and saved queries are not offered to the components.

## What it answers

- Measures and dimensions, by their names.
- Time series by day, week, month, quarter or year, on `metric_time`.
- A period (`date_range`), day by day: `2026-01-15` to `2026-02-10` is those days, also by month. (The time constraint of MetricFlow would widen it to whole months; the engine filters `metric_time` by day instead.)
- Filters: values, lists, `{"between": [a, b]}`, `{"contains": "text"}`. Row-level security with `restrict_filters`.
- `sort_by`, `sort_ascending`, `limit`, in the order of the measures engine.
- The values of a dimension (a `<value-filter>` asks with no measure).
- Comparisons: `yoy`, `mom`, `prev_period`. See below.
- Histograms (`bins`). See below.
- Params, and options of the page named in `params`.
- Named queries, and `{"mode": "capabilities"}`.

### Comparisons and histograms

A comparison is a second MetricFlow query on the period before, joined in Python on the columns of the query (by [the layer of the engines](engines.md)), as the measures engine joins it in SQL. `revenue_prev` and `revenue_variation` are added to each row.

When the periods of the period before are periods of the current one (a month a year before is a month), MetricFlow groups both queries the same way, and any metric works. When they are not (a week a year before does not start on a Monday; a month before a quarter is not a quarter), MetricFlow answers the period before by day, and the engine adds the days up again into the periods of the query. A histogram is added up the same way, from the values of its dimension.

Adding up again works for sums, counts, minimums, maximums, and the ratios of two of them. A distinct count, an average, a percentile, a derived or cumulative metric cannot be added up: such a query is refused. The table says which ones:

| Query | Any metric | Sums, counts, minimums, maximums and their ratios only |
|---|---|---|
| `compare="year"` | by day, month, quarter, year, or no time | by week |
| `compare="month"` | by day, month, or no time | by week, quarter, year |
| `compare="previous"` | by day, by week when the period is whole weeks, or no time | by month, quarter, year |
| `bin-width` | | always |

## What it refuses

Each refusal is a `QueryError`, shown where the chart would be:

- table mode (`table="orders"` and SQL expressions): MetricFlow has no SQL expressions. `Only semantic queries are accepted`.
- attributes (`attribute_of`): MetricFlow has none. `Unknown attributes: store_name (MetricFlow has no attributes: ask for a dimension)`.
- names that are not in the manifest, fields that are not in the contract, a raw `where`.
- a comparison or a histogram that would add up a metric that cannot be: `MetricFlow cannot answer this comparison by week with countries: only sums, counts, minimums, maximums and their ratios can be added up again`.
- what MetricFlow itself cannot answer, for instance a dimension that no join reaches from a metric: `MetricFlow cannot answer this query: ...`, with the first line of its reason.

## Security

The page never writes SQL, nor a filter of MetricFlow. Names are looked up in the manifest. A filter value becomes a SQL literal written by the engine: quotes doubled (backslashes too, on the warehouses that read them as escapes), a NUL character refused, and every `{` closing the literal, so that no `{{`, `{%` or `{#` reaches the Jinja that MetricFlow runs on its filters. `"{{ Dimension('x') }}"` is a value like any other: nothing is found.

The manifest is trusted: its SQL is that of your dbt project. `params` are yours too: their `where` is written by you, and only their value comes from the page, as a literal.

The checks are those of the measures engine: see [What your server must check](query-engine.md#what-your-server-must-check).
