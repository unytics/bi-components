# Prompt, conversation loop and chat kit

What a model is told, the loop that checks what it writes, and the chat kit, in JavaScript. The guide: [Generative AI](../guides/generative-ai.md). The same in Python: [MCP server, agent and chat](python/conversation.md).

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

## The system prompt

The playground gives its model the instructions of its MCP server: those the package writes from its tools, then the lines of its page, below, then what it says of its data. The rest are tools: `describe_data` answers with the measures of the engine, from a [file of measures](measures-file.md#the-text-for-a-model) (`Measures.prompt_text()`), with what each measure means and its synonyms; `bi_components_reference` with the tags and the rules, generated from the code. See [In your own chat](mcp-server.md#in-your-own-chat).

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

`componentsReference(manifest = MANIFEST, { version, capabilities, setup, outputs = true, define = false })` writes the text of `components-reference.txt`; `define: true` ends it with how a dashboard [defines a component of its own](define.md#in-the-dashboard-itself) when no tag fits (`engine.reference(define=True)`, `bi-components reference --define`), for a Host that shows such dashboards. `MANIFEST` is the data of `bi-components.manifest.json`: every tag, its attributes, their types and values. Both from `bi-components/manifest` (`src/manifest.js`).

For an engine of named measures, it leaves out `table`, `where`, `date-column`, `bins`, the sources, `<tables-list>` and `<table-columns>`: about 2,400 characters. With `setup: 'sandbox'`, it leaves out what a sandboxed frame refuses or ignores: the sources, `where` and `<url-state>` (the app keeps the selection in its address). In Python: `engine.reference(setup="sandbox")`. The conversation loop, the MCP server and the evaluations do it for you.

The reference also teaches the [output tags](../guides/outputs.md), so a model asked for "this every Monday by email and in Teams" writes them: the content first, with ids; one output tag per channel after it, with `include` and `for`; no figure in a subject or a title (`{period}` instead), since a render freezes the filters at their defaults. The validator answers with what each channel simplifies or refuses, with an `output` key, and the four output cases of the [evaluations](evals.md) score it. A host that sends nothing leaves the group out: `componentsReference(MANIFEST, { outputs: false })`, `engine.reference(outputs=False)`.

Things that work well in practice:

- **Give labels and units** with each measure (`avg_order_value: Average order value (eur)`), so the model picks the right one from a business question.
- **Forbid CSS, and let the frame lay the page out.** A Host gives every dashboard [`layout.css`](theme.md#layout): the model writes the tags in reading order, with `<bi-row>` for charts side by side and `<tab-group>` for tabs, and one line of the prompt says so. A [CSS framework](../guides/customization.md#a-css-framework-for-generated-dashboards) the model knows (daisyUI, Tailwind) is an option, for a product that uses it already; it needs more lines in the prompt.
- **Keep charts to one or two measures.** A bar, line or area chart takes several (`measure="revenue, margin_rate"`), and a second axis for a rate; more than two makes generated charts hard to read.

## The conversation loop

A question goes to your model, the model writes a dashboard, the validator checks it, the problems go back to the model, and only a dashboard that passes is shown. The library does this loop for you: `createConversation`, exported by `bi-components-host.js` and by `bi-components/conversation` (`src/conversation.js`, which runs in Node). The model call stays yours: no provider is built in. In Python, the loop of a model that calls tools is [`Agent`](python/conversation.md#agent), and that of a model without tools [`HtmlPrompt`](python/conversation.md#html-prompt); in Streamlit, [`visual` and `dashboard`](python/streamlit.md#visual) show its parts.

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
3. **Validates** it with [`validateDashboard`](validate.md#validatedashboardhtml-options), with your names and `setup: 'sandbox'`. An unknown tag or attribute is a problem too: a model has none of its own.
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
| `measures` | The JSON of a [file of measures](measures-file.md): names, labels, descriptions and synonyms for the prompt and the validator. |
| `capabilities` | Or what your engine answers to `{ "mode": "capabilities" }` ([the contract](query-contract.md#capabilities)). The reference in the prompt then leaves out what the engine refuses. |
| `dictionary` | Or the names alone: `{ measures, dimensions, attributes, synonyms }`. |
| `instructions` | Replace the instructions of the prompt, to describe your own look: a CSS framework the frame loads, your classes. The reference of the tags and the dictionary are kept. |
| `system` | Replace the whole system prompt. |
| `maxCorrections` | 2. |
| `setup` | What the validator checks: `'sandbox'` by default, the dashboard runs in `embedDashboard`. The reference in the prompt leaves out what that frame refuses or ignores. |
| `bundle` | The manifest of the [bundle of your own](bundle.md) the frames load: the reference in the prompt lists its components only, and the validator knows them. |
| `strictWarnings` | The warnings treated as problems: `MODEL_WARNINGS`, `['unknown-tag', 'unknown-attribute', 'markdown-figure']`. |
| `validate` | Another validator: `(html) => ({ errors, warnings })`. |
| `onEvent` | The events of the loop, below. |
| `id` | Names the conversation in the events. |
| `history` | A stored conversation to go on from. |

The parts of the loop are exported too, to build your own from them:

| Export | |
|---|---|
| `systemPrompt({ instructions, reference, dictionary })` | The system prompt: the instructions (`DEFAULT_INSTRUCTIONS`), the reference of the tags (`componentsReference(MANIFEST)` by default) and the dictionary, as text. |
| `dictionaryText({ measures, capabilities, dictionary })` | The data dictionary as text, from one of the three. |
| `extractHtml(text)` | `{ html, reply }`: the last `` ```html `` block of an answer (or the answer itself when it is only HTML), and the text around it. `html` is `null` when there is none. |
| `correctionMessage(problems)` | The message that sends problems back: validator problems (`{ line, message }`) or texts (a refused query, a runtime error). |
| `DEFAULT_INSTRUCTIONS`, `MODEL_WARNINGS` | The instructions of the prompt, and the warnings that are mistakes when a model writes the page. From `bi-components/conversation` only. |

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

## The chat kit: `createChat` { #createchat }

`bi-components/chat` (`dist/bi-components-chat.js`, next to `bi-components-host.js`, with `chat.css`) is a starting point for a conversational app, to copy and adapt: a thread, a composer, the calls of the model folded under each answer, its visuals each in a sealed frame ([`mountVisual`](embed-dashboard.md#mountvisualelement-part-options)), and a panel for the dashboards it saves ([`mountArtifactPanel`](embed-dashboard.md#mountartifactpanelelement-settings)). It renders the [parts](python/conversation.md#agent) of `bi_components.agent`, as they stream. Their text is read as Markdown (paragraphs, lists, headings, bold, italic, `code` and tables with their alignments), all of it escaped: no HTML of the model reaches the page. The guide: [A conversational app](../guides/chat-kit.md).

``` js
import { createChat } from 'bi-components/chat';

const chat = createChat(document.getElementById('chat'), { api: '/api', sidebar: true });
```

| Setting | |
|---|---|
| `api` | The address of the endpoints: `POST <api>/ask` (`{ question, history }`, and `model` with `models`, answered with the events of `Agent.stream` or JSON) and `POST <api>/queries`, one per query of the panel. `python -m bi_components chat` serves both. |
| `ask(request, { onEvent, signal })`, `resolveQuery(spec)` | Or your own: `onEvent(event)` for each event as it streams, `signal` aborts it (the Stop button). `readAnswer(response, onEvent)` reads an answer of either kind. |
| `body()` | What goes with each question and each query (who is looking, the engine...). |
| `conversation` | The one shown first, `{ id, title, messages, history }`; a new one by default. |
| `visual`, `dashboard`, `state(artifact, current)` | The options of `mountVisual`; those of the `embedDashboard` of the panel; the state a dashboard opens with. |
| `texts`, `status`, `note`, `connected` | The words of the interface; the line of the composer and the line under it (HTML); the dot of the status in green. |
| `sidebar` | `true` for a sidebar before the thread: **New chat**, the person's conversations (open, rename, delete; saved after each answer with `PUT <api>/conversations/{id}`), their artifacts (opened in the panel, in their conversation when the server says which) and their skills (read in a dialog), from `<api>/conversations`, `<api>/artifacts` and `<api>/skills`, which [`create_chat_app`](python/conversation.md#chat) serves. `{ api, storageKey }`: another address; the `localStorage` key of the conversations kept in the browser, when the server keeps none (404), with `contract`. On a narrow screen it is collapsed: the header has **Open the sidebar** and **New chat**. Without it, no sidebar: a page with its own list starts a conversation with `chat.newChat()`. `newChatButton` is gone: `createChat` refuses it. |
| `models` | The names of the models a person chooses from, the first by default: with two or more, a selector in place of the status. The choice stays with its conversation (`conversation.model`) and goes with each question, `{ question, history, model }`. `create_chat_app` sets it from the names of `model={...}`. |
| `onSubmit(question)`, `onNewChat()`, `onRetry(message)`, `onAnswer(conversation)`, `onWide(wide)`, `onOpen(conversation)` | Your hooks; `onSubmit` returns `false` to keep the question. |

It returns the chat: `root`, `main`, `header`, `title`, `thread`, `composer`, `panel`, `sidebar` (the `<nav>`, or null), `conversation`, and `open(conversation)`, `newChat()`, `setSidebar(open)`, `send(question)`, `showArtifact(id, version)`, `setTheme(mode)`, `toast(text)`, `render()`, `destroy()`. Its other exports (`icon`, `escapeHtml`, `textHtml`...) may change.

## Former sections of this page { #moved }

[In Python](python/conversation.md#agent){ #in-python .moved }, [In Streamlit](python/streamlit.md#visual){ #in-streamlit .moved }, [In a chat you do not build](mcp-server.md){ #in-a-chat-you-do-not-build .moved }, [Check before you show](validate.md#validatedashboardhtml-options){ #check-before-you-show .moved }, [JSON instead of HTML](validate.md#json-instead-of-html){ #json-instead-of-html .moved }, [Why this format suits a model](../compare/build-it-yourself.md#why-tags-suit-a-model){ #why-this-format-suits-a-model .moved }, [Named measures, or SQL expressions](../guides/measures-and-sql.md#which-one-when){ #named-measures-or-sql-expressions .moved }, [Want this on your data?](../examples/code/server.md#swap-a-piece){ #want-this-on-your-data .moved }.
