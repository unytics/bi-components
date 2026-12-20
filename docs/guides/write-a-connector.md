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
    time_column="date",  # the column of the periods in the rows of run; the answer has them in "date"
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

`LAYER.query(spec, run)` asks `run` one simple query, or two (a comparison), or four (a comparison without a period: the first and last days first), or a few more (a distinct count compared by day, below), and returns `{"columns", "rows", "meta"}`, the answer of [the contract](../reference/query-contract.md#the-contract): the periods in the column `date`, the label and format of each measure and dimension on its column, and the columns of role `previous` and `variation` of a comparison. Check the query and apply the rights of the viewer before: the layer trusts the spec it gets.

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

No comparison, no bins: those are the layer's. Each field: [A simple query](../reference/python/engines.md#a-simple-query). The [Supabase connector](../reference/supabase.md) sends each simple query as it is to a Postgres function, `bi.bi_query(spec jsonb)`, which builds the SQL from these fields: a small engine to read, in [`sql/supabase/install.sql`](https://github.com/unytics/bi-components/blob/main/sql/supabase/install.sql). `first_day` and `last_day` have no dimension, `order` on the time column and `limit` 1: write them another way if your engine has a cheaper one, as long as the answer is one row with the day in the time column.

The rows of `run` are named as the components name them: the time column of the engine (`time_column`, the first day of the period, as a date or text that starts with `YYYY-MM-DD`), the dimensions, the measures. Numbers are numbers: an engine that writes them as text converts them first.

## The engine

What the layer needs to know about your engine, in a dict (Python) or an object (JavaScript, in camelCase): its name, its time column, its measures and dimensions with their labels and formats. Each key, with `parts`, which says how a measure is added up again from smaller groups (a sum, a minimum or maximum, a ratio of two measures, or nothing for a distinct count), and `native`, what your engine does itself: [The engine](../reference/python/engines.md#the-engine-of-the-layer).

## What the layer does

In short: a comparison is a second query, moved onto the current period; periods that do not match are asked by day and added up again from `parts`; a measure that cannot be added up is refused, or asked again for the days that need it; a histogram is cut into bins; and the order and the limit are those of the measures engine. Each rule, case by case: [What the layer does](../reference/python/engines.md#what-the-layer-does).

Why not the comparison of the engine itself, such as Cube's `compareDateRange`? It gives the rows of two periods in one request, but by day where the periods do not match, and with the order and the limit of the first period applied to both. Two plain queries give the answer of the measures engine.

## Rights

`rights` is what your server and your engine agree on: the library hands it to `query` on every path (a page, a tool of a model, a scheduled send) and never reads it. The example above takes the convention of the engines of the package, `{dimension: [values]}`, applied with `restrict_filters`: right for an engine with no security of its own. When your engine has its own (a security context, row access policies, row level security), give it the user, and say how the library keys what it keeps for them:

``` python
import hashlib

class SecuredEngine(MyEngine):
    def query(self, spec: dict, *, rights: User, options: dict | None = None) -> dict:
        spec = sanitize_spec(spec, comparisons=["yoy", "mom", "prev_period", "yoy_364"])
        return LAYER.query(spec, lambda simple: run_as(simple, token=rights.token))  # the engine applies its rules

    def rights_key(self, rights: User) -> str:
        # Deterministic across processes, different for users who see different rows, never the token in clear
        return "user:" + hashlib.sha256(rights.token.encode()).hexdigest()
```

Without `rights_key`, the MCP tools and Streamlit refuse a `User` on the first query (`TypeError`): their results are bound to that key, never to `str(rights)`. An engine that wraps another returns the key of the engine it hands the rights to. Each rule: [Rights](../reference/python/engines.md#rights).

## Without `run`

The layer is two pure steps, for a connector that sends its queries itself (in a batch, from a worker): `LAYER.plan(spec)` gives `{"queries": [...]}`, and `LAYER.compose(plan, rows_of_each_query)` the answer. After `first_day` and `last_day`, `compose` gives `{"period": [first, last]}`: plan again with `LAYER.plan(spec, period)`. In JavaScript, `planQueries(spec, engine, { period })` and `composeAnswer(plan, rows)`; the Cube connector's `toCubeQueries` and `fromCubeResults` are built on them.

The two languages give the same queries and the same answers: [`tests/fixtures/engine_layer.json`](https://github.com/unytics/bi-components/blob/main/tests/fixtures/engine_layer.json) holds cases both run.

## A connector in the browser

The layer above answers on a server, or in your page. To have the components themselves ask your engine, with no `<source-api>` endpoint and no Host, write a connector in the browser: a small script that installs `window.dashboard` with a function able to answer a query, for something else than DuckDB-WASM, an HTTP API with this protocol or a Host (a warehouse proxy, a WebSocket, another protocol):

``` js
import { createDashboard, installDashboard } from 'https://unytics.io/bi-components/src/dashboard.js';
import { columnsFor } from 'https://unytics.io/bi-components/src/answer.js';

const { dashboard } = createDashboard({
  query: async (spec, { timeoutMs }) => ({ contract: 2, columns: columnsFor(spec), rows: await askMyEngine(spec) }),
});
installDashboard(dashboard);
```

A connector in the browser runs in the viewer's browser: a filter it adds for the rights (`rowLevelFilters`, `restrictFilters`) is security only when the query is checked again on a server, or when the engine applies the rights of a token it verifies itself (Cube, Supabase). Anyone can change what runs in their own page.

[`createDashboard`](https://github.com/unytics/bi-components/blob/main/src/dashboard.js) provides everything else: the filters, the period, the options, the theme and the subscriptions. Add `download: saveFile` (from [`src/export.js`](https://github.com/unytics/bi-components/blob/main/src/export.js)) next to `query` for the components to offer their [download](../reference/components.md#download) button; without it they show none. The [existing connectors](https://github.com/unytics/bi-components/tree/main/src/connectors) are the examples to read. The [Supabase connector](https://github.com/unytics/bi-components/blob/main/src/connectors/supabase.js) is one, built on the layer: its engine checks each query, then calls `answerQuery(spec, engine, run)`. Load your connector with the modules of the library, instead of `bi-components.js`, which would install its own: `src/core.js` (the page, the filters, the classes the components are drawn with), then the components, `src/components/index.js` for them all or `src/components/bar-chart/index.js` for one (a module per tag):

``` html
<script type="module" src="my-connector.js"></script>
<script type="module">
  import 'https://unytics.io/bi-components/src/core.js';
  import 'https://unytics.io/bi-components/src/components/index.js';
</script>
```

## Test it

Serve your engine behind a [`<source-api>`](your-server.md) endpoint (`MyEngine().answer(body, rights=rights)` in Python), then run [the conformance suite](../reference/query-contract.md#test-your-engine):

``` bash
npx bi-components test-engine http://localhost:8000/api/queries
```
