# Generative AI: dashboards written by a model

The guide: [Generative AI](../guides/generative-ai.md). This page holds the detail.

Language models are good at writing HTML. BI Components turn that into dashboards: the model writes a short page with a few of the 27 tags, and your application displays it in the [sandbox](../guides/model-in-your-app.md), on real data, with the rights of the person looking at it.

[Open the playground](https://unytics.io/bi-components/examples/playground/){ .md-button .md-button--primary }

The playground is a chat with recorded conversations, whose model calls the tools of an [MCP server](mcp-server.md), as in Claude: the figures it reads are drawn in the thread, frozen, and a dashboard to explore opens in a panel, with its HTML and the prompt. It is not connected to a model, but everything after the model is real: the tools, the sandbox, the validation, the queries.

## How it fits together

<div class="flow">
  <div class="flow__box"><strong>Your chat</strong>A person asks a question</div>
  <div class="flow__arrow">conversation and system prompt</div>
  <div class="flow__box"><strong>A model</strong>Answers with HTML made of BI Components</div>
  <div class="flow__arrow">HTML</div>
  <div class="flow__box flow__box--untrusted"><strong>Sandboxed frame</strong>Displays it. Asks for "revenue by country", never SQL</div>
  <div class="flow__arrow">queries</div>
  <div class="flow__box flow__box--yours"><strong>Your application</strong>Checks every query, applies the viewer's rights, answers</div>
</div>

The model gets a **system prompt** that describes the tags and your data dictionary, and answers with HTML. The [conversation loop](#the-conversation-loop) checks it and sends the problems back to the model. What passes is shown by the sealed frame of [A model in your app](../guides/model-in-your-app.md), unchanged: it does not depend on who wrote the HTML.

## Why this format suits a model

- **What it writes is contained.** The HTML and its scripts run in a frame that can reach no server and cannot read your page; your engine answers with the rights of the viewer. See the [security model](../guides/security.md).
- **Small and declarative.** `<bar-chart measure="revenue" by="country">` is the whole chart. There is no code to get wrong, no library version, no build. When no tag fits, the model can write a script with [ECharts](https://echarts.apache.org/) and the same data access, in the same sandbox.
- **Mistakes are visible, not dangerous.** The validator and a refused query say what is wrong, in words the model reads: it corrects the page in one turn.
- **Iteration is cheap.** "Compare with last year" changes one attribute. The whole page is small enough to be rewritten at each turn.

## The system prompt

The playground gives its model the instructions of its MCP server (`{{instructions}}`), then the lines of its page, below. The rest is a tool: `bi_components_reference` answers with the tags, the rules and the measures of the engine, generated from the code and, for the measures, from a [file of measures](../guides/measures-and-sql.md#the-text-for-a-model) (`model.prompt_text()`), with what each measure means and its synonyms. See [In your own chat](mcp-server.md#in-your-own-chat).

``` text
--8<-- "docs/examples/server/system_prompt.md"
```

For your own prompt, the library publishes the same information, generated from the code and checked by its tests, so it never lags behind a release:

| File | |
|---|---|
| [`components-reference.txt`](https://unytics.io/bi-components/dist/components-reference.txt) | Every tag with an example and its attributes, in about 3,000 tokens: paste it in your system prompt. |
| [`bi-components.manifest.json`](https://unytics.io/bi-components/dist/bi-components.manifest.json) | The same as data (types, allowed values, required attributes), for a tool. Also `import { MANIFEST } from 'bi-components/manifest'`. |
| [`llms.txt`](https://unytics.io/bi-components/llms.txt), [`llms-full.txt`](https://unytics.io/bi-components/llms-full.txt) | This documentation as plain text, for an agent that codes with BI Components: the list of pages, and all of them in one file. |

Both files of the first two rows are in the npm package, so jsDelivr serves the ones of a fixed version: `https://cdn.jsdelivr.net/npm/bi-components@<version>/dist/components-reference.txt`.

The file has the whole grammar. When you know what your engine accepts, give the model only that: a model is never told about what its engine refuses.

``` js
import { MANIFEST, componentsReference } from 'bi-components/manifest';

// capabilities: what your engine answers to { "mode": "capabilities" } (fetchCapabilities)
const reference = componentsReference(MANIFEST, { capabilities, setup: 'sandbox' });
```

For an engine of named measures, it leaves out `table`, `where`, `date-column`, `bins`, the sources, `<tables-list>` and `<table-columns>`: about 2,400 characters. With `setup: 'sandbox'`, it leaves out what a sandboxed frame refuses or ignores: the sources, `where` and `<url-state>` (the app keeps the selection in its address). In Python: `engine.reference(setup="sandbox")`. The conversation loop, the MCP server and the evaluations do it for you.

The reference also teaches the [output tags](../guides/outputs.md), so a model asked for "this every Monday by email and in Teams" writes them: the content first, with ids; one output tag per channel after it, with `include` and `for`; no figure in a subject or a title (`{period}` instead), since a render freezes the filters at their defaults. The validator answers with what each channel simplifies or refuses, with an `output` key, and the four output cases of the [evaluations](evals.md) score it. A host that sends nothing leaves the group out: `componentsReference(MANIFEST, { outputs: false })`, `engine.reference(outputs=False)`.

Things that work well in practice:

- **Give labels and units** with each measure (`avg_order_value: Average order value (eur)`), so the model picks the right one from a business question.
- **Forbid CSS, and let the frame lay the page out.** A Host gives every dashboard [`layout.css`](../guides/customization.md#layout): the model writes the tags in reading order, with `<bi-row>` for charts side by side and `<tab-group>` for tabs, and one line of the prompt says so. A [CSS framework](../guides/customization.md#a-css-framework-for-generated-dashboards) the model knows (daisyUI, Tailwind) is an option, for a product that uses it already; it needs more lines in the prompt.
- **Keep charts to one or two measures.** A bar, line or area chart takes several (`measure="revenue, margin_rate"`), and a second axis for a rate; more than two makes generated charts hard to read.

## The conversation loop

A question goes to your model, the model writes a dashboard, the validator checks it, the problems go back to the model, and only a dashboard that passes is shown. The library does this loop for you: `createConversation` in JavaScript, [`Conversation`](#in-python) in Python, [`conversation`](#in-streamlit) in Streamlit. The model call stays yours: no provider is built in.

``` js
import { createConversation, embedDashboard } from 'https://unytics.io/bi-components/dist/bi-components-host.js';

const dashboard = embedDashboard(element, { resolveQuery });
const conversation = createConversation({ model, measures });   // measures: the JSON of your file of measures

const answer = await conversation.ask('Revenue by country, compared with last year');
if (answer.ok) {
  dashboard.load(answer.html);
}
```

`model` is a function you write, a few lines around the SDK of your provider. Keep the key of your provider on your server: in a browser, `model` calls your own endpoint, which calls the model.

``` js
async function model({ system, messages }) {
  // system: the system prompt. messages: [{ role: 'user' | 'assistant', content: text }]
  const response = await fetch('/api/model', { method: 'POST', body: JSON.stringify({ system, messages }) });
  return (await response.json()).text;   // the text of the model
}
```

### What `ask` does

1. Sends the **system prompt** and the conversation to `model`. The prompt has three parts: short instructions, the [reference of the tags](#the-system-prompt) without what the frame and your engine refuse, and your data dictionary.
2. Takes the **HTML block** of the answer: the last ` ```html ` block, or the answer itself when it is only HTML. The text around it is the `reply`.
3. **Validates** it with [`validateDashboard`](#check-before-you-show), with your names and `setup: 'sandbox'`. An unknown tag or attribute is a problem too: a model has none of its own.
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

Some mistakes only show when the dashboard runs: a query your engine refuses, a script that fails. Send their texts back as the next question:

``` js
import { correctionMessage } from 'https://unytics.io/bi-components/dist/bi-components-host.js';

const shown = [];   // filled by onEvent of embedDashboard: query_refused (error), runtime_error (message)
const fixed = await conversation.ask(correctionMessage(shown));
```

### Options

| Option | |
|---|---|
| `model` | Your function `({ system, messages }) => text`. Required. |
| `measures` | The JSON of a [file of measures](../guides/measures-and-sql.md#a-file-of-measures): names, labels, descriptions and synonyms for the prompt and the validator. |
| `capabilities` | Or what your engine answers to `{ "mode": "capabilities" }` ([the contract](query-contract.md#capabilities)). The reference in the prompt then leaves out what the engine refuses. |
| `dictionary` | Or the names alone: `{ measures, dimensions, attributes, synonyms }`. |
| `instructions` | Replace the instructions of the prompt, to describe your own look: a CSS framework the frame loads, your classes. The reference of the tags and the dictionary are kept. |
| `system` | Replace the whole system prompt. |
| `maxCorrections` | 2. |
| `strictWarnings` | The warnings treated as problems: `['unknown-tag', 'unknown-attribute']`. |
| `validate` | Another validator: `(html) => ({ errors, warnings })`. |
| `onEvent` | The events of the loop, below. |
| `id` | Names the conversation in the events. |
| `history` | A stored conversation to go on from. |

`systemPrompt`, `dictionaryText`, `extractHtml` and `correctionMessage` are exported too, to build your own loop from the same parts.

### Events

With `onEvent`, as for [embedDashboard](evals.md#observability):

| `type` | Fields besides `type`, `time`, `dashboard` (the `id` of the answer) |
|---|---|
| `question` | `question`, `turn` |
| `validation` | `attempt`, `ok`, `errors` (the messages) |
| `correction` | `attempt`, `reason` (`validation` or `no-html`), `errors` |
| `answer` | `question`, `ok`, `corrections`, `html`, `duration_ms`, `model_ms` |
| `model_error` | `attempt`, `message`. The error of `model` is then thrown to you. |

With the `query` events of the dashboard that shows the answer, an `answer` is what an [evaluation case](evals.md#from-a-logged-question-to-an-evaluation-case) needs.

### In Python

In Python, the loop is the one of an MCP server: the model calls tools, `query_data` to read figures, `show_dashboard` to draw them frozen, `save_artifact` to keep a live dashboard, and reads their refusals to correct itself, as in Claude. The package has both: the tools (`create_mcp_server` of [`bi_components.mcp`](python/conversation.md#mcp)) and the loop ([`Agent`](python/conversation.md#agent) of `bi_components.agent`), which calls them for the model of your choice, through the in-memory client of FastMCP:

``` python
from bi_components.agent import Agent
from bi_components.mcp import create_mcp_server

def ask(*, system, messages, tools):
    # messages: {"role": "user" | "assistant" | "tool", ...}; tools: name, description, input_schema, as tools/list gives them
    reply = my_client.complete(system=system, messages=messages, tools=tools)   # your provider
    return {"text": reply.text, "tool_calls": [{"id": ..., "name": ..., "arguments": {...}}]}

agent = Agent(ask, create_mcp_server(engine, rights=lambda: None))   # rights: those of the user; None, every row
turn = agent.turn_sync([*history, {"role": "user", "content": "Revenue by country"}])
# turn.parts: texts, tool calls, visuals (frozen HTML), artifacts (live HTML); turn.history: for the next question
```

The playground of the [example server](https://github.com/unytics/bi-components/tree/main/docs/examples/server) runs this loop (`agent.py` adds its viewer and its engine), and so does the [chat kit](../guides/chat-kit.md), served by `python -m bi_components chat`.

The package gives the parts of a loop of your own, for a model that writes its HTML in its text, without tools: [`HtmlPrompt`](python/conversation.md#html-prompt) of `bi_components.prompt` (`HtmlPrompt.for_engine(engine).system()`, then `extract(reply)` and `correction(problems)`), and the validator, [`Artifact(html=html).validate(engine)`](python/artifacts.md#check-a-dashboard-before-you-show-it), in Python: nothing else to install. (The loop with tools, above, tells its model the instructions of the MCP server.) The validator also checks each query of the dashboard as the engine of the file of measures would: a sort on a measure the chart does not ask for, a `limit` above the maximum, an attribute without its dimension.

### In Streamlit

``` python
from bi_components.streamlit import dashboard, visual

answer = agent.turn_sync([*history, {"role": "user", "content": question}]).to_dict()   # the Agent above
for part in answer["parts"]:
    if part["type"] == "text":
        st.markdown(part["text"])
    elif part["type"] == "visual":          # show_dashboard: frozen figures, a frame of its own
        visual(part["html"], title=part["title"], key=f"visual-{number}")
    elif part["type"] == "artifact":        # save_artifact: a live dashboard, asked with the rights of the viewer
        dashboard(part["html"], engine=engine, rights=rights, key=f"artifact-{part['id']}")
```

`visual` shows the HTML `show_dashboard` returned in a sandboxed frame of its own, with the look of the playground (`chat.css`): its figures are written in it, and it asks nothing. A dashboard saved with `save_artifact` is a [`dashboard`](python/streamlit.md#streamlit), whose queries `engine` answers with `rights`, those of the viewer. The [Streamlit example](https://github.com/unytics/bi-components/tree/main/docs/examples/streamlit) is this conversation, with the tools and the loop of the example server, imported, and a toy model that needs no key.

### In a chat you do not build

In an assistant such as Claude or ChatGPT, the loop is the conversation itself: an MCP server gives the model a tool that checks and shows the dashboard. See [MCP server](mcp-server.md). In [Open WebUI](../examples/code/open-webui.md), the open-source chat interface you host, with the model of your choice, a tool server does the same, in Python: its tool checks the dashboard with `Artifact.validate`, and its answer is the page Open WebUI shows in the conversation.

Store the HTML of a dashboard, a few kilobytes, to show it again later or to another person: it runs with *their* rights.

## Check before you show

Some mistakes of a model show nothing at all: a tag that does not exist (`<scatter-plot>`, for `<scatter-chart>`), a self-closed tag (`<bar-chart ... />`, which swallows the rest of the page), an attribute that does not exist (`group-by`). `validateDashboard` reads the HTML and finds them before anyone sees the dashboard. Each problem says where, what and how to fix it.

``` js
import { validateDashboard } from 'https://unytics.io/bi-components/dist/bi-components-host.js';

const dictionary = { measures: ['revenue', 'orders'], dimensions: ['country', 'channel'], attributes: [] };
const { errors, warnings } = validateDashboard(html, { setup: 'sandbox', dictionary });
// The model has no elements or attributes of its own: for it, these are mistakes
const problems = [...errors, ...warnings.filter((warning) => ['unknown-tag', 'unknown-attribute'].includes(warning.code))];
const report = problems.map((problem) => `line ${problem.line}: ${problem.message}`).join('\n');   // for the model
```

An unknown element (`<my-widget>`) and an attribute that looks like one of the component (`group-by`) are warnings, since a page may have its own; the conversation loop treats both as problems. With `dictionary` (a [file of measures](../guides/measures-and-sql.md#the-validator) gives it), an unknown measure is an error, with the names it knows and its synonyms: `measure="turnover"` gets `Did you mean "revenue"?`. With `setup: 'sandbox'`, so is what a sandboxed frame refuses. The validator reads text and runs nothing: your application still checks every query. Every code and option: [JavaScript API](window-dashboard.md#validatedashboardhtml-options).

On a server, or in a test, the same check is a command. It exits with 1 when the dashboard has an error:

``` bash
npx bi-components validate dashboard.html --setup sandbox --dictionary dictionary.json
npx bi-components validate dashboard.html --setup sandbox --measures measures.json   # a file of measures, in JSON
```

``` text
dashboard.html:12  error  missing-attribute  <bar-chart> needs one of these attributes: measure, measures. "metric" is not "measure". As in <bar-chart measure="revenue" by="region" breakdown-by="channel" stacked sort-by="revenue desc" limit="10"></bar-chart>
```

Which model, which prompt? [Evaluations](evals.md) measure it on a set of questions: how many dashboards pass the validator, how many send the queries a right answer sends, and what the prompt costs.

## JSON instead of HTML

A tool takes JSON, and so do A2UI and structured outputs. The same dashboard has a JSON form, one to one with the HTML:

``` json
{ "dashboard": [
  { "tag": "div", "class": "grid grid-cols-2 gap-4", "children": [
    { "tag": "score-card", "measure": "revenue", "compare": "year" },
    { "tag": "bar-chart", "measure": "revenue", "by": "country", "horizontal": true }
  ] }
] }
```

Give the model `dashboardJsonSchema({ descriptions: false })` as the input of a tool, and the [reference](#the-system-prompt) in its prompt. Check what it wrote with `validateDashboardJson`: each error has the path of its node (`dashboard[0].children[1]`), which the model finds more easily than a line. Show it with `embedDashboard(container, { json, resolveQuery })`. See the [JavaScript API](window-dashboard.md#the-json-form).

The [**Vercel AI SDK** example](../examples/code/ai-sdk.md) draws a dashboard as the result of a tool, in a React app: the tool `showDashboard` takes the JSON form; the page draws the input of each call that passed the validator.

On **CopilotKit**, the same tool is a frontend tool that takes the HTML. Its handler answers the model with the errors, its render draws a dashboard that passed. `validateDashboard` comes from `bi-components/validate`, and `Dashboard` calls `embedDashboard`, as in the AI SDK example:

``` tsx
const check = (html) =>
  validateDashboard(html, { setup: 'sandbox', capabilities });

useFrontendTool({
  name: 'show_dashboard',
  description: 'Shows a dashboard. html: BI Components tags. Fix its errors.',
  parameters: z.object({ html: z.string() }),
  handler: async ({ html }) => {
    const { ok, errors } = check(html);
    if (ok) return 'Shown.';
    return errors.map((e) => `line ${e.line}: ${e.message}`).join('\n');
  },
  render: ({ args, status }) =>
    status === 'complete' && check(args.html).ok ? <Dashboard html={args.html} /> : null,
});
```

An agent built on A2UI or json-render places components from a catalog instead: BI Components ships one for each, `bi-components/a2ui` and `bi-components/json-render`, with your measures in their instructions and the validator on what the agent wrote. `bi-components/markdoc` gives the tags as Markdoc tags, for an agent or a site that writes Markdoc. See [A2UI, json-render and Markdoc catalogs](generative-ui-catalogs.md), and [the same conversation in the three formats](../examples/generative-ui/README.md).

## Named measures, or SQL expressions

Both work, with the same components and the same sandbox, and one application can accept both. The model writes names of your dictionary (`measure="revenue" by="country"`), for one governed definition of each figure, or SQL expressions on the tables you expose (`table="orders" measure="sum(revenue)"`), to ask any question without defining measures first. It never sends a full SQL statement: your engine builds the query. The playground uses named measures; the [direct SQL example](../examples/sandbox-direct-queries/index.html) shows the other way, with the SQL that was run. When to choose which, and what your engine checks: [Measures and SQL](../guides/measures-and-sql.md).

A generated dashboard runs with the rights of its **viewer**, not of its author: see the [security model](../guides/security.md).

## Want this on your data?

The playground runs on sample data. Setting it up in a company means plugging your measures (a semantic layer, [dbt metrics](semantic-layers.md#metricflow), or plain SQL views) behind the Host, and connecting the model of your choice. [Contact me on LinkedIn](https://www.linkedin.com/in/paul-marcombes) or [open an issue](https://github.com/unytics/bi-components/issues).
