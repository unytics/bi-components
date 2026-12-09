# The conversation loop

A question goes to your model, the model writes a dashboard, the validator checks it, the problems go back to the model, and only a dashboard that passes is shown. The library does this loop for you, in JavaScript and in Python. The model call stays yours: no provider is built in.

``` js
import { createConversation, embedDashboard } from 'https://unytics.io/bi-components/dist/bi-components-host.js';

const dashboard = embedDashboard(element, { resolveQuery });
const conversation = createConversation({ model, measures });   // measures: the JSON of your file of measures

const answer = await conversation.ask('Revenue by country, compared with last year');
if (answer.ok) {
  dashboard.load(answer.html);
}
```

`model` is a function you write, a few lines around the SDK of your provider:

``` js
async function model({ system, messages }) {
  // system: the system prompt. messages: [{ role: 'user' | 'assistant', content: text }]
  const response = await fetch('/api/model', { method: 'POST', body: JSON.stringify({ system, messages }) });
  return (await response.json()).text;   // the text of the model
}
```

Keep the key of your provider on your server: in a browser, `model` calls your own endpoint, which calls the model.

## What `ask` does

1. Sends the **system prompt** and the conversation to `model`. The prompt has three parts: short instructions, the [reference of the tags](https://unytics.io/bi-components/dist/components-reference.txt), and your data dictionary. The reference leaves out what the sandboxed frame refuses or ignores (the sources, `where`, `<url-state>`), and with `capabilities` what your engine refuses: for an engine of named measures, `table`, `date-column`, `bins`.
2. Takes the **HTML block** of the answer: the last ` ```html ` block, or the answer itself when it is only HTML. The text around it is the `reply`.
3. **Validates** it with [`validateDashboard`](generative-ai.md#check-before-you-show), with your names and `setup: 'sandbox'`. An unknown tag or attribute is a problem too: a model has none of its own.
4. When there are problems, sends them back as the next message, and goes back to 1. **Two corrections** at most (`maxCorrections`).
5. Returns the last answer:

| Field | |
|---|---|
| `ok` | The dashboard has no problem. Show it only then. |
| `html` | The dashboard. `null` when the model wrote no HTML. |
| `reply` | The sentences of the model, without the HTML. |
| `problems` | What is still wrong: `{ code, line, message }`. Empty when `ok`. |
| `warnings` | The other warnings of the validator. |
| `corrections` | How many times the problems went back to the model. |
| `attempts` | Each answer of the model, with its problems. |
| `history` | The conversation for the next question: this question and the last answer, not the corrections. |
| `id` | The conversation id and the number of the question: `sales-3`. Give it to the dashboard (`dashboardId`) so its events and those of the loop go together. |

The conversation keeps its `history`: the next `ask` goes on from it. `ask(question, history)` uses another one, for a conversation you stored.

## After the dashboard is shown

The validator reads text. Some mistakes only show when the dashboard runs: a query your engine refuses, a script that fails. Send their texts back as the next question:

``` js
import { correctionMessage } from 'https://unytics.io/bi-components/dist/bi-components-host.js';

const shown = [];   // filled by onEvent of embedDashboard: query_refused (error), runtime_error (message)
const fixed = await conversation.ask(correctionMessage(shown));
```

## Options

| Option | |
|---|---|
| `model` | Your function `({ system, messages }) => text`. Required. |
| `measures` | The JSON of a [file of measures](measures-and-sql.md#a-file-of-measures): names, labels, descriptions and synonyms for the prompt and the validator. |
| `capabilities` | Or what your engine answers to `{ "mode": "capabilities" }` ([the contract](query-engine.md#the-contract)). The reference in the prompt then leaves out what the engine refuses. |
| `dictionary` | Or the names alone: `{ metrics, dimensions, attributes, synonyms }`. |
| `instructions` | Replace the instructions of the prompt, to describe your own look: a CSS framework the frame loads, your classes. The reference of the tags and the dictionary are kept. |
| `system` | Replace the whole system prompt. The [playground](https://github.com/unytics/bi-components/tree/main/docs/examples/playground) gives its own. |
| `maxCorrections` | 2. |
| `strictWarnings` | The warnings treated as problems: `['unknown-tag', 'unknown-attribute']`. |
| `validate` | Another validator: `(html) => ({ errors, warnings })`. |
| `onEvent` | The events of the loop, below. |
| `id` | Names the conversation in the events. |
| `history` | A stored conversation to go on from. |

`systemPrompt`, `dictionaryText`, `extractHtml` and `correctionMessage` are exported too, to build your own loop from the same parts.

## Events

With `onEvent`, as for [embedDashboard](observability.md):

| `type` | Fields besides `type`, `time`, `dashboard` (the `id` of the answer) |
|---|---|
| `question` | `question`, `turn` |
| `validation` | `attempt`, `ok`, `errors` (the messages) |
| `correction` | `attempt`, `reason` (`validation` or `no-html`), `errors` |
| `answer` | `question`, `ok`, `corrections`, `html`, `duration_ms`, `model_ms` |
| `model_error` | `attempt`, `message`. The error of `model` is then thrown to you. |

With the `query` events of the dashboard that shows the answer, an `answer` is what an [evaluation case](observability.md#from-a-logged-question-to-an-evaluation-case) needs.

## In Python

``` python
from bi_components import Conversation, load_measures

def model(*, system, messages):
    return my_client.complete(system=system, messages=messages)   # your provider: returns the text

conversation = Conversation(model, measures=load_measures("measures.yaml"))
answer = conversation.ask("Revenue by country, compared with last year")
if answer["ok"]:
    show(answer["html"])
```

The same loop, the same prompt, the same messages, and the same fields in a dict (`max_corrections`, `strict_warnings`, `on_event`). The validator is [`validate_dashboard`](python.md#check-a-dashboard-before-you-show-it), in Python: nothing else to install. It says what the JavaScript validator says, and it also checks each query of the dashboard as the engine of the file of measures would: a sort on a measure the chart does not ask for, a `limit` above the maximum, an attribute without its dimension. The model gets these problems before anyone sees the dashboard. `validate=` takes another validator.

### In Streamlit

``` python
from bi_components import Conversation
from bi_components.streamlit import conversation

conversation(Conversation(model, measures=measures), resolve_query=resolve, key="chat")
```

It draws the questions and the replies, a [dashboard](python.md#streamlit) for each answer that passed, the problems of one that did not, and a box for the next question. When a dashboard shows errors, a button sends them back to the model. The history is kept in the session, under `key`, so the `Conversation` can be created at each run. It takes the arguments of `dashboard` (`height`, `theme`, `state`, `on_event`) for every dashboard, and `show_html=True` adds the HTML under each one.

The [Streamlit example](https://github.com/unytics/bi-components/tree/main/docs/examples/streamlit-basic) runs it with a toy model that needs no key.
