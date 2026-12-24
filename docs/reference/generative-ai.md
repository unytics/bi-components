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

`bi-components/chat` (`dist/bi-components-chat.js`, next to `bi-components-host.js`, with `chat.css`) holds the bricks of a conversational app: a thread, a composer, the calls of the model folded under each answer, its visuals each in a sealed frame ([`mountVisual`](embed-dashboard.md#mountvisualelement-part-options)), a panel for the dashboards it saves ([`mountArtifactPanel`](embed-dashboard.md#mountartifactpanelelement-settings)), a client of the routes of [`create_chat_app`](python/conversation.md#chat), and the cards of a page of artifacts or of skills. It renders the [parts](python/conversation.md#agent) of `bi_components.agent`, as they stream. Their text is read as Markdown (paragraphs, lists, headings, bold, italic, `code` and tables with their alignments), all of it escaped: no HTML of the model reaches the page. The guide: [A conversational app](../guides/chat-kit.md).

The thread and the panel are the hard part, and the kit's: the stream, the calls, the frozen visuals, the frames at the version of the page, the bundle, the state. The shell around them (a sidebar, pages, an account menu, the language) is the host's: `createChat` with `sidebar: false`, and the client for the lists. The bricks below are public: from 2.0.0, a change that breaks them is a major version.

``` js
import { createChat, createClient } from 'bi-components/chat';

const chat = createChat(document.getElementById('chat'), { api: '/api', sidebar: true });
```

### Settings { #createchat-settings }

All optional.

| Setting | |
|---|---|
| `api` | The address of the [routes](python/conversation.md#routes): `POST <api>/ask` and `POST <api>/queries`, one request per query of the panel, and `<api>/conversations`, `<api>/artifacts`, `<api>/skills`. `python -m bi_components chat` and `create_chat_app` serve them. |
| `request(url, { json, headers, ...init })` | Sends every request of the chat (the questions, the queries of the panel, the conversations, the artifacts, the skills) and returns the `fetch` Response: the one place for your headers, a token, a setting of your host. `json` is a body, sent as JSON. By default `defaultRequest`, which yours may call. |
| `ask(question, { onEvent, signal })`, `resolveQuery(spec)` | Or your own: `question` is `{ contract, question, history, model? }`, `onEvent(event)` gets each event as it streams, `signal` aborts it (the Stop button). `readAnswer(response, onEvent)` reads an answer of either kind. |
| `body()` | What goes with each question and each query besides them (who is looking, the engine...): an object, or a function that returns one. |
| `history` | `{ base }`: one address per conversation and per artifact, under `base`, the path the page is served at ([below](#createchat-history)): reload, Back and Forward work. `create_chat_app` gives it in `GET <api>/settings`. `false`, or none: the kit writes no address. With it, a relative `api` (and `visual.components`, `dashboard.components`, `sidebar.api`) is read from `base`, never from the address of the page. |
| `titleSuffix` | With `history`: what follows the title of the tab (`" · My app"`). The kit names the tab after the artifact shown, else the conversation (`texts.title` while it is empty), or `texts.notFound`. |
| `onRoute(url)` | With `history`: an address under `base` that is not the kit's (`new`, `chat/<id>`, `artifact/<id>`, `skill/<id>`): a page of your shell. Called at the start, on Back and Forward, and by `chat.navigate`, with a `URL`; return `true` when you show that page, else the kit opens a new conversation in its place. Called with `null` when the kit shows its own again: hide your page. |
| `storageKey` | The prefix of the keys of the kit in `localStorage`, `bic-chat` by default: `<storageKey>-conversations` (the conversations kept in the browser, when the server keeps none) `<storageKey>-page` (with `history`: the draft of each conversation, the panels closed) and `<storageKey>-sidebar` (open or not), each with `contract`. One per person on a shared browser (`'bic-chat-' + id`), and `chat.clearLocal()` at sign-out. |
| `conversations` | A store of yours, `{ open(id) }` at least (and `list`, `save`, `rename`, `delete` for the sidebar and `save`), as `browserConversations` gives one: where the kit reads a conversation by its address, in place of `<api>/conversations`. |
| `conversation` | The one shown first, `{ id, title, messages, history, model?, metadata? }`; a new one by default. `metadata` is yours: a JSON object (`{}` by default, at most 16 KB) saved and opened with the conversation and given in the list (an account, a scope the person chose, to show and restore), never read by the kit. Set `chat.conversation.metadata`: it is saved with the next answer, or now with `chat.save()`. The page writes it: what it carries is checked again by `caller(request)` on the server, never trusted. |
| `visual`, `dashboard`, `state(artifact, current)` | The options of `mountVisual` (`resources`, `lang`, `theme`, `components`, `bundle`); those of the `embedDashboard` of the panel; the state a dashboard opens with. `GET <api>/settings` gives `visual` and `dashboard` for the bundle of the app. |
| `lang` | The language of the visuals and of the dashboards (their dates, their numbers, the words of the components): that of the page by default (`<html lang>`). `visual.lang` and `dashboard.lang` win over it. The words of the kit are in `texts`. |
| `texts` | The words of the interface: the thread, the composer, the panel, the sidebar, the errors and the buttons ([below](#createchat-texts)). |
| `status`, `note`, `connected` | The line of the composer and the line under it (HTML); the dot of the status in green. |
| `models` | The names of the models of the server, the first by default: with two or more, a selector in place of the status, whose choice stays with its conversation (`conversation.model`) and goes with each question (`model`); with one, its name as the status, connected; with none, `texts.offline`. `GET <api>/settings` gives them. |
| `quota` | True (`GET <api>/settings` gives it): the share of their [quota](python/conversation.md#quota) the person used, under the composer, read again after each question. Of several, the most used. False: show them yourself, with `quotaHtml`. |
| `sidebar` | `true` for a sidebar before the thread: **New chat**, the person's conversations (open, rename, delete), their artifacts (each opened alone, on the whole width, with **Show conversation** when the server says which holds it) and their skills (each read in a view of its own). `{ api }`: the address of these routes (the `api` of the chat by default); when the server keeps no conversation (404), they are kept in the browser (`storageKey`). `sidebar.storageKey` is gone: `createChat` refuses it, with `storageKey` in its place. Its button and Ctrl+B (Cmd+B on a Mac) hide and show it, the same in every view; over the view, and closed at first, on a narrow screen. `false` (the default): no sidebar, the shell is yours. `newChatButton` is gone: `createChat` refuses it. |
| `onSidebar(open)` | With a sidebar of your own (`sidebar: false`): the kit keeps whether it is open (in `localStorage`), listens to Ctrl+B (⌘B on a Mac), in the dashboards too, and puts **Show sidebar** first in the header of each of its views; called at each change. Read `chat.sidebarOpen` at the start; put `chat.sidebarButtonHtml('hide')` at the top of your sidebar and `chat.sidebarButtonHtml()` in the header of your pages. |
| `save` | Whether each conversation is saved when a question is asked, then after its answer (`PUT <api>/conversations/{id}`; in the browser when the server keeps none): with the sidebar by default. |
| `narrow` | The media query of a narrow screen, `(max-width: 920px)` by default. |
| `onSubmit(question)` | Before a question is sent: `false` keeps it in the composer (a dialog of yours, a sign-in). |
| `onAnswer(conversation, message)`, `onSave(conversation)` | An answer came (or an error, or Stop); the conversation was saved (on the server or in the browser): your list shows it. |
| `onOpen(conversation)`, `onNewChat()` | A conversation is shown, never during `createChat`, nor for the new one it starts with (the start is `chat.ready`); **New chat** was asked (given, it replaces the new chat of the kit: yours calls `chat.open`). |
| `recentArtifacts`, `onViewArtifacts()` | The page of a new conversation: a greeting (`texts.greeting`), the composer in the middle and the three most recent artifacts of the person (`GET <api>/artifacts`), each opened alone. `recentArtifacts: false`: no card. `onViewArtifacts`: shows your page of the artifacts, behind **View all**, which is there with it only. From the first question, the thread takes its place. |
| `onWide(wide)`, `onView(id)` | The dashboard alone, or not; the view of the panel (`preview`, `code`). |

`labels` is gone: `createChat` refuses it, with where its words go (`texts`).

### Addresses { #createchat-history }

With `history: { base }`, the kit keeps the address of what it shows, and reads it at the start: the page opens on it directly, with no new conversation first. The rule: a new entry of the history for another page, the same entry for another state of the same page.

| What is shown | Address | History | Reloaded |
|---|---|---|---|
| A new conversation | `new` | a new entry | a new conversation, its draft kept |
| A conversation started here | `chat/<id>`, as soon as its first question is sent, before the first word of the answer | in place of `new` | the conversation as saved (an answer still coming when the page closed: its question, `texts.interrupted` and **Retry**) |
| A conversation opened (the list, `openConversation`, `open`) | `chat/<id>` | a new entry | the same conversation, its draft kept, scrolled to its last exchange |
| An artifact in the panel, opened by hand or at the end of an answer | `chat/<id>?artifact=<id>`, `&version=<n>` for a version other than the latest | in place, from one artifact to another too | the panel open on it |
| The panel closed | unchanged | none | the panel closed (kept in `localStorage`, not in the address) |
| An artifact alone, on the whole width (**Expand**, the list of the sidebar, `showArtifact`) | `artifact/<id>`, `?version=<n>` | a new entry | the same; **Show conversation** goes to `chat/<id>?artifact=<id>` when it has one; closing it goes back to what opened it, as Back (opened by its address: its conversation) |
| A skill (the list of the sidebar, `showSkill`) | `skill/<id>` | a new entry | the same; closing it goes back to what opened it, as Back |
| The values of its view (`v.<name>`, [view values](components.md#view-values)) | `&v.<name>=<value>`, on the address of the artifact shown | in place | the same view; gone with another artifact or conversation |
| An unknown conversation | `new` | in place | a toast, `texts.unavailable` |
| An unknown artifact of a conversation | unchanged | — | the conversation, its panel says `texts.artifactGone` |
| An unknown artifact alone, an unknown skill | unchanged | — | `texts.notFound` |
| `base` itself | `chat/<id>` of `conversation`, else `new` | in place | |

Every address the kit builds (its routes, `static/<version>/`, the bundle, the frames) starts from `api` and the settings, never from the address of the page: serve the page at `base` and at every address under it (`create_chat_app` does, yours with `page=`). One `popstate` listener, the kit's: the pages of your shell under `base` come to `onRoute(url)`, and `chat.navigate(url, { replace })` opens one (`replace: true` for another tab of the same page); `openConversation`, `open` and `showArtifact` from a page of yours add an entry, as a click in the thread does. What stays yours: the addresses of your pages. The draft of each conversation is kept in `localStorage` (`<storageKey>-page`, 50 at most). A frame in another frame keeps its own history: the kit writes it all the same.

**Retry** is under the last answer when an error (the model, the server, the network) or Stop cut it, and asks its question again in its place, with nothing to declare. An answer that ended has none. `onRetry` is gone: `createChat` refuses it.

Not yet: an answer still coming when the page is reloaded is lost (the server stops when the page closes): with `save`, its question is kept, with **Retry**.

### The chat it returns { #createchat-chat }

| | |
|---|---|
| `root`, `main`, `header`, `title`, `thread`, `composer`, `panel`, `sidebar` | Its elements (`panel`: that of `mountArtifactPanel`; `sidebar`: the `<nav>`, or null). Write your buttons in `header` or `title`. |
| `client` | The client of the routes (`createClient`) on `api`, through `request`; null without `api`. |
| `conversations` | The store of the conversations in use: `client.conversations`, or the browser's when the server keeps none. |
| `conversation`, `asking` | The conversation on screen; whether an answer is coming. |
| `open(conversation)` | Shows a conversation the page holds. |
| `openConversation(id)` | Reads it (`GET <api>/conversations/{id}`, or the browser) and shows it; resolves with it. |
| `newChat()` | A new conversation (or `onNewChat`). |
| `send(question)`, `save(conversation?)` | Asks a question as the composer does; saves a conversation now, then `onSave`. |
| `showArtifact(id, version?)` | Shows an artifact alone, on the whole width, always (the latest without `version`): from the conversation on screen when it holds it, else read from `GET <api>/artifacts/{id}?version=`. **Show conversation** is there when it has one. Resolves with it. The card of the thread opens it in the panel, beside the conversation: `chat.navigate('chat/<id>?artifact=<id>')` from your page. |
| `showSkill(id)` | Shows a skill of the person, read from `GET <api>/skills/{id}`: its name, its description, its instructions. **Use in a new conversation** starts one (`onNewChat` when you give it) whose question begins with the skill to follow (`texts.skillQuestion`), the cursor at its end. **Share** is there when the `actions` of the skill hold `share`. **Delete** is there when they hold `delete`: confirmed, it calls `DELETE <api>/skills/{id}`, goes back to what opened the skill and says so. Resolves with the skill. |
| `openDestinations({ onClose })` | Opens the window of the [destinations](python/artifacts.md#destinations) of the person, for the account menu of your shell; the sidebar of the kit has it at its foot. `onClose`: once it is closed. |
| `navigate(url, { replace })` | With `history`: goes to an address under `base` (relative to it, or absolute), a new entry of the history or in place: a page of your shell (`onRoute`), or one of the kit. Throws without `history`. |
| `refresh()` | Asks the queries of the dashboard shown again, with the `body` of now (another person's rights): its selection and the address stay; what they may do with it is asked again too. The visuals of the thread are frozen: the figures the model read. |
| `ready` | A promise: resolved once the address read at the start is shown (`onOpen` runs after `createChat` returned). |
| `clearLocal()` | Forgets what the kit keeps in `localStorage` under `storageKey`: the conversations of the browser, the drafts, the panels closed. At sign-out. |
| `sidebarOpen`, `sidebarButtonHtml(which)` | Whether the sidebar is open (yours with `onSidebar`); the HTML of its button, `'show'` (the default) or `'hide'`: the kit handles the click and shows the one that applies. |
| `setSidebar(open)`, `setPanel(open)`, `setWide(wide)`, `setTheme(mode)` | The sidebar, the panel, the artifact alone on the whole width (a new entry of the history with `history`; `false`: back to its conversation), the theme of every frame (no reload). |
| `toast(text)`, `copy(text)`, `render()`, `destroy()` | A short message; a copy, said by a toast; drawn again; removed, its frames too. |

### `createClient({ api, request, texts })` { #createclient }

The routes of [`create_chat_app`](python/conversation.md#routes), for the shell of a host, through the same `request` function as `createChat` (`defaultRequest` by default): your headers are added in one place. Each method resolves with the JSON of the route, or throws an `Error` with the `detail` of the server and its `status` (404: the caller has no such store, or no such object).

| Method | Route |
|---|---|
| `conversations.list({ cursor, limit })` | `GET <api>/conversations`: `{ conversations, next_cursor }`, paged as the server pages them |
| `conversations.open(id)` | `GET <api>/conversations/{id}`: the conversation, refused when of another `contract` |
| `conversations.save(id, savedConversation(conversation))`, `.rename(id, title)`, `.delete(id)` | `PUT`, `PATCH`, `DELETE <api>/conversations/{id}`; `savedConversation` keeps its `metadata` |
| `artifacts.list({ cursor, limit, output, destination })`, `artifacts.open(id, version?)` | `GET <api>/artifacts`, those with an output or scheduled to a destination: each with its `outline`, `outputs` and `conversation`; `GET <api>/artifacts/{id}?version=`, with `versions`, `actions` and `schedules` |
| `artifacts.versions(id)`, `artifacts.restore(id, version, expectedVersion)` | `GET`, `POST <api>/artifacts/{id}/versions`; changed meanwhile, the error has `status` 409 and `latest` |
| `sharing.open(kind, id)`, `.share(kind, id, principal, level)`, `.unshare(kind, id, principal)`, `.transfer(kind, id, owner)`, `directory(text)` | `<api>/{kind}/{id}/sharing`, `<api>/directory?q=`; `kind`: `"artifacts"`, `"skills"` or `"destinations"` |
| `artifacts.sendable(id, version?)`, `artifacts.send(id, { version, deliveries, body })` | `GET`, `POST <api>/artifacts/{id}/send`: what may be sent and where; `deliveries` is `[{ output, destination }]`, or `{ output, emails }` for a list of addresses |
| `schedules.list(artifact)`, `.save(artifact, schedule, { body })`, `.update(id, { on }, { body })`, `.delete(id)` | `<api>/artifacts/{id}/schedules`, `<api>/schedules/{id}`: [schedules](python/artifacts.md#schedules) |
| `destinations.list()`, `.add({ name, kind, url })`, `.update(id, { name, url })`, `.delete(id)`, `.test(id)` | `<api>/destinations`, `<api>/destinations/{id}`, `<api>/destinations/{id}/test` |
| `skills.list()`, `skills.open(id)`, `skills.delete(id)` | `GET <api>/skills`, `GET`, `DELETE <api>/skills/{id}` (403: read-only) |
| `quota()` | `GET <api>/quota`: `[{ label, percent, exceeded, resets_at }]` of the person, `[]` without a [quota](python/conversation.md#quota) |
| `modelInput()` | `GET <api>/model-input`: `{ contract, system, tools }`, what the model receives with each question of this caller; refused when of another `contract` |
| `settings()` | `GET <api>/settings`: `{ title, models, note, history, visual?, dashboard? }`, to spread in the settings of `createChat`; refused when of another `contract`, or of none |
| `ask(question, { onEvent, signal, body })` | `POST <api>/ask` with `contract`, read by `readAnswer` |
| `queries(queries, { artifact, body, signal })` | `POST <api>/queries`: `queries` is `{ id: spec }`, `artifact` the `{ id, version }` of the dashboard they are the figures of, `body` the fields of your page beside them. Resolves with the JSON of the route, `{ answers }` and what your server adds: for a `resolveQuery` of your own (an engine your page asks itself for some queries, a note of the last query). |

`parseAddress(url, base)` and `formatAddress(route, base)` read and write the addresses of the kit (`{ page: 'new' | 'chat' | 'artifact' | 'host' | 'root', id, artifact, version, view, path }`), for the links of your shell. `browserConversations(localStorage, key)` has the same methods as `conversations`, on the browser. `readAnswer(response, onEvent, texts)` reads the answer of `api/ask`, Server-Sent Events or JSON, and refuses an event or an answer without `contract`, or with another, with a message that names both.

### Cards and thumbnails { #createchat-cards }

The same cards as the pages of the [playground](../examples/code/server.md), for a page of yours, in `chat.css`:

| Function | |
|---|---|
| `artifactOutline(html, { rows, perRow })` | The outline of a dashboard, read from its HTML with no DOM, no query, no frame: its first 4 rows, each the kinds of its components (`kpi`, `line`, `bar`, `pie`, `scatter`, `table`, `text`), as `layout.css` lays them out. |
| `thumbnailHtml(outline)` | Its thumbnail: a glyph per component (`.bic-thumb`); a bar and a line without one. |
| `artifactCardHtml(artifact, { tags, details, foot, action, texts })` | A card, `<li class="bic-card">`: the thumbnail (of `artifact.outline`, which `GET <api>/artifacts` gives, or read from `artifact.html` for one not saved), the title, `tags` and `details` (text), `foot` (HTML of yours under it). Its button has `data-action="open-artifact"`, `data-id` and `data-version`. |
| `skillCardHtml(skill, { details, foot, action })` | The card of a skill: its name and its description; `data-action="open-skill"`, `data-id`. |
| `quotaHtml(quotas, { texts, lang })` | The [quotas](python/conversation.md#quota) of `await chat.client.quota()`: a round gauge (the most used), then a bar for each with the date it starts again; `''` without one. Call it again when your menu opens. |

Put them in `<ul class="bic-cards">`. Their colours are the `--bic-card-*` variables of `chat.css`.

The other pages of a shell read the same texts and conversations as the thread:

| Function | |
|---|---|
| `textHtml(markdown)` | The HTML of a text as the thread shows an answer: paragraphs, lists, headings, bold, italic, `code` and tables, everything escaped first (no HTML of the text reaches the page). For the instructions of a skill, on a page of its own. |
| `artifactsOf(conversation)` | The dashboards of a conversation, from its `artifact` parts: a `Map` of each id to its versions, in the order they were saved. |
| `escapeHtml(text)` | The text, with `&`, `<`, `>` and `"` escaped: for the HTML of your shell. |

### The words { #createchat-texts }

`texts` takes any of these keys (`TEXTS`, exported, holds them in English); `{status}` and `{count}` are filled in, and those said beside a key.

| Where | Keys |
|---|---|
| The thread and the composer | `title` (a new conversation), `greeting`, `newPlaceholder` (a new conversation; your `placeholder` when you give only that one), `recentArtifacts`, `viewArtifacts`, `placeholder`, `send`, `stop`, `stopped`, `copy`, `copied`, `noCopy`, `retry`, `answering`, `thinking`, `thought`, `call`, `calls`, `refused`, `visual` (the title of a frame), `card`, `open`, `version`, `model`, `status`, `note`, `offline`, `quota` (`{percent}`), `quotaOf` (`{label}`, `{percent}`), `quotaResets` (`{date}`) |
| The errors | `noAnswer`, `interrupted`, `failed`, `cutShort`, `noModel`, `serverError`, `notSaved`, `loadFailed`, `missing` |
| The addresses | `unavailable` (an unknown conversation), `artifactGone`, `artifactGoneText` (an unknown artifact of a conversation), `notFound`, `notFoundText` (an unknown artifact alone) |
| The panel | `dashboard`, `view`, `preview`, `code`, `previous`, `next`, `empty`, `emptyText`, `codeText`, `of`, `back`, `backTitle`, `backPage`, `expand`, `expandTitle`, `shrink`, `shrinkTitle`, `close` |
| The sidebar | `newChat`, `sidebar`, `openSidebar`, `closeSidebar`, `conversations`, `noConversation`, `artifacts`, `skills`, `more`, `rename`, `delete`, `cancel`, `confirmDelete`, `untitled`, `skill`, `closeSkill`, `useSkill`, `skillQuestion` (`{name}`, `{id}`), `confirmDeleteSkill`, `skillDeleted` |
| The windows | `share`, `shareTitle` (`{title}`), `shareWith`, `shareLevel`, `owner`, `transfer`, `confirmTransfer` (`{name}`), `unshare`, `versions`, `versionsTitle` (`{title}`), `restore`, `restored`, `conflict` (`{name}`, `{date}`), `someone`, `reload`, `closeWindow` |
| A send | `sendTitle` (`{title}`), `sendNow`, `sending`, `sends`, `noSend`, `noDestination`, `sendEmails`, `sendEmailsHint`, `notAnEmail` (`{text}`), `byEmail` (`{output}`), `newDestination`, `remove` |
| The schedules | `schedule`, `scheduleTitle` (`{title}`), `schedules`, `noSchedule`, `addSchedule`, `scheduleEvery`, `everyDay`, `everyWeek`, `everyMonth`, `scheduleDay`, `scheduleOnDay` (`{day}`), `scheduleAt` (`{days}`, `{time}`, `{timezone}`), `scheduleTime`, `scheduleZone`, `scheduleTo`, `scheduleVersion`, `alwaysLatest`, `thisVersion` (`{version}`), `latestVersion`, `scheduleOthers`, `scheduleLatest`, `scheduleLatestOf` (`{names}`), `scheduleMine`, `scheduleRights` (`{name}`), `scheduleNext` (`{date}`), `scheduled`, `suspended`, `suspendedBy` (`{name}`), `suspend`, `resume`, `confirmDeleteSchedule` |
| The destinations | `destinations`, `destinationsText`, `addDestination`, `destinationName`, `destinationKind`, `destinationUrl`, `destinationKeep`, `destinationSecret`, `test`, `edit`, `save`, `confirmDeleteDestination` (`{name}`) |

A message of a server (the `detail` of a refusal) and a refusal of `contract` stay as the server or the kit writes them. The other exports (`icon`, `blockHtml`, `toolCallsHtml`...) may change.

## Former sections of this page { #moved }

[In Python](python/conversation.md#agent){ #in-python .moved }, [In Streamlit](python/streamlit.md#visual){ #in-streamlit .moved }, [In a chat you do not build](mcp-server.md){ #in-a-chat-you-do-not-build .moved }, [Check before you show](validate.md#validatedashboardhtml-options){ #check-before-you-show .moved }, [JSON instead of HTML](validate.md#json-instead-of-html){ #json-instead-of-html .moved }, [Why this format suits a model](../compare/build-it-yourself.md#why-tags-suit-a-model){ #why-this-format-suits-a-model .moved }, [Named measures, or SQL expressions](../guides/measures-and-sql.md#which-one-when){ #named-measures-or-sql-expressions .moved }, [Want this on your data?](../examples/code/server.md#swap-a-piece){ #want-this-on-your-data .moved }.
