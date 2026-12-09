---
title: 19 · A file of measures
search:
  exclude: true
robots: noindex, nofollow
---

# 9 · A file of measures

Priority 9 of the [roadmap](second-ten.md). Size: L, in four parts, one pull request each. Needs nothing. The query format does not change, so [item 1](11-signatures.md) does not matter here, except for the text given to a model.

## Why

Evidence, Lightdash, Rill and nao each have a file where measures are defined once:

- Evidence's `metrics/*.yaml`: for each measure its SQL, its own filter, its format, its label, a description and synonyms for the model; a measure computed from others (`{revenue} / {orders}`) (`docs/compare/reports-as-code.md#evidence`, "Measures").
- Lightdash: measures in the YAML of a dbt project, with types, formats, filters, joins, and descriptions "for people and agents" (`docs/compare/bi-tools.md#lightdash`).
- Rill's metrics views: SQL expressions, formats, derived measures, a time column (`docs/compare/bi-tools.md#rill`).
- nao compiles dbt MetricFlow (`docs/compare/assistants.md#nao`: "BI Components documents the endpoint, and leaves every engine to write").

BI Components leaves the dictionary to your server. What exists today:

- The query format of named measures (`mode: "semantic"`), documented in `docs/guides/query-engine.md`: `metrics`, `dimensions`, `attributes`, `date_granularity`, `date_range`, `filters`, `period_comparison_method`, `sort_by`, `limit`, `params`; the answer `{ rows, meta }` with `meta.formats`, `meta.labels`, `meta.time_col`, `meta.comparisons`.
- The Python package (`python/src/bi_components`) checks the shape (`validate_spec` in `spec.py`), applies rights (`restrict_filters`) and compiles table-mode queries (`compile_sql` in `sql.py`). It has no engine for named measures: "which ones exist is for you to say".
- The one engine is an example: `docs/examples/playground/core/semantic_engine.py`, 196 lines. A dict `METRICS` (name → SQL, label, format), tuples `DIMENSIONS`, `ATTRIBUTES`, `GRANULARITIES`, `COMPARISONS`, `PARAMS`, a `SemanticEngine.query` that writes DuckDB SQL with values as parameters, and `meta.formats` / `meta.labels` from `METRICS`. Four examples run on it (`docs/guides/python.md`, "Four examples, one engine"). A team copies it and edits Python to add a measure.
- The validator takes the names: `validateDashboard(html, { dictionary: { metrics, dimensions, attributes } })` (`src/validate.js`), and `npx bi-components validate --dictionary file.json` (`bin/bi-components.mjs`).
- The text a model reads is built by `system_prompt()` in `docs/examples/playground/core/playground.py`: `{{metrics}}` and `{{dimensions}}` in `system_prompt.md`, filled from `METRICS` as "- revenue: Revenue (eur)". No description, no synonym.

So the same names are typed in three places (engine, validator, prompt), and a model gets no word on what a measure means.

## Goal

One file, written by a data team:

```yaml
# measures.yaml
version: 1
table: orders              # or sql: select ... from ...
time_column: date
dimensions:
  - name: country
    label: Country
    synonyms: [nation, market]
  - name: channel
    description: Where the order was placed: Web, Store or Marketplace.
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

And a server of ten lines:

```python
from bi_components import answer_batch, load_measures

model = load_measures("measures.yaml")
engine = model.duckdb(connection)            # any DuckDB connection with the table
answer_batch(body, lambda spec: engine.query(spec, row_level_filters=rights(user)))

model.dictionary      # {"metrics": [...], "dimensions": [...], "attributes": [...], "synonyms": {...}}
model.prompt_text()   # the text a model reads
```

## Design

### 1. The format, its loader and its checks

- YAML or JSON, the same structure. The Python package keeps no required dependency: JSON always, YAML when PyYAML is installed (`pip install "bi-components[yaml]"`, a new extra in `python/pyproject.toml`), with a clear error otherwise.
- One file is one model: one `table` (a name) or `sql` (a `select`), one `time_column`, `dimensions`, `measures`, `params`. Joins are written in `sql`. A server may load several files; every name of a query must belong to one model, or the query is refused ("revenue and sessions come from two models").
- A dimension: `name` (an identifier), `sql` (defaults to the name), `label`, `description`, `synonyms`, `attribute_of`.
- A measure: `name`, `sql` (an aggregate, or references `{other}` to measures of the file), `filter` (an SQL condition, compiled as `agg(...) filter (where ...)`; not on a derived measure), `label`, `format` (`eur`, `pct`, `int`, `dec`, or a spreadsheet pattern, as `format` of a key figure), `description`, `synonyms`.
- `params`: the `param-*` and options a server understands, each with a `type` (`boolean`, `string`, `number`, or a list of values) and a `where` applied when set. This replaces `PARAMS` and the `exclude_discounts` code of the example.
- The file is trusted: its SQL goes in the query as written. What comes from a page never does: names are looked up, values are parameters.
- `load_measures` checks the file and refuses it with every error at once: unknown keys, a name that is not an identifier or is used twice (measures, dimensions and params share one namespace, as the columns of an answer do), a reference `{x}` to no measure, a cycle, a `filter` on a derived measure, an `attribute_of` that names no dimension, an unknown `format`.
- A new module `python/src/bi_components/measures.py`, exported in `__init__.py`.

### 2. The engine: DuckDB first

`Model.duckdb(connection)` returns an engine whose `query(spec, row_level_filters=None)` answers every semantic query of `docs/guides/query-engine.md`, as `SemanticEngine.query` does today: `validate_spec` (with the comparisons, the time column and a `sanitize_params` built from `params`), names looked up in the model, `restrict_filters`, then SQL with every value as a parameter. It covers: a key figure, rows by dimensions, `breakdown-by`, attributes, a time series (`date_granularity`, `meta.time_col`), a comparison (`yoy`, `mom`, `prev_period`, `meta.comparisons` and `<metric>_prev`), sort, limit, the values of a dimension (no metric), the total row of a table (a query with no dimension). `meta.formats` and `meta.labels` come from the file, for dimensions too.

A derived measure is expanded in place: `{revenue} / nullif({orders}, 0)` becomes `(sum(revenue)) / nullif((count(*)), 0)`, so it is computed on the whole group, never as a sum of ratios. A comparison works on derived measures with no extra code, since the expansion happens in each half.

Move the example to it: `semantic_engine.py` becomes `measures.yaml` plus the derived `discount` column and the named query `category_mix`, in about 40 lines. The answers must stay the same: `docs/examples/playground/test_playground.py` already compares the two playground servers, keep it green.

### 3. The validator and the text for a model

- `src/measures.js`, pure: `measuresDictionary(model)` and `measuresText(model)`, on the parsed JSON. The JavaScript side reads JSON only (no YAML parser: no new runtime dependency); `python -m bi_components measures measures.yaml --json` writes the JSON of a YAML file.
- `npx bi-components validate dashboard.html --measures measures.json`: the dictionary from the file. `--dictionary` stays.
- `validateDashboard` accepts `dictionary.synonyms` (`{ turnover: "revenue" }`): `measure="turnover"` then says `Did you mean "revenue"?` before trying the closest spelling (`checkNames` in `src/validate.js`). Document the new key in `docs/guides/api.md`.
- `measuresText` and `Model.prompt_text()` write the same text: one line per measure (`- revenue: Revenue, eur. Revenue of the orders, tax included, before discounts. Also: sales, turnover.`), one per dimension, the attributes with their dimension, the time column, the params. The same cases in `tests/fixtures/measures.json`, read by both test suites, as `tests/fixtures/compile_sql.json` already is.
- `system_prompt.md` gets one placeholder `{{dictionary}}` instead of `{{metrics}}` and `{{dimensions}}`; `playground.py` fills it with `prompt_text()`. With [item 1](11-signatures.md), the text names the attributes of the new signatures (`measure` as a list).

### 4. Other databases: a spike first

The engine writes DuckDB SQL; the measures of the file are written in the database's own dialect. Translating the whole statement with `sqlglot.transpile(sql, read="duckdb", write=dialect)`, as `docs/guides/python.md` suggests for `compile_sql`, would read the author's BigQuery SQL as DuckDB. The likely shape: `Model.compile(spec, dialect="bigquery")` builds the statement with sqlglot's expression builder, parses each `sql` of the file with `dialect`, and writes with `dialect`; sqlglot is an optional extra. Write the finding (date truncation, intervals, `filter (where)` turned into `case when`, parameter style per driver) in the pull request, with compile-only tests for BigQuery, Postgres and Snowflake, before any code is merged.

## Files

| File | Change |
|---|---|
| `python/src/bi_components/measures.py` | New: `load_measures`, `Model`, the DuckDB engine |
| `python/src/bi_components/__init__.py`, `__main__.py` | Exports; the `measures` command |
| `python/pyproject.toml` | Extras `yaml` (and `sqlglot` in part 4) |
| `python/tests/test_measures.py` | Loader errors, every kind of query on the playground data, derived measures, filters, params, rights |
| `src/measures.js` | New, pure: dictionary and text |
| `src/validate.js`, `bin/bi-components.mjs` | `dictionary.synonyms`, `--measures` |
| `tests/measures.test.mjs`, `tests/fixtures/measures.json`, `tests/validate.test.mjs` | Shared cases; a synonym suggested |
| `docs/examples/playground/core/measures.yaml`, `semantic_engine.py`, `playground.py`, `system_prompt.md` | The example on the file |
| `docs/guides/measures.md` | New page under "Go further": the format, a server in ten lines, the validator, the prompt |
| `docs/guides/python.md`, `query-engine.md`, `backend.md`, `generative-ai.md` | A link, and "Four examples, one engine" points at the file |
| `CHANGELOG.md` | One entry under "Added" |

## Out of scope

- Named measures in a static page (DuckDB-WASM reading the file). Possible later with a JavaScript port of the engine.
- Joins declared between models, window functions, quantiles, measures with their own time comparison.
- Reading dbt MetricFlow, Cube, LookML or Rill files. A converter can be written once the format holds.
- A JSON Schema of the file for editors.

## Done when

- The four Python examples run on `measures.yaml`, with the same answers as before.
- Adding a measure is one entry in the file: the engine answers it, the validator knows it, the model reads its description.
- `measure="turnover"` in a dashboard gets "Did you mean revenue?" from the validator.
- A file with a cycle or an unknown reference is refused at load, with every error listed.

## Rules of the repository

Read `CONTRIBUTING.md` first. What matters most for this task:

- Vanilla ES modules in `src/`, no build step needed to run them, no new runtime dependency. `npm run build` (esbuild, `scripts/build.mjs`) only bundles `src/` into `dist/`.
- A component never builds SQL and never imports a connector. It turns its attributes into a query (`buildQuerySpec` in `src/query_spec.js`), asks `window.dashboard.query(spec)`, and draws `{ rows, meta }`. Keep it that way.
- The same dashboard must work in the three setups: a static page (DuckDB-WASM, `src/connectors/duckdb-wasm.js`), your backend (`<source-api>`, `src/connectors/http-api.js`) and the sandbox (`embedDashboard`, `src/connectors/host-bridge.js` and `iframe-bridge.js`).
- A field added to the query must be accepted by `sanitizeSpec` in `src/connectors/host-bridge.js`, which builds a clean copy and drops what it does not know. Anything that touches the sandboxed frame or the validation of its queries must say which threat it addresses.
- Use the attribute names of [item 1](11-signatures.md) if it is merged; otherwise the current ones.
- Code that can be tested without a browser goes in a pure module (no DOM, no CDN import), as `src/query_spec.js` and `src/format.js` do. `src/components/echarts.js` imports ECharts from a CDN and cannot be imported in Node.
- A change in behaviour comes with a test and a line in `CHANGELOG.md`, under the section of the next version, at the top of `CHANGELOG.md`.
- Documentation is in English, in short plain sentences. Every tag and attribute is listed in `docs/components.md`.

Checks to run before you finish:

```bash
npm test
```

```bash
npm install && npm install --no-save playwright && npx playwright install chromium && npm run test:e2e
```

```bash
pip install mkdocs-material mkdocs-redirects && mkdocs build --strict
```

```bash
npm ci && npm run build && pip install -r docs/examples/playground/servers/fastapi/requirements.txt -r docs/examples/playground/servers/streamlit/requirements.txt httpx pyyaml && python3 -m unittest discover python/tests && python3 -m unittest docs/examples/playground/test_playground.py
```

[Back to the list](second-ten.md)
