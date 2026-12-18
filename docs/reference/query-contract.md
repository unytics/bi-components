# Query contract

What a tag asks and what an engine answers: the queries of each component, the answer, the batch endpoint, what a server must check, the JSON Schemas, the capabilities, and the command that tests an engine. The guide: [Your server](../guides/your-server.md).

## Engines and modes

Who answers does not depend on who writes the dashboard. In a static page, written by you, a source tag sends the queries. In a sandbox, where a model's dashboard runs in a frame with no network ([A model in your app](../guides/model-in-your-app.md)), the page around it, the Host, answers each query in its `resolveQuery`. The dashboard is the same in both.

| Engine | Static: a source tag | Sandbox: the `resolveQuery` of the Host | Example |
|---|---|---|---|
| **DuckDB-WASM**, in the browser | `<source-table url="orders.csv">`, with `measures-file` for named measures | DuckDB-WASM in the Host: `window.dashboard.query(spec)` | [Sales dashboard](https://unytics.io/bi-components/examples/sales-dashboard/) |
| **Your backend** (FastAPI here) | `<source-api url="/api/queries">`: one `POST` per render | The queries of a render, sent together to the same endpoint | [FastAPI, your backend](../examples/fastapi-direct.md) |
| **Cube** | `<source-cube url token-url>`: Cube applies the rights of the token | `createCubeEngine({ url, token }).query(spec)` | [Cube](../examples/cube.md) |
| **Supabase** | `<source-supabase url anon-key token>`: row-level security reads the token | `createSupabaseEngine({ url, anonKey, token }).query(spec)` | [Supabase](https://unytics.io/bi-components/examples/supabase/) |

Behind your backend, any engine: a [file of measures](measures-file.md), [MetricFlow, the dbt Semantic Layer or Cube](../guides/semantic-layers.md) with the Python package, the views the playground lets a model write, or your own code. In Claude or ChatGPT, the `run_queries` tool of your MCP server answers the same queries ([MCP Apps](../guides/claude-chatgpt.md)), and in a Claude artifact `bi-components.js` sends them to it by itself, with the rights of the viewer ([Claude artifacts](claude-artifacts.md)). The pieces, from the examples the tests run:

=== "DuckDB-WASM"

    ``` html title="sales-dashboard/index.html"
    --8<-- "docs/examples/sales-dashboard/index.html:source"
    ```

    ``` js title="sales-dashboard-sandbox/index.html"
    --8<-- "docs/examples/sales-dashboard-sandbox/index.html:resolve"
    ```

=== "Your backend"

    ``` html title="fastapi-direct.md"
    --8<-- "docs/examples/fastapi-direct.md:source"
    ```

    ``` js title="fastapi-sandbox/index.html"
    --8<-- "docs/examples/fastapi-sandbox/index.html:resolve"
    ```

=== "Cube"

    ``` html title="cube.md"
    --8<-- "docs/examples/cube.md:source"
    ```

    ``` js title="cube-sandbox/index.html"
    --8<-- "docs/examples/cube-sandbox/index.html:engine"

    --8<-- "docs/examples/cube-sandbox/index.html:resolve"
    ```

=== "Supabase"

    ``` js title="supabase/index.html"
    --8<-- "docs/examples/supabase/index.html:source"
    ```

    ``` js title="supabase-sandbox/index.html"
    --8<-- "docs/examples/supabase-sandbox/index.html:engine"

    --8<-- "docs/examples/supabase-sandbox/index.html:resolve"
    ```

The four answer the same contract, below. To put another engine behind a tag or a Host: [write a connector](../guides/write-a-connector.md).

## What stays in your engine

The tags never say how a figure is computed. Your rules stay where they are, and neither a developer nor a model can rewrite them in a dashboard.

- **Definitions.** `revenue`, `margin_rate`, `like_for_like_sales`: one definition, yours. A tag asks for the name.
- **Calendars and comparisons.** `compare="year"` arrives as `"period_comparison_method": "yoy"`. What the year before is (the same days, the same weekdays, the comparable stores, a retail calendar of 4-4-5 weeks) is for your engine to decide. It may answer methods of its own, declared in its [capabilities](#capabilities) with a label: `<option-filter option="period_comparison_method" choices="year:Last year, comparable_445:Comparable period">`, or `compare="comparable_445"` on a card.
- **Backends.** One query may run on Snowflake, the next on DuckDB, a cache or an API: route by measure, by size, by freshness.
- **Rights.** Your engine knows who is looking, from the session of your app. Apply their rights to every query: as filters on dimensions, or by passing an identity to a source with its own security ([Rights](#rights)).
- **Your own switches.** `param-*` attributes (`param-calendar="retail_445"`: weeks, fiscal years, the comparable stores) and the options of the page reach your engine as `params` and `options`: see [Your own parameters](#your-own-parameters). The Host of a sandbox also has `variables` (`embedDashboard(container, { state: { variables: { locale: 'fr', region: 'emea' } } })`): who is looking, and how. They never travel in a query; `resolveQuery` reads them from `dashboard.state.variables`.
- **Formats, labels and variations.** `format`, `label` and `variation` on the `columns` of each answer, or `format` and `label` in the dictionary of the capabilities: the display follows your definitions.

A small engine that routes by measure:

``` python
import duckdb
from bi_components import MeasuresEngine, Engine, QueryError

# Two engines of yours: here two files of measures, one on the warehouse, one on the database of the stores
warehouse = MeasuresEngine("sales.yaml", duckdb.connect("warehouse.duckdb"))
stores_db = MeasuresEngine("stores.yaml", duckdb.connect("stores.duckdb"))
ENGINES = {"revenue": warehouse, "orders": warehouse, "footfall": stores_db}

class Routed(Engine):
    def capabilities(self):
        return warehouse.capabilities()   # and the names of stores_db: MeasuresEngine.combine does both

    def query(self, spec, *, rights, options=None):
        engines = {ENGINES[name] for name in spec.get("measures", []) if name in ENGINES} or {warehouse}
        if len(engines) > 1:
            raise QueryError("These measures come from two sources: ask for them in two components")
        return engines.pop().query(spec, rights=rights, options=options)
```

Each engine can be one of the Python package (`MeasuresEngine(measures, connection)`), or your own code that writes SQL for its database. In the [Python package](../guides/in-your-app.md), `MeasuresEngine.combine` does the routing for several files of measures.

## From a tag to a query

``` html
<bar-chart measure="revenue" by="country" compare="year" sort-by="revenue" limit="10"></bar-chart>
```

``` json
{
  "contract": 2,
  "mode": "semantic",
  "measures": ["revenue"],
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
| `contract` | The version of BI Components | `2`: the version of this contract. See [The contract](#the-contract). |
| `mode` | The absence of `table` | `"semantic"`: names of measures. See [three kinds of queries](#three-kinds-of-queries). |
| `measures` | `measure` | Names of measures. Empty when a filter asks for the [values of a dimension](#the-values-of-a-dimension). |
| `dimensions` | `by`, then `breakdown-by` or `repeat-by` | Names to group by, or `null`. |
| `attributes` | `attributes` | Columns that describe a dimension (the city of a store), or `null`. |
| `date_granularity` | `time` | `day`, `week`, `month`, `quarter` or `year`: a [time series](#a-time-series) is asked. |
| `date_range` | The period selected in the page | `["YYYY-MM-DD", "YYYY-MM-DD"]`, or `null`. |
| `filters` | The values selected in the page | `{ dimension: value }`, `{ dimension: [values] }`, or a condition: `{ dimension: { "between": [10, 100] } }` (both ends included; one end may be `null`; two numbers or two `YYYY-MM-DD` days) or `{ dimension: { "contains": "dup" } }` (ignoring case). Or `null`. |
| `period_comparison_method` | `compare` | `yoy`, `mom` or `prev_period` (for `year`, `month` and `previous`), or a [method of your engine](#comparison-methods): a [comparison](#a-comparison) is asked. |
| `sort_by`, `sort_ascending`, `limit` | `sort-by` (`"revenue desc"`), `limit` | A column of the answer, a direction, a number of rows. |
| `params` | `param-*` attributes | Present only when the tag has some: see [Your own parameters](#your-own-parameters). |

The filter on a component's own dimension is left out of its query: a bar chart by country keeps showing every country when one is clicked, with the selection highlighted.

## The answer

``` json
{
  "contract": 2,
  "columns": [
    { "name": "country", "label": "Country" },
    { "name": "revenue", "label": "Revenue", "format": "eur" },
    { "name": "revenue_prev", "role": "previous", "of": "revenue" },
    { "name": "revenue_variation", "role": "variation", "of": "revenue" }
  ],
  "rows": [
    { "country": "France", "revenue": 417942.98, "revenue_prev": 389120.5, "revenue_variation": 0.074 },
    { "country": "Spain", "revenue": 174938.66, "revenue_prev": 181004.1, "revenue_variation": -0.0335 }
  ],
  "meta": { "computed_at": "2026-11-30T09:00:00Z" }
}
```

`contract` is the contract of the query: `2`. The page refuses an answer of another contract, or without one.

`columns` describes each column of the rows once, in the order to display. It is required, also when `rows` is empty. In modes `semantic` and `table`, every name of the query (`measures`, `dimensions`, `breakdown`, `attributes`) has a column, plus `date` when the query has `date_granularity`. In mode `named`, the answer has the columns it wants.

`rows` is a list of plain objects, **keyed by the names of the columns**: `row.country`, `row.revenue`. A row holds no key that `columns` does not list. Values are numbers, strings, booleans or `null`; dates are `"YYYY-MM-DD"` strings.

A column is `{ name, label?, format?, variation?, role?, of?, bin_width?, note? }`. Only `name` is required:

| Field | Values | On | Used by |
|---|---|---|---|
| `name` | The key of the column in the rows | Every column | Every reader. |
| `label` | The displayed name | Any | Titles of score cards, legends, column headers. |
| `format` | `eur`, `pct`, `int`, `dec`, a currency, or a spreadsheet pattern such as `#,##0.00` | Any | Axes, tooltips, score cards, tables. A `format` attribute on the tag wins. |
| `variation` | `ratio` (default) or `absolute` | A measure | How its variation reads: `ratio` is `(N - N-1) / \|N-1\|`, shown "+6.7 %"; `absolute` is `N - N-1`, shown "+2.0 pts" for a `pct` measure and "+3" for a count. A `variation` attribute on the tag wins. |
| `role` | `previous` or `variation`, with `of`; in mode `named` also `measure` or `dimension` | A column the query does not name | `previous`: the value of the measure on the period compared with, drawn as a second series. `variation`: its variation, **authoritative**: when the answer has it, every reader shows it as it is and never recomputes it from `previous` (see [A comparison](#a-comparison)). |
| `of` | The name of a measure of the query | With `role` | Which measure the column belongs to, whatever the name of the column. |
| `bin_width` | A number above 0 | The dimension named by `bins` | The histogram: this dimension was cut into bins of that width. See [A histogram](#a-histogram). |
| `note` | A text, not empty | Any; shown for `role` `previous` or `variation` | How your engine compared ("Comparable days, constant scope"): a tooltip on the comparison, never written. See [A comparison](#a-comparison). |

No reader guesses a column from its name: `revenue_prev` and `revenue_variation` are the names the engines of the package write, never a convention to rely on. A column of your own may be named `last_year`, with `role` and `of`.

`meta` is about the whole answer, and optional: `sql` (in a static page, the SQL that was run), `certified`, `view`, `computed_at`, and keys of your engine. Giving formats and labels from the server keeps them out of every dashboard, which matters most when a model writes them.

The page refuses an answer that does not follow these rules, with a message that says what to change, shown in the component that asked:

| When | Message |
|---|---|
| No `columns` | `The answer has no columns: contract 2 describes each column of the rows in "columns" (https://unytics.io/bi-components/reference/query-contract/#the-answer).` |
| A name of the query with no column | `The answer does not describe revenue, country in "columns": each name of the query has a column.` |
| A key of `meta` of contract 1 | `meta.formats is contract 1: write it as "format" on the column revenue (contract 2).` The same for `labels` (`label`), `comparisons` (a column with `role: "previous"`), `bins` (`bin_width`), `time_col` (the column `date`). |
| `role` without `of`, or `of` naming no measure of the query | `The column revenue_prev has role "previous" but of names no measure of the query.` |
| `note` that is not a text, or empty | `The column revenue_prev has note "": a note is a text that says how the comparison was made ("date to date"), or no note at all.` |
| A time series without `date` | `A query with date_granularity is answered with its periods in the column "date"; this answer has none.` |

To refuse a query, answer `{ "contract": 2, "error": "Unknown measures: margin" }` to `<source-api>`, or throw an `Error` in `resolveQuery`. The message is shown in the component that asked.

## What each component expects

### A key figure

`<score-card measure="revenue">` sends `measures: ["revenue"]` with no dimension, and reads the first row: `[{ "revenue": 592881.64 }]`. Several score cards of a page may arrive as one query with all their measures (the sandbox groups them): answer one row holding every measure.

### A chart or a table by dimension

One row per value of the dimensions, in the order to display: `[{ "country": "France", "revenue": 417942.98 }, ...]`.

With `breakdown-by`, `dimensions` holds two names and the rows are long: one row per pair, `{ "country": "France", "channel": "Web", "revenue": 120443.1 }`. The chart makes one series per value of the second dimension. `repeat-by` (small multiples) asks the same way, and the chart draws one small chart per value of the second dimension, 12 at most.

A `<data-table measure="revenue, orders" attributes="city">` asks for several measures and attributes at once, and shows its columns in the order it declared them.

### The total row of a table

`<data-table by="store" measure="revenue, margin_rate" totals>` sends two queries together: the rows, and the same query with no dimension, no attribute, no order and no limit. Answer the second as a key figure: `[{ "revenue": 592881.64, "margin_rate": 0.31 }]`. Its filters and period are those of the rows, so the total is the total of what the table shows, and a rate is computed on the whole, not added up. When this query fails, the table shows its rows without the total row.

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

`<line-chart measure="revenue" time="month">` sends `date_granularity: "month"` and no dimension. Answer one row per period, with the first day of the period in the column `date`:

``` json
{
  "contract": 2,
  "columns": [{ "name": "date" }, { "name": "revenue", "label": "Revenue", "format": "eur" }],
  "rows": [{ "date": "2026-09-01", "revenue": 31840.2 }, { "date": "2026-10-01", "revenue": 35310.9 }]
}
```

The column of the periods is always `date`, in modes `semantic` and `table`, whatever the date column of your table is called. So a query with `date_granularity` and a dimension, an attribute or a measure alias named `date` is refused: `date is the column of the periods of a time series: with date_granularity, no dimension, attribute or measure alias may be named date.` `sort_by: "date"` sorts a time series by its periods.

`time` written without a value follows the option `date_granularity` of the page, which an `<option-filter option="date_granularity">` drives; the query always holds the resolved value.

### A comparison

`compare="year"` sends `period_comparison_method: "yoy"`, `compare="month"` sends `mom`, `compare="previous"` sends `prev_period`: see [Comparison methods](#comparison-methods). Add, for each measure, a column with the value on the period compared with, `role: "previous"` and `of` the measure. Optionally, add one with its variation, `role: "variation"`:

``` json
{
  "contract": 2,
  "columns": [
    { "name": "revenue", "label": "Revenue", "format": "eur" },
    { "name": "revenue_prev", "role": "previous", "of": "revenue" },
    { "name": "revenue_variation", "role": "variation", "of": "revenue" }
  ],
  "rows": [{ "revenue": 592881.64, "revenue_prev": 548112.3, "revenue_variation": 0.0817 }]
}
```

A score card shows the variation as a colored badge; a line or bar chart draws the comparison period as a second series; a table adds a column named "Δ" next to each measure that has a `previous` column.

**A `variation` column is authoritative.** When the answer has one, every reader shows its value as it is: the score card, the table, the charts and every output (Teams, email, Slack, Google Chat, xlsx, text). None recomputes or corrects it from `previous`. It may be computed on another base than the previous value shown. A like-for-like comparison shows the revenue and the previous revenue of all the stores (+8.2 %, new stores included), while its variation covers only the stores open both years (+1.5 %): answer `revenue_variation: 0.015`, and the card shows `+1.5 %`. Only when the answer has no `variation` column does the component compute it from `previous`.

**Say which rule you applied with `note`.** An engine that chooses its comparison itself (date to date, comparable days, a constant scope) writes it on its `previous` and `variation` columns: `{ "name": "revenue_variation", "role": "variation", "of": "revenue", "note": "Comparable days, constant scope" }`, rather than in their `label`, which would weigh on legends and headers. The components show it only when the comparison is hovered: the badge of `<score-card>`, the change of `<bi-value>`, the header and the cells of the "Δ" column of `<data-table>`, a line under the period compared with in the tooltip of a chart, the change of `<measures-explorer>`. Screen readers get it as a description. It is never written on the page, and the outputs (email, chat cards, xlsx, PNG) leave it out. The note of the `variation` column wins over that of `previous`. An optional field: the contract stays 2.

The variation is in the format of `variation` of its measure:

| `variation` | Value | Null when | Shown |
|---|---|---|---|
| `ratio` (default) | `(N - N-1) / \|N-1\|` | N or N-1 is missing, or N-1 = 0 | `+6.7 %` |
| `absolute` | `N - N-1`, in the unit of the measure (`0.02` from 30 % to 32 %, stored as fractions) | N or N-1 is missing | `+2.0 pts` on a `pct` measure (the value x 100, one decimal); `+3`, `+€1,200` on another format |

A rate read in points, or a rank read in places, says `variation: "absolute"` on its column (or in the [file of measures](measures-file.md), or with the attribute `variation="absolute"` of the tag, which wins). The colour follows the sign and `good`, in both formats.

With `table="..."`, a query has no `period_comparison_method`, and your server has nothing to add. A `<score-card table="orders" measure="sum(revenue)" compare="year">` sends a second query: the same one, with the period of comparison as `date_range`. The card computes the variation from the two answers, as a ratio, or in points with `variation="absolute"` on the tag: the only way to say it in table mode.

``` json
{ "contract": 2, "mode": "table", "table": "orders", "measures": ["sum(revenue)"], "date_range": ["2026-06-01", "2026-11-29"], "limit": 1 }
{ "contract": 2, "mode": "table", "table": "orders", "measures": ["sum(revenue)"], "date_range": ["2025-06-01", "2025-11-29"], "limit": 1 }
```

It only does so when a period is selected: without one there is nothing to compare with, and the card shows no badge. Your server must apply `date_range` to a date column, the one of `date_column` or the one it knows for the table: otherwise both answers are the same and the variation is always 0.

### A sparkline

A score card with `sparkline` sends one more query for the line under its value, with the filters and the period of the card:

- with named measures, `sparkline="month"` sends a [time series](#a-time-series): `date_granularity: "month"`, no dimension and no comparison. The card reads the column `date`, and draws the rows in the order of the answer;
- with `table`, it sends `date_granularity: "month"` too, with no dimension, sorted ascending. `compileSQL` groups by `date_trunc('month', <date column>)`.

So a card sends up to three queries: its value, the comparison and the sparkline. They leave together: one request with `<source-api>`. An error on the comparison or on the sparkline leaves the value in place, without that part.

### A histogram

`<histogram-chart by="basket_amount" measure="orders" bin-width="50">` sends `bins: { "basket_amount": 50 }`, with `dimensions: ["basket_amount"]`, a sort on it and `limit: 1000`. Group the dimension by bins of this width, `floor(basket_amount / 50) * 50`: its value in a row is the start of its bin. Answer one row per bin, sorted by it, and say that you computed them with `bin_width` on the column of the dimension:

``` json
{
  "contract": 2,
  "columns": [{ "name": "basket_amount", "bin_width": 50 }, { "name": "orders" }],
  "rows": [{ "basket_amount": 0, "orders": 412 }, { "basket_amount": 50, "orders": 980 }]
}
```

`bins` names one dimension of the query and a number above 0; refuse anything else. A server that ignores the field answers one row per value: without `bin_width`, the chart says the server does not compute bins instead of drawing them. If your engine cannot cut a dimension into bins, refuse the query with a message. With `table`, `compileSQL` and `compile_sql` write the expression, and `sanitizeSpec` and `sanitize_spec` check the field. A tiny width makes many groups: keep a cap on `limit`.

With `table` and `bins="20"` instead of a width, the chart first sends `measures: ["min(amount) as min", "max(amount) as max"]` with no dimension and the filters of the chart, then picks a round width.

### The values of a dimension

`<value-filter dimension="channel">` without `choices` asks which values exist: `measures: []`, `dimensions: ["channel"]`, no filter and no period (with `depends-on`, the filters it depends on). Answer one row per value, `[{ "channel": "Web" }, { "channel": "Store" }]`, limited to what the viewer may see.

## Three kinds of queries

`mode` says how the query names data. The queries above are `"semantic"`: named measures. An endpoint, or a `resolveQuery`, can also accept the two others, and refuses what it does not want. When to use each, and how to check SQL expressions: [Measures and SQL](../guides/measures-and-sql.md).

**`"table"`: SQL expressions.** A tag written with `table="orders"` sends expressions instead of names:

``` json
{
  "contract": 2, "mode": "table", "table": "orders",
  "measures": ["sum(revenue)"], "dimensions": ["country"], "breakdown": null, "attributes": [],
  "filters": {}, "date_range": null, "sort_by": "sum(revenue)", "sort_ascending": false, "limit": 20
}
```

Measures and dimensions are SQL expressions; a trailing alias (`measure="sum(ca) as ca"`) is the displayed name, the `label` of its column. `breakdown-by` adds `breakdown` and `breakdown_limit` (6). Optional fields: `where` (a condition, refused from a sandboxed frame), `date_column`, `normalized` (shares of the total instead of values). Rows are keyed by the exact strings of the query: `row["sum(revenue)"]`. A tag with `time` adds `date_granularity`: the rows are then grouped by the first day of each period of the date column, in the column `date`, and sorted by it. In the sandbox, `embedDashboard` has already refused statements, sub-queries and unsafe functions; a page with `<source-api>` sends the expressions as written, so your server is their only check: `compileSQL(spec, { tables, dateColumns })`, in Python `compile_sql(spec, tables=..., date_columns=...)`, checks them and writes the SQL.

**`"named"`: a query by its name.** A script calls `dashboard.query('category_mix')`, and your code receives `{ "contract": 2, "mode": "named", "name": "category_mix", "filters": ..., "date_range": ... }` with the selection of the page. The definition stays on your side; answer `{ contract, columns, rows, meta }` of any shape (each key of the rows with a column; `role: "measure"` or `"dimension"` may say which is which), and refuse a name you do not know.

## Your own parameters

Anything the standard fields do not cover travels in `params`, from `param-*` attributes:

``` html
<score-card measure="revenue" param-scope="like_for_like" param-with-tax></score-card>
```

``` json
{ "contract": 2, "mode": "semantic", "measures": ["revenue"], "params": { "scope": "like_for_like", "with_tax": true } }
```

The library carries them without reading them. In the sandbox they are **dropped unless you accept them**: give `embedDashboard` a `sanitizeParams: (params) => cleanParams` function, which returns what it allows or throws.

A switch for the whole page is an *option*: `<option-filter option="exclude_discounts" type="toggle">`. Options are not part of a query; read them where you send it, and every component asks again when one changes. The engine of a file of measures applies those named in its `params`.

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
        return engine.answer(body, rights=rights, options=options)   # each query: engine.query(spec, rights, options=options)
    ```

## A complete server

The components of a render send their queries together, as one request. Each query has an id; your server gives one answer per id.

``` text
POST /api/queries
{
  "queries": {
    "q1": { "contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": null, "date_range": ["2026-09-01", "2026-11-29"], "filters": null, ... },
    "q2": { "contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"], ... }
  }
}

200
{
  "answers": {
    "q1": { "contract": 2, "columns": [{ "name": "revenue", "label": "Revenue", "format": "eur" }], "rows": [{ "revenue": 592881.64 }] },
    "q2": { "contract": 2, "error": "Unknown names: margin" }
  }
}
```

- A query describes a chart: named measures and dimensions, or SQL expressions on a table, with the filters and the period selected in the page. It is never a SQL statement: your server writes it.
- Each query and each answer says its `contract`, `2`: a server refuses a query of another contract, or without one.
- An answer is `{ contract, columns, rows, meta }`, or `{ contract, error }`. The error text is shown in the component that asked, and nowhere else.
- A refused request (HTTP 4xx or 5xx) fails every query it held, with the `detail` or `error` of its body.

Here is a complete server for named measures, with FastAPI and DuckDB. It knows two measures and three dimensions, applies filters, the period and a time granularity, and restricts every query to the countries its viewer may see:

``` python title="server.py"
import duckdb
from bi_components.answer import columns_for
from fastapi import FastAPI, Request

MEASURES = {  # name: (SQL, label, format)
    "revenue": ("sum(revenue)", "Revenue", "eur"),
    "orders": ("count(*)", "Orders", "int"),
}
DIMENSIONS = ["country", "channel", "category"]
GRANULARITIES = ["day", "week", "month", "quarter", "year"]

db = duckdb.connect()
db.execute("create table orders as select * from read_csv('orders.csv')")
app = FastAPI()


def answer(spec: dict, countries: list[str]) -> dict:
    measures, dimensions = spec.get("measures") or [], spec.get("dimensions") or []
    filters, granularity = spec.get("filters") or {}, spec.get("date_granularity")
    unknown = [m for m in measures if m not in MEASURES] + [d for d in [*dimensions, *filters] if d not in DIMENSIONS]
    left_out = spec.get("period_comparison_method") or spec.get("bins")  # what this server does not compute: refused
    if spec.get("mode") != "semantic" or unknown or granularity not in [None, *GRANULARITIES] or left_out:
        raise ValueError(f"Unknown names: {', '.join(unknown)}" if unknown else "Unsupported query")

    columns = [*(["date"] if granularity else []), *dimensions]
    select = [f"strftime(date_trunc('{granularity}', date), '%Y-%m-%d') as date"] if granularity else []
    select += dimensions + [f"{MEASURES[m][0]} as {m}" for m in measures]
    where, values = ["country in (select unnest(?))"], [countries]  # the viewer's rights, on every query
    for dimension, value in filters.items():
        if isinstance(value, dict) and list(value) == ["between"]:  # {"between": [10, 100]}: an end may be None
            where.append(f"{dimension} between coalesce(?, {dimension}) and coalesce(?, {dimension})")
            values += value["between"]
        elif isinstance(value, dict) and list(value) == ["contains"]:  # {"contains": "dup"}: ignoring case
            where.append(f"contains(lower(cast({dimension} as varchar)), lower(?))")
            values.append(value["contains"])
        elif isinstance(value, dict):
            raise ValueError(f"Unsupported filter on {dimension}")  # a condition you do not know: refuse it
        else:
            where.append(f"{dimension} in (select unnest(?))")
            values.append(value if isinstance(value, list) else [value])
    if spec.get("date_range"):
        where.append("date between ? and ?")
        values += spec["date_range"]

    sql = f"select {', '.join(select)} from orders where {' and '.join(where)}"
    if columns:
        sort_by = spec.get("sort_by") if spec.get("sort_by") in [*columns, *measures] else columns[0]
        sql += f" group by all order by {sort_by} {'desc' if spec.get('sort_ascending') is False else 'asc'}"
    if isinstance(spec.get("limit"), int):
        sql += f" limit {min(spec['limit'], 1000)}"
    cursor = db.cursor().execute(sql, values)
    names = [column[0] for column in cursor.description]
    return {
        # date (with a granularity), the dimensions, the measures with their label and format: what the query names
        "columns": columns_for(spec, labels={m: MEASURES[m][1] for m in measures}, formats={m: MEASURES[m][2] for m in measures}),
        "rows": [dict(zip(names, row)) for row in cursor.fetchall()],
    }


@app.post("/api/queries")
async def queries(request: Request) -> dict:
    countries = ["France", "Spain"]  # in your application: what the signed-in user may see
    answers = {}
    for id, spec in (await request.json())["queries"].items():
        try:
            if spec.get("contract") != 2:  # written by another version of BI Components
                raise ValueError(f"This query is of contract {spec.get('contract')}: this engine answers contract 2.")
            answers[id] = {"contract": 2, **answer(spec, countries)}
        except ValueError as error:
            answers[id] = {"contract": 2, "error": str(error)}  # shown in the component that asked
    return {"answers": answers}
```

It runs on the [`orders.csv`](https://github.com/unytics/bi-components/blob/main/docs/examples/data/orders.csv) of the examples, with `pip install fastapi uvicorn duckdb bi-components` then `uvicorn server:app`, and answers the page of [Your server](../guides/your-server.md#1-receive-the-queries). What matters in it:

- **Names come from lists the server owns.** Nothing a query contains is written into the SQL text: names are looked up, values are query parameters.
- **The viewer's rights are added to every query**, whatever it asked. A filter of the page is a value, a list, or a condition (`{"between": [10, 100]}`, `{"contains": "dup"}`); a condition on `country` is added to the rights, never in their place.
- **`columns` saves attributes in the page**: the label and the format of each measure. `columns_for(spec)` (`columnsFor(spec)` in JavaScript) writes them from the query alone, so they always match the rows: `date` first with a granularity, then the dimensions, then the measures. With `period_comparison_method`, each measure also gets `<m>_prev` (role `previous`), and `<m>_variation` (role `variation`) only with `variation_columns=True` (`variationColumns: true`): pass it when your rows hold the variation too. Without it, the components compute the variation from the previous value; a `variation` column that no row holds is refused, since it would be shown empty. Forget the columns and the page refuses the answer with a message.

It refuses comparisons (`compare="year"`) and bins rather than answer them without their columns. It leaves out stricter checks and the two other kinds of queries, which the next section adds. In Python, [a file of measures](measures-file.md) and the engine of the package answer all of it on DuckDB, as the [server of the playground](https://github.com/unytics/bi-components/blob/main/docs/examples/server/engines/duckdb.py) does.

## One endpoint for the three kinds

`mode` says which kind of query arrives. One endpoint can take all three: rename `answer` of the complete server to `measures`, and dispatch.

``` python
def answer(spec: dict, countries: list[str]) -> dict:
    match spec.get("mode"):
        case "semantic": return measures(spec, countries)      # the complete server
        case "table": return expressions(spec, countries)      # SQL expressions
        case "named": return named(spec, countries)            # a query your server holds
    raise ValueError("Unsupported query")
```

**A named query** is the simplest: the page sends a name, with the filters and the period it selected (`spec["filters"]`, `spec["date_range"]`), and your server holds the SQL. Use the selection or not; answer rows of any shape, with a column for each key; refuse a name you do not know.

``` python
NAMED = {
    "category_mix": "select category, channel, sum(revenue) as revenue from orders where country in (select unnest(?)) group by all",
}

def named(spec: dict, countries: list[str]) -> dict:
    if spec.get("name") not in NAMED:
        raise ValueError(f"Unknown query: {spec.get('name')}")
    cursor = db.cursor().execute(NAMED[spec["name"]], [countries])
    names = [column[0] for column in cursor.description]
    return {"columns": [{"name": name} for name in names], "rows": [dict(zip(names, row)) for row in cursor.fetchall()]}
```

**SQL expressions** let the page ask any question of a table: `sum(revenue)`, `date_trunc('month', date)`. Anyone can send any text, so your server checks each expression against the tables you expose, and adds the viewer's rights as filters ([the rules](../guides/measures-and-sql.md#on-your-api)). The library does both and writes the SQL, in Python (`pip install bi-components`) and in JavaScript, with the same test cases:

=== "Python"

    ``` python
    from bi_components.answer import columns_for
    from bi_components.spec import restrict_filters, sanitize_spec
    from bi_components.sql import compile_sql

    TABLES = {"orders": ["date", "country", "channel", "category", "quantity", "revenue"]}

    def expressions(spec: dict, countries: list[str]) -> dict:
        spec = sanitize_spec(spec, max_limit=1000)                                    # a clean copy, or a QueryError
        spec["filters"] = restrict_filters(spec["filters"], {"country": countries})   # the viewer's rights
        sql = compile_sql(spec, tables=TABLES, date_columns={"orders": "date"})       # raises for anything else
        cursor = db.cursor().execute(sql)
        names = [column[0] for column in cursor.description]                          # the expressions: row["sum(revenue)"]
        return {"columns": columns_for(spec), "rows": [dict(zip(names, row)) for row in cursor.fetchall()]}
    ```

=== "JavaScript"

    ``` js
    import { compileSQL, columnsFor } from 'bi-components/src/connectors/sql_compiler.js';
    import { restrictFilters } from 'bi-components/src/connectors/host-bridge.js';

    const TABLES = { orders: ['date', 'country', 'channel', 'category', 'quantity', 'revenue'] };

    function expressions(spec, countries) {
      const restricted = { ...spec, filters: restrictFilters(spec.filters, { country: countries }) };  // the viewer's rights
      const sql = compileSQL(restricted, { tables: TABLES, dateColumns: { orders: 'date' } });       // throws for anything else
      return { columns: columnsFor(restricted), rows: runOnYourDatabase(sql) };   // keyed by the expressions: row['sum(revenue)']
    }
    ```

`compile_sql` and `compileSQL` return the SQL text alone; `columns_for` and `columnsFor` give the columns of its answer, from the same query, so the two cannot disagree. A time series has its periods in the column `date`; an alias (`sum(revenue) as total`) is the label of its column; `bins` gives `bin_width`; a query with `period_comparison_method` also gets `<m>_prev` (role `previous`) for each measure, and `<m>_variation` (role `variation`) with `variation_columns=True` (`variationColumns: true`) when your rows hold it. Options: `labels`, `formats` and `variations`, each keyed by name, and `variation_columns` ([`columns_for`](python/engines.md#answer-helpers)).

It refuses `sum(cost)` (unknown column), `(select 1)`, `read_csv('...')`, another table, and the `where` attribute (a free condition). `restrict_filters` keeps a click on an allowed country and refuses one outside the viewer's scope. What it raises is a `QueryError`, a `ValueError`: the endpoint of the complete server already turns it into the error of that query.

The loop of that endpoint is in the package too: `engine.answer(body, rights=rights)` of an `Engine` calls its `query` for each query, gives each its own error, and makes dates and decimals plain for JSON. See [Python, FastAPI, Streamlit](../guides/in-your-app.md).

A `<source-view>` of the page goes with each table-mode query on its name: `{ "contract": 2, "mode": "table", "table": "top_days", ..., "view": { "sql": "select ...", "date_column": "day" } }`. Refuse it, or run it with `ViewRegistry.engine` of `bi_components.views`, which checks its SQL (`ViewRegistry`: one SELECT, the tables you allow, no table function) and applies the rights of the viewer at each query: `engine.answer(body, rights=rights)`. See [Views written by the model](../guides/measures-and-sql.md#views-written-by-the-model).

## How queries travel

- **One request per render.** The queries asked within 10 ms leave together: the score cards and the charts of a page are one `POST`, and so is what a click on a filter refreshes. A batch of more than 100 queries is split.
- **The latest query of a component wins.** A new query replaces the previous one, whose answer is ignored.
- **A query times out** after 30 seconds, with an error in its component.

### `<source-api>` { #source-api }

The tag that sends the queries of a page to your server ([Your server](../guides/your-server.md)); its attributes are in [Components](components.md#source-api).

``` text
POST <url>   { ...body, "queries": { "q1": query, "q2": query } }
         ->  { "answers": { "q1": { "contract": 2, "columns": [...], "rows": [...], "meta": {...} }, "q2": { "contract": 2, "error": "Unknown measures: margin" } } }
```

| Property or method | |
|---|---|
| `body` and `headers` properties | An object, or a function of the dashboard called for each request: ``api.headers = () => ({ authorization: `Bearer ${getToken()}` })``. A `body` property replaces the attribute. |
| `dashboard` property | The dashboard it installed. |
| `refresh()` | Every component asks again. Changing an attribute or a property does it too. |

- An error of one query goes to the component that asked; a refused request (HTTP 4xx / 5xx) to every query it held, with the `detail` or `error` of its body.
- Each `<source-api>` added to the page installs a new `window.dashboard`, with a fresh selection; the components move to it, wherever the element is in the page.

## What your server must check

The page, and the Host of a sandbox, run in the viewer's browser. Whatever they check, anyone can call your endpoint with any query. Treat it as any public API:

- **Rebuild each query from lists you own.** Measures, dimensions, granularities and comparisons are looked up in your dictionary; an unknown name or an unexpected field is refused.
- **Check SQL expressions word by word** before they enter a query: a table you expose, its columns, safe functions, one expression each. `compileSQL(spec, { tables })` does it, as `compile_sql(spec, tables=...)` in Python; with no such check, refuse `mode: "table"`. No other text of a query ever becomes SQL.
- **Pass values as query parameters**: filter values, dates, limits.
- **Refuse a filter you do not handle.** A filter is a value, a list, or a condition (`between`, `contains`). A server that does not handle a condition refuses the query: ignoring it would return rows the viewer did not ask for. `restrictFilters` and `restrict_filters` turn a condition on a dimension the viewer is limited on into the list of allowed values that pass it.
- **Bound everything**: the number of rows, of names, of filter values, the length of a text.
- **Apply the rights of the session to every query.** Intersect what was asked with what the viewer may see, so a click still narrows the result. Fail closed: a viewer allowed nothing is refused, an empty list never means "no restriction".
- **Say why you refuse, in words safe to display.** `Unknown measures: margin` helps the author, and a model; a stack trace does not.

In Python, the package (`pip install bi-components`) makes the checks that do not depend on your data: `sanitize_spec` for the shape and the bounds of a query, `restrict_filters` for the rights, `compile_sql` for SQL expressions. See [Python, FastAPI, Streamlit](python/engines.md#what-each-function-checks). Its engines make them all: the engine of a [file of measures](measures-file.md), which the playground runs on, and those of [MetricFlow, the dbt Semantic Layer and Cube](../guides/semantic-layers.md). When you have an engine of your own, keep it: the [backend guide](#a-complete-server) has a short endpoint to start from, in any language.

These checks are the security boundary. The browser checks queries too (the Host of a sandbox rebuilds each one, and refuses statements in SQL expressions), to give a quick error to the author or to a model: a first line, never a reason to check less here. See [Security model](../guides/security.md).

### Rights: who reads which rows { #rights }

The rights are your server's, never the page's. The contract carries none: a query says what to compute, the server adds with which rights. Two ways, both valid:

| Your source | The rights | Who applies them |
|---|---|---|
| No security of its own (a file of measures, MetricFlow, the dbt Semantic Layer, the SQL of a view) | Filters on dimensions, `{"country": ["France"]}` | Your engine, with `restrict_filters`: the convention of the engines of the Python package |
| Security of its own (Cube's security context, row access policies of a warehouse, row level security of Postgres or Supabase) | An identity: a user, a token | The source; your engine passes the identity, and may add filters on top |

In Python, `rights` is opaque to the library: it hands them to your engine on every path, and binds the results it keeps (the results of `query_data`, the answers of Streamlit) to `engine.rights_key(rights)`, a key your engine gives for rights that are not a dict. Not always the viewer's: a scheduled send runs with the rights of its owner or of each recipient, a shared artifact may run with those of its author. See [Rights](python/engines.md#rights).

A filter the page applies itself (`rowLevelFilters` of a connector in the browser, `restrictFilters` in the Host) is security only when the query is checked again on the server, or the source applies the rights of a token it verifies (Cube, Supabase): anyone can change what runs in their own browser.

## The contract

The same contract is two files, [JSON Schema](https://json-schema.org/) 2020-12:

| File | What it describes |
|---|---|
| [`query-spec.schema.json`](https://unytics.io/bi-components/schema/query-spec.schema.json) | A query: the modes `semantic`, `table`, `named` and `capabilities`, filters and their conditions, the period, comparisons, bins, params, sort and limit. `#/$defs/batch` is the body of a request of `<source-api>`. |
| [`answer.schema.json`](https://unytics.io/bi-components/schema/answer.schema.json) | An answer: `columns` (`#/$defs/column`: label, format, variation, role, bin width, note), `rows` and `meta`, an error, or the capabilities of the engine. `#/$defs/batch` is the answer to a request of `<source-api>`. |

They are published with the packages too: `bi-components/schema/query-spec.schema.json` in npm, `Engine.schema("query-spec")` in Python.

=== "Python"

    ``` python
    import jsonschema
    from bi_components import Engine

    query = {"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"]}
    answer = engine.answer({"queries": {"q": query}}, rights=None)["answers"]["q"]
    jsonschema.validate(answer, Engine.schema("answer"))
    ```

=== "JavaScript"

    ``` js
    import Ajv2020 from 'ajv/dist/2020.js';  // https://ajv.js.org/
    import querySchema from 'bi-components/schema/query-spec.schema.json' with { type: 'json' };

    const validQuery = new Ajv2020().compile(querySchema);
    validQuery({ contract: 2, mode: 'semantic', measures: ['revenue'], limit: 0 });  // false: a limit is 1 or more
    ```

The schemas say what is accepted **as written**. The checks of the library (`sanitizeSpec`, `sanitize_spec`) are more lenient: they repair what they can, such as a limit written as text, and drop unknown fields. A query that follows the schema is one they keep as it is. What a schema cannot say stays on this page: which names exist, what a comparison means, the rights of the viewer, and that an answer has a column for each name of its query (`checkAnswer` of `src/answer.js` and `check_answer` of `bi_components.answer` check it, as the page does).

**Versions.** Every query and every answer says the contract it follows: `"contract": 2`, at its top level (`#/$defs/contract` of both files). It is one number for every format two versions of BI Components may exchange: the queries and the answers, the messages between a frame and its Host, the [file of measures](measures-file.md) and the [answers file](outputs.md#the-answers-file) of the outputs. A new optional field keeps the number. A field removed or changed in a way an engine or a page would notice raises it, said in the changelog. Contract 2 describes the columns of an answer in `columns` (contract 1 had `meta.formats`, `labels`, `comparisons`, `bins` and `time_col`), names the periods of a time series `date`, and adds `variation: "absolute"`: an answer of contract 1 is refused with a message that says where each key goes.

Until 2.0.0, there is one contract: each end refuses another, or none, and says what to update. An engine answers a query of another contract with an error, which the component shows:

``` json
{ "contract": 2, "error": "This query is of contract 1: this engine answers contract 2. Load a version of BI Components that sends contract 2, or update the engine." }
```

The page refuses an answer of another contract, or without one: `The engine answered contract 1, this page reads contract 2: update the engine or the version of BI Components on the page.` The engines of the packages make both checks; an engine of your own makes the first (as the [complete server](#a-complete-server) does) and stamps `"contract": 2` on each answer.

**Not in the contract.** The static page also uses two queries of its own, `{ "mode": "tables" }` and `{ "mode": "describe", "table": ... }`, which `<tables-list>`, `<table-columns>` and `<bar-chart-grid>` send to DuckDB in the browser. A server does not need to answer them.

## Capabilities

An engine may answer one more query, `{ "contract": 2, "mode": "capabilities" }`, with what it accepts:

``` json
{
  "contract": 2,
  "capabilities": {
    "modes": ["semantic", "named"],
    "comparisons": [
      "yoy",
      "prev_period",
      { "name": "comparable_445", "label": "Comparable period (4-4-5 calendar)", "description": "Same weeks of the retail year before, comparable stores only" }
    ],
    "dialect": "bigquery",
    "dictionary": {
      "measures": [
        { "name": "revenue", "label": "Revenue", "format": "eur", "description": "Tax included.", "synonyms": ["sales", "turnover"] },
        { "name": "like_for_like_sales", "label": "Like-for-like sales", "format": "eur" }
      ],
      "dimensions": [
        { "name": "store", "label": "Store" },
        { "name": "city", "label": "City", "attribute_of": "store" },
        { "name": "region", "label": "Region" }
      ]
    },
    "params": {
      "calendar": { "type": ["gregorian", "retail_445"], "label": "Calendar" },
      "with_tax": { "type": "boolean" }
    }
  }
}
```

| Field | | Used for |
|---|---|---|
| `modes` | Some of `semantic`, `table`, `named` | Required. A tag that needs another mode is an error of the validator: no `table="..."` for an engine that refuses SQL expressions. |
| `comparisons` | Names, or `{ name, label, description }` | The values of `period_comparison_method` it knows: `compare="previous"` sends `prev_period`, and is an error if it is not in the list. |
| `dialect` | `duckdb`, `bigquery`, `snowflake`... | The SQL of the expressions of `table` mode. |
| `dictionary` | `{ measures, dimensions }`, as in [a file of measures](measures-file.md), without SQL | The names the validator checks, and suggests from synonyms. |
| `params` | `{ name: { type, label, description } }` | The `param-*` attributes it reads. Another one is an error. |
| `tables` | `{ table: [columns] }` | The tables and columns of `table` mode, checked as `validateDashboard(html, { tables })` does. |

The answer says its `contract` at its top level, as every answer; the capabilities hold none. Everything but `modes` can be left out, and what is left out is not checked. The query is optional: **an engine that does not answer it keeps working**. It refuses the mode as any unknown one, and nothing more is checked.

### Answering it

The engines of the library answer it: `MeasuresEngine(measures, connection)` and `MeasuresEngine.combine` in Python, the [MetricFlow, dbt Semantic Layer and Cube](../guides/semantic-layers.md) engines, and the engine in the browser with `<source-table measures-file="...">` (which also accepts `table` and `named`, in the dialect of DuckDB). Their `dictionary` and `params` come from the file of measures or the semantic layer, never its SQL nor its `where`.

For an engine of your own, its `capabilities()` method returns what it accepts. `engine.answer` answers `{"mode": "capabilities"}` with it and sends the other queries to `query`:

``` python
from bi_components import Engine
from bi_components.contract import build_capabilities

CAPABILITIES = build_capabilities(
    modes=["semantic"],
    comparisons=["yoy", {"name": "comparable_445", "label": "Comparable period (4-4-5 calendar)"}],
    dictionary={"measures": [{"name": "revenue", "format": "eur"}], "dimensions": [{"name": "store"}]},
    params={"calendar": {"type": ["gregorian", "retail_445"]}},
)

class Stores(Engine):
    def capabilities(self):
        return CAPABILITIES

    def query(self, spec, *, rights, options=None):
        ...

@app.post("/api/queries")
def queries(body: dict):
    return Stores().answer(body, rights=rights)
```

`build_capabilities(...)` checks the shape; `engine.answer` adds the `contract` of the answer. In a Host, `resolveQuery` returns the same object for `{ mode: 'capabilities' }`.

### Reading it

`fetchCapabilities` asks once, and gives `null` for an engine that does not answer (an error, an answer without capabilities, no answer in 10 seconds):

``` js
import { embedDashboard, fetchCapabilities, validateDashboard } from 'https://cdn.jsdelivr.net/npm/bi-components@1.23.0/dist/bi-components-host.js';

const capabilities = await fetchCapabilities(resolveQuery);  // or the address of a <source-api> endpoint:
// await fetchCapabilities('/api/queries', { headers: { authorization: `Bearer ${token}` } });

const { ok, errors } = validateDashboard(html, { setup: 'sandbox', capabilities });
```

With an address, it sends one request of `<source-api>`: `{ ...body, "queries": { "capabilities": { "contract": 2, "mode": "capabilities" } } }`. Capabilities of a wrong shape, or an answer of another contract, throw a `TypeError`: that is a bug of the engine, or an engine of another version, not an engine without capabilities.

`validateDashboard` then reports, with the line and a fix:

- `mode-not-accepted`: a tag with `table` for an engine without `table`, or a measure or a `<value-filter>` without `choices` for an engine without `semantic`;
- `comparison-not-accepted`: a `compare` or a choice of `<option-filter option="period_comparison_method">` the engine does not know;
- `unknown-param`: a `param-*` the engine does not read;
- `unknown-measure`, `unknown-dimension`: a name outside its dictionary, as with the `dictionary` option. A `dictionary` or `tables` given next to `capabilities` wins.

Named queries come from scripts, which the validator does not read. From the command line, save the answer in a file: [`npx bi-components validate dashboard.html --capabilities capabilities.json`](cli.md#validate).

Give the same capabilities to the prompt of a model, so it is never told about a mode or a comparison the engine refuses: the dictionary with labels and descriptions is what [`measuresText`](measures-file.md#the-text-for-a-model) writes for a file of measures.

## Comparison methods

Four methods have one definition, in JavaScript ([`src/connectors/comparisons.js`](https://github.com/unytics/bi-components/blob/main/src/connectors/comparisons.js), `comparisonRange`) and in Python (`bi_components.comparisons.comparison_range`), checked on the same cases ([`tests/fixtures/comparison_ranges.json`](https://github.com/unytics/bi-components/blob/main/tests/fixtures/comparison_ranges.json)). `<source-cube>`, `<source-supabase>`, the Cube, MetricFlow and dbt Semantic Layer engines of the package use them, through [the layer of the engines](../guides/write-a-connector.md); your engine may too.

| Method | `compare` | The period compared with | 1-30 November 2026 compares with |
|---|---|---|---|
| `yoy` | `year` | The same dates a year before | 1-30 November 2025 |
| `mom` | `month` | The same dates a month before | 1-31 October 2026 |
| `prev_period` | `previous` | The same number of days, just before | 2-31 October 2026 |
| `yoy_364` | `yoy_364` | 364 days before: the same weekdays, the retail convention | 2 November-1 December 2025 |

A day the month before does not have is compared with its last day: 29 February 2024 with 28 February 2023, 31 March with 28 February. The period compared with goes from the day its start moves back to, to the day its end moves back to, and holds every day that moves into the period: November compares with the whole of October (31 October moves onto 30 November), February 2025 with the whole of February 2024, 29 February included.

``` python
from bi_components.comparisons import comparison_range

comparison_range("yoy_364", ("2026-03-02", "2026-03-08"))   # ("2025-03-03", "2025-03-09"): Monday to Sunday again
```

A method of your own (`comparable_445`) is a name the components send as it is: your engine computes the period and answers a column of role `previous` for each measure (and one of role `variation` if you compute it, on the base it chooses), as for the others, with a `note` that says the rule if the reader needs it.

## Test your engine

Start your engine, then:

``` bash
npx bi-components test-engine http://localhost:8000/api/queries
```

```
pass  capabilities            modes semantic; 6 measures, 5 dimensions
pass  contract                contract 2; 99 and none refused
pass  key-figure              revenue = 1121103.01
pass  rows-by-dimension       5 values of country
pass  time-series             18 months, 2025-06-01 to 2026-11-01
pass  comparison              prev_period on 2026-10-01 to 2026-10-31: 5 variations checked
      note: revenue_variation differs from the variation computed from revenue_prev on 3 rows: fine if it is computed on another base, such as a like-for-like basis
FAIL  sort-and-limit          sorted descending, limit 3: 5 rows, more than the limit
pass  dimension-values        5 values of country
pass  totals                  revenue = 1121103.01, orders = 3836
pass  filter                  country = "Belgium": revenue = 93248.52
pass  unknown-name            "Unknown measures: bic_conformance_unknown"
pass  failing-query-in-batch  one answer with rows, one { "error" }
skip  bins                    the engine refuses bins: "Unsupported field: bins"
http://localhost:8000/api/queries: 11 passed, 1 failed, 1 skipped
```

The command sends the queries the components send, to the address of your `<source-api>` endpoint, one `POST` per case: `{ "queries": { id: query } }`, each query with `"contract": 2`. It checks each answer against the schemas, and against what must hold on any data. It never expects a value: run it on your own data, in development or against a staging server. The exit code is 1 when a case fails: put it in your continuous integration. Node 18 or later, no install: `npx` takes the command from the npm package.

Its options (headers, a body, capabilities written by hand, the names of the cases): [`bi-components test-engine`](cli.md#test-engine).

**Names.** The first query asks for the [capabilities](#capabilities). The cases take their names from the answer: the first measure of `dictionary.measures`, a second one for the totals, the first dimension that is not an attribute. A measure whose sum makes sense and a dimension with a few values give the clearest results.

**What is skipped.** A case that needs what your engine does not claim is skipped, with the reason, and a skipped case is not a failure:

- no answer to the capabilities, and no `--capabilities`: every case, since none has a name to ask for;
- no `semantic` in `modes`: every case (they are semantic queries; `table` and `named` are not tested);
- no measure, or no dimension, in the dictionary: the cases that need one;
- no comparison in `comparisons`: the case `comparison`. The time series is still asked: if your engine refuses it, it is skipped; if it answers, it is checked;
- an engine that refuses `bins`: the case `bins`, optional, since a histogram can say the server does not compute bins.

**What each case checks.** Every answer must follow `answer.schema.json` (so it says `"contract": 2` and has `columns`), pass the checks of the page (`checkAnswer`: a column for each name of the query, each `role` with the `of` of a measure, no key of a row outside `columns`), every batch must have one answer per id, and measures are numbers or `null`.

| Case | Query | Checks |
|---|---|---|
| `capabilities` | `{ "contract": 2, "mode": "capabilities" }` | `{ "contract": 2, "capabilities": { "modes": [...] } }` of the right shape. Skipped when the engine answers `{ "error" }`: the query is optional. |
| `contract` | `measures: [m]` three times in one request: with `"contract": 2`, `"contract": 99`, and without contract | The first has its rows; the two others a readable `{ "error" }`. An engine that answers any contract would answer a page of another version wrong without a word. |
| `key-figure` | `measures: [m]` | One row, with `m`. |
| `rows-by-dimension` | `measures: [m], dimensions: [d]` | At least one row; each with `d` and `m`; one row per value of `d`. |
| `time-series` | `measures: [m], date_granularity: "month"` | The column `date` holds the periods; each holds the first day of a month (`"2026-03-01"`), once, in ascending order: a sparkline draws the rows in the order of the answer. |
| `comparison` | `measures: [m], dimensions: [d], date_range, period_comparison_method` | A column of role `previous` and `of: m` that every row has. `m` is the same as without the comparison. When a column of role `variation` is there, every row has it, a number or `null`; `null` when `m` or the previous value is missing, and in `ratio` when the previous value is 0. Its value is never required to equal the one computed from `previous`: a like-for-like variation differs by design. Rows where it differs give a note under the case, never a failure. The period is the month before the last one of the time series. |
| `sort-and-limit` | `sort_by: m`, descending then ascending, a `limit` smaller than the number of values | At most `limit` rows, as many as the rows by dimension allow; sorted, nulls last; the largest (then the smallest) values of the rows by dimension. |
| `dimension-values` | `measures: [], dimensions: [d]`, as `<value-filter>` asks | One row per value; every value of the rows by dimension is there. |
| `totals` | `measures: [m, m2]`, no dimension: the total row of `<data-table totals>` | One row, with every measure. |
| `filter` | `measures: [m], filters: { d: v }`, `v` a value of the rows by dimension | One row, and `m` is the one of the row `v` in the rows by dimension. |
| `unknown-name` | `measures: ["bic_conformance_unknown"]` | `{ "error": "..." }`: a message that names it, under 500 characters, not a stack trace. It is shown where the chart would be. |
| `failing-query-in-batch` | A key figure and a query on an unknown dimension, in one request | The first has its rows, the second its `{ "error" }`. One query that fails must not fail the request. |
| `bins` | `measures: [m], dimensions: [d], bins: { d: width }`, as `<histogram-chart>` asks | Optional: skipped when the engine refuses it. The column `d` has `bin_width`, the width asked. |

Numbers that two queries compute are compared with a tolerance of one in a million: a sum computed in another order may change its last digits.

**Without the command line.** The cases are a module with no dependency, `bi-components/src/conformance.js`, that runs in Node and in a page. Give it a function that answers a batch:

``` js
import { testEngine, httpEngine, functionEngine } from 'bi-components/src/conformance.js';
import schema from 'bi-components/schema/answer.schema.json' with { type: 'json' };

// An endpoint of <source-api>
const report = await testEngine(httpEngine('http://localhost:8000/api/queries', { headers: { authorization: 'Bearer ...' } }), { schema });

// A function of one query, such as the resolveQuery of embedDashboard: what it throws is the error
const report2 = await testEngine(functionEngine(resolveQuery), { schema });

report.ok;       // false when a case fails
report.results;  // [{ id, title, status: 'pass' | 'fail' | 'skip', reason, notes }]: notes, what passes but deserves a look
```

A connector built on [the layer of the engines](../guides/write-a-connector.md) is tested the same way: serve it behind an endpoint, then run the command. The repository runs the same cases at each change on the Python engine of a file of measures (`python/tests/test_conformance.py`), on the engine of the browser, on DuckDB-WASM (`tests/e2e/run.mjs`), on the Cube and dbt Semantic Layer engines of the package, and on `<source-cube>` and `<source-supabase>`.
