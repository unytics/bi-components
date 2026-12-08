# Observability

Log what happens around your dashboards: which questions people ask, which queries your engine refuses, how long the first figure takes. Two uses: real questions become [evaluation cases](#from-a-logged-question-to-an-evaluation-case), and a few figures show whether the dashboards are used.

One callback receives every event: `onEvent` in JavaScript, `on_event` in Python. An event is a plain object, ready for `JSON.stringify` or `json.dumps`:

``` json
{"type": "query", "time": "2026-12-08T09:15:02.120Z", "dashboard": "sales-42", "mode": "semantic",
 "measures": ["revenue"], "dimensions": ["region"], "filters": ["store_code"], "compare": "yoy",
 "date_range": ["2026-06-01", "2026-11-29"], "row_count": 12, "duration_ms": 84}
```

**An event never holds data.** No row, no value of a filter: a query is described by its names (measures, dimensions, which dimensions are filtered) and by counts.

## In a Host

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

`first_figure` is measured on the Host, when the first answer is sent to the frame: drawing it takes a few milliseconds more. `dashboardId` changes with `dashboard.configure({ dashboardId })`, before `load`.

Your own events go in the same stream with `dashboard.emit(type, fields)`, which adds `time` and `dashboard`. The result of the validator, for instance:

``` js
import { embedDashboard, validateDashboard } from 'bi-components';

const { ok, errors } = validateDashboard(html, { setup: 'sandbox', dictionary });
dashboard.configure({ dashboardId: answerId });
dashboard.emit('validation', { ok, errors: errors.map((error) => error.message) });
dashboard.load(html);
```

Log the question too, and the correction you asked the model for, in the same way: `emit('question', { text })`, `emit('correction', { reason })`.

An error thrown by `onEvent`, or a promise it returns that rejects, is written to the console. The dashboard goes on.

## On a page with `<source-api>`

A page of your own has no Host: its events are `bic:event` events on `document`, with the same objects as `detail`. Your server sees the queries too, with [`on_event`](#in-python).

``` js
document.addEventListener('bic:event', (event) => {
  navigator.sendBeacon('/api/events', JSON.stringify({ ...event.detail, page: location.pathname }));
});
```

They are `query`, `query_refused` (`refused_by: 'server'`, or a query that timed out), `first_figure` and `ready`. `dashboard` is `null`: add what identifies the page yourself.

## In Python

`answer_batch` calls `on_event` after each query:

``` python
@app.post("/api/queries")
def queries(body: dict, user = Depends(current_user)):
    def log(event):
        # `dashboard`: given by the page, <source-api url="/api/queries" body='{"dashboard": "sales"}'>
        logger.info(json.dumps({**event, "dashboard": body.get("dashboard"), "user": pseudonym(user.id)}))
    return answer_batch(body, resolve, on_event=log)
```

`pseudonym` is yours: a keyed hash of the user, which you can count but not read back.

The events are `query` and `query_refused` (`refused_by: "engine"`). For an exception that is not a `ValueError`, `error` is "Query failed", as the browser sees it, and `exception` its class name; the detail goes to the logger `bi_components`. Whatever `on_event` raises is logged there too, and the batch goes on.

In Streamlit, `dashboard(..., on_event=log)` gets the queries from `answer_batch` and the other events from the browser (`load`, `first_figure`, `ready`, `runtime_error`, `download`, and queries refused by the browser). `dashboard` is the `key` of the element:

``` python
import json
from bi_components.streamlit import dashboard

def log(event):
    print(json.dumps(event), flush=True)   # or a file, a table, your log collector

dashboard(html, resolve_query=resolve, key="sales", on_event=log)
```

The events of the browser reach Python with the next rerun of the script, a quarter of a second after they happen. Without `on_event`, the browser sends none, and causes no rerun. The [Streamlit example](https://github.com/unytics/bi-components/tree/main/docs/examples/streamlit-basic) logs every event as one line of JSON.

## What to log

- **The question and the dashboard written for it**, with the version of your dictionary and of the model. Your application has them; the library does not.
- **The validator result** (`validateDashboard`): `ok`, and the messages of the errors.
- **Each correction**: why the dashboard was sent back to the model (a validator error, a refused query, a runtime error), and how many rounds it took.
- **Queries answered and refused**, with `refused_by` and `error`: a refused name is a measure your users want, or a word the model gets wrong.
- **`first_figure`** and **`ready`**: what the viewer waits for.
- **Who**, as an identifier you can count but not read back: a hash of the user, their team or store type.

Keep the events of one view together with an identifier (`dashboardId`, a session): the queries of a view say what the dashboard really asked.

!!! warning "Some text in the events is written by the dashboard"
    The names of a refused query and the message of a `runtime_error` come from the dashboard, which may have been written by a model or by someone else. A dashboard could hide what its viewer sees in them. Keep the log private to your team, and never show it to the author of a dashboard. See the [security model](security.md#what-your-application-must-do).

## From a logged question to an evaluation case

A case is a question, and the queries a right dashboard sends. The format is the one of [the evaluations](evals.md):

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

`expect` comes from the `query` events of a view that worked (no refused query, no runtime error): one expected query per query the dashboard sent, with its measures, dimensions, time, comparison and period. An event has the names of the filtered dimensions, not their values: `filtered` checks that the dimension is filtered, whatever the value. `dictionary` is what the model was given, for the record. The evaluations compare the expected queries with those of the dashboard a model writes, not with its HTML.

Before a question becomes a case, remove what names someone or something:

| In the question | Becomes | Why |
|---|---|---|
| A person, a customer, a store name | `<name>` | Nobody should be found in the cases. Give the script a list: the values of your store and customer dimensions, your staff. |
| A store code, an order number (`M001`, `FR-0042`) | `<code>` | Codes identify a store as well as a name. |
| An amount (`12 480,50 €`, `$1,200`) | `<amount>` | A figure can be confidential, and the case does not need it. |
| An e-mail address, a date | `<email>`, `<date>` | |

Keep the words that matter to the answer: the measures, the dimensions, "compared with last year", "by month". A question that is only a name once replaced ("and for <name>?") needs the conversation before it: make the case by hand, or drop it.

The Streamlit example has a script that does both, the cases and the anonymisation:

``` bash
BIC_EVENTS_FILE=events.jsonl streamlit run docs/examples/streamlit-basic/app.py
python docs/examples/streamlit-basic/events_to_cases.py events.jsonl cases/ --names names.txt
```

It writes one file per question (`case-001.json`, `case-002.json`...), ready for the `cases/` folder of a [set of cases](evals.md#a-set-of-cases). Read each case before you keep it: a rule never catches every name.

## Figures that show the value

From the same events, per week:

| Figure | From | What it says |
|---|---|---|
| **Active users** | Distinct users with a `ready` | Who uses the dashboards, by team or store type. |
| **Questions per week** | Your `question` events | Whether the habit holds. |
| **Dashboards with no validator error** | `validation` with `ok: true` / all `validation` | How often the model gets it right the first time. Follow it when you change the model or the prompt. |
| **Queries refused** | `query_refused` / (`query` + `query_refused`), by `refused_by` and `error` | Missing measures, words the model gets wrong, rights that block. The most common errors are the next measures to add. |
| **Time to the first figure** | `first_figure.duration_ms`, median and 90th percentile | What the viewer waits for, after the model. |

## Two short examples

**FastAPI**, the queries of a `<source-api>` page and the events of its browser, in one log:

``` python
import json, logging
from fastapi import FastAPI, Request
from bi_components import answer_batch

app = FastAPI()
events = logging.getLogger("dashboard.events")

@app.post("/api/queries")
def queries(body: dict):
    return answer_batch(body, resolve, on_event=lambda event: events.info(json.dumps(event)))

@app.post("/api/events")       # the bic:event of the page, sent with navigator.sendBeacon
async def browser_event(request: Request):
    event = json.loads((await request.body())[:10_000])
    if isinstance(event, dict) and event.get("type") in {"first_figure", "ready"}:  # the queries are logged above
        events.info(json.dumps(event))
    return {}
```

**Streamlit**, every event in a JSONL file:

``` python
import json
from bi_components.streamlit import dashboard

def log(event):
    with open("events.jsonl", "a", encoding="utf-8") as file:
        file.write(json.dumps(event) + "\n")

dashboard(html, resolve_query=resolve, key="sales", on_event=log)
```
