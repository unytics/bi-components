# A file of measures

The components ask for named measures (`measure="revenue"`). Your engine says what each name means. When you have no engine yet, a file of measures does it in one place, for four readers:

- the **engine** of the Python package, which answers the queries of the components on DuckDB;
- the **engine in the browser**, which answers them on a CSV or Parquet file: `<source-table measures-file="measures.json">` (see [Measures and SQL](measures-and-sql.md#named-measures-on-a-file));
- the **validator** of dashboards, which knows the names and their synonyms;
- a **model** writing dashboards, which reads what each measure means.

Adding a measure is one entry in the file.

It is a starter engine, not a replacement for yours. If your company already has a metrics engine, a semantic layer or dbt metrics, keep it: the components only need [one endpoint](query-engine.md) in front of it. For dbt metrics, the package has that endpoint: [MetricFlow](metricflow.md) answers the same queries as the engine of this file, with the same names. So does [Cube](cube.md). The file is for a team that has none, for a prototype, or for the pages of your documentation.

## The file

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

### Its checks

`load_measures` refuses a file with every problem at once:

```
measures.yaml is refused:
- measure ratio: {margin} is no measure of the file
- measure a: a cycle, a -> b -> a
- dimension city: attribute_of names no dimension (shop)
- measure revenue: format "euro" is not eur, pct, int, dec, a currency (usd, currency:USD) or a spreadsheet pattern such as #,##0.00
```

So do unknown keys, a name used twice, a `filter` on a formula, and a param of an unknown type. Check a file from the command line:

``` bash
python -m bi_components measures measures.yaml          # the text a model reads, or the problems
python -m bi_components measures measures.yaml --json   # the file as JSON, for JavaScript
```

## A server in a few lines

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

`engine.query(spec, row_level_filters=None, *, options=None)` answers every semantic query of [Your metrics engine](query-engine.md): a key figure, rows by dimensions, `breakdown-by`, attributes, a time series, a comparison (`yoy`, `mom`, `prev_period`, with `<metric>_prev` and `<metric>_variation`), sort and limit, the values of a dimension, the total row of a table. It:

1. checks the query with `validate_spec` and refuses unknown fields;
2. looks each name up in the file: `Unknown metrics: salary`;
3. applies the rights of the viewer with `restrict_filters`, failing closed;
4. writes DuckDB SQL where every value is a query parameter.

`meta.formats` and `meta.labels` come from the file, for dimensions too. `options` are the options of the page (`<option-filter option="exclude_discounts">`): those named in `params` are applied as params, the others are ignored. In Streamlit, `bi_components.streamlit.dashboard` puts them in the query, where the engine reads them too.

`model.duckdb(connection, named_queries={"category_mix": {...}})` also answers [named queries](query-engine.md#three-kinds-of-queries), whose definition stays on the server.

### Several files

A server may load several files, one per table. `combine_engines(engine_a, engine_b)` sends each query to the file that has all its names, and refuses a query that mixes them: `revenue and sessions come from two models`.

## The validator

`model.dictionary` is `{ metrics, dimensions, attributes, synonyms }`, what `validateDashboard` takes. With `synonyms`, a name of the file under another word gets its name suggested:

``` html
<score-card measure="turnover"></score-card>
```

```
"turnover" is not a measure the server knows. Did you mean "revenue"? The measures are: revenue, web_revenue, orders, avg_order_value.
```

From the command line, give the file as JSON (JavaScript reads no YAML):

``` bash
python -m bi_components measures measures.yaml --json > measures.json
npx bi-components validate dashboard.html --measures measures.json
```

In JavaScript, `measuresDictionary(model)` of `src/measures.js` builds the dictionary from the parsed JSON:

``` js
import { measuresDictionary } from 'bi-components/src/measures.js';
validateDashboard(html, { dictionary: measuresDictionary(model) });
```

## The text for a model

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

Put it in the system prompt, where the dictionary goes. The [playground](generative-ai.md) does so: its prompt has one placeholder, `{{dictionary}}`, filled from [its file of measures](https://github.com/unytics/bi-components/blob/main/docs/examples/playground/core/measures.yaml).

## Another database

The engine writes DuckDB SQL, and the SQL of the file is read as DuckDB SQL. For another database, write your engine with the model: `model.measures`, `model.dimensions`, `model.params`, and `model.expand(name)` for the SQL of a measure with its formula and filter written in place.
