# Evaluations and observability

The guide: [Evaluations](../guides/evals.md). This page holds the detail.

Two ways to know whether a model writes the right dashboards. [Evaluations](#evaluations) measure a model and a prompt on a set of questions, before you ship. [Observability](#observability) logs what happens around your dashboards once they are used: which questions people ask, which queries your engine refuses, how long the first figure takes. Real questions then become [evaluation cases](#from-a-logged-question-to-an-evaluation-case).

## Evaluations

`npx bi-components eval` runs a set of questions through a model, and gives one table per model:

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

`evals/public` is a set of 60 questions in the repository (not in the npm package): [the public set](#the-public-set).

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

### Plug your model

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

Rendering needs Playwright and DuckDB-WASM, which `bi-components` does not install: `npm install --no-save playwright @duckdb/duckdb-wasm`, then `npx playwright install chromium`. `--no-render` skips the browser: validity and cost only.

| Other options | |
|---|---|
| `--out <dir>` | Writes `<model>.md` (the table) and `<model>.json` (every case: its errors, the expected queries missed, the queries sent) |
| `--json` | Prints the JSON instead of the table |
| `--only <text>` | The cases whose id contains the text |
| `--engine <url>` | Your own engine answers the queries instead of DuckDB: one `POST { "queries": { id: query } }` per query, the protocol of [`<source-api>`](../guides/your-server.md) |
| `--baseline <file.json>` | An earlier `<model>.json` of the same answers: exits with 1 when a case that was valid is not anymore |
| `--print-prompt` | Prints the system prompt of the set |

### A set of cases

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
| `prompt` | The system prompt. `{{reference}}` becomes the reference of the components ([`components-reference.txt`](generative-ai.md#the-system-prompt)) without what an engine of named measures and a sandboxed frame refuse (`table`, `where`, the sources, `<url-state>`), `{{dictionary}}` the text of the file of measures ([`measuresText`](../guides/measures-and-sql.md#the-text-for-a-model)), `{{today}}` the day below. |
| `measures` | A [file of measures](../guides/measures-and-sql.md#a-file-of-measures), in JSON: the dictionary given to the model and to the validator, and what DuckDB answers. A case can give its own with `"measures": "other.json"`. |
| `data` | The tables DuckDB reads (CSV, Parquet), by name. Not needed with `engine`. |
| `engine` | The address of your engine, as `--engine`. |
| `today` | The day of the questions: "last month" and the presets of `<period-filter>` count from it. The browser's clock is set to it. |
| `data_range` | The first and last days of the data: two periods are the same when they cover the same days of data (`2026-01-01..2026-12-31` and `2026-01-01..2026-11-30` when the data ends on 30 November). |
| `setup`, `state` | The setup of the validator (`sandbox` by default), and the state given to `embedDashboard` (`dateRange: null`: all the data). |

### A case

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

A case about [outputs](outputs.md) (an email, a Teams card...) adds `expect.outputs`: the output tags a right dashboard declares, read from its HTML (the eval renders no output). Each scores the share of its checks that pass: the tag is there, the validator finds no error in it (a component the channel refuses...), each kind of `attach` is attached, each tag of `without` is left out of what it takes. The correctness of the case is the mean over its expected queries and outputs.

``` json
"outputs": [{ "kind": "email", "attach": ["xlsx"], "without": ["data-table"] }, { "kind": "teams" }]
```

A case that asks for a commentary adds `expect.markdown`, read from the HTML too: a `<bi-markdown>` the validator accepts, a `<bi-value>` in it for each of `values` (its `measure`, and its `compare` when given), and at most `typedFigures` figures typed by hand in its text (the warning `markdown-figure` of the validator). It is one more expected item, scored as the share of its checks that pass.

``` json
"markdown": { "values": [{ "measure": "avg_order_value", "compare": "year" }], "typedFigures": 0 }
```

To write the expected queries of a new case, write a right dashboard for it, run it with `--json`, and read `sent`: the queries the page sent, in the words of the cases.

``` bash
npx bi-components eval evals/public --answers my-answers --only en-26 --json
```

### The public set

`evals/public` has 60 questions on the sample orders of this site (`docs/examples/data`): 44 in English and 16 in French, from one key figure ("What was our total revenue?") to a comparison with last year, a top N, a period, two filters and a breakdown over time ("Monthly orders from new customers in 2026, compared with the year before"). Two ask for a layout: three tabs (`en-36`) and two charts side by side (`en-37`). Four ask for [outputs](outputs.md): a Teams card and an email with the Excel file (`en-38`), a Slack summary (`en-39`), an email without the detailed table (`en-40`), a Google Chat card (`en-41`). Four ask for a commentary, a [`<bi-markdown>`](../components.md#text) with its figures as `<bi-value>`: a weekly summary (`en-42`), two bullet points on what drove revenue (`en-43`), a Slack message with one paragraph (`en-44`), and a comment in French on the average order over a year (`fr-16`).

Two baselines check the set and the runner. They are not a benchmark of a model:

- `evals/answers/reference-run` has an answer for each case, **written by an agent given only the system prompt of the set** (`--print-prompt`), without the code of the library or the expected queries. The same agent wrote the cases: every answer is valid and correct.
- `evals/answers/blind-run`: another agent got only the system prompt and the first 50 questions, and never saw the cases, the code or a validator. All 50 are valid, 49 send every expected query (`evals/results/blind-run.md`). The one miss, `en-34`, adds a breakdown by category to "revenue by country for Glasses and Sunglasses", a fair answer that the case does not accept yet.

Both come from the same kind of agent: the set needs runs of other models, with `--command` or `--hook`, to say more. Replayed with the current prompt, about 3,850 tokens:

``` text
| | Cases | Valid | Correct | Correctness | Rendered with no error | Prompt tokens | Answer tokens |
|---|---:|---:|---:|---:|---:|---:|---:|
| All | 52 | 52 (100 %) | 52 (100 %) | 1.00 | 52 | 3853 | 59 |
```

The continuous integration of the repository runs the public set on these answers on each pull request, and fails when an answer that was valid in `evals/results/reference-run.json` is not anymore: a change of the grammar or of the validator broke what a model wrote. When such a change is wanted, update the answers and the results:

``` bash
npx bi-components eval evals/public --answers evals/answers/reference-run --model reference-run --out evals/results
```

#### Views

`evals/explore` holds ten cases for an engine that takes [views](../guides/measures-and-sql.md#views-written-by-the-model): five questions only a view answers (the two best categories of each country, the revenue per head of each region, a 4-week moving average, the share of each channel in its country, the discounts by region), and five dashboards whose view the server must refuse (a `DELETE`, a table outside the list, a table function, two statements, a system function), each with the code it expects. `bi-components eval` does not run views yet: the playground scores the set, in Python (`ExplorationEvalsTest` of `docs/examples/server/tests/test_playground.py`, with sqlglot and DuckDB). An answer passes the validator with the views of the engine, and each view must give the rows of the reference query of its case: the execution accuracy of text-to-SQL, whatever SQL the model wrote.

## Observability

One callback receives every event: `onEvent` in JavaScript, `on_event` in Python. An event is a plain object, ready for `JSON.stringify` or `json.dumps`:

``` json
{"type": "query", "time": "2026-12-08T09:15:02.120Z", "dashboard": "sales-42", "mode": "semantic",
 "measures": ["revenue"], "dimensions": ["region"], "filters": ["store_code"], "compare": "yoy",
 "date_range": ["2026-06-01", "2026-11-29"], "row_count": 12, "duration_ms": 84}
```

**An event never holds data.** No row, no value of a filter: a query is described by its names (measures, dimensions, which dimensions are filtered) and by counts.

### In a Host

``` js
const dashboard = embedDashboard(element, {
  html, resolveQuery,
  dashboardId: 'sales-42',                                    // copied into each event
  onEvent: (event) => navigator.sendBeacon('/api/events', JSON.stringify(event)),
});
```

| `type` | When | Fields besides `type`, `time`, `dashboard` |
|---|---|---|
| `load` | `load(html)` was called, or `html` given at start | `html_length` |
| `first_figure` | The first answer the dashboard draws | `duration_ms` since `load` |
| `ready` | Every component has rendered once (the moment of `onReady`) | `duration_ms` since `load` |
| `query` | A query was answered | `mode`, `measures`, `dimensions`, `filters`, `granularity`, `compare`, `date_range`, `name` (named), `table` (table mode), `row_count`, `duration_ms` |
| `query_refused` | A query was refused | The same names, `refused_by` (`'browser'`: the checks of `embedDashboard`; `'resolveQuery'`: your function or your engine), `error`, `duration_ms` |
| `runtime_error` | A script of the dashboard failed | `message`, `line` |
| `download` | The dashboard asked to save a file | `file_type`, `saved`, `error` when refused |
| `print` | `print()` of the handle | `printed`, `error` when it failed |
| `send` | **Send…** in a tab of the outputs (the `send` option) | `output_kind`, `sent` (what your function said, when it said it), `error` when refused |

`first_figure` is measured on the Host, when the first answer is sent to the frame: drawing it takes a few milliseconds more. `dashboardId` changes with `dashboard.configure({ dashboardId })`, before `load`.

Your own events go in the same stream with `dashboard.emit(type, fields)`, which adds `time` and `dashboard`: `emit('question', { text })`, `emit('validation', { ok, errors })`, `emit('correction', { reason })`. The [conversation loop](generative-ai.md#events) sends these events itself, with the same `id` as the dashboard.

An error thrown by `onEvent`, or a promise it returns that rejects, is written to the console. The dashboard goes on.

### On a page with `<source-api>`

A page of your own has no Host: its events are `bic:event` events on `document`, with the same objects as `detail`. Your server sees the queries too, with [`on_event`](#in-python).

``` js
document.addEventListener('bic:event', (event) => {
  navigator.sendBeacon('/api/events', JSON.stringify({ ...event.detail, page: location.pathname }));
});
```

They are `query`, `query_refused` (`refused_by: 'server'`, or a query that timed out), `first_figure` and `ready`. `dashboard` is `null`: add what identifies the page yourself.

### In Python

`answer_batch` calls `on_event` after each query:

``` python
@app.post("/api/queries")
def queries(body: dict, user = Depends(current_user)):
    def log(event):
        # `dashboard`: given by the page, <source-api url="/api/queries" body='{"dashboard": "sales"}'>
        logger.info(json.dumps({**event, "dashboard": body.get("dashboard"), "user": pseudonym(user.id)}))
    return answer_batch(body, resolve, on_event=log)

@app.post("/api/events")       # the bic:event of the page, sent with navigator.sendBeacon
async def browser_event(request: Request):
    event = json.loads((await request.body())[:10_000])
    if isinstance(event, dict) and event.get("type") in {"first_figure", "ready"}:  # the queries are logged above
        logger.info(json.dumps(event))
    return {}
```

`pseudonym` is yours: a keyed hash of the user, which you can count but not read back.

The events of `answer_batch` are `query` and `query_refused` (`refused_by: "engine"`). For an exception that is not a `ValueError`, `error` is "Query failed", as the browser sees it, and `exception` its class name; the detail goes to the logger `bi_components`. Whatever `on_event` raises is logged there too, and the batch goes on.

In Streamlit, `dashboard(..., on_event=log)` gets the queries from `answer_batch` and the other events from the browser (`load`, `first_figure`, `ready`, `runtime_error`, `download`, and queries refused by the browser). `dashboard` is the `key` of the element:

``` python
import json
from bi_components.streamlit import dashboard

def log(event):
    with open("events.jsonl", "a", encoding="utf-8") as file:   # or a table, your log collector
        file.write(json.dumps(event) + "\n")

dashboard(html, resolve_query=resolve, key="sales", on_event=log)
```

The events of the browser reach Python with the next rerun of the script, a quarter of a second after they happen. Without `on_event`, the browser sends none, and causes no rerun. The [Streamlit example](https://github.com/unytics/bi-components/tree/main/docs/examples/streamlit) logs every event as one line of JSON.

### What to log

- **The question and the dashboard written for it**, with the version of your dictionary and of the model. Your application has them; the library does not.
- **The validator result** and **each correction**: why the dashboard went back to the model (a validator error, a refused query, a runtime error), and how many rounds it took.
- **Queries answered and refused**, with `refused_by` and `error`: a refused name is a measure your users want, or a word the model gets wrong.
- **`first_figure`** and **`ready`**: what the viewer waits for.
- **Who**, as an identifier you can count but not read back: a hash of the user, their team or store type.

Keep the events of one view together with an identifier (`dashboardId`, a session): the queries of a view say what the dashboard really asked.

!!! warning "Some text in the events is written by the dashboard"
    The names of a refused query and the message of a `runtime_error` come from the dashboard, which may have been written by a model or by someone else. A dashboard could hide what its viewer sees in them. Keep the log private to your team, and never show it to the author of a dashboard. See the [security model](security-controls.md#what-your-application-must-do).

From the same events, per week:

| Figure | From | What it says |
|---|---|---|
| **Active users** | Distinct users with a `ready` | Who uses the dashboards, by team or store type. |
| **Questions per week** | Your `question` events | Whether the habit holds. |
| **Dashboards with no validator error** | `validation` with `ok: true` / all `validation` | How often the model gets it right the first time. Follow it when you change the model or the prompt. |
| **Queries refused** | `query_refused` / (`query` + `query_refused`), by `refused_by` and `error` | Missing measures, words the model gets wrong, rights that block. The most common errors are the next measures to add. |
| **Time to the first figure** | `first_figure.duration_ms`, median and 90th percentile | What the viewer waits for, after the model. |

## From a logged question to an evaluation case

The questions of your users say more than any public set. A case is a question and the queries a right dashboard sends; its `expect` comes from the `query` events of a view that worked (no refused query, no runtime error): one expected query per query the dashboard sent, with its measures, dimensions, time, comparison and period. An event has the names of the filtered dimensions, not their values: `filtered` checks that the dimension is filtered, whatever the value.

``` json
{
  "id": "case-001",
  "question": "Revenue of <name> by month compared with last year",
  "dictionary": {"metrics": ["revenue", "orders"], "dimensions": ["store", "region"]},
  "expect": {"queries": [
    {"measures": ["revenue"], "dimensions": [], "time": "month", "comparison": "yoy", "filtered": ["store"]}
  ]}
}
```

`dictionary` is what the model was given, for the record. Before a question becomes a case, remove what names someone or something:

| In the question | Becomes | Why |
|---|---|---|
| A person, a customer, a store name | `<name>` | Nobody should be found in the cases. Give the script a list: the values of your store and customer dimensions, your staff. |
| A store code, an order number (`M001`, `FR-0042`) | `<code>` | Codes identify a store as well as a name. |
| An amount (`12 480,50 €`, `$1,200`) | `<amount>` | A figure can be confidential, and the case does not need it. |
| An e-mail address, a date | `<email>`, `<date>` | |

Keep the words that matter to the answer: the measures, the dimensions, "compared with last year", "by month". A question that is only a name once replaced ("and for <name>?") needs the conversation before it: make the case by hand, or drop it.

The Streamlit example has a script that does both, the cases and the anonymisation:

``` bash
BIC_EVENTS_FILE=events.jsonl streamlit run docs/examples/streamlit/app.py
python docs/examples/streamlit/events_to_cases.py events.jsonl my-set/cases/ --names names.txt
```

It writes one file per question (`case-001.json`, `case-002.json`...), ready for the `cases/` folder of a [set of cases](#a-set-of-cases). Then add a `suite.json` with your file of measures, your prompt and the address of your engine (`engine`), or a copy of your data. Keep the set with you: it holds the questions of your company.

Read each case before you keep it: a rule never catches every name, and the expected queries are those of a dashboard that worked, not always the best answer. Add `anyOf` where another answer is right too.
