# Cube, MetricFlow, dbt Semantic Layer

The guide: [Semantic layers and hosted engines](../guides/semantic-layers.md). This page holds the detail of each engine.

Your measures are defined in a semantic layer. The components ask for them by name, and the Python package answers from it, on your server:

``` python
import duckdb, os
from bi_components import MetricFlowEngine     # or one of the two others: DbtSemanticLayerEngine, CubeEngine

engine = MetricFlowEngine("my_dbt_project", duckdb.connect("warehouse.duckdb"))

@app.post("/api/queries")
def queries(body: dict, user=Depends(current_user)):   # current_user: your sign-in
    return engine.answer(body, rights={"country": user.countries})
```

A page then writes `<score-card measure="revenue" compare="year">` or `<bar-chart measure="avg_order_value" by="country">`, and the semantic layer computes `revenue` and `avg_order_value` as it defines them. The definitions stay where they are: no second copy to keep in sync.

The three engines have the same arguments and the same answers as the engine of a [file of measures](../guides/measures-and-sql.md#a-file-of-measures) (`MeasuresEngine(...)`). An application switches from one to another without changing a dashboard: the [playground](https://unytics.io/bi-components/examples/playground/) does it from **Metrics engine** in its account menu.

All three are an `Engine`: `engine.answer(body, rights=...)` answers a request of `<source-api>`, and `engine.query(spec, *, rights, options=None)` one query, `{"rows", "meta"}`; `rights`, required, is the rights of the viewer, `{dimension: [allowed values]}` (`None` or `{}`: every row; a name that is no dimension of the engine is refused, "Access denied"). `engine.capabilities()` is the answer to `{"mode": "capabilities"}` (see [Capabilities](query-contract.md#capabilities)), `engine.dictionary` is what the validator of dashboards takes, and `engine.prompt_text()` is the text a model reads, written as for a file of measures.

## Which one

| | [MetricFlow](#metricflow) in your server | The [dbt Semantic Layer](#dbt-semantic-layer) | [Cube](#cube) |
|---|---|---|---|
| Where the measures are defined | Your dbt project | Your dbt project | Cube's data model |
| Who computes them | Your server: MetricFlow writes the SQL, your connection runs it | dbt's servers, on your warehouse | Your Cube server |
| What you run | `dbt parse` once, then the package and a database connection | Nothing more: a dbt account with the Semantic Layer | A Cube server, version 1 or later |
| Install | `pip install "bi-components[metricflow]"` | `pip install "bi-components[dbt]"` | Nothing: the standard library |
| Cost | Your warehouse | Each metric queried is billed by dbt | Your warehouse, and Cube Cloud if you use it |
| Rights per viewer | Your server | None in dbt: your server adds them | Your server, or Cube's access policies through `security_context` |
| From the browser | No | No: [why](#why-there-is-no-connector-for-the-browser) | Yes: [`<source-cube>`](#from-the-browser), or the Host of a sandbox |
| Choose it when | You want no dependency on a hosted service, or DuckDB | Your project already runs in dbt Cloud, with its credentials and caching | Your measures are already in Cube, or you want its caching, pre-aggregations and access policies |

The three answer the [same queries](#what-they-answer), and refuse the same ones. The example of each is on the orders of the examples, under the names of [`measures.json`](https://github.com/unytics/bi-components/blob/main/docs/examples/data/measures.json) and of the playground's [`measures.yaml`](https://github.com/unytics/bi-components/blob/main/docs/examples/server/engines/measures.yaml): `revenue`, `orders`, `avg_order_value`, `country`...

## MetricFlow

[MetricFlow](https://docs.getdbt.com/docs/build/about-metricflow), the semantic layer of dbt, run in your server on the semantic manifest of your project.

``` bash
pip install "bi-components[metricflow]"
dbt parse      # where your project is: writes target/semantic_manifest.json
```

The extra installs MetricFlow 0.214 (Apache-2.0), not dbt. `MetricFlowEngine(manifest, connection)` reads the manifest: `manifest` is the dbt project folder (its `target/semantic_manifest.json`, else a `semantic_manifest.json` in it), the path of the file, or its content as a dict. `connection` is a DuckDB connection that holds the tables the manifest names.

| Argument | |
|---|---|
| `time_column` | The name of the time column for the components: `"date"` by default. MetricFlow calls it `metric_time`. |
| `params` | The [`param-*`](query-contract.md#your-own-parameters) the engine reads: `{name: {type, where, label, description}}`, as in a file of measures. `where` is a filter of MetricFlow: `"{{ Dimension('order__customer_type') }} = 'Returning'"`. |
| `dimensions` | `{name: MetricFlow name}`, to choose the names of the dimensions yourself. |
| `named_queries` | `{name: semantic query}`, as for the measures engine. |
| `max_limit` | The biggest `limit` accepted (10,000). |
| `sql_client` | A MetricFlow `SqlClient` for another warehouse than DuckDB (dbt-metricflow has one built on the dbt adapters). Only DuckDB is tested. |

### The dbt project of the examples

[`docs/examples/metricflow`](https://github.com/unytics/bi-components/tree/main/docs/examples/metricflow) defines the measures of the examples, with the same meaning:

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

``` python
# cd docs/examples/metricflow
import duckdb
from pathlib import Path
from bi_components.metricflow import MetricFlowEngine

connection = duckdb.connect()   # the database dbt calls "memory" (profiles.yml)
connection.execute("create table orders as " + Path("models/orders.sql").read_text())
engine = MetricFlowEngine(".", connection)

engine.query({"mode": "semantic", "measures": ["revenue", "avg_order_value"], "dimensions": ["country"], "sort_by": "revenue", "limit": 3}, rights=None)
# {"rows": [{"country": "France", "revenue": 417942.98, "avg_order_value": 286.85}, ...],
#  "meta": {"formats": {"revenue": "eur", "avg_order_value": "eur"}, "labels": {...}}}
```

`semantic_manifest.json` in the folder is what `dbt parse --profiles-dir .` writes: the examples read it without dbt. With dbt installed (`pip install "dbt-metricflow[dbt-duckdb]"`), `dbt build --profiles-dir .` builds the two models on DuckDB. In the playground, the MetricFlow choice appears when MetricFlow is installed.

## dbt Semantic Layer

Your metrics are defined in dbt, and dbt serves them: the [dbt Semantic Layer](https://docs.getdbt.com/docs/use-dbt-semantic-layer/dbt-sl) of your dbt account. The engine calls it through [`dbt-sl-sdk`](https://github.com/dbt-labs/semantic-layer-sdk-python), the Python client of dbt Labs (Apache-2.0), version 0.13, Python 3.9 to 3.13, with its GraphQL client.

``` python
engine = DbtSemanticLayerEngine(
    environment_id=os.environ["DBT_SL_ENVIRONMENT_ID"],
    token=os.environ["DBT_SL_TOKEN"],
    measures=["revenue", "orders", "avg_order_value"],   # what a page may ask
)
```

In dbt, [create a service token](https://docs.getdbt.com/docs/use-dbt-semantic-layer/setup-sl) with the "Semantic Layer Only" and "Metadata Only" permissions, and note the id of the environment. Keep both on your server, as secrets.

| Argument | |
|---|---|
| `environment_id` | The id of the dbt environment. `DBT_SL_ENVIRONMENT_ID` when not given. |
| `token` | A service token, or a personal access token. `DBT_SL_TOKEN` when not given. |
| `host` | `us` (`semantic-layer.cloud.getdbt.com`, the default), `emea`, `au`, or the host of your account (single tenant, multi-cell). `DBT_SL_HOST` when not given. |
| `measures` | The metrics of dbt a page may ask: a list of names, or `{name: {label, format, description, synonyms, parts}}`. `None`: every metric of the project. |
| `dimensions` | `{name: dbt name}` to choose the names of the dimensions yourself: `{"country": "order__country"}`. |
| `time_column` | The name of the time column for the components: `"date"`. dbt calls it `metric_time`. |
| `params` | The [`param-*`](query-contract.md#your-own-parameters) the engine reads: `{name: {type, where, label, description}}`. `where` is a filter of dbt, written by you. |
| `named_queries` | `{name: semantic query}`, as for the measures engine. The saved queries of the project are named queries too (`saved_queries=False` to leave them out). |
| `dialect` | The SQL of the warehouse, for the literals of the filters. By default, what dbt says (`environmentInfo`). |
| `row_limit` | The most rows asked for one query (50,000). A query that reaches it is refused rather than cut. |
| `timeout` | Seconds a query may run (60). |

The metadata is read at the first query; `engine.refresh()` reads it again after a change of the project. A query is `createQuery`, then `query` until dbt says `SUCCESSFUL` (or `FAILED`: its error is the message of the refusal), then each page of 1,024 rows.

### The allowlist of metrics

dbt bills the metrics queried. A dashboard asks one query per component, and a comparison asks a second one. Give `measures=` the metrics your dashboards need: a page that asks for another one is refused before any query (`Unknown measures: margin`).

The metadata of dbt says the type of a metric and the aggregations of its measures. It does not say formats, synonyms, or which measure of a ratio is the numerator. Add them in `measures=`:

``` python
measures = {
    "revenue": {"format": "eur", "synonyms": ["sales"]},
    "orders": {"format": "int"},
    "avg_order_value": {"format": "eur", "parts": {"ratio": ["revenue", "orders"]}},
}
```

`parts` says how a metric is added up again from days, for the [comparisons and histograms](#comparisons-and-histograms). A simple metric of a sum, count, minimum or maximum has it already. A ratio has it when you declare its two parts, which must be metrics of `measures=` that add up. If a simple metric has a non-additive dimension (a balance at the end of the month), write `"parts": None`: dbt's metadata does not show it.

In the playground, the dbt Semantic Layer choice works when the server has `DBT_SL_TOKEN` and `DBT_SL_ENVIRONMENT_ID` (and `DBT_SL_HOST`) in its environment, on a dbt project with the names of `docs/examples/metricflow`. Without them, the choice is shown, disabled, with the reason.

## Cube

Your measures are defined in [Cube](https://cube.dev). The components ask for them through your backend with the Python package, [straight from the browser](#from-the-browser) with `<source-cube>`, or from the Host of a [sandbox](#in-a-sandboxed-frame).

``` python
engine = CubeEngine("http://localhost:4000", api_secret=os.environ["CUBEJS_API_SECRET"])
```

Nothing to install: the module calls Cube's REST API with the standard library of Python (`urllib`). `CubeEngine(url, **options)` reads Cube's `/meta` at the first query, then sends each query to `/load`.

| Argument | |
|---|---|
| `url` | The Cube server (`http://localhost:4000`), or its REST API (`.../cubejs-api/v1`). |
| `api_secret` | The `CUBEJS_API_SECRET` of the server. The engine signs a token for each request (HS256, valid five minutes). |
| `token` | Or a token you signed yourself, sent as it is. |
| `security_context` | The claims of every token: what Cube's `query_rewrite` and access policies read. A dict, the same for every query, or a function of the viewer, `security_context(rights) -> claims`, called for each query with the `rights` of `engine.answer` or `engine.query` (`lambda rights: {"rights": rights or {}}`). Needs `api_secret`. |
| `time_dimension` | The Cube time dimension of time series and periods (`orders.order_date`). By default the only one of `/meta`; name it when there are several. |
| `time_column` | The name of the time column for the components: `"date"` by default. |
| `cubes` | The cubes and views to offer (all by default). |
| `measures`, `dimensions` | `{name: Cube member}`, to choose the names yourself. |
| `params` | The [`param-*`](query-contract.md#your-own-parameters) the engine reads: `{name: {type, filters, label, description}}`. `filters` are Cube filters; `"{value}"` in their `values` is the value of the param. |
| `named_queries` | `{name: semantic query}`, as for the measures engine. |
| `max_limit` | The biggest `limit` accepted (10,000). |
| `row_limit` | The most rows asked from Cube for one query (50,000, Cube's default maximum). A query that reaches it is refused, never cut. |
| `timeout`, `transport` | Seconds to wait for Cube (30); a function to call Cube another way. |

`engine.refresh()` reads `/meta` again after a change of the model.

### The Cube of the examples

[`docs/examples/cube`](https://github.com/unytics/bi-components/tree/main/docs/examples/cube) is a Cube server on the orders of the examples, with DuckDB, and the dashboard of the [FastAPI example](../examples/fastapi-direct.md) on top of it: see [its page](../examples/code/cube.md). The data model defines the measures of the examples, under the same names:

``` yaml
# model/cubes/orders.yml (extract)
cubes:
  - name: orders
    sql: select ... from read_csv('../data/orders.csv', header = true)
    dimensions:
      - name: order_date
        sql: "{CUBE}.date"
        type: time
      - name: country
        sql: country
        type: string
        title: Country
        meta:
          synonyms: [market]
    measures:
      - name: revenue
        sql: revenue
        type: sum
        meta:
          format: eur
      - name: orders
        type: count
      - name: avg_order_value
        sql: "{CUBE.revenue} / NULLIF({CUBE.orders}, 0)"
        type: number
        title: Average order value
        meta:
          format: eur
          ratio: [revenue, orders]
```

``` bash
cd docs/examples/cube
npm install && npm start     # or: docker compose up
# then, from the root of the repository:
pip install fastapi uvicorn
uvicorn app:app --app-dir docs/examples/cube --port 8000
npx bi-components test-engine http://127.0.0.1:8000/api/queries
```

With Cube 1.8.37 and its DuckDB driver, the [conformance suite](query-contract.md#test-your-engine) passes its 11 cases. The Docker file uses the image of the same version: it is the Cube that answers [the example](../examples/cube.md) on the site, built and deployed to Cloud Run when it changes.

### From the browser

A static page can send its queries to Cube itself, with no backend between the page and Cube:

``` html
<source-cube url="https://cube.example.com/cubejs-api/v1" token-url="/cube-token"></source-cube>
<score-card measure="revenue" compare="year"></score-card>
```

The mapping is the one of the Python engine, in JavaScript ([`src/connectors/cube.js`](https://github.com/unytics/bi-components/blob/main/src/connectors/cube.js)): the same Cube queries, the same answers, checked on the same cases ([`tests/fixtures/cube_cases.json`](https://github.com/unytics/bi-components/blob/main/tests/fixtures/cube_cases.json)).

#### Who sees what

The browser never holds the API secret of Cube. Your backend signs a short token for the viewer; Cube checks it and applies its own rules.

```
browser                      your backend                      Cube
   |-- GET /cube-token -------->|                                 |
   |   (session cookie)         | signs a JWT with the API        |
   |<-- {"token": "..."} -------| secret: {"countries": [...]}    |
   |                                                              |
   |-- POST /cubejs-api/v1/load, Authorization: <token> --------->|
   |                                        checks the signature, |
   |<-- rows of the viewer's countries ---------- queryRewrite ---|
   |   ... every query of the page, straight to Cube ...          |
   |-- GET /cube-token (a minute before it expires) ->|           |
```

- **Your backend** is called once per token: at the first query, then a minute before the token expires, or when Cube refuses it (401, 403). Not for each query. With the Python package: `engine.page_token({"countries": user.countries})` of a `CubeEngine(url, api_secret=...)` returns `{"token", "expires_in"}` (15 minutes).
- **Cube** reads the claims of the token as its security context. A rule of your model applies them to every query; in the example, `queryRewrite` in `cube.js` adds the countries as a filter. A filter of the page cannot widen it: the page would need another token, and only the holder of the secret can sign one.
- **CORS**: Cube must allow the address of your site: `http.cors` in `cube.js` (or `CUBEJS_CORS`). The token is the credential: the page sends no cookie to Cube.
- **An app that already holds a token** gives it as a header: `document.querySelector('source-cube').headers = () => ({ authorization: token })`.
- **Public data only**: `token="..."` writes a long-lived token in the page, with a fixed security context. Whoever reads the page can use it. The [live example](../examples/cube.md) does that, on the public sample orders; never with data of your own.

`params` (a property) gives the [`param-*`](query-contract.md#your-own-parameters) of the page as Cube filters, as `params` of the Python engine. The checks of the page are a first line only: the rules that matter are in Cube.

`docs/examples/cube/static.html` is the dashboard of the example with `<source-cube>`, served by `app.py` at `/static`; `GET /cube-token?profile=western_europe` signs a token for a profile, and Cube shows France, Germany and Spain only.

#### Without the tag

The mapping is two pure functions, with no network, for a Node server, an MCP server, or an app that calls Cube itself (`import { cubeModel, toCubeQueries, fromCubeResults } from 'bi-components/cube'`):

- `toCubeQueries(spec, model, { rowLevelFilters, options, period })`: a QuerySpec of the components becomes the Cube queries that answer it, in order (the `query` of `POST /cubejs-api/v1/load`).
- `fromCubeResults(spec, results, model, context)`: the answers of Cube, one per query, become `{ rows, meta }`: comparison columns aligned, bins, totals.

`model` is `cubeModel(meta, options)`, from the answer of `/meta`. A comparison without a period asks first for the first and last days of the data: `fromCubeResults` then gives `{ period }`, to pass back to `toCubeQueries`. `createCubeEngine({ url, token })` does the requests around them. The generic parts (the period before, days grouped again into weeks or bins, the order of the rows) are [the layer of the engines](../guides/write-a-connector.md), `bi-components/engine-layer`.

### In a sandboxed frame

A dashboard written by a model runs in a sandboxed frame with no network ([A model in your app](../guides/model-in-your-app.md)). It never calls Cube and never sees a token: your page, the Host, asks Cube for it, as a Host with DuckDB-WASM does. The [sandbox source of the Cube example](https://github.com/unytics/bi-components/tree/main/docs/examples/cube-sandbox) runs it:

``` js title="cube-sandbox/index.html"
--8<-- "docs/examples/cube-sandbox/index.html:engine"

--8<-- "docs/examples/cube-sandbox/index.html:resolve"
```

```
sandboxed frame                 your page                                  Cube
dashboard  -- each query -->    embedDashboard checks it (sanitizeSpec)
                                cube.query(spec), Authorization: <token> -->  checks the signature, queryRewrite
           <-- rows ---------                                          <--  rows of the viewer
another viewer: another token on your page, then dashboard.setState(...): the frame asks again
```

- **The frame** keeps `connect-src 'none'`: no request leaves it. Every query goes through the checks of your page (`sanitizeSpec`, the comparisons it allows) before Cube sees it.
- **The token** stays on your page. `token` can be a function (`tokenFetcher('/cube-token')`) to sign a short one for the signed-in viewer. Another viewer: build the engine with their token (one engine per token reads `/meta` once), and call `dashboard.setState(...)` so the frame asks again.
- **CORS**: the requests come from your page, so Cube allows its origin, as for `<source-cube>`. Never `'null'`: that is the origin of any sandboxed frame or local file.
- **The model** is told what Cube declares: `{ mode: 'capabilities' }` gives its measures, its dimensions and its comparisons (`yoy`, `mom`, `prev_period`, `yoy_364`). Give them to the reference and the validator (`engine.reference()`, `Artifact(html=html).validate(engine)`): the prompt lists them, and the validator refuses a comparison Cube does not declare. The tools of the example server do this with Cube (`CubeForTheTools`).

The [playground](https://unytics.io/bi-components/examples/playground/?c=cube-weekdays) does this: choose Cube in the account menu (**Measures engine**), then change the viewer in the account menu. Cube also has its own embedded analytics and AI features: see [the comparison](../compare/embedded-analytics.md#cube-cloud).

## Names

| The components | MetricFlow | dbt Semantic Layer | Cube |
|---|---|---|---|
| A measure, `measure="revenue"` | A metric. Its `label` and `description` | A metric. Its `label` and `description` | A measure, `orders.revenue`: its short name when no other member has it, else `orders__revenue`. Its `shortTitle` and `description` |
| Its format and synonyms | `config.meta.format`, `config.meta.synonyms` of the metric | `measures=` of the engine | `meta.format`, `meta.synonyms` of the member |
| A dimension, `by="country"` | A categorical dimension, `order__country` | A categorical dimension, `order__country` | A dimension, `orders.country` |
| `time="month"`, in the column `date` (`time_column`) | `metric_time__month` | `metric_time` by `month` | The time dimension, by `month` (weeks start on Monday) |
| A named query, `query="category_mix"` | `named_queries=` | `named_queries=`, and the saved queries of metrics, categorical dimensions and `metric_time` (their `where` is sent as it is) | `named_queries=` |
| The filters of the page, the rights of the viewer | A filter of MetricFlow, written by the engine | A `where` of dbt, written by the engine | A Cube filter, written by the engine |

With MetricFlow and dbt, a dimension takes its own name when no other dimension has it, else its name with its entity; `dimensions=` chooses the names. Not offered to the components: time dimensions other than `metric_time` or the time dimension of Cube, entities, segments, hierarchies, and members hidden in Cube (`public: false`). With the dbt Semantic Layer, `capabilities["granularities"]` holds the grains of every metric (`queryable_time_granularities`), and column names are compared in lower case: Snowflake writes `METRIC_TIME__MONTH`.

## What they answer

- Measures and dimensions, by their names.
- Time series by day, week, month, quarter or year.
- A period (`date_range`), day by day: `2026-01-15` to `2026-02-10` is those days, also by month. (The time constraint of MetricFlow would widen it to whole months; the engine filters `metric_time` by day instead.)
- Filters: values, lists, `{"between": [a, b]}`, `{"contains": "text"}`. Row-level security with `restrict_filters`.
- `sort_by`, `sort_ascending`, `limit`, in the order of the measures engine.
- The values of a dimension (a `<value-filter>` asks with no measure).
- Comparisons: `yoy`, `mom`, `prev_period`, and `yoy_364` for Cube and the dbt Semantic Layer (the [comparison methods](query-contract.md#comparison-methods)).
- Histograms (`bins`).
- Params, and options of the page named in `params`.
- Named queries, and `{"mode": "capabilities"}`.

### Comparisons and histograms

A comparison is a second query on the period before, joined in Python on the columns of the query by [the layer of the engines](../guides/write-a-connector.md), as the measures engine joins it in SQL. `revenue_prev` and `revenue_variation` are added to each row. dbt has no offset at query time: the second query has a shifted filter on `metric_time`. Cube has `compareDateRange`, but it does not move one period onto the other, and it applies the granularity, the order and the limit to both: the engine sends two plain queries and joins them itself.

When the periods of the period before are periods of the current one (a month a year before is a month), both queries are grouped the same way, and any measure works. When they are not (a week a year before does not start on a Monday; a month before a quarter is not a quarter), the period before is asked by day, and the engine adds the days up again into the periods of the query. A histogram is added up the same way, from the values of its dimension.

Adding up again works for sums, counts, minimums, maximums, and the ratios of two of them. Each engine learns it its own way: MetricFlow from the type of the metric; Cube from the type of the measure (`sum`, `count`, `min`, `max`), and for a `number` measure from `meta.ratio: [revenue, orders]`; the dbt Semantic Layer from `parts` in [`measures=`](#the-allowlist-of-metrics). A distinct count, an average, a percentile, a derived, cumulative or rolling metric cannot be added up: such a query is refused (with the dbt Semantic Layer, before any query is sent).

| Query | Any measure | Sums, counts, minimums, maximums and their ratios only |
|---|---|---|
| `compare="year"` | by day, month, quarter, year, or no time | by week |
| `compare="yoy_364"` | by day, week, or no time | by month, quarter, year |
| `compare="month"` | by day, month, or no time | by week, quarter, year |
| `compare="previous"` | by day, by week when the period is whole weeks, or no time | by month, quarter, year |
| `bin-width` | | always |

## What they refuse

Each refusal is a `QueryError`, shown where the chart would be:

- table mode (`table="orders"` and SQL expressions): a semantic layer takes names, not SQL. `Only semantic queries are accepted`. For direct SQL next to it, see [Measures and SQL](../guides/measures-and-sql.md#direct-sql).
- attributes (`attribute_of`): `Unknown attributes: store_name (MetricFlow has no attributes: ask for a dimension)`.
- names that are not in the semantic layer (or not in `measures=`), fields that are not in the contract, a raw `where`.
- a comparison or a histogram that would add up a metric that cannot be: `MetricFlow cannot answer this comparison by week with countries: only sums, counts, minimums, maximums and their ratios can be added up again`.
- a query whose rows reach `row_limit`, with Cube and the dbt Semantic Layer: refused, never cut (`More than 50000 rows`).
- what the semantic layer itself cannot answer, for instance a dimension that no join reaches from a metric: `MetricFlow cannot answer this query: ...`, `Cube cannot answer this query: ...`, with its reason.

## Security

The page never writes SQL, nor a filter of the semantic layer. Names are looked up in the manifest, the metadata of dbt or Cube's `/meta`. The rights of the viewer (`rights`) are added to the filters of every query, the comparison's too, by `restrict_filters`: an empty list means no access, refused, never sent without the filter. The checks are those of the measures engine: see [What your server must check](query-contract.md#what-your-server-must-check).

**Filter values.** For Cube, they go as the `values` of its filters, which Cube binds as parameters of the SQL it writes. For MetricFlow and dbt, a value becomes a SQL literal written by the engine: quotes doubled (backslashes too, on the warehouses that read them as escapes; with dbt, refused when the dialect is not known), a NUL character refused, and every `{` closing the literal, so that no `{{`, `{%` or `{#` reaches the Jinja they run on their filters. `"{{ Dimension('x') }}"` is a value like any other: nothing is found.

**What is trusted**: the semantic layer (the SQL of your dbt project or your Cube model, the `where` of saved queries) and your `params` (their `where` or `filters` are yours; only their value comes from the page, as a literal).

**Cube** has two places for the rights, and you can use both: `rights` in the engine, and `security_context` in the token of each query, signed with `api_secret`, which Cube's `query_rewrite` or access policies read. Keep `api_secret` on the server: whoever holds it can sign any context.

**The dbt Semantic Layer** has no rights per viewer. A service token runs every query with one warehouse credential: ["all access policies set in the data platform for this credential will be respected"](https://docs.getdbt.com/docs/use-dbt-semantic-layer/setup-sl), and nothing else. A personal access token runs them with the credential of one person. So the engine on your server is the security boundary:

``` text
browser  ── names, filters ──▶  your backend  ── createQuery ──▶  dbt Semantic Layer  ──▶  warehouse
                                 holds the token
                                 checks the names, the allowlist
                                 adds the filters of the viewer
                                 writes every where
```

The token is not in an answer, a message, a log or the `repr` of the engine. A refused token is answered `The dbt Semantic Layer refused the token of the server`. A right on a dimension the engine does not know is refused.

### Why there is no connector for the browser

`<source-cube>` lets a page call Cube with a short token signed by your server, because Cube applies its rules to the security context that token carries. Nothing like it exists in dbt:

- **No security per viewer.** Every query runs with the credential of the token. A token in a page would give every reader the rows of that credential.
- **Long-lived tokens.** A [service token](https://docs.getdbt.com/docs/dbt-apis/service-tokens) has no expiry by default, and 7 days at the shortest. There is no short token to sign per viewer, and a token copied from a page works until someone deletes it.
- **Filters written by the client.** The `where` of the API is SQL from the caller. A page that can call it chooses its own filters.
- **The cache.** With [declarative caching](https://docs.getdbt.com/docs/use-dbt-semantic-layer/sl-cache), "if metrics are pulled from the cache, we don't have the security context applied to those tables at query time": warehouse policies may not apply to cached rows.

So the token stays on your server, and the engine of the package decides what each viewer may ask.

## The tests

The parity tests send the same queries to the measures engine and to each semantic layer: totals, groups, time series at every granularity, filters, row-level security, params, the comparisons, histograms. The rows are the same, within rounding.

- **MetricFlow**: [`python/tests/test_metricflow.py`](https://github.com/unytics/bi-components/blob/main/python/tests/test_metricflow.py), on the dbt project of the examples.
- **Cube**: [`python/tests/test_cube.py`](https://github.com/unytics/bi-components/blob/main/python/tests/test_cube.py). Without a Cube server, they read what Cube answered from a recording; with one, `CUBE_URL=http://localhost:4000` runs them against it. The conformance suite runs against the engine too.
- **dbt Semantic Layer**: [`python/tests/test_dbt_semantic_layer.py`](https://github.com/unytics/bi-components/blob/main/python/tests/test_dbt_semantic_layer.py) run without a dbt account: the client of dbt Labs talks to a fake GraphQL API that answers the metadata of [`tests/fixtures/dbt_semantic_layer.json`](https://github.com/unytics/bi-components/blob/main/python/tests/fixtures/dbt_semantic_layer.json) (written by hand from the documented schema, for the dbt project of the examples), and computes each query with MetricFlow, the engine dbt runs, on DuckDB. The conformance suite passes. With `DBT_SL_TOKEN` and `DBT_SL_ENVIRONMENT_ID` set, a last test runs against your account.
