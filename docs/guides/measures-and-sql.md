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

It is a starter engine, not a replacement for yours. If your company already has a measures engine or a semantic layer, keep it: the components only need [one endpoint](your-server.md) in front of it. For [MetricFlow, the dbt Semantic Layer and Cube](semantic-layers.md), the package has that endpoint, with the same answers as the engine of this file.

### The file

One file is one model: one table (or a `select` with its joins), its date column, its dimensions, its measures and its params. A measure is an aggregate, `sum(revenue)`, or a formula on other measures, `{revenue} / nullif({orders}, 0)`, computed on the whole group; each has its label, format, description and synonyms:

``` yaml
# measures.yaml
contract: 2
table: orders
time_column: date
dimensions:
  - name: country
    synonyms: [nation, market]
measures:
  - name: revenue
    sql: sum(revenue)
    label: Revenue
    format: eur
    synonyms: [sales, turnover]
```

The file is trusted: its SQL goes into the queries as written, so keep it with your code. What comes from a page never becomes SQL: names are looked up in the file, values are query parameters. A file with a mistake is refused with every problem at once, before it answers anything; `python -m bi_components measures measures.yaml` shows them. Every key, filters, attributes and params: [File of measures](../reference/measures-file.md).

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
from bi_components import MeasuresEngine
from fastapi import FastAPI

app = FastAPI()
engine = MeasuresEngine("measures.yaml", duckdb.connect("shop.duckdb"))  # any DuckDB connection with the table

@app.post("/api/queries")
def queries(body: dict):
    rights = {"country": ["France", "Spain"]}  # what the signed-in viewer may see
    return engine.answer(body, rights=rights, options=body.get("options"))
```

`engine.query(spec, *, rights, options=None)` answers every semantic query of [Your server](your-server.md): a key figure, rows by dimensions, `breakdown-by`, attributes, a time series, a comparison (`yoy`, `mom`, `prev_period`, with the columns of role `previous` and `variation` of each measure), sort and limit, the values of a dimension, the total row of a table. It checks the query with `sanitize_spec`, looks each name up in the file (`Unknown measures: salary`), applies the rights of the viewer (`rights`) with `restrict_filters`, failing closed, and writes DuckDB SQL where every value is a query parameter.

The `label` and `format` of each column come from the file, for dimensions too, and `variation` for a measure read in points; a time series has its periods in the column `date`. `options` are the options of the page: those named in `params` are applied, the others are ignored. In Streamlit, `bi_components.streamlit.dashboard` puts them in the query. `MeasuresEngine(measures, connection, named_queries={"category_mix": {...}})` also answers named queries, whose definition stays on the server.

A server may load several files, one per table. `MeasuresEngine.combine(engine_a, engine_b)` of `bi_components.measures` sends each query to the file that has all its names, and refuses a query that mixes them: `revenue and sessions come from two models`.

For another database than DuckDB, write your engine (a subclass of `Engine`) with the file read, `measures = Measures.load("measures.yaml")`: `measures.measures`, `measures.dimensions`, `measures.params`, and `measures.expand(name)` for the SQL of a measure with its formula and filter written in place.

### The validator

The validator knows the names of the file and their synonyms: a dashboard that asks for `turnover` gets `Did you mean "revenue"?`, so an author or a model corrects it before any viewer sees it. Give it the file as JSON: `bi-components validate dashboard.html --measures measures.json`, or `validateDashboard(html, { dictionary: measuresDictionary(model) })`. See [The dictionary of the validator](../reference/measures-file.md#the-dictionary-of-the-validator).

### The text for a model

A model reads the file as text: one line per measure, dimension, attribute and param, with its label, format, description and synonyms, written by `Measures.load("measures.yaml").prompt_text()` in Python and `measuresText(model)` in JavaScript ([its format](../reference/measures-file.md#the-text-for-a-model)). Put it in the system prompt, where the dictionary goes, or in the answer of a tool. The [playground](generative-ai.md) does the latter: `bi_components_reference`, a tool of its MCP server, ends with it, written from [its file of measures](https://github.com/unytics/bi-components/blob/main/docs/examples/server/engines/measures.yaml).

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
{ "contract": 2, "mode": "table", "table": "orders", "measures": ["sum(revenue)"], "dimensions": ["country"], "filters": { "channel": "Web" } }
```

1. **Choose who gets it.** Accept `mode: "table"` on the tables you expose, for the users you choose: a profile that explores gets the expressions, another gets the measures only. An engine says it accepts them in its [capabilities](../reference/query-contract.md#capabilities), with the tables and their columns.
2. **Check each expression on the server.** A table you expose, its columns, safe functions, one expression each, no statement or sub-query. `compileSQL(spec, { tables })` in JavaScript and `compile_sql(spec, tables=...)` in Python check them and write the SQL. In Python, `check="ast"` also checks each expression on its syntax tree (below).
3. **Apply the rights** as for any query: they are filters your engine adds, whatever the expression.
4. **Mind the dialect.** The expressions are written for DuckDB. An engine that runs them on Snowflake or BigQuery writes the SQL in that dialect (`dialect="snowflake"`, below), or tells the model which dialect to write in its prompt.

The browser checks expressions before they leave a sandboxed frame: no statement, no sub-query, no unsafe function. That check gives a quick error to the author or the model; your engine is the security boundary. See [What your server must check](../reference/query-contract.md#what-your-server-must-check).

### The check on the syntax tree

``` python
from bi_components.sql import compile_sql

TABLES = {"orders": ["date", "country", "channel", "revenue"]}
sql = compile_sql(spec, tables=TABLES, date_columns={"orders": "date"}, check="ast", dialect="snowflake")
```

`pip install "bi-components[sqlglot]"` first. The word check reads an expression as a list of words: each must be a column of the table or a safe word. The check on the syntax tree reads it as the database does, and allows only the columns of the table of the query, literals, operators and the safe functions, however an expression is written or nested: `getvariable('key')`, `revenue::int[]` or `revenue -> 'key'` are refused, with a message a model can correct its expression from. It runs after the word check, never instead of it. What it allows and refuses, message by message: [The check on the syntax tree](../reference/python/engines.md#the-check-on-the-syntax-tree).

### Another dialect

`dialect="snowflake"` (or `"bigquery"`, `"postgres"`, any dialect of sqlglot) writes the statement for that database. The expressions are still read as DuckDB, the language of the library, so a dashboard does not change with the database, and an engine that runs on several databases keeps one set of dashboards: [Another database than DuckDB](../reference/python/engines.md#another-database-than-duckdb).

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
from bi_components import Artifact, MeasuresEngine
from bi_components.views import ViewRegistry, extract_views

tables = {"orders": ["date", "country", "category", "revenue"], "countries": ["country", "region"]}
registry = ViewRegistry.for_duckdb(connection, tables, secret=os.environ["BIC_VIEWS_SECRET"])
engine = registry.engine(MeasuresEngine("measures.yaml", connection), connection)

checked = Artifact(html=html).validate(engine, setup="sandbox")   # with its views; its problems go back to the model
_, views = extract_views(html)
token = registry.register(views)   # the token of its views. embedDashboard leaves the <source-view> of html out of the frame
engine.query(query, rights=rights, options={"views": token})
```

The engine declares `views` in its capabilities (`{dialect, tables, max_views}`): the reference of the components given to a model then lists `<source-view>`, and the validator accepts it in the sandbox. Without it, `<source-view>` stays `not-allowed-in-sandbox`.

The answers of a view carry `meta.certified: false`, and its components show an "Exploratory" badge (the `badge` [part](../reference/theme.md#parts)): a quick answer, not a measure your team checked. When a view keeps being useful, make it a measure.

Today the views run in DuckDB; running and materializing them on a warehouse (BigQuery, Snowflake) is planned. The rules: [Views written by the model](../reference/security-controls.md#views-written-by-the-model). To try it: the "Exploration (views)" engine of the [playground](https://unytics.io/bi-components/examples/playground/).

