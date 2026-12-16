# Write a connector for your engine

Your measures are in a semantic layer that BI Components does not know yet. A connector translates *simple* queries to it, and its answers to rows. The layer of the engines does the rest: comparisons, weeks a year before, histograms, the order, the limit, `meta`. The Cube connector, the [Supabase connector](../reference/supabase.md), the MetricFlow engine and the [dbt Semantic Layer engine](../reference/semantic-layers.md#dbt-semantic-layer) are written this way.

In Python:

``` python
from bi_components import Engine, Rights
from bi_components.contract import build_capabilities
from bi_components.engine_layer import EngineLayer
from bi_components.spec import restrict_filters, sanitize_spec

LAYER = EngineLayer(
    name="My engine",
    time_column="date",
    measures={
        "revenue": {"parts": {"add": "sum"}, "label": "Revenue", "format": "eur"},
        "orders": {"parts": {"add": "sum"}, "label": "Orders"},
        "avg_order_value": {"parts": {"ratio": ["revenue", "orders"]}, "label": "Average order value"},
        "customers": {"parts": None},  # a distinct count: never added up again
    },
    dimensions={"country": {"label": "Country"}, "channel": {}},
)

def run(simple: dict) -> list[dict]:
    """One simple query -> its rows, by the names of the components."""
    answer = my_client.query(
        measures=simple["measures"], group_by=simple["dimensions"], grain=simple["date_granularity"],
        start_end=simple["date_range"], where=my_filters(simple["filters"], simple["params"]),
        order_by=simple["order"], limit=simple["limit"],
    )
    return answer.rows  # [{"date": "2026-03-01", "channel": "Web", "revenue": 1203.5, "orders": 12}, ...]

class MyEngine(Engine):
    def capabilities(self) -> dict:
        return build_capabilities(modes=["semantic"], comparisons=["yoy", "mom", "prev_period", "yoy_364"])

    def query(self, spec: dict, *, rights: Rights, options: dict | None = None) -> dict:
        spec = sanitize_spec(spec, comparisons=["yoy", "mom", "prev_period", "yoy_364"])
        # The rights of the viewer, {dimension: [values]}: a right on a name that is no dimension is refused
        spec["filters"] = restrict_filters(spec["filters"], rights, dimensions=["country", "channel"])
        return LAYER.query(spec, run)
```

In JavaScript, the same with `answerQuery` of `bi-components/engine-layer`, and `run` returning a promise:

``` js
import { answerQuery } from 'bi-components/engine-layer';

const answer = await answerQuery(spec, { name: 'My engine', timeColumn: 'date', measures, dimensions }, async (simple) => rowsOf(simple));
```

`LAYER.query(spec, run)` asks `run` one simple query, or two (a comparison), or four (a comparison without a period: the first and last days first), or a few more (a distinct count compared by day, below), and returns `{"rows", "meta"}`, the answer of [the contract](../reference/query-contract.md#the-contract). Check the query and apply the rights of the viewer before: the layer trusts the spec it gets.

## A simple query

What `run` gets. A subset of the [QuerySpec](../reference/query-contract.md#the-contract), with the sort written out:

``` json
{
  "role": "rows",
  "measures": ["revenue", "orders"],
  "dimensions": ["channel"],
  "date_granularity": "day",
  "date_range": ["2025-06-08", "2025-08-30"],
  "filters": {"country": ["France", "Spain"]},
  "params": {"exclude_discounts": true},
  "order": [["date", "asc"], ["channel", "asc"]],
  "limit": 50000
}
```

| Field | |
|---|---|
| `role` | Why the layer asks it: `rows` (the period of the page), `compared` (the period compared with), `first_day` or `last_day`. |
| `measures` | Measures, by their names. When the layer adds up again, the parts of a ratio (`revenue`, `orders` for `avg_order_value`). Empty for the values of a dimension. |
| `dimensions` | Dimensions to group by. |
| `date_granularity` | `null`, or one grain: `day`, `week`, `month`, `quarter`, `year`. |
| `date_range` | `null`, or two days, both included. |
| `filters`, `params` | As your check left them, the rights of the viewer applied. |
| `order` | `[[column, "asc" \| "desc"]]`, by the names of the components; the time column by its name. `[]`: any order. |
| `limit` | A number, or `null`. |

No comparison, no bins: those are the layer's. The [Supabase connector](../reference/supabase.md) sends each simple query as it is to a Postgres function, `bi.bi_query(spec jsonb)`, which builds the SQL from these fields: a small engine to read, in [`sql/supabase/install.sql`](https://github.com/unytics/bi-components/blob/main/sql/supabase/install.sql). `first_day` and `last_day` have no dimension, `order` on the time column and `limit` 1: write them another way if your engine has a cheaper one, as long as the answer is one row with the day in the time column.

The rows of `run` are named as the components name them: the time column (the first day of the period, as a date or text that starts with `YYYY-MM-DD`), the dimensions, the measures. Numbers are numbers: an engine that writes them as text converts them first.

## The engine

What the layer needs to know, in a dict (Python) or an object (JavaScript, in camelCase):

| Key | |
|---|---|
| `name` | In the messages: `My engine cannot answer a histogram (bins) with customers: ...`. |
| `time_column` | The name of the time column, `"date"`. |
| `measures` | `{name: {parts, label, format}}`. `parts` says how a measure is added up again from smaller groups: `{"add": "sum"}` (sums and counts), `{"add": "min"}`, `{"add": "max"}`, or `{"ratio": [numerator, denominator]}`, two measures added up first. `null` when it cannot be: distinct counts, averages, percentiles, cumulative measures. |
| `dimensions` | `{name: {label}}`. |
| `row_limit` | The most rows of one query the layer adds up again (`null`: no limit). A query that reaches it is refused, never cut. |
| `ratio_hint` | Text added to the refusal, where your engine says how to declare a ratio: `" (meta.ratio)"` for Cube, `" (parts in measures=)"` for the dbt Semantic Layer. |
| `native` | What your engine does itself. `{"comparisons": ["retail_445"]}`: those comparisons are sent in the simple query (`period_comparison_method`), and its rows give `<measure>_prev`; the layer adds `<measure>_variation` when it is missing. `{"bins": true}`: `bins` is sent, and the rows hold the start of each bin. |
| `values_measure` | For an engine that cannot group without a measure: the measure asked for the values of a dimension, then dropped. |

`label` and `format` go to `meta.labels` and `meta.formats`.

## What the layer does

- **A comparison** (`compare="year"`): a second query on the period compared with, as the [comparison methods](../reference/query-contract.md#comparison-methods) define it (`yoy`, `mom`, `prev_period`, `yoy_364`). Its rows are moved onto the current period and joined on the columns: `revenue_prev`, `revenue_variation`.
- **A comparison whose periods do not match**: a week a year before does not start on a Monday, a month before a quarter is not a quarter. The period compared with is asked by day, and its days are added up again into the periods of the query, from `parts`. A measure without `parts` is refused, before any query.
- **Several days compared with one day**: by day, `mom` moves 30 and 31 March both onto 30 April, and `yoy` moves 28 and 29 February 2024 both onto 28 February 2025. The rows of those days are added up again from `parts`, as the measures engine does: their sum, their minimum or maximum, a ratio of their summed parts. A measure without `parts` (a distinct count) cannot be added up: the layer asks it again for those days together, one more `compared` query for each such day (no `date_granularity`, a `date_range` of two to four days), and gives that value. It is the number the measures engine computes: 4 customers over 30 and 31 March, not 2 + 3 when one customer bought on both days. The value of one of the days, or of the last one, would be a number no engine gives; an empty value would hide a day the engine can answer. Mom by day finds about five such days a year, yoy one each leap year; beyond 31 in one query, the query is refused, before any query: ask for a shorter period.
- **A comparison without a period**: the first and last days of the data first (with the filters), then the whole data and the period before it.
- **A histogram** (`bins`): the values of the dimension, cut into bins and added up again.
- **The order** of the [measures engine](measures-and-sql.md#a-file-of-measures): by `sort_by`, else the time, else the first dimension, then by the other columns, missing values last. Then the limit.
- **`meta`**: formats, labels, `time_col`, `comparisons`, `bins`.

Why not the comparison of the engine itself, such as Cube's `compareDateRange`? It gives the rows of two periods in one request, but by day where the periods do not match, and with the order and the limit of the first period applied to both. Two plain queries give the answer of the measures engine.

## Without `run`

The layer is two pure steps, for a connector that sends its queries itself (in a batch, from a worker): `LAYER.plan(spec)` gives `{"queries": [...]}`, and `LAYER.compose(plan, rows_of_each_query)` the answer. After `first_day` and `last_day`, `compose` gives `{"period": [first, last]}`: plan again with `LAYER.plan(spec, period)`. In JavaScript, `planQueries(spec, engine, { period })` and `composeAnswer(plan, rows)`; the Cube connector's `toCubeQueries` and `fromCubeResults` are built on them.

The two languages give the same queries and the same answers: [`tests/fixtures/engine_layer.json`](https://github.com/unytics/bi-components/blob/main/tests/fixtures/engine_layer.json) holds cases both run.

## A connector in the browser

The layer above answers on a server, or in your page. To have the components themselves ask your engine, with no `<source-api>` endpoint and no Host, write a connector in the browser: a small script that installs `window.dashboard` with a function able to answer a query, for something else than DuckDB-WASM, an HTTP API with this protocol or a Host (a warehouse proxy, a WebSocket, another protocol):

``` js
import { createDashboard, installDashboard } from 'https://unytics.io/bi-components/src/dashboard.js';

const { dashboard } = createDashboard({
  query: async (spec, { timeoutMs }) => ({ rows: await askMyEngine(spec), meta: {} }),
});
installDashboard(dashboard);
```

[`createDashboard`](https://github.com/unytics/bi-components/blob/main/src/dashboard.js) provides everything else: the filters, the period, the options, the theme and the subscriptions. Add `download: saveFile` (from [`src/export.js`](https://github.com/unytics/bi-components/blob/main/src/export.js)) next to `query` for the components to offer their [download](../reference/components.md#download) button; without it they show none. The [existing connectors](https://github.com/unytics/bi-components/tree/main/src/connectors) are the examples to read. The [Supabase connector](https://github.com/unytics/bi-components/blob/main/src/connectors/supabase.js) is one, built on the layer: its engine checks each query, then calls `answerQuery(spec, engine, run)`. Load your connector with the modules of the components you use, instead of `bi-components.js`, which would install its own:

``` html
<script type="module" src="my-connector.js"></script>
<script type="module" src="https://unytics.io/bi-components/src/components/echarts.js"></script>
<script type="module" src="https://unytics.io/bi-components/src/components/score_cards.js"></script>
```

## Test it

Serve your engine behind a [`<source-api>`](your-server.md) endpoint (`MyEngine().answer(body, rights=rights)` in Python), then run [the conformance suite](../reference/query-contract.md#test-your-engine):

``` bash
npx bi-components test-engine http://localhost:8000/api/queries
```
