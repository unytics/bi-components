# File of measures

The format of a file of measures, what each key means, the checks made when it is read, and what it gives the validator and a model. Why and when to write one, and how to serve it: the guide [Measures and SQL](../guides/measures-and-sql.md#a-file-of-measures).

One file is one model: one table, its dimensions, its measures and its params. YAML or JSON, with the same structure. A YAML file needs `pip install "bi-components[yaml]"`; JavaScript reads the JSON only.

## The file

``` yaml
# measures.yaml
contract: 2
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
| `contract` | `2`: the [contract](query-contract.md#the-contract) of this version of BI Components. A file of another contract is refused; a file of before, with `version: 1`, is refused with `version is now contract: write "contract": 2`. |
| `table` or `sql` | The name of a table (`schema.table` is fine), or a `select`. One of the two. |
| `time_column` | The date column: the period of the page, time series and comparisons use it. Without it, a query with a period is refused. A time series has its periods in the column `date` of the answer, whatever this column is called; so with a granularity, no dimension or measure may be named `date`. |
| `dimensions` | What to group and filter by: `name`, `sql` (by default the column of that name), `label`, `description`, `synonyms`, `attribute_of`. |
| `measures` | `name`, `sql`, `filter`, `label`, `format`, `variation`, `description`, `synonyms`. |
| `params` | The `param-*` and options a server understands: `{ name: { type, where, label, description } }`. |

**A measure** is an aggregate (`sum(revenue)`), or a formula on other measures of the file (`{revenue} / nullif({orders}, 0)`). A formula is written in place: `(sum(revenue)) / nullif((count(*)), 0)`, so a ratio is computed on the whole group, never added up. `filter` is a condition on the rows of one aggregate: `sum(revenue) filter (where channel = 'Web')`. A formula has no filter: put it on the measures it uses. `format` is `eur`, `pct`, `int`, `dec`, a currency (`usd`, `gbp`, any code of ISO 4217, or `currency:USD`), or a spreadsheet pattern such as `#,##0.00`.

**The variation** of a measure (`variation`) is `ratio` (the default) or `absolute`. A comparison (`compare="year"`) gives a ratio, `(N - N-1) / |N-1|`, shown "+6.7 %". A rate or a rank reads better in points or in places: `variation: absolute` gives `N - N-1`, shown "+2.0 pts" for a `pct` measure and "+3" for a count.

``` yaml
  - name: placement_rate
    sql: avg(placed)
    format: pct
    variation: absolute    # 30 % to 32 % reads +2.0 pts, not +6.7 %
```

The engine writes it on the column of the measure, and computes its variation column in that format. The attribute `variation` of a tag wins. Another value is refused: `measure placement_rate: variation is ratio or absolute`.

**An attribute** (`attribute_of`) describes a dimension: the city of a store. A query shows it next to its dimension (`<data-table by="store" attributes="city">`), and refuses it alone.

**A param** has a `type`: `boolean`, `string`, `number`, or a list of values. Its `where` is added to the query when it is set: a boolean when it is true, the others with `{value}`, which becomes a query parameter (`where: amount >= {value}`). A param with no `where` is accepted and changes nothing in the SQL: your own code reads it.

Names are letters, digits and `_`. Measures, dimensions, params and the time column share one list of names, as the columns of an answer do. Synonyms are names too, each of one measure or dimension.

**The file is trusted.** Its SQL goes into the queries as written: keep it with your code, not where a page or a viewer can change it. What comes from a page never becomes SQL: names are looked up in the file, values are query parameters.

[`Measures.load`](python/engines.md#measuresengine) refuses a file with every problem at once: unknown keys, a name used twice, a reference to no measure, a cycle, a `filter` on a formula, a param of an unknown type, a format it does not know.

```
measures.yaml is refused:
- measure ratio: {margin} is no measure of the file
- measure a: a cycle, a -> b -> a
- dimension city: attribute_of names no dimension (shop)
```

[`python -m bi_components measures`](cli.md#python-measures) prints the same problems, or the file as JSON for JavaScript (`--json`).

## In the browser

On a `<source-table>`, with `measures-file="measures.json"` ([the attribute](components.md#source-table)), the file needs no `table`: it is the table of the `<source-table>`. Without `time_column`, it takes `date-column`. Several sources can each have their file: a component goes to the one that has all the names it asks for. The engine in the browser makes the same checks, writes the same SQL and gives the same answers as the Python engine, tested on the same cases.

## The dictionary of the validator

`measures.dictionary` is `{ measures, dimensions, attributes, synonyms }`, what [`validateDashboard`](validate.md#validatedashboardhtml-options) takes. A name of the file under another word gets its name suggested:

```
"turnover" is not a measure the server knows. Did you mean "revenue"? The measures are: revenue, web_revenue, orders, avg_order_value.
```

From the command line: `python -m bi_components measures measures.yaml --json > measures.json`, then [`bi-components validate dashboard.html --measures measures.json`](cli.md#validate).

In JavaScript, `measuresDictionary(model)` of `src/measures.js` builds the dictionary from the parsed JSON: `validateDashboard(html, { dictionary: measuresDictionary(model) })`.

## The text for a model

`measures.prompt_text()` in Python (`measures = Measures.load("measures.yaml")`), and `measuresText(model)` in JavaScript (`model`: the parsed JSON of the file), write the same text: one line per measure, dimension, attribute and param, with its label, format, description and synonyms.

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

`python -m bi_components measures measures.yaml` prints it.
