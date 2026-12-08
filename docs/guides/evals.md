# Evaluations

Does a model write the right dashboard for the questions of your users? `npx bi-components eval` measures it on a set of questions, and gives one table per model:

``` bash
npx bi-components eval evals/public --command "./ask-my-model.sh" --model my-model --out results/
```

``` text
### my-model on public

| | Cases | Valid | Correct | Correctness | Rendered with no error | Prompt tokens | Answer tokens |
|---|---:|---:|---:|---:|---:|---:|---:|
| All | 52 | ... | ... | ... | ... | 3853 | ... |
| EN | 37 | ... |
| FR | 15 | ... |
| hard | 17 | ... |

| Case | Valid | Correctness | Missed |
|---|---|---:|---|
| en-12 | yes | 0.50 | revenue by country sort revenue desc limit 5 [sort, limit] |
```

`evals/public` is a set of 52 questions in the repository (not in the npm package): [the public set](#the-public-set).

For each question, the runner:

1. gives the model the **system prompt** of the set and the question, and takes the HTML of its answer;
2. checks it with the **validator** (`validateDashboard`, in the sandbox setup, with the dictionary of the set);
3. **renders** it in headless Chromium, in a sandboxed frame made by `embedDashboard`, whose queries DuckDB answers on the data of the set;
4. collects the **queries** the dashboard sends, and compares them with those a right answer sends.

A case is checked on the queries, never on the HTML: two dashboards that ask the engine the same thing are the same answer, whatever their tags. Three figures per case:

| Figure | What it says |
|---|---|
| **Valid** | The validator found no error. |
| **Correctness** | The share of the expected queries the dashboard sent, from 0 to 1. A query that matches half the fields of an expected one counts for half, if it asks the right measures: a wrong figure in the right shape counts for nothing. **Correct** is a case at 1. |
| **Cost** | The characters of the prompt and of the answer, and an estimate of their tokens (characters / 4, the same for every model). |

"Rendered with no error" counts the dashboards whose queries the engine all answered and whose components show no error.

## Plug your model

No provider is built in, and no key is needed by the library. Three ways to get the answers:

| Option | What the runner does |
|---|---|
| `--answers <dir>` | Reads `<dir>/<case id>.html`: answers recorded earlier. The HTML alone, or the whole answer of the model (its `` ```html `` block is taken). |
| `--command "<shell command>"` | Runs the command once per case, the prompt on its standard input (the system prompt, a line `---`, the question), and reads the answer on its standard output. |
| `--hook <file.mjs>` | Calls the default export of the module: `async ({ system, question, testCase, model }) => answer`. |

The command also gets `BIC_EVAL_SYSTEM_FILE` (a file with the system prompt), `BIC_EVAL_QUESTION`, `BIC_EVAL_CASE` and `BIC_EVAL_MODEL` in its environment, for a client that takes the system prompt apart. With the [`llm`](https://llm.datasette.io/) command line, for instance:

``` bash
npx bi-components eval evals/public --model gpt-x \
  --command 'llm -m gpt-x -s "$(cat "$BIC_EVAL_SYSTEM_FILE")" "$BIC_EVAL_QUESTION"' \
  --save-answers answers/gpt-x --out results/
```

A hook with the SDK of your provider, as a sketch (the call differs from one SDK to another):

``` js
// ask.mjs
import Client from 'your-provider-sdk';
const client = new Client();

export default async ({ system, question, model }) => {
  const reply = await client.messages.create({ model, system, messages: [{ role: 'user', content: question }], max_tokens: 4000 });
  return reply.text;
};
```

`--save-answers <dir>` keeps the answers: `--answers <dir>` scores them again later, without the model, after a change of the grammar or of the validator.

Rendering needs Playwright and DuckDB-WASM, which `bi-components` does not install:

``` bash
npm install --no-save playwright @duckdb/duckdb-wasm
npx playwright install chromium
```

`--no-render` skips the browser: validity and cost only.

| Other options | |
|---|---|
| `--out <dir>` | Writes `<model>.md` (the table) and `<model>.json` (every case: its errors, the expected queries missed, the queries sent) |
| `--json` | Prints the JSON instead of the table |
| `--only <text>` | The cases whose id contains the text |
| `--engine <url>` | Your own engine answers the queries instead of DuckDB: one `POST { "queries": { id: query } }` per query, the protocol of [`<source-api>`](backend.md) |
| `--baseline <file.json>` | An earlier `<model>.json` of the same answers: exits with 1 when a case that was valid is not anymore |
| `--print-prompt` | Prints the system prompt of the set |

## A set of cases

A folder with a `suite.json`, a prompt, and the cases:

```
evals/public/
├── suite.json     the dictionary, the data, the day of the questions
├── prompt.md      the system prompt, with placeholders
└── cases.json     a list of cases (or cases/*.json, one case per file)
```

``` json
{
  "name": "public",
  "prompt": "prompt.md",
  "measures": "../../docs/examples/data/measures.json",
  "data": { "orders": "../../docs/examples/data/orders.csv" },
  "today": "2026-12-01",
  "data_range": ["2025-06-01", "2026-11-30"],
  "setup": "sandbox",
  "state": { "dateRange": null }
}
```

| Key | |
|---|---|
| `prompt` | The system prompt. `{{reference}}` becomes the reference of the components ([`components-reference.txt`](generative-ai.md#the-system-prompt)) without what an engine of named measures and a sandboxed frame refuse (`table`, `where`, the sources, `<url-state>`), `{{dictionary}}` the text of the file of measures ([`measuresText`](measures.md#the-text-for-a-model)), `{{today}}` the day below. |
| `measures` | A [file of measures](measures.md), in JSON: the dictionary given to the model and to the validator, and what DuckDB answers. A case can give its own with `"measures": "other.json"`. |
| `data` | The tables DuckDB reads (CSV, Parquet), by name. Not needed with `engine`. |
| `engine` | The address of your engine, as `--engine`. |
| `today` | The day of the questions: "last month" and the presets of `<period-filter>` count from it. The browser's clock is set to it. |
| `data_range` | The first and last days of the data: two periods are the same when they cover the same days of data (`2026-01-01..2026-12-31` and `2026-01-01..2026-11-30` when the data ends on 30 November). |
| `setup`, `state` | The setup of the validator (`sandbox` by default), and the state given to `embedDashboard` (`dateRange: null`: all the data). |

## A case

``` json
{
  "id": "en-26",
  "lang": "en",
  "level": "hard",
  "question": "Top 3 categories by revenue in Germany",
  "expect": { "queries": [
    { "measures": ["revenue"], "dimensions": ["category"], "filters": { "country": "Germany" },
      "sort": "revenue desc", "limit": 3 }
  ] }
}
```

`expect.queries` lists the queries a right dashboard sends. Each is matched with the query of the page that matches it best. Its fields:

| Field | Matches when the query of the page... |
|---|---|
| `measures` | asks for every measure given (a table may show more) |
| `dimensions` | splits by exactly these dimensions, in any order: `by`, `breakdown-by`, the rows of a table. `[]` for none |
| `time` | has this time grain (`month`...), `null` for none |
| `comparison` | compares with `year`, `month` or `previous` (or `yoy`, `mom`, `prev_period`) |
| `period` | covers this period: `"2026-07-01..2026-09-30"`, `null` for all the data |
| `filters` | filters each dimension given on these values: `{ "country": "France" }`, `{ "category": ["Glasses", "Sunglasses"] }`; `null` for no filter |
| `filtered` | filters these dimensions, whatever the values: `["store"]` |
| `sort`, `limit` | sorts on this (`"revenue desc"`; `"revenue"` is descending), keeps this many rows |
| `params` | carries these params: `{ "returning_only": true }` |
| `bins` | cuts a dimension into bins of this width: `{ "order_amount": 50 }` |

A question can have several right answers. A list is "one of": `"time": ["month", "week"]`. For answers that differ in more than one field, `anyOf`:

``` json
{ "anyOf": [
    { "measures": ["revenue"], "params": { "returning_only": true } },
    { "measures": ["revenue"], "filters": { "customer_type": "Returning" } }
  ], "label": "revenue of returning customers" }
```

To write the expected queries of a new case, write a right dashboard for it, run it with `--json`, and read `sent`: the queries the page sent, in the words of the cases.

``` bash
npx bi-components eval evals/public --answers my-answers --only en-26 --json
```

## The public set

`evals/public` has 52 questions on the sample orders of this site (`docs/examples/data`): 37 in English and 15 in French, from one key figure ("What was our total revenue?") to a comparison with last year, a top N, a period, two filters and a breakdown over time ("Monthly orders from new customers in 2026, compared with the year before"). Two ask for a layout: three tabs (`en-36`) and two charts side by side (`en-37`).

`evals/answers/reference-run` has an answer for each. **They were written by an agent given only the system prompt of the set** (`--print-prompt`), as a model would be, without the code of the library or the expected queries. The same agent wrote the cases, so they are a baseline that checks the set and the runner, not a benchmark of a model: every one of them is valid and correct. A real model is measured with `--command` or `--hook`.

`evals/answers/blind-run` is a second baseline: another agent got only the system prompt and the first 50 questions, wrote the 50 dashboards in one go, and never saw the cases, the code or a validator. All 50 are valid, 49 send every expected query (`evals/results/blind-run.md`). The one miss, `en-34`, adds a breakdown by category to "revenue by country for Glasses and Sunglasses", a fair answer that the case does not accept yet. Both baselines come from the same kind of agent: the set needs runs of other models, with `--command` or `--hook`, to say more.

Both were written with the prompt of 1.7.0, about 4,760 tokens. Since 1.8.0 the reference in the prompt leaves out what the engine of the set and its sandbox refuse (`table`, `where`, the sources, `<url-state>`), and the prompt is about 3,770 tokens: the answers are replayed with it, not written again. `<tab-group>` and the line on the layout added about 90 tokens (3,853), with the answers of `en-36` and `en-37`; `evals/results/blind-run.md` is the run of the first 50 cases, before them.

``` text
| | Cases | Valid | Correct | Correctness | Rendered with no error | Prompt tokens | Answer tokens |
|---|---:|---:|---:|---:|---:|---:|---:|
| All | 52 | 52 (100 %) | 52 (100 %) | 1.00 | 52 | 3853 | 59 |
```

The continuous integration of the repository runs the public set on these answers on each pull request, and fails when an answer that was valid in `evals/results/reference-run.json` is not anymore: a change of the grammar or of the validator broke what a model wrote. When such a change is wanted, update the answers and the results:

``` bash
npx bi-components eval evals/public --answers evals/answers/reference-run --model reference-run --out evals/results
```

### Views

`evals/explore` holds ten cases for an engine that takes [views](sandbox.md#views-written-by-the-model): five questions only a view answers (the two best categories of each country, the revenue per head of each region, a 4-week moving average, the share of each channel in its country, the discounts by region), and five dashboards whose view the server must refuse (a `DELETE`, a table outside the list, a table function, two statements, a system function), each with the code it expects. `bi-components eval` does not run views yet: the playground scores the set, in Python (`ExplorationEvalsTest` of `docs/examples/playground/test_playground.py`, with sqlglot and DuckDB). An answer passes the validator with the views of the engine, and each view must give the rows of the reference query of its case: the execution accuracy of text-to-SQL, whatever SQL the model wrote.

## A set of your own questions

The questions of your users say more than any public set. [Observability](observability.md#from-a-logged-question-to-an-evaluation-case) shows how to log them, and its script turns the logged events into cases of this format, anonymised:

``` bash
python docs/examples/streamlit-basic/events_to_cases.py events.jsonl my-set/cases/ --names names.txt
```

Then add a `suite.json` with your file of measures, your prompt and the address of your engine (`engine`), or a copy of your data. Keep the set with you: it holds the questions of your company.

Read each case before you keep it: the expected queries are those of a dashboard that worked, not always the best answer. Add `anyOf` where another answer is right too.
