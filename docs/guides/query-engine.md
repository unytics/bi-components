# Your metrics engine

BI Components draws; **your engine answers**. This page is the contract between the two: what a tag asks, and what your engine returns. It is the same wherever the tags run:

| Where the tags run | Your engine is called by | It receives |
|---|---|---|
| Your page, with `<source-api url>` | One `POST` per render | `{ "queries": { id: query } }`, and returns `{ "answers": { id: answer } }` |
| A sandboxed frame (`embedDashboard`) | Your `resolveQuery`, which usually calls your API | One query, and returns one answer |
| Claude or ChatGPT ([MCP Apps](mcp-apps.md)) | The `run_queries` tool of your MCP server | A list of queries |
| A static page | DuckDB-WASM, in the browser, with a [file of measures](measures-and-sql.md) | Nothing to write |

A **query** is a JSON description of what a component shows: names and values, never SQL unless your engine accepts SQL expressions. An **answer** is `{ rows, meta }`. What happens in between is yours.

The same contract is in two JSON Schemas, to test an engine against, and an engine may say what it accepts: see [The contract](contract.md).

To check your engine against it, run `npx bi-components test-engine http://localhost:8000/api/queries`: one line per case, pass, fail or skip, with the reason. See [Test your engine](conformance.md).

## What stays in your engine

The tags never say how a figure is computed. That is the point: your rules stay where they are, and neither a developer nor a model can rewrite them in a dashboard.

- **Definitions.** `revenue`, `margin_rate`, `like_for_like_sales`: one definition, yours. A tag asks for the name.
- **Calendars and comparisons.** `compare="year"` arrives as `"period_comparison_method": "yoy"`. What the year before is (the same days, the same weekdays, the comparable stores, a retail calendar of 4-4-5 weeks) is for your engine to decide. Return the other period in the columns `meta.comparisons` names.
- **Backends.** One query may run on Snowflake, the next on DuckDB, a cache or an API: the components do not know, and do not need to. Route by measure, by size, by freshness.
- **Rights.** Your engine knows who is looking, from the session of your app. Apply their rights to every query.
- **Your own switches.** `param-*` attributes and the options of the page reach your engine as `params` and `options`: see [Your own parameters](#your-own-parameters).

A small engine that routes by measure:

``` python
ENGINES = {"revenue": snowflake_engine, "orders": snowflake_engine, "footfall": duckdb_engine}

def answer(query, user):
    engines = {ENGINES[name] for name in query["metrics"]} or {snowflake_engine}
    if len(engines) > 1:
        raise QueryError("These measures come from two sources: ask for them in two components")
    return engines.pop().query(query, row_level_filters=rights_of(user))
```

Each engine can be the one of the Python package (`load_measures(...).duckdb(connection)`), or your own code that writes SQL for its database. In the [Python package](python.md), `combine_engines` does the routing for several files of measures.

## From a tag to a query

``` html
<bar-chart measure="revenue" by="country" compare="year" sort-by="revenue" limit="10"></bar-chart>
```

``` json
{
  "mode": "semantic",
  "metrics": ["revenue"],
  "dimensions": ["country"],
  "attributes": null,
  "date_granularity": null,
  "date_range": ["2026-09-01", "2026-11-29"],
  "filters": { "channel": ["Web", "Store"] },
  "period_comparison_method": "yoy",
  "sort_by": "revenue",
  "sort_ascending": false,
  "limit": 10
}
```

| Field | Comes from | |
|---|---|---|
| `mode` | The absence of `table` | `"semantic"`: names of measures. See [three kinds of queries](#three-kinds-of-queries). |
| `metrics` | `measure` | Names of measures. Empty when a filter asks for the [values of a dimension](#the-values-of-a-dimension). |
| `dimensions` | `by`, then `breakdown-by` or `repeat-by` | Names to group by, or `null`. |
| `attributes` | `attributes` | Columns that describe a dimension (the city of a store), or `null`. |
| `date_granularity` | `time` | `day`, `week`, `month`, `quarter` or `year`: a [time series](#a-time-series) is asked. |
| `date_range` | The period selected in the page | `["YYYY-MM-DD", "YYYY-MM-DD"]`, or `null`. |
| `filters` | The values selected in the page | `{ dimension: value }`, `{ dimension: [values] }`, or a condition: `{ dimension: { "between": [10, 100] } }` (both ends included; one end may be `null`; two numbers or two `YYYY-MM-DD` days) or `{ dimension: { "contains": "dup" } }` (ignoring case). Or `null`. |
| `period_comparison_method` | `compare` | `yoy`, `mom` or `prev_period` (for `year`, `month` and `previous`): a [comparison](#a-comparison) is asked. |
| `sort_by`, `sort_ascending`, `limit` | `sort-by` (`"revenue desc"`), `limit` | A column of the answer, a direction, a number of rows. |
| `params` | `param-*` attributes | Present only when the tag has some: see [Your own parameters](#your-own-parameters). |

The filter on a component's own dimension is left out of its query: a bar chart by country keeps showing every country when one is clicked, with the selection highlighted.

## The answer

``` json
{
  "rows": [
    { "country": "France", "revenue": 417942.98, "revenue_prev": 389120.5 },
    { "country": "Spain", "revenue": 174938.66, "revenue_prev": 181004.1 }
  ],
  "meta": {
    "formats": { "revenue": "eur" },
    "labels": { "revenue": "Revenue" },
    "comparisons": { "revenue": "revenue_prev" }
  }
}
```

`rows` is a list of plain objects, **keyed by the names the query used**: `row.country`, `row.revenue`. Values are numbers, strings, booleans or `null`; dates are `"YYYY-MM-DD"` strings.

`meta` is optional help for the display. Everything in it can be left out:

| | | Used by |
|---|---|---|
| `formats` | `{ column: "eur" \| "pct" \| "int" \| "dec" }` | Axes, tooltips, score cards, tables. A `format` attribute on the tag wins. |
| `labels` | `{ column: "Displayed name" }` | Titles of score cards, legends, column headers. |
| `time_col` | The name of the time column of a time series | Charts with `time` and no `by`. |
| `comparisons` | `{ metric: column holding its comparison value }` | The badge of a score card, the dashed series of a chart, the "Δ" column of a table. |

Giving formats and labels from the server keeps them out of every dashboard, which matters most when a model writes them.

To refuse a query, answer `{ "error": "Unknown metrics: margin" }` to `<source-api>`, or throw an `Error` in `resolveQuery`. The message is shown in the component that asked.

## What each component expects

### A key figure

`<score-card measure="revenue">` sends `metrics: ["revenue"]` with no dimension, and reads the first row: `[{ "revenue": 592881.64 }]`.

Several score cards of a page may arrive as one query with all their metrics (the sandbox groups them): answer one row holding every metric.

### A chart or a table by dimension

One row per value of the dimensions, in the order to display: `[{ "country": "France", "revenue": 417942.98 }, ...]`.

With `breakdown-by`, `dimensions` holds two names and the rows are long: one row per pair, `{ "country": "France", "channel": "Web", "revenue": 120443.1 }`. The chart makes one series per value of the second dimension.

`repeat-by` (small multiples) asks the same query: your server receives one more dimension, as for `breakdown-by`, and the chart draws one small chart per value of it, 12 at most.

A `<data-table measure="revenue, orders" attributes="city">` asks for several metrics and attributes at once, and shows its columns in the order it declared them.

### The total row of a table

`<data-table by="store" measure="revenue, margin_rate" totals>` sends two queries together: the rows, and the same query with no dimension, no attribute, no order and no limit. Answer the second as a key figure, with one row holding every metric: `[{ "revenue": 592881.64, "margin_rate": 0.31 }]`. Its filters and period are those of the rows, so the total is the total of what the table shows, and a rate is computed on the whole, not added up.

When this query fails, the table shows its rows without the total row.

### A pivot table

`<data-table by="country" breakdown-by="channel" measure="revenue, margin_rate" totals>` puts the values of `channel` in columns. It sends ordinary queries, all in the same request, each with its own key:

| Query | Dimensions | Gives |
|---|---|---|
| the cells | `["country", "channel"]`, long rows as for a chart | one cell per (country, channel, measure) |
| the "Total" column | `["country"]`, no limit | each row without the breakdown |
| the total row | `["channel"]`, no order, no limit | each column without the rows |
| the corner | none, as for the total row of a table | everything |

`subtotals`, with `by="country, category"`, adds one query per level: `["country"]` (and `["country", "channel"]` with a breakdown), no attribute, no limit; with `totals` and a breakdown, also `["country"]` without it. The order of the groups is the order of that answer.

Every number of the table comes from an answer: the browser never adds, averages or divides them. Answer each query as the others, with the rate of each group computed on the group. `limit` counts the rows of the cells query, one per pair: leave it out, or set it high. A query besides the cells that fails leaves its cells empty. With `table="..."`, the SQL connector answers the cells query with one row per (dimensions, value) for the top values of the breakdown on the first measure (`breakdown-limit`, 12 for a table).

### A time series

`<line-chart measure="revenue" time="month">` sends `date_granularity: "month"` and no dimension. Answer one row per period, with the first day of the period in a column of your choice, named in `meta.time_col`:

``` json
{ "rows": [{ "date": "2026-09-01", "revenue": 31840.2 }, { "date": "2026-10-01", "revenue": 35310.9 }], "meta": { "time_col": "date" } }
```

`time` written without a value follows the option `date_granularity` of the page, which an `<option-filter option="date_granularity">` drives; the query always holds the resolved value.

### A comparison

`compare="year"` sends `period_comparison_method: "yoy"`: the same figure one year earlier. `compare="month"` sends `mom`: one month earlier. `compare="previous"` sends `prev_period`: the period of the same length just before. Add the comparison value to each row and name its column in `meta.comparisons`:

``` json
{ "rows": [{ "revenue": 592881.64, "revenue_prev": 548112.3 }], "meta": { "comparisons": { "revenue": "revenue_prev" } } }
```

A score card shows the variation as a colored badge; a line or bar chart draws the comparison period as a second series; a table adds a column named "Δ" next to each measure named in `meta.comparisons`. A column named `<metric>_variation`, holding a ratio (`0.082`), is used as the variation when present.

With `table="..."`, a query has no `period_comparison_method`, and your server has nothing to add. A `<score-card table="orders" measure="sum(revenue)" compare="year">` sends a second query: the same one, with the period of comparison as `date_range`. The card computes the variation from the two answers.

``` json
{ "mode": "table", "table": "orders", "metrics": ["sum(revenue)"], "date_range": ["2026-06-01", "2026-11-29"], "limit": 1 }
{ "mode": "table", "table": "orders", "metrics": ["sum(revenue)"], "date_range": ["2025-06-01", "2025-11-29"], "limit": 1 }
```

It only does so when a period is selected: without one there is nothing to compare with, and the card shows no badge. Your server must apply `date_range` to a date column, the one of `date_column` or the one it knows for the table: otherwise both answers are the same and the variation is always 0.

### A sparkline

A score card with `sparkline` sends one more query for the line under its value, with the filters and the period of the card:

- with named measures, `sparkline="month"` sends a [time series](#a-time-series): `date_granularity: "month"`, no dimension and no comparison. The card reads `meta.time_col`, and draws the rows in the order of the answer;
- with `table`, it sends `date_granularity: "month"` too, with no dimension, sorted ascending. `compileSQL` groups by `date_trunc('month', <date column>)`.

So a card sends up to three queries: its value, the comparison and the sparkline. They leave together: one request with `<source-api>`. An error on the comparison or on the sparkline leaves the value in place, without that part.

### A histogram

`<histogram-chart by="basket_amount" measure="orders" bin-width="50">` sends `bins: { "basket_amount": 50 }`, with `dimensions: ["basket_amount"]`, a sort on it and `limit: 1000`. Group the dimension by bins of this width, `floor(basket_amount / 50) * 50`: its value in a row is the start of its bin. Answer one row per bin, sorted by it, and say that you computed them in `meta.bins`:

``` json
{ "rows": [{ "basket_amount": 0, "orders": 412 }, { "basket_amount": 50, "orders": 980 }], "meta": { "bins": { "basket_amount": 50 } } }
```

`bins` names one dimension of the query and a number above 0; refuse anything else. A server that ignores the field answers one row per value: without `meta.bins`, the chart says the server does not compute bins instead of drawing them. If your engine cannot cut a dimension into bins, refuse the query with a message. With `table`, `compileSQL` and `compile_sql` write the expression, and `sanitizeSpec` and `validate_spec` check the field. A tiny width makes many groups: keep a cap on `limit`.

With `table` and `bins="20"` instead of a width, the chart first sends `metrics: ["min(amount) as min", "max(amount) as max"]` with no dimension and the filters of the chart, then picks a round width.

### The values of a dimension

`<value-filter dimension="channel">` without `choices` asks which values exist: `metrics: []`, `dimensions: ["channel"]`, no filter and no period (with `depends-on`, the filters it depends on). Answer one row per value, `[{ "channel": "Web" }, { "channel": "Store" }]`, limited to what the viewer may see.

## Three kinds of queries

`mode` says how the query names data. The examples above are `"semantic"`: named measures. An endpoint, or a `resolveQuery`, can also accept the two others, and refuses what it does not want.

**`"table"`: SQL expressions.** A tag written with `table="orders"` sends expressions instead of names:

``` json
{
  "mode": "table", "table": "orders",
  "metrics": ["sum(revenue)"], "dimensions": ["country"], "breakdown": null, "attributes": [],
  "filters": {}, "date_range": null, "sort_by": "sum(revenue)", "sort_ascending": false, "limit": 20
}
```

Rows are keyed by the exact strings of the query: `row["sum(revenue)"]`. A tag with `time` adds `date_granularity`: the rows are then grouped by the first day of each period of the date column, in a column named after it, and sorted by it. Accept this mode once your server checks it: the table is one you expose, every word of every expression is one of its columns or a safe function, and the viewer's rights are added as filters. The library's `compileSQL(spec, { tables, dateColumns })`, in Python `compile_sql(spec, tables=..., date_columns=...)`, does all of it and writes the SQL: see [SQL expressions and named queries](backend.md#3-sql-expressions-and-named-queries). In the sandbox, `embedDashboard` has already refused statements, sub-queries and unsafe functions; a page with `<source-api>` sends the expressions as written, so your server is their only check.

**`"named"`: a query by its name.** A script calls `dashboard.query('category_mix')`, and your code receives `{ "mode": "named", "name": "category_mix", "filters": ..., "date_range": ... }` with the selection of the page. The definition stays on your side; answer `{ rows, meta }` of any shape, and refuse a name you do not know.

## Your own parameters

Anything the standard fields do not cover travels in `params`, from `param-*` attributes:

``` html
<score-card measure="revenue" param-scope="like_for_like" param-with-tax></score-card>
```

``` json
{ "mode": "semantic", "metrics": ["revenue"], "params": { "scope": "like_for_like", "with_tax": true } }
```

The library carries them without reading them. In the sandbox they are **dropped unless you accept them**: give `embedDashboard` a `sanitizeParams: (params) => cleanParams` function, which returns what it allows or throws.

A switch for the whole page is an *option*: `<option-filter option="exclude_discounts" type="toggle">`. Options are not part of a query; read them where you send it, and every component asks again when one changes:

=== "JavaScript"

    ``` js
    // Sandbox: the Host holds the state of the dashboard
    resolveQuery: (query) => callYourEngine({ ...query, options: dashboard.state.options }),

    // <source-api>: `body` can be a function of the dashboard
    document.querySelector('source-api').body = (dashboard) => ({ options: dashboard.filters.getOptions() });
    ```

=== "Python"

    ``` python
    # Streamlit: `dashboard` of the package puts the options next to each query
    def resolve(spec):
        options = spec.get("options") or {}
        ...

    # <source-api>, with the `body` of the JavaScript tab: they come once, in the body of the request
    @app.post("/api/queries")
    def queries(body: dict):
        options = body.get("options") or {}
        return answer_batch(body, lambda spec: resolve(spec, options))
    ```

## What your server must check

The page, and the Host of a sandbox, run in the viewer's browser. Whatever they check, anyone can call your endpoint with any query. Treat it as any public API:

- **Rebuild each query from lists you own.** Measures, dimensions, granularities and comparisons are looked up in your dictionary; an unknown name or an unexpected field is refused.
- **Check SQL expressions word by word** before they enter a query: a table you expose, its columns, safe functions, one expression each. `compileSQL(spec, { tables })` does it, as `compile_sql(spec, tables=...)` in Python; with no such check, refuse `mode: "table"`. No other text of a query ever becomes SQL.
- **Pass values as query parameters**: filter values, dates, limits.
- **Refuse a filter you do not handle.** A filter is a value, a list, or a condition (`between`, `contains`). A server that does not handle a condition refuses the query: ignoring it would return rows the viewer did not ask for. `restrictFilters` and `restrict_filters` turn a condition on a dimension the viewer is limited on into the list of allowed values that pass it.
- **Bound everything**: the number of rows, of names, of filter values, the length of a text.
- **Apply the rights of the session to every query.** Intersect what was asked with what the viewer may see, so a click still narrows the result. Fail closed: a viewer allowed nothing is refused, an empty list never means "no restriction".
- **Say why you refuse, in words safe to display.** `Unknown metrics: margin` helps the author, and a model; a stack trace does not.

In Python, the package (`pip install bi-components`) makes the checks that do not depend on your data: `validate_spec` for the shape and the bounds of a query, `restrict_filters` for the rights, `compile_sql` for SQL expressions. See [Python, FastAPI, Streamlit](python.md#what-each-function-checks).

For named measures, the package also has an engine to start from: write your measures in [a file of measures](measures.md), and `load_measures("measures.yaml").duckdb(connection)` answers every query of this page on DuckDB, with these checks. The playground runs on it, and the same file answers in the browser with `<source-table measures-file>`. When you have an engine of your own, keep it: the file is a starting point, not a semantic layer to adopt. If your metrics are defined in dbt, [MetricFlow](metricflow.md) answers these queries with the same checks: `metricflow_engine(dbt_project, connection)`. If they are in Cube, [`cube_engine(url)`](cube.md) does, through Cube's REST API. If they are served by dbt Cloud, [`dbt_semantic_layer_engine(...)`](dbt-semantic-layer.md) does, through the API of the dbt Semantic Layer. The [backend guide](backend.md#2-the-endpoint) has a shorter engine to start from, in any language.

`npx bi-components test-engine <url>` checks part of it, from outside: an unknown name refused with a message, a limit kept, a failing query that does not fail the others. See [Test your engine](conformance.md).

These checks are the security boundary. The browser checks queries too (the Host of a sandbox rebuilds each one, and refuses statements in SQL expressions), to give a quick error to the author or to a model: a first line, never a reason to check less here.
