# Measures and SQL

A component asks for data in one of two languages, and both work everywhere: on a file in the browser, and on your API.

| | **Named measures** | **SQL expressions** |
|---|---|---|
| Written | `<bar-chart measure="revenue" by="country">` | `<bar-chart table="orders" measure="sum(revenue)" by="country">` |
| What it brings | Governance: one definition of each figure, its label and its format | Flexibility: a question the dictionary did not plan, a prototype, an exploration |
| On a file (static page) | `<source-table ... measures-file="measures.json">` | `<source-table ...>` and `table="..."` |
| On your API (`<source-api>`, sandbox, MCP Apps) | Your engine looks the names up | Your engine checks each expression, if it accepts them |
| What a model writes | Names, from the list you give it | One expression per attribute, never a whole query |

Named measures are the default: they are what a model handles best, and what keeps one definition of each figure. SQL expressions are an opening your engine grants, or not.

## Named measures on a file

A [file of measures](measures.md) defines each measure once, in SQL, with its label, format and description. Put it next to the data, and name it on the source:

``` html
<source-table name="orders" url="orders.parquet" date-column="date" measures-file="measures.json"></source-table>

<score-card measure="revenue" compare="year"></score-card>
<bar-chart measure="revenue" by="country"></bar-chart>
<data-table by="channel" measure="revenue, orders, avg_order_value"></data-table>
```

``` json
{
  "version": 1,
  "dimensions": [
    { "name": "country", "label": "Country" },
    { "name": "channel", "label": "Channel" }
  ],
  "measures": [
    { "name": "revenue", "sql": "sum(revenue)", "label": "Revenue", "format": "eur" },
    { "name": "orders", "sql": "count(*)", "label": "Orders", "format": "int" },
    { "name": "avg_order_value", "sql": "{revenue} / nullif({orders}, 0)", "label": "Average order", "format": "eur" }
  ],
  "params": {
    "returning_only": { "type": "boolean", "where": "customer_type = 'Returning'" }
  }
}
```

- The file needs no `table`: it is the table of the `<source-table>`. Without `time_column`, it takes `date-column`.
- A measure can use others (`{revenue} / nullif({orders}, 0)`), computed on each group, never a sum of ratios; a `filter` keeps some rows for one measure.
- `compare="year"`, `time="month"`, attributes, histograms and the values of a filter work as with a backend.
- An `<option-filter option="returning_only" type="toggle">` switches a param of the file.
- The browser reads JSON only. A file written in YAML for the Python engine becomes JSON with `python -m bi_components measures measures.yaml --json`.
- Several sources can each have their file: a component goes to the one that has all the names it asks for.

The engine in the browser is the same as the [Python engine](measures.md#a-server-in-a-few-lines): the same checks, the same SQL, the same answers, tested on the same cases. A dashboard written on a file therefore moves to a server without a change.

In a page, whoever opens it can download the file and the data: serve them as you would the page. See [Data for each viewer](static-page.md#data-for-each-viewer).

## SQL expressions on your API

A tag written with `table="orders"` sends expressions, and your engine decides whether it accepts them:

``` json
{ "mode": "table", "table": "orders", "metrics": ["sum(revenue)"], "dimensions": ["country"], "filters": { "channel": "Web" } }
```

What your engine does with one:

1. **Grant it, or refuse it.** Accept `mode: "table"` only on the tables you expose, and only for the users you choose. A profile that may explore gets the expressions; the others get the measures.
2. **Check each expression on the server.** A table you expose, its columns, safe functions, one expression each, no statement or sub-query. `compileSQL(spec, { tables })` in JavaScript, `compile_sql(spec, tables=...)` in Python, check them and write the SQL. A check on the syntax tree, such as [sqlglot](https://github.com/tobymao/sqlglot) in Python, with a list of allowed columns and functions, is stronger still.
3. **Apply the rights** as for any query: they are filters your engine adds, whatever the expression.
4. **Mind the dialect.** The expressions of the library are written for DuckDB. An engine that runs them on Snowflake or BigQuery translates them (`sqlglot.transpile(sql, read="duckdb", write="snowflake")`), or tells the model which dialect to write in its prompt.

The browser checks expressions before they leave a sandboxed frame: no statement, no sub-query, no unsafe function. That check gives a quick error to the author or the model. It is not the security boundary: your engine is. See [What your server must check](query-engine.md#what-your-server-must-check).

## Which one, when

- **A dashboard for many people, or written by a model**: named measures. The model picks names from a list, the figures mean the same everywhere, and nothing it writes reaches your database as SQL.
- **A question the measures do not cover**: an SQL expression, in a page your team writes, or for the users your engine lets explore.
- **A prototype**: either, on a file. Start with SQL expressions, then move the ones that last into the file of measures.

The two mix in one page, and share its filters: a click on a chart of named measures filters a chart of SQL expressions on the same table, and back.
