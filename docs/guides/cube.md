# Cube

Your metrics are defined in [Cube](https://cube.dev), the semantic layer. The components ask for them by name, and Cube answers them: through your backend with the Python package, or [straight from the browser](#from-the-browser) with `<source-cube>`. With the Python package:

``` python
from bi_components import answer_batch
from bi_components.cube import cube_engine

engine = cube_engine("http://localhost:4000", api_secret=os.environ["CUBEJS_API_SECRET"])

@app.post("/api/queries")
def queries(body: dict, user = Depends(current_user)):
    return answer_batch(body, lambda spec: engine.query(spec, row_level_filters={"country": user.countries}))
```

A page then writes `<score-card measure="revenue" compare="year">` or `<bar-chart measure="avg_order_value" by="country">`, and Cube computes `revenue` and `avg_order_value` as its data model defines them. The definitions stay in Cube.

The engine has the same arguments and the same answers as the [measures engine](measures.md) and the [MetricFlow engine](metricflow.md). An application can switch from one to the other without changing a dashboard.

## Set it up

Nothing to install: the module calls Cube with the standard library of Python (`urllib`). It needs a Cube server, version 1 or later, with its REST API.

`cube_engine(url, **options)` reads Cube's `/meta` at the first query, then sends each query to `/load`.

| Argument | |
|---|---|
| `url` | The Cube server (`http://localhost:4000`), or its REST API (`.../cubejs-api/v1`). |
| `api_secret` | The `CUBEJS_API_SECRET` of the server. The engine signs a token for each request (HS256, valid five minutes). |
| `token` | Or a token you signed yourself, sent as it is. |
| `security_context` | The claims of every token: what Cube's `query_rewrite` and access policies read. |
| `time_dimension` | The Cube time dimension of time series and periods (`orders.order_date`). By default the only one of `/meta`; name it when there are several. |
| `time_column` | The name of the time column for the components: `"date"` by default. |
| `cubes` | The cubes and views to offer (all by default). |
| `measures`, `dimensions` | `{name: Cube member}`, to choose the names yourself. |
| `params` | The [`param-*`](query-engine.md#your-own-parameters) the engine reads: `{name: {type, filters, label, description}}`. `filters` are Cube filters; `"{value}"` in their `values` is the value of the param. |
| `named_queries` | `{name: semantic query}`, as for the measures engine. |
| `max_limit` | The biggest `limit` accepted (10,000). |
| `row_limit` | The most rows asked from Cube for one query (50,000, Cube's default maximum). A query that reaches it is refused, never cut. |
| `timeout`, `transport` | Seconds to wait for Cube (30); a function to call Cube another way. |

`engine.query(spec, row_level_filters=None, options=None, security_context=None)` returns `{"rows", "meta"}`. `engine.capabilities` is the answer to `{"mode": "capabilities"}` (see [The contract](contract.md#capabilities)), `engine.dictionary` is what the validator of dashboards takes, and `engine.prompt_text()` is the text a model reads. `engine.refresh()` reads `/meta` again after a change of the model.

## The example

[`docs/examples/cube`](https://github.com/unytics/bi-components/tree/main/docs/examples/cube) is a Cube server on the orders of the examples, with DuckDB, and the dashboard of the [FastAPI example](../examples/fastapi-direct.md) on top of it: see [its page](../examples/cube.md#through-your-backend), with its code and a screenshot. The data model defines the measures of [`measures.json`](https://github.com/unytics/bi-components/blob/main/docs/examples/data/measures.json), of the playground's [`measures.yaml`](https://github.com/unytics/bi-components/blob/main/docs/examples/playground/core/measures.yaml) and of the [dbt project](metricflow.md#the-example), under the same names:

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

Run Cube from that folder, with Node or with Docker:

``` bash
cd docs/examples/cube
npm install && npm start     # or: docker compose up
```

Then the page, from the root of the repository:

``` bash
pip install fastapi uvicorn
uvicorn app:app --app-dir docs/examples/cube --port 8000
npx bi-components test-engine http://127.0.0.1:8000/api/queries
```

With Cube 1.8.37 and its DuckDB driver, the [conformance suite](conformance.md) passes its 11 cases. The parity tests ([`python/tests/test_cube.py`](https://github.com/unytics/bi-components/blob/main/python/tests/test_cube.py)) send the same queries to the measures engine and to Cube: totals, groups, time series at every granularity, filters, row-level security, params, the three comparisons, histograms. The rows are the same, within rounding. Without a Cube server, the tests read what Cube answered from a recording; with one, `CUBE_URL=http://localhost:4000` runs them against it. The Docker file uses the image of the same version: it is the Cube that answers [the example](../examples/cube.md) on the site, built and deployed to Cloud Run when it changes.

## Names

| Cube | The components |
|---|---|
| A measure, `orders.revenue` | A measure, `measure="revenue"`: its short name when no other member has it, else `orders__revenue`. Its `shortTitle` is the label, its `description` the description. |
| `meta.format`, `meta.synonyms` of a member | Its format (`eur`, `pct`, `int`, `dec` or a pattern) and synonyms. |
| `meta.ratio` of a `number` measure | The two additive measures it divides: see below. |
| A dimension, `orders.country` | A dimension, `by="country"`. |
| The time dimension, by `month` | `time="month"`, in the column `date` (`time_column`). |
| A Cube filter | The filters of the page and the rights of the viewer, written by the engine. The `filters` of a param. |

Members hidden in Cube (`public: false`) are not offered. Segments, hierarchies and other time dimensions are not offered to the components.

## What it answers

- Measures and dimensions, by their names.
- Time series by day, week, month, quarter or year, on the time dimension (`granularity` of Cube; weeks start on Monday).
- A period (`date_range`): Cube's `dateRange`, day by day.
- Filters: values and lists (`equals`), `{"between": [a, b]}` (`gte`, `lte`), `{"contains": "text"}` (`contains`). Row-level security with `restrict_filters`.
- `sort_by`, `sort_ascending`, `limit`, in the order of the measures engine.
- The values of a dimension (a `<value-filter>` asks with no measure).
- Comparisons: `yoy`, `mom`, `prev_period`, `yoy_364` (the [comparison methods](contract.md#comparison-methods)). See below.
- Histograms (`bins`). See below.
- Params, and options of the page named in `params`.
- Named queries, and `{"mode": "capabilities"}`.

### Comparisons and histograms

A comparison is a second query to Cube on the period before, joined on the columns of the query, as the MetricFlow engine does: both use [the layer of the engines](engines.md). The period before is the one of the [comparison methods](contract.md#comparison-methods). `revenue_prev` and `revenue_variation` are added to each row. Cube has `compareDateRange`, which returns the rows of several periods in one request, but it does not move one period onto the other, and it applies the granularity, the order and the limit of the query to both: the engine sends two plain queries and joins them itself.

When the periods of the period before are periods of the current one (a month a year before is a month), Cube groups both queries the same way, and any measure works. When they are not (a week a year before does not start on a Monday), Cube answers the period before by day, and the engine adds the days up again. A histogram is added up the same way, from each value of its dimension.

Adding up again works for measures of type `sum`, `count`, `min` and `max`, and for a `number` measure that divides two of them, declared in its `meta`: `ratio: [revenue, orders]`. `/meta` says how a measure aggregates, not what a `number` measure computes: without `meta.ratio`, the engine cannot know. A `count_distinct`, an `avg`, a rolling window or a `number` measure without `meta.ratio` cannot be added up: such a query is refused.

| Query | Any measure | Additive measures and declared ratios only |
|---|---|---|
| `compare="year"` | by day, month, quarter, year, or no time | by week |
| `compare="yoy_364"` | by day, week, or no time | by month, quarter, year |
| `compare="month"` | by day, month, or no time | by week, quarter, year |
| `compare="previous"` | by day, by week when the period is whole weeks, or no time | by month, quarter, year |
| `bin-width` | | always |

## What it refuses

Each refusal is a `QueryError`, shown where the chart would be:

- table mode (`table="orders"` and SQL expressions): the REST API of Cube takes names, not SQL. `Only semantic queries are accepted`.
- attributes (`attribute_of`): `Unknown attributes: store_name (Cube has no attributes: ask for a dimension)`.
- names that are not in `/meta`, fields that are not in the contract, a raw `where`.
- a comparison or a histogram that would add up a measure that cannot be.
- a query whose rows reach `row_limit`: `More than 50000 rows`.
- what Cube itself refuses: `Cube cannot answer this query: ...`, with its message.

## Security

The page never writes SQL, nor a Cube query. Names are looked up in `/meta`. Filter values go to Cube as the `values` of its filters, which Cube binds as parameters of the SQL it writes.

There are two places for the rights of the viewer, and you can use both:

- **In the engine**: `row_level_filters`, as with the other engines of the package. Your endpoint knows the user; the filters are added to every query.
- **In Cube**: `security_context` goes into the token of each query, signed with `api_secret`. Cube's `query_rewrite` or access policies read it and apply rules of their own. Keep `api_secret` on the server: whoever holds it can sign any context.

The data model is trusted: its SQL is yours. `params` are yours too: their filters are written by you, and only their value comes from the page.

The checks are those of the measures engine: see [What your server must check](query-engine.md#what-your-server-must-check).

## From the browser

A static page can send its queries to Cube itself, with no backend between the page and Cube:

``` html
<source-cube url="https://cube.example.com/cubejs-api/v1" token-url="/cube-token"></source-cube>
<score-card measure="revenue" compare="year"></score-card>
```

The mapping is the one of the Python engine, in JavaScript ([`src/connectors/cube.js`](https://github.com/unytics/bi-components/blob/main/src/connectors/cube.js)): the same Cube queries, the same answers, checked on the same cases ([`tests/fixtures/cube_cases.json`](https://github.com/unytics/bi-components/blob/main/tests/fixtures/cube_cases.json)).

### Who sees what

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

- **Your backend** is called once per token: at the first query, then a minute before the token expires, or when Cube refuses it (401, 403). Not for each query. With the Python package: `cube_token(api_secret, {"countries": user.countries})` returns `{"token", "expires_in"}` (15 minutes).
- **Cube** reads the claims of the token as its security context. A rule of your model applies them to every query; in the example, `queryRewrite` in `cube.js` adds the countries as a filter. A filter of the page cannot widen it: the page would need another token, and only the holder of the secret can sign one.
- **CORS**: Cube must allow the address of your site: `http.cors` in `cube.js` (or `CUBEJS_CORS`). The token is the credential: the page sends no cookie to Cube.
- **An app that already holds a token** gives it as a header: `document.querySelector('source-cube').headers = () => ({ authorization: token })`.
- **Public data only**: `token="..."` writes a long-lived token in the page, with a fixed security context. Whoever reads the page can use it. The [live example](../examples/cube.md) does that, on the public sample orders; never with data of your own.

`params` (a property) gives the [`param-*`](query-engine.md#your-own-parameters) of the page as Cube filters, as `params` of the Python engine. The checks of the page are a first line only: the rules that matter are in Cube.

### Without the tag

The mapping is two pure functions, with no network, for a Node server, an MCP server, or an app that calls Cube itself (`import { cubeModel, toCubeQueries, fromCubeResults } from 'bi-components/cube'`):

- `toCubeQueries(spec, model, { rowLevelFilters, options, period })`: a QuerySpec of the components becomes the Cube queries that answer it, in order (the `query` of `POST /cubejs-api/v1/load`).
- `fromCubeResults(spec, results, model, context)`: the answers of Cube, one per query, become `{ rows, meta }`: comparison columns aligned, bins, totals.

`model` is `cubeModel(meta, options)`, from the answer of `/meta`. A comparison without a period asks first for the first and last days of the data: `fromCubeResults` then gives `{ period }`, to pass back to `toCubeQueries`. `createCubeEngine({ url, token })` does the requests around them. The generic parts (the period before, days grouped again into weeks or bins, the order of the rows) are [the layer of the engines](engines.md), `bi-components/engine-layer`.

### The example

`docs/examples/cube/static.html` is the dashboard of the example with `<source-cube>`, served by `app.py` at `/static`; `GET /cube-token?profile=western_europe` signs a token for a profile, and Cube shows France, Germany and Spain only. On the site, [the Cube example](../examples/cube.md) is the same dashboard, answered live by a Cube on Cloud Run.

### In a sandboxed frame

A dashboard written by a model runs in a sandboxed frame with no network ([Sandbox](sandbox.md)). It never calls Cube and never sees a token: your page, the Host, asks Cube for it, as a Host with DuckDB-WASM does.

``` js
import { embedDashboard } from 'bi-components';
import { createCubeEngine } from 'bi-components/cube';

const cube = createCubeEngine({ url: 'https://cube.example.com/cubejs-api/v1', token: tokenOfTheViewer });
const dashboard = embedDashboard(container, {
  html,  // written by the model: no <source-cube>, no token
  resolveQuery: (spec) => cube.query(spec, { options: dashboard.state.options }),
});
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
- **The model** is told what Cube declares: `{ mode: 'capabilities' }` gives its measures, its dimensions and its comparisons (`yoy`, `mom`, `prev_period`, `yoy_364`). Give them to the conversation loop (`Conversation(model, capabilities=...)`): the prompt lists them, and the validator refuses a comparison Cube does not declare.

The [playground](https://unytics.io/bi-components/examples/playground/?c=cube-weekdays) does this: choose Cube in the account menu, then change the viewer. Its code: [`docs/examples/playground`](https://github.com/unytics/bi-components/tree/main/docs/examples/playground).

## Cube or another engine

Cube is one of the engines BI Components can sit on. Use it when your measures are already in Cube, or when you want its caching, pre-aggregations and access policies behind your dashboards. Cube also has its own embedded analytics and AI features: see [the comparison](../compare/embedded-analytics.md#cube-cloud).
