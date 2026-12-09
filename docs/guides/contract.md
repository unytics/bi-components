# The contract

[Your metrics engine](query-engine.md) explains what a tag asks and what your engine answers. The same contract is also two files, [JSON Schema](https://json-schema.org/) 2020-12:

| File | What it describes |
|---|---|
| [`query-spec.schema.json`](https://unytics.io/bi-components/schema/query-spec.schema.json) | A query: the modes `semantic`, `table`, `named` and `capabilities`, filters and their conditions, the period, comparisons, bins, params, sort and limit. `#/$defs/batch` is the body of a request of `<source-api>`. |
| [`answer.schema.json`](https://unytics.io/bi-components/schema/answer.schema.json) | An answer: `rows` and `meta` (formats, labels, time column, comparisons, bins), an error, or the capabilities of the engine. `#/$defs/batch` is the answer to a request of `<source-api>`. |

They are published with the packages too: `bi-components/schema/query-spec.schema.json` in npm, `bi_components.contract.schema("query-spec")` in Python.

Use them to test your engine. In Python:

``` python
import jsonschema
from bi_components.contract import schema

answer = engine.query({"mode": "semantic", "metrics": ["revenue"], "dimensions": ["country"]})
jsonschema.validate(answer, schema("answer"))
```

In JavaScript, with [Ajv](https://ajv.js.org/):

``` js
import Ajv2020 from 'ajv/dist/2020.js';
import querySchema from 'bi-components/schema/query-spec.schema.json' with { type: 'json' };

const validQuery = new Ajv2020().compile(querySchema);
validQuery({ mode: 'semantic', metrics: ['revenue'], limit: 0 });  // false: a limit is 1 or more
```

To run the queries of the components against your engine and check every answer, use the conformance suite: `npx bi-components test-engine <url>`, see [Test your engine](conformance.md). For a semantic layer that answers simple queries only, [the layer of the engines](engines.md) answers the rest of the contract: comparisons, histograms, the order.

The schemas say what is accepted **as written**. The checks of the library (`sanitizeSpec`, `validate_spec`) are more lenient: they repair what they can, such as a limit written as text, and drop unknown fields. A query that follows the schema is one they keep as it is. What a schema cannot say stays in [the guide](query-engine.md): which names exist, what a comparison means, the rights of the viewer.

**Versions.** Both files follow contract `"1"`: `#/$defs/contract` holds it, and an engine says the one it follows in its capabilities. A new optional field keeps the version. A field removed or changed in a way an engine or a page would notice gives a new version, said in the changelog.

## Capabilities

An engine may answer one more query, `{ "mode": "capabilities" }`, with what it accepts:

``` json
{
  "capabilities": {
    "contract": "1",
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
| `contract` | `"1"` | Required. |
| `modes` | Some of `semantic`, `table`, `named` | Required. A tag that needs another mode is an error of the validator: no `table="..."` for an engine that refuses SQL expressions. |
| `comparisons` | Names, or `{ name, label, description }` | The values of `period_comparison_method` it knows: `compare="previous"` sends `prev_period`, and is an error if it is not in the list. |
| `dialect` | `duckdb`, `bigquery`, `snowflake`... | The SQL of the expressions of `table` mode. |
| `dictionary` | `{ measures, dimensions }`, as in [a file of measures](measures.md), without SQL | The names the validator checks, and suggests from synonyms. |
| `params` | `{ name: { type, label, description } }` | The `param-*` attributes it reads. Another one is an error. |
| `tables` | `{ table: [columns] }` | The tables and columns of `table` mode, checked as `validateDashboard(html, { tables })` does. |

Everything but `contract` and `modes` can be left out, and what is left out is not checked. The query is optional: **an engine that does not answer it keeps working**. It refuses the mode as any unknown one, and nothing more is checked.

### Answering it

The engines of the library answer it: `load_measures(...).duckdb(connection)` and `combine_engines` in Python, and the engine in the browser with `<source-table measures-file="...">` (which also accepts `table` and `named`, in the dialect of DuckDB). Their `dictionary` and `params` come from the file of measures, never its SQL nor its `where`.

For an engine of your own, give what it accepts to `answer_batch`. It answers `{"mode": "capabilities"}` and sends the other queries to `resolve`:

``` python
from bi_components import answer_batch, capabilities

CAPABILITIES = capabilities(
    modes=["semantic"],
    comparisons=["yoy", {"name": "comparable_445", "label": "Comparable period (4-4-5 calendar)"}],
    dictionary={"measures": [{"name": "revenue", "format": "eur"}], "dimensions": [{"name": "store"}]},
    params={"calendar": {"type": ["gregorian", "retail_445"]}},
)

@app.post("/api/queries")
def queries(body: dict):
    return answer_batch(body, resolve, capabilities=CAPABILITIES)
```

`capabilities(...)` checks the shape and adds `contract`. A `resolve` may also return `{"capabilities": ...}` itself. In a Host, `resolveQuery` returns the same object for `{ mode: 'capabilities' }`.

### Reading it

`fetchCapabilities` asks once, and gives `null` for an engine that does not answer (an error, an answer without capabilities, no answer in 10 seconds):

``` js
import { embedDashboard, fetchCapabilities, validateDashboard } from 'https://cdn.jsdelivr.net/npm/bi-components@1.10.0/dist/bi-components-host.js';

const capabilities = await fetchCapabilities(resolveQuery);  // or the address of a <source-api> endpoint:
// await fetchCapabilities('/api/queries', { headers: { authorization: `Bearer ${token}` } });

const { ok, errors } = validateDashboard(html, { setup: 'sandbox', capabilities });
```

With an address, it sends one request of `<source-api>`: `{ ...body, "queries": { "capabilities": { "mode": "capabilities" } } }`. Capabilities of a wrong shape throw a `TypeError`: that is a bug of the engine, not an old engine.

`validateDashboard` then reports, with the line and a fix:

- `mode-not-accepted`: a tag with `table` for an engine without `table`, or a measure or a `<value-filter>` without `choices` for an engine without `semantic`;
- `comparison-not-accepted`: a `compare` or a choice of `<option-filter option="period_comparison_method">` the engine does not know;
- `unknown-param`: a `param-*` the engine does not read;
- `unknown-measure`, `unknown-dimension`: a name outside its dictionary, as with the `dictionary` option. A `dictionary` or `tables` given next to `capabilities` wins.

Named queries come from scripts, which the validator does not read. From the command line, save the answer in a file: `npx bi-components validate dashboard.html --capabilities capabilities.json`.

Give the same capabilities to the prompt of a model, so it is never told about a mode or a comparison the engine refuses: the dictionary with labels and descriptions is what [`measuresText`](measures.md) writes for a file of measures.

## What an engine may customise

The tags carry names and values; what they mean is the engine's. Without any change to the library:

- **Comparable periods.** `period_comparison_method` is a name, and the engine says which ones it answers in `comparisons`. Besides those of the components (below), list your own with a label, and offer them in the page: `<option-filter option="period_comparison_method" choices="year:Last year, comparable_445:Comparable period">`, or `compare="comparable_445"` on a card. The components only send the name: your backend computes the period and answers `<metric>_prev` (and `<metric>_variation` if you compute it), named in `meta.comparisons`, as for the others. With capabilities, the validator reports a name the engine does not declare (`comparison-not-accepted`).
- **Calendars and other rules, through `params`.** `<score-card measure="revenue" param-calendar="retail_445">` sends `params: { "calendar": "retail_445" }`: weeks, fiscal years, the comparable stores. List them in `params` of the capabilities. In a sandbox, `sanitizeParams` decides which ones reach `resolveQuery`.
- **Variables.** The Host gives `variables` (`embedDashboard(container, { state: { variables: { locale: 'fr', region: 'emea' } } })`): who is looking, and how. They never travel in a query written by the page. Your `resolveQuery` reads them from `dashboard.state.variables` and passes them to the engine, as it does with the rights of the session.
- **Options.** A switch of the page, `<option-filter option="exclude_discounts" type="toggle">`, is not part of a query: send `dashboard.state.options` (or `body` of `<source-api>`) next to it, see [Your own parameters](query-engine.md#your-own-parameters). The engine of a file of measures applies those named in its `params`.
- **Formats and labels.** `meta.formats` and `meta.labels` of each answer, or `format` and `label` in the dictionary: the display follows your definitions.

## Comparison methods

Four methods have one definition, in JavaScript ([`src/connectors/comparisons.js`](https://github.com/unytics/bi-components/blob/main/src/connectors/comparisons.js), `comparisonRange`) and in Python (`bi_components.comparisons.comparison_range`), checked on the same cases ([`tests/fixtures/comparison_ranges.json`](https://github.com/unytics/bi-components/blob/main/tests/fixtures/comparison_ranges.json)). `<source-cube>`, `<source-supabase>`, the Cube, MetricFlow and dbt Semantic Layer engines of the package use them, through [the layer of the engines](engines.md); your engine may too.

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

## Not in the contract

The static page also uses two queries of its own, `{ "mode": "tables" }` and `{ "mode": "describe", "table": ... }`, which `<tables-list>`, `<table-columns>` and `<bar-chart-grid>` send to DuckDB in the browser. A server does not need to answer them.
