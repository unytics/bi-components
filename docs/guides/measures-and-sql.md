# Measures and SQL

A component asks for data in one of two languages. Both work everywhere, on a file in the browser and on your API, and both mix in one page.

| | **Named measures** | **Direct SQL** |
|---|---|---|
| Written | `<bar-chart measure="revenue" by="country">` | `<bar-chart table="orders" measure="sum(revenue)" by="country">` |
| What it brings | One definition of each figure, with its label and format, the same in every dashboard | Any question on the data, with no measure defined first: a new cut, an exploration, a prototype |
| On a file (static page) | `<source-table ... measures-file="measures.json">` | `<source-table ...>` and `table="..."` |
| On your API (`<source-api>`, sandbox, MCP Apps) | Your engine looks the names up | Your engine checks each expression |
| What a model writes | Names, from the list you give it | One SQL expression per attribute, on the columns you list, never a whole query |
| Example | [A model-written dashboard, on named measures](https://unytics.io/bi-components/examples/sandbox-semantic-layer/) | [A model-written dashboard, with direct SQL](https://unytics.io/bi-components/examples/sandbox-direct-queries/) |

The two share the filters of the page: a click on a chart of named measures filters a chart of SQL expressions on the same table, and back. A third kind, a query by its name (`dashboard.query('category_mix')` in a script), keeps a whole query on your side: see [three kinds of queries](../reference/query-contract.md#three-kinds-of-queries).

## Which one, when

- **Figures that must mean the same everywhere**, for many viewers: named measures. `revenue` is computed one way, labeled and formatted once.
- **A question nobody planned**: direct SQL. `sum(revenue) / sum(quantity)` by `strftime(date, '%A')`, the price of an item by weekday, written in the page by your team, or by a model asked a new question in a conversation. No one has to add a measure first.
- **A prototype**: either, on a file. Write SQL expressions, then move the ones that last into the file of measures.

Both are safe on the server for the same reason: what the page sends is checked against lists you own (names in your dictionary, columns of the tables you expose, safe functions), and the rights of the viewer are added as filters whatever was asked.

## A file of measures

When you have no engine yet, a file of measures says what each name means, in one place, for four readers:

- the **engine** of the Python package, which answers the queries of the components on DuckDB;
- the **engine in the browser**, which answers them on a CSV or Parquet file;
- the **validator** of dashboards, which knows the names and their synonyms;
- a **model** writing dashboards, which reads what each measure means.

It is a starter engine, not a replacement for yours. If your company already has a metrics engine or a semantic layer, keep it: the components only need [one endpoint](your-server.md) in front of it. For [MetricFlow, the dbt Semantic Layer and Cube](semantic-layers.md), the package has that endpoint, with the same answers as the engine of this file.

### The file

YAML or JSON, with the same structure. One file is one model: one table, its dimensions, its measures and its params.

``` yaml
# measures.yaml
version: 1
table: orders              # or sql: select ... from ... (joins go there)
time_column: date
dimensions:
  - name: country
    label: Country
    synonyms: [nation, market]
  - name: channel
    description: "Where the order was placed: Web, Store or Marketplace."
  - name: store
  - name: city
    attribute_of: store    # an attribute: shown next to a store, not grouped by alone
measures:
  - name: revenue
    sql: sum(revenue)
    label: Revenue
    format: eur
    description: Revenue of the orders, tax included, before discounts.
    synonyms: [sales, turnover]
  - name: web_revenue
    sql: sum(revenue)
    filter: channel = 'Web'
    format: eur
  - name: orders
    sql: count(*)
    format: int
  - name: avg_order_value
    sql: "{revenue} / nullif({orders}, 0)"
    label: Average order value
    format: eur
params:
  exclude_discounts:
    type: boolean
    where: discount = 0
```

In YAML, quote a text holding `: ` or starting with `{`, as above.

| Key | |
|---|---|
| `version` | `1`. |
| `table` or `sql` | The name of a table (`schema.table` is fine), or a `select`. One of the two. |
| `time_column` | The date column: the period of the page, time series and comparisons use it. Without it, a query with a period is refused. |
| `dimensions` | What to group and filter by: `name`, `sql` (by default the column of that name), `label`, `description`, `synonyms`, `attribute_of`. |
| `measures` | `name`, `sql`, `filter`, `label`, `format`, `description`, `synonyms`. |
| `params` | The `param-*` and options a server understands: `{ name: { type, where, label, description } }`. |

**A measure** is an aggregate (`sum(revenue)`), or a formula on other measures of the file (`{revenue} / nullif({orders}, 0)`). A formula is written in place: `(sum(revenue)) / nullif((count(*)), 0)`, so a ratio is computed on the whole group, never added up. `filter` is a condition on the rows of one aggregate: `sum(revenue) filter (where channel = 'Web')`. A formula has no filter: put it on the measures it uses. `format` is `eur`, `pct`, `int`, `dec`, a currency (`usd`, `gbp`, any code of ISO 4217, or `currency:USD`), or a spreadsheet pattern such as `#,##0.00`.

**An attribute** (`attribute_of`) describes a dimension: the city of a store. A query shows it next to its dimension (`<data-table by="store" attributes="city">`), and refuses it alone.

**A param** has a `type`: `boolean`, `string`, `number`, or a list of values. Its `where` is added to the query when it is set: a boolean when it is true, the others with `{value}`, which becomes a query parameter (`where: amount >= {value}`). A param with no `where` is accepted and changes nothing in the SQL: your own code reads it.

Names are letters, digits and `_`. Measures, dimensions, params and the time column share one list of names, as the columns of an answer do. Synonyms are names too, each of one measure or dimension.

**The file is trusted.** Its SQL goes into the queries as written: keep it with your code, not where a page or a viewer can change it. What comes from a page never becomes SQL: names are looked up in the file, values are query parameters.

`load_measures` refuses a file with every problem at once: unknown keys, a name used twice, a reference to no measure, a cycle, a `filter` on a formula, a param of an unknown type, a format it does not know.

```
measures.yaml is refused:
- measure ratio: {margin} is no measure of the file
- measure a: a cycle, a -> b -> a
- dimension city: attribute_of names no dimension (shop)
```

``` bash
python -m bi_components measures measures.yaml          # the text a model reads, or the problems
python -m bi_components measures measures.yaml --json   # the file as JSON, for JavaScript
```

### In the browser

Put the file next to the data, as JSON, and name it on the source:

``` html
<source-table name="orders" url="orders.parquet" date-column="date" measures-file="measures.json"></source-table>

<score-card measure="revenue" compare="year"></score-card>
<bar-chart measure="revenue" by="country"></bar-chart>
<data-table by="channel" measure="revenue, orders, avg_order_value"></data-table>
```

- The file needs no `table`: it is the table of the `<source-table>`. Without `time_column`, it takes `date-column`.
- `compare="year"`, `time="month"`, attributes, histograms and the values of a filter work as with a backend. An `<option-filter option="exclude_discounts" type="toggle">` switches a param of the file.
- Several sources can each have their file: a component goes to the one that has all the names it asks for.

The engine in the browser is the same as the Python engine: the same checks, the same SQL, the same answers, tested on the same cases. A dashboard written on a file moves to a server without a change. In a page, whoever opens it can download the file and the data: serve them as you would the page. See [Data for each viewer](../reference/security-controls.md#a-static-page).

### A server in a few lines

``` bash
pip install "bi-components[yaml]" duckdb    # JSON files need no extra
```

``` python
import duckdb
from bi_components import answer_batch, load_measures
from fastapi import FastAPI

app = FastAPI()
model = load_measures("measures.yaml")
engine = model.duckdb(duckdb.connect("shop.duckdb"))  # any DuckDB connection with the table

@app.post("/api/queries")
def queries(body: dict):
    rights = {"country": ["France", "Spain"]}  # what the signed-in viewer may see
    return answer_batch(body, lambda spec: engine.query(spec, rights, options=body.get("options")))
```

`engine.query(spec, row_level_filters=None, *, options=None)` answers every semantic query of [Your server](your-server.md): a key figure, rows by dimensions, `breakdown-by`, attributes, a time series, a comparison (`yoy`, `mom`, `prev_period`, with `<metric>_prev` and `<metric>_variation`), sort and limit, the values of a dimension, the total row of a table. It checks the query with `validate_spec`, looks each name up in the file (`Unknown metrics: salary`), applies the rights of the viewer with `restrict_filters`, failing closed, and writes DuckDB SQL where every value is a query parameter.

`meta.formats` and `meta.labels` come from the file, for dimensions too. `options` are the options of the page: those named in `params` are applied, the others are ignored. In Streamlit, `bi_components.streamlit.dashboard` puts them in the query. `model.duckdb(connection, named_queries={"category_mix": {...}})` also answers named queries, whose definition stays on the server.

A server may load several files, one per table. `combine_engines(engine_a, engine_b)` sends each query to the file that has all its names, and refuses a query that mixes them: `revenue and sessions come from two models`.

For another database than DuckDB, write your engine with the model: `model.measures`, `model.dimensions`, `model.params`, and `model.expand(name)` for the SQL of a measure with its formula and filter written in place.

### The validator

`model.dictionary` is `{ metrics, dimensions, attributes, synonyms }`, what `validateDashboard` takes. A name of the file under another word gets its name suggested:

```
"turnover" is not a measure the server knows. Did you mean "revenue"? The measures are: revenue, web_revenue, orders, avg_order_value.
```

``` bash
python -m bi_components measures measures.yaml --json > measures.json
npx bi-components validate dashboard.html --measures measures.json
```

In JavaScript, `measuresDictionary(model)` of `src/measures.js` builds the dictionary from the parsed JSON: `validateDashboard(html, { dictionary: measuresDictionary(model) })`.

### The text for a model

`model.prompt_text()` in Python, and `measuresText(model)` in JavaScript, write the same text: one line per measure, dimension, attribute and param, with its label, format, description and synonyms.

```
Measures:
- revenue: Revenue, eur. Revenue of the orders, tax included, before discounts. Also: sales, turnover.
- web_revenue: eur.
- orders: int.
- avg_order_value: Average order value, eur.

Dimensions:
- country: Country. Also: nation, market.
- channel. Where the order was placed: Web, Store or Marketplace.
- store.

Attributes, shown next to their dimension:
- city: describes store.

Time column: date.

Params:
- exclude_discounts: true or false.
```

Put it in the system prompt, where the dictionary goes, or in the answer of a tool. The [playground](generative-ai.md) does the latter: `bi_components_reference`, a tool of its MCP server, ends with it, written from [its file of measures](https://github.com/unytics/bi-components/blob/main/docs/examples/server/engines/measures.yaml).

## Direct SQL

A tag written with `table="orders"` names a table and writes SQL expressions on its columns: `measure="sum(revenue)"`, `by="strftime(date, '%Y')"`, `measure="sum(revenue) / sum(quantity) as item_price"`. Each attribute holds one expression, never a statement.

### In the browser

On a static page, the expressions run on DuckDB-WASM, on the file of the `<source-table>`:

``` html
<source-table name="orders" url="orders.parquet" date-column="date"></source-table>

<score-card table="orders" measure="sum(revenue)" compare="year"></score-card>
<bar-chart table="orders" measure="sum(quantity) as items" by="strftime(date, '%A')"></bar-chart>
```

`compare`, `time`, `sparkline` and histograms work on expressions too: see [Query contract](../reference/query-contract.md#a-comparison). In a sandbox, the Host runs them the same way, after `validateTableSpec(spec, tables)` has refused any table, column or function outside the list: the [sandbox source of the sales dashboard](https://github.com/unytics/bi-components/tree/main/docs/examples/sales-dashboard-sandbox) and the [model-written dashboard with direct SQL](https://unytics.io/bi-components/examples/sandbox-direct-queries/) do it.

### On your API

The tag sends the expressions, and your engine checks them:

``` json
{ "mode": "table", "table": "orders", "metrics": ["sum(revenue)"], "dimensions": ["country"], "filters": { "channel": "Web" } }
```

1. **Choose who gets it.** Accept `mode: "table"` on the tables you expose, for the users you choose: a profile that explores gets the expressions, another gets the measures only. An engine says it accepts them in its [capabilities](../reference/query-contract.md#capabilities), with the tables and their columns.
2. **Check each expression on the server.** A table you expose, its columns, safe functions, one expression each, no statement or sub-query. `compileSQL(spec, { tables })` in JavaScript and `compile_sql(spec, tables=...)` in Python check them and write the SQL. In Python, `check="ast"` also checks each expression on its syntax tree (below).
3. **Apply the rights** as for any query: they are filters your engine adds, whatever the expression.
4. **Mind the dialect.** The expressions are written for DuckDB. An engine that runs them on Snowflake or BigQuery writes the SQL in that dialect (`dialect="snowflake"`, below), or tells the model which dialect to write in its prompt.

The browser checks expressions before they leave a sandboxed frame: no statement, no sub-query, no unsafe function. That check gives a quick error to the author or the model; your engine is the security boundary. See [What your server must check](../reference/query-contract.md#what-your-server-must-check).

### The check on the syntax tree

``` python
from bi_components import compile_sql

TABLES = {"orders": ["date", "country", "channel", "revenue"]}

sql = compile_sql(spec, tables=TABLES, date_columns={"orders": "date"}, check="ast")
sql = compile_sql(spec, tables=TABLES, date_columns={"orders": "date"}, check="ast", dialect="snowflake")
```

`pip install "bi-components[sqlglot]"` first: the check uses [sqlglot](https://github.com/tobymao/sqlglot). Without it, `compile_sql` checks words, and `check="ast"` raises an `ImportError` that says what to install.

The word check reads an expression as a list of words: each must be a column of the table or a safe word. The check on the syntax tree reads it as the database does, and allows only:

- the columns of the table of the query, with no table before them (`revenue`, `"revenue"`; not `other.revenue`);
- literals and operators: numbers, strings, `date '2026-01-01'`, `interval 1 day`, arithmetic, comparisons, `and`, `or`, `in (...)`, `between`, `like`, `||`, `case`, a cast to a plain type;
- the functions the word check allows: `sum`, `count`, `round`, `coalesce`, `date_trunc`, `strftime`, `lower`... One list for both checks.

Anything else is refused, however it is written or nested. Most hostile expressions are already refused by their words (`select`, `read_csv`, a comment). The tree also sees what words cannot:

| Expression, on a table with the columns `revenue`, `country`, `getvariable` | Refused with |
|---|---|
| `getvariable('key')`: a column name, called | `Forbidden function "getvariable" in expression: …` |
| `revenue::int[]` | `Forbidden type "INT[]" in expression: …` |
| `revenue[1]`, `[revenue, country]` | `Lists, structs and indexes are not allowed in expression: …` |
| `revenue -> 'key'` | `JSON operators (->, ->>) are not allowed in expression: …` |
| `revenue.country` | `Only the columns of the table are allowed, not "revenue.country", in expression: …` |
| `revenue country` | `An alias is only allowed at the end, as in "sum(revenue) as total" in expression: …` |

The messages are written for the author of the dashboard: a model that gets one back corrects its expression.

`compile_sql` runs the check on the syntax tree after the word check, never instead of it: a query passes both. The two read the text in different ways, so an expression one of them misreads is refused by the other. Then `compile_sql` reads the whole statement again, and refuses it if it reads another table than the one of the query. `validate_expression_tree(expression, columns)` checks one expression on its tree alone, for an engine that builds its SQL itself.

### Another dialect

`dialect="snowflake"` (or `"bigquery"`, `"postgres"`, any dialect of sqlglot) writes the statement for that database. The expressions are still read as DuckDB, the language of the library, so a dashboard does not change with the database:

``` python
compile_sql(
    {"mode": "table", "table": "orders", "metrics": ["sum(revenue)"], "dimensions": ["strftime(date, '%Y')"]},
    tables=TABLES, check="ast", dialect="bigquery",
)
# SELECT FORMAT_DATE('%Y', date) AS `strftime(date, '%Y')`, SUM(revenue) AS `sum(revenue)` FROM orders GROUP BY 1
```

With `check="ast"`, the SQL your database runs is written from the tree that was checked. An engine that runs on several databases keeps one set of dashboards.

## In a sandbox

A dashboard asks for data in three ways, and `query.mode` tells you which. `resolveQuery` of the [sandbox](model-in-your-app.md) can accept all three, as [one endpoint](../reference/query-contract.md#one-endpoint-for-the-three-kinds) does:

| `query.mode` | The dashboard wrote | Your part |
|---|---|---|
| `'semantic'` | `measure="revenue" by="country"`: names of your dictionary | Refuse the names you do not know; compute each measure your way |
| `'table'` | `table="orders" measure="sum(revenue)"`: SQL expressions on a table | Say which tables and columns exist |
| `'named'` | `dashboard.query('region_profile')` in a script: a query by its name | Hold its definition; refuse unknown names |

``` js
import { embedDashboard, validateTableSpec } from 'https://unytics.io/bi-components/dist/bi-components-host.js';

resolveQuery: (query) => {
  if (query.mode === 'table') {
    validateTableSpec(query, { orders: ['date', 'country', 'channel', 'revenue'] });   // throws for anything else
  }
  return callYourEndpoint(query);   // which checks again, whatever the mode
},
```

Before `resolveQuery`, the Host has checked each SQL expression (one expression, no statement, no function outside a safe list), and `validateTableSpec` adds which tables and columns exist. That gives a quick error in the browser; your server checks every query again, with `compileSQL` (or `compile_sql` in Python): see [Measures and SQL](#on-your-api) and [what your engine must check](../reference/security-controls.md#what-your-engine-must-check). Refuse a mode you do not want: throw an `Error` that says so.

### Views written by the model

Some questions the measures cannot answer: a top N within each group, a moving average, a share within a group, a join with another table. With an engine that takes **views**, a model may write one `<source-view>`: one SELECT on the tables you allow, which its components read with `table="its name"`. It is opt-in, and the view never reaches the frame:

1. Your server reads the answer of the model, checks its views and signs them: `ViewRegistry` in Python. The validator reports a view it would refuse, with a code (`view-not-select`, `view-table`, `view-function`...), so the model corrects it in the loop.
2. `embedDashboard` leaves the views out of the frame, and the token goes to the page, which sends it back with the queries of that dashboard.
3. A query with `table="top_categories"` runs on your server as `with top_categories as (<the checked view>) <the query>`, with the rights of the viewer applied to each table the view reads.

``` python
from bi_components import load_measures, validate_dashboard
from bi_components.views import ViewRegistry, duckdb_describe, extract_views, views_engine

tables = {"orders": ["date", "country", "category", "revenue"], "countries": ["country", "region"]}
registry = ViewRegistry(tables, secret=os.environ["BIC_VIEWS_SECRET"], dialect="duckdb", describe=duckdb_describe(connection))
engine = views_engine(load_measures("measures.yaml").duckdb(connection), connection, registry)

checked = validate_dashboard(html, setup="sandbox", capabilities=engine.capabilities, views=registry)   # its problems go back to the model
_, views = extract_views(html)
token = registry.register(views)   # the token of its views. embedDashboard leaves the <source-view> of html out of the frame
engine.query(query, row_level_filters, views=token)
```

The engine declares `views` in its capabilities (`{dialect, tables, max_views}`): the reference of the components given to a model then lists `<source-view>`, and the validator accepts it in the sandbox. Without it, `<source-view>` stays `not-allowed-in-sandbox`.

The answers of a view carry `meta.certified: false`, and its components show an "Exploratory" badge (the `badge` [part](customization.md#parts)): a quick answer, not a measure your team checked. When a view keeps being useful, make it a measure.

Today the views run in DuckDB; running and materializing them on a warehouse (BigQuery, Snowflake) is planned. The rules: [Views written by the model](../reference/security-controls.md#views-written-by-the-model). To try it: the "Exploration (views)" engine of the [playground](https://unytics.io/bi-components/examples/playground/).

