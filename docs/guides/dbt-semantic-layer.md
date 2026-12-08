# The dbt Semantic Layer

Your metrics are defined in dbt, and dbt serves them: the [dbt Semantic Layer](https://docs.getdbt.com/docs/use-dbt-semantic-layer/dbt-sl) of your dbt account. The components ask for them by name, and the Python package answers from it, through the Python client of dbt Labs:

``` python
import os
from bi_components import answer_batch
from bi_components.dbt_semantic_layer import dbt_semantic_layer_engine

engine = dbt_semantic_layer_engine(
    environment_id=os.environ["DBT_SL_ENVIRONMENT_ID"],
    token=os.environ["DBT_SL_TOKEN"],
    metrics=["revenue", "orders", "avg_order_value"],   # what a page may ask
)

@app.post("/api/queries")
def queries(body: dict, user = Depends(current_user)):
    return answer_batch(body, lambda spec: engine.query(spec, row_level_filters={"country": user.countries}))
```

A page then writes `<score-card measure="revenue" compare="year">` or `<bar-chart measure="avg_order_value" by="country">`, and dbt computes `revenue` and `avg_order_value` on your warehouse, as your project defines them.

The engine has the same arguments and the same answers as the [measures engine](measures.md), the [MetricFlow engine](metricflow.md) and the [Cube engine](cube.md). An application can switch from one to the other without changing a dashboard.

## Which one

| | The dbt Semantic Layer | [MetricFlow](metricflow.md) in your server | [Cube](cube.md) |
|---|---|---|---|
| Where the metrics are defined | Your dbt project | Your dbt project | Cube's data model |
| Who computes them | dbt's servers, on your warehouse | Your server: MetricFlow writes the SQL, your connection runs it | Your Cube server |
| What you run | Nothing more: a dbt account with the Semantic Layer | `dbt parse` once, then the package and a database connection | A Cube server |
| Cost | Each metric queried is billed by dbt | Your warehouse | Your warehouse, and Cube Cloud if you use it |
| Rights per viewer | None in dbt: your server adds them | Your server | Your server, or Cube's `access_policy` through `security_context` |
| Choose it when | Your project already runs in dbt Cloud, with its credentials and caching | You want no dependency on a hosted service, or DuckDB | Your measures are already in Cube |

## Set it up

``` bash
pip install "bi-components[dbt]"
```

It installs [`dbt-sl-sdk`](https://github.com/dbt-labs/semantic-layer-sdk-python), the Python client of dbt Labs (Apache-2.0), version 0.13. It supports Python 3.9 to 3.13. The engine uses its GraphQL client.

In dbt, [create a service token](https://docs.getdbt.com/docs/use-dbt-semantic-layer/setup-sl) with the "Semantic Layer Only" and "Metadata Only" permissions, and note the id of the environment. Keep both on your server, as secrets.

| Argument | |
|---|---|
| `environment_id` | The id of the dbt environment. `DBT_SL_ENVIRONMENT_ID` when not given. |
| `token` | A service token, or a personal access token. `DBT_SL_TOKEN` when not given. |
| `host` | `us` (`semantic-layer.cloud.getdbt.com`, the default), `emea`, `au`, or the host of your account (single tenant, multi-cell). `DBT_SL_HOST` when not given. |
| `metrics` | The metrics a page may ask: a list of names, or `{name: {label, format, description, synonyms, parts}}`. `None`: every metric of the project. |
| `dimensions` | `{name: dbt name}` to choose the names of the dimensions yourself: `{"country": "order__country"}`. |
| `time_column` | The name of the time column for the components: `"date"`. dbt calls it `metric_time`. |
| `params` | The [`param-*`](query-engine.md#your-own-parameters) the engine reads: `{name: {type, where, label, description}}`. `where` is a filter of dbt, `"{{ Dimension('order__customer_type') }} = 'Returning'"`, written by you. |
| `named_queries` | `{name: semantic query}`, as for the measures engine. The saved queries of the project are named queries too (`saved_queries=False` to leave them out). |
| `dialect` | The SQL of the warehouse, for the literals of the filters. By default, what dbt says (`environmentInfo`). |
| `row_limit` | The most rows asked for one query (50,000). A query that reaches it is refused rather than cut. |
| `timeout` | Seconds a query may run (60). |

`engine.query(spec, row_level_filters=None, options=None)` returns `{"rows", "meta"}`. `engine.capabilities` is the answer to `{"mode": "capabilities"}` (see [The contract](contract.md#capabilities)), `engine.dictionary` is what the validator of dashboards takes, and `engine.prompt_text()` is the text a model reads. The metadata is read at the first query; `engine.refresh()` reads it again after a change of the project.

## The allowlist of metrics

dbt bills the metrics queried. A dashboard asks one query per component, and the [layer of the engines](engines.md) asks a second one for a comparison. Give `metrics=` the metrics your dashboards need: a page that asks for another one is refused before any query (`Unknown metrics: margin`).

The metadata of dbt says the type of a metric and the aggregations of its measures. It does not say formats, synonyms, or which measure of a ratio is the numerator. Add them in `metrics=`:

``` python
metrics = {
    "revenue": {"format": "eur", "synonyms": ["sales"]},
    "orders": {"format": "int"},
    "avg_order_value": {"format": "eur", "parts": {"ratio": ["revenue", "orders"]}},
}
```

`parts` says how a metric is added up again from days, for the comparisons and histograms below. A simple metric of a sum, count, minimum or maximum has it already. A ratio has it when you declare its two parts, which must be metrics of `metrics=` that add up. If a simple metric has a non-additive dimension (a balance at the end of the month), write `"parts": None`: dbt's metadata does not show it.

## Names

| dbt | The components |
|---|---|
| A metric, `revenue` | A measure, `measure="revenue"`. Its `label` and `description` are those of the metric. |
| A categorical dimension, `order__country` | A dimension, `by="country"`: its own name when no other dimension of the metrics has it, else its name with its entity. `dimensions=` chooses the names. |
| `metric_time` by `month` | `time="month"`, in the column `date` (`time_column`). |
| A saved query of metrics, categorical dimensions and `metric_time` | A named query, `query="category_mix"`. Its `where` is sent as it is. Saved queries of entities or other time dimensions are left out. |
| `queryable_time_granularities` | The grains a metric can be asked by; `capabilities["granularities"]`, the grains of every metric. |

Column names are compared in lower case: Snowflake writes `METRIC_TIME__MONTH`.

## What it answers

The same as the [MetricFlow engine](metricflow.md#what-it-answers): measures and dimensions, time series by day, week, month, quarter or year, a period day by day, filters (values, lists, `between`, `contains`), row-level security, `sort_by`, `limit`, the values of a dimension, comparisons (`yoy`, `mom`, `prev_period`, `yoy_364`), histograms, params, named queries and `{"mode": "capabilities"}`.

A query is `createQuery`, then `query` until dbt says `SUCCESSFUL` (or `FAILED`: its error is the message of the refusal), then each page of 1,024 rows. A comparison is a second query, on the period before, with a shifted filter on `metric_time`: dbt has no offset at query time. When the periods do not match (the weeks a year before), the period before is asked by day and added up again from `parts`; a metric without `parts` is refused, before any query. See [the layer of the engines](engines.md).

## Security

The dbt Semantic Layer has no rights per viewer. A service token runs every query with one warehouse credential: ["all access policies set in the data platform for this credential will be respected"](https://docs.getdbt.com/docs/use-dbt-semantic-layer/setup-sl), and nothing else. A personal access token runs them with the credential of one person. The `where` of a query is SQL with Jinja, written by the caller. So the engine on your server is the security boundary:

``` text
browser  ── names, filters ──▶  your backend  ── createQuery ──▶  dbt Semantic Layer  ──▶  warehouse
                                 holds the token
                                 checks the names, the allowlist
                                 adds the filters of the viewer
                                 writes every where
```

- **The token stays on the server.** It is not in an answer, a message, a log or the `repr` of the engine. A refused token is answered `The dbt Semantic Layer refused the token of the server`.
- **Names are looked up** in the metadata of dbt and in `metrics=`. An unknown metric, dimension, filter, param or field is refused before any query.
- **Every `where` is written by the engine**, from the structured filters of the query: `{{ Dimension('order__country') }}`, a name from the metadata, then a literal. Quotes are doubled, backslashes too on the warehouses that read them as escapes (from `environmentInfo`; refused when the dialect is not known), a NUL character is refused, and every `{` closes the literal, so that no `{{`, `{%` or `{#` reaches the Jinja that dbt runs on its filters. `"{{ Dimension('x') }}"` is a value like any other: nothing is found.
- **The rights of the viewer** (`row_level_filters`) are added to the filters of every query, the comparison's too, by `restrict_filters`. An empty list means no access: refused, never sent without the filter. A right on a dimension the engine does not know is refused too.
- **What is trusted**: your dbt project (its SQL, the `where` of its saved queries) and your `params` (their `where` is yours; only their value comes from the page, as a literal).

The rules are those of the other engines: see [What your server must check](query-engine.md#what-your-server-must-check).

### Why there is no connector for the browser

`<source-cube>` lets a page call Cube with a short token signed by your server, because Cube applies its rules to the security context that token carries. Nothing like it exists in dbt:

- **No security per viewer.** Every query runs with the credential of the token. A token in a page would give every reader the rows of that credential.
- **Long-lived tokens.** A [service token](https://docs.getdbt.com/docs/dbt-apis/service-tokens) has no expiry by default, and 7 days at the shortest. There is no short token to sign per viewer, and a token copied from a page works until someone deletes it.
- **Filters written by the client.** The `where` of the API is SQL from the caller. A page that can call it chooses its own filters.
- **The cache.** With [declarative caching](https://docs.getdbt.com/docs/use-dbt-semantic-layer/sl-cache), "if metrics are pulled from the cache, we don't have the security context applied to those tables at query time": warehouse policies may not apply to cached rows.

So the token stays on your server, and the engine of the package decides what each viewer may ask.

## Try it

The tests ([`python/tests/test_dbt_semantic_layer.py`](https://github.com/unytics/bi-components/blob/main/python/tests/test_dbt_semantic_layer.py)) run without a dbt account: the client of dbt Labs talks to a fake GraphQL API that answers the metadata of [`tests/fixtures/dbt_semantic_layer.json`](https://github.com/unytics/bi-components/blob/main/python/tests/fixtures/dbt_semantic_layer.json) (written by hand from the documented schema, for the dbt project [`docs/examples/metricflow`](https://github.com/unytics/bi-components/tree/main/docs/examples/metricflow)), and computes each query with MetricFlow, the engine dbt runs, on DuckDB. Their rows are those of the measures engine, and the [conformance suite](conformance.md) passes. With `DBT_SL_TOKEN` and `DBT_SL_ENVIRONMENT_ID` set, a last test runs against your account.

In the [playground](https://unytics.io/bi-components/examples/playground/), the **Metrics engine** choice of the account menu offers the dbt Semantic Layer when the server has `DBT_SL_TOKEN` and `DBT_SL_ENVIRONMENT_ID` (and `DBT_SL_HOST`) in its environment, on a dbt project with the names of `docs/examples/metricflow`. Without them, the choice is shown, disabled, with the reason.
