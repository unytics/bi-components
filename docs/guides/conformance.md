# Test your engine

Start your engine, then:

``` bash
npx bi-components test-engine http://localhost:8000/api/queries
```

```
pass  capabilities            modes semantic; 6 measures, 5 dimensions
pass  key-figure              revenue = 1121103.01
pass  rows-by-dimension       5 values of country
pass  time-series             18 months, 2025-06-01 to 2026-11-01
pass  comparison              prev_period on 2026-10-01 to 2026-10-31: 5 variations checked
FAIL  sort-and-limit          sorted descending, limit 3: 5 rows, more than the limit
pass  dimension-values        5 values of country
pass  totals                  revenue = 1121103.01, orders = 3836
pass  filter                  country = "Belgium": revenue = 93248.52
pass  unknown-name            "Unknown metrics: bic_conformance_unknown"
pass  failing-query-in-batch  one answer with rows, one { "error" }
http://localhost:8000/api/queries: 10 passed, 1 failed, 0 skipped
```

The command sends the queries the components send, to the address of your [`<source-api>`](query-engine.md) endpoint, one `POST` per case: `{ "queries": { id: query } }`. It checks each answer against [the contract](contract.md), and against what must hold on any data. It never expects a value: run it on your own data, in development or against a staging server.

The exit code is 1 when a case fails: put it in your continuous integration. Node 18 or later, no install: `npx` takes the command from the npm package.

## Options

| Option | |
|---|---|
| `--header "Authorization: Bearer ..."` | A header of every request. Repeat it for several. |
| `--body '{"profile": "manager"}'` | Fields sent next to `queries`, as the `body` attribute of `<source-api>` does. JSON, or `@file.json`. |
| `--capabilities capabilities.json` | For an engine that does not answer `{ "mode": "capabilities" }`: what it accepts, written by hand. |
| `--measure margin`, `--dimension store` | The names of the cases, instead of the first measure and the first dimension of the capabilities. |
| `--comparison yoy` | The comparison of the case `comparison`, instead of `prev_period`, `yoy` or `mom`, in this order. |
| `--timeout 60` | Seconds to wait for each request (30). |
| `--json` | `{ ok, url, capabilities, names, results: [{ id, title, status, reason }] }`, for a script. |

## Names, and what is skipped

The first query asks what your engine accepts: `{ "mode": "capabilities" }`, see [Capabilities](contract.md#capabilities). The cases take their names from the answer: the first measure of `dictionary.measures`, a second one for the totals, the first dimension that is not an attribute. Choose others with `--measure` and `--dimension`: a measure whose sum makes sense and a dimension with a few values give the clearest results.

A case that needs what your engine does not claim is skipped, with the reason:

- no answer to the capabilities, and no `--capabilities`: every case is skipped, since none has a name to ask for;
- no `semantic` in `modes`: every case is skipped (they are semantic queries; `table` and `named` are not tested);
- no measure, or no dimension, in the dictionary: the cases that need one;
- no comparison in `comparisons`: the case `comparison`. The time series is still asked: if your engine refuses it, it is skipped; if it answers, it is checked.

A skipped case is not a failure.

## What each case checks

Every answer must follow [`answer.schema.json`](contract.md), and every batch must have one answer per id. Measures are numbers or `null`.

| Case | Query | Checks |
|---|---|---|
| `capabilities` | `{ "mode": "capabilities" }` | The answer is `{ "capabilities": { "contract": "1", "modes": [...] } }` of the right shape. Skipped when the engine answers `{ "error" }`: the query is optional. |
| `key-figure` | `metrics: [m]` | One row, with `m`. |
| `rows-by-dimension` | `metrics: [m], dimensions: [d]` | At least one row; each with `d` and `m`; one row per value of `d`. |
| `time-series` | `metrics: [m], date_granularity: "month"` | `meta.time_col` names the column of the periods; each holds the first day of a month (`"2026-03-01"`), once, in ascending order: a sparkline draws the rows in the order of the answer. |
| `comparison` | `metrics: [m], dimensions: [d], date_range, period_comparison_method` | `meta.comparisons[m]` names a column every row has (usually `m_prev`). `m` is the same as without the comparison. When `m_variation` is there, it is `(m - m_prev) / abs(m_prev)` (or divided by `m_prev`), and `null` when `m_prev` is `null` or 0. The period is the month before the last one of the time series. |
| `sort-and-limit` | `sort_by: m`, descending then ascending, a `limit` smaller than the number of values | At most `limit` rows, as many as the rows by dimension allow; sorted, nulls last; the largest (then the smallest) values of the rows by dimension. |
| `dimension-values` | `metrics: [], dimensions: [d]`, as `<value-filter>` asks | One row per value; every value of the rows by dimension is there. |
| `totals` | `metrics: [m, m2]`, no dimension: the total row of `<data-table totals>` | One row, with every measure. |
| `filter` | `metrics: [m], filters: { d: v }`, `v` a value of the rows by dimension | One row, and `m` is the one of the row `v` in the rows by dimension. |
| `unknown-name` | `metrics: ["bic_conformance_unknown"]` | `{ "error": "..." }`: a message that names it, under 500 characters, not a stack trace. It is shown where the chart would be. |
| `failing-query-in-batch` | A key figure and a query on an unknown dimension, in one request | The first has its rows, the second its `{ "error" }`. One query that fails must not fail the request. |

Numbers that two queries compute are compared with a tolerance of one in a million: a sum computed in another order may change its last digits.

## Without the command line

The cases are a module with no dependency, `bi-components/src/conformance.js`, that runs in Node and in a page. Give it a function that answers a batch:

``` js
import { testEngine, httpEngine, functionEngine } from 'bi-components/src/conformance.js';
import schema from 'bi-components/schema/answer.schema.json' with { type: 'json' };

// An endpoint of <source-api>
const report = await testEngine(httpEngine('http://localhost:8000/api/queries', { headers: { authorization: 'Bearer ...' } }), { schema });

// A function of one query, such as the resolveQuery of embedDashboard: what it throws is the error
const report2 = await testEngine(functionEngine(resolveQuery), { schema });

report.ok;       // false when a case fails
report.results;  // [{ id, title, status: 'pass' | 'fail' | 'skip', reason }]
```

A connector built on [the layer of the engines](engines.md) is tested the same way: serve it behind an endpoint, then run the command.

The repository runs the same cases on its two engines at each change: the Python engine of a file of measures (`python/tests/test_conformance.py`) and the engine of the browser, on DuckDB-WASM (`tests/e2e/run.mjs`), on the orders of the examples.
