---
budget: guide
---

# Generative AI

Language models are good at writing HTML. A model writes a short page with a few of the 27 tags; your application checks it and shows it in the [sandbox](model-in-your-app.md), on real data, with the rights of the person looking at it.

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/genai.svg"
</figure>

**Choose it when** people ask questions in words and should get a dashboard back: a chat in your product, an assistant, a report written on demand. The format suits a model: `<bar-chart measure="revenue" by="country">` is the whole chart, with no code to get wrong and no build; a mistake is a message the model reads and corrects; "compare with last year" changes one attribute. And what it writes runs in a frame that reaches no server.

--8<-- "docs/examples/_cards/playground.md"

## 1. Tell the model what it may write

The prompt holds three things: short instructions, the reference of the tags, and your measures with what they mean. The library generates the reference from its code, without what your engine refuses:

``` js
import { MANIFEST, componentsReference } from 'bi-components/manifest';

const reference = componentsReference(MANIFEST, { capabilities, setup: 'sandbox' });
```

Give labels and units with each measure, so the model picks the right one from a business question. Let the frame lay the page out (`<bi-row>`, `<tab-group>`) rather than letting the model write CSS. The files to paste and the rules that work: [The system prompt](../reference/generative-ai.md#the-system-prompt).

## 2. Check, correct, show

`createConversation` runs the loop: it sends the question, takes the HTML of the answer, validates it with your names, sends the problems back to the model (twice at most), and returns a dashboard you show only when it passes. The model call stays yours: no provider is built in, and the key stays on your server.

``` js
const conversation = createConversation({ model, measures });   // model: ({ system, messages }) => text
const answer = await conversation.ask('Revenue by country, compared with last year');
if (answer.ok) dashboard.load(answer.html);                      // dashboard: embedDashboard(element, { resolveQuery })
```

In Python, [`HtmlPrompt`](../reference/python/conversation.md#html-prompt) for a model without tools, [`Agent`](../reference/python/conversation.md#agent) for one that calls them; in Streamlit, [`dashboard` and `visual`](../reference/python/streamlit.md) show what they write. Some mistakes only show when the dashboard runs, a refused query or a failing script: `correctionMessage` turns them into the next question. Options and events: [The conversation loop](../reference/generative-ai.md#the-conversation-loop).

## 3. Answer its queries

The dashboard asks for measures by name, as one you wrote would. The Host checks each query, and your engine answers with the rights of the viewer, whatever the model wrote: see [A model in your app](model-in-your-app.md) and [Your server](your-server.md). Let the model write SQL expressions only on a table you expose whole: [Measures and SQL](measures-and-sql.md).

## Commentary: text and figures

A model that comments on a dashboard writes a [`<bi-markdown>`](../reference/components.md#text) after the components it comments on: its own words in Markdown, each figure as a `<bi-value>`. The figures come from the engine and follow the filters; only the words are the model's. The default instructions ask for it, and the validator warns (`markdown-figure`) when the text holds a number typed by hand.

``` html
<bi-markdown>
Revenue reached **<bi-value measure="revenue" compare="previous"></bi-value>**, from <bi-value measure="orders"></bi-value> orders.
</bi-markdown>
```

The words are written for the selection the model saw: a filter changes the figures, not the sentence around them. The text goes into the [outputs](outputs.md) with the rest.

## Where the model writes

| Where | See |
|---|---|
| A chat of your own | [AI SDK · 2 · B](../examples/code/ai-sdk.md), [Streamlit · 2 · B](../examples/code/streamlit.md) |
| Claude, ChatGPT, an MCP client | [Claude and ChatGPT](claude-chatgpt.md) |
| Open WebUI | [Open WebUI · 2 · B](../examples/code/open-webui.md) |
| Among the components of an agent: A2UI, json-render, Markdoc | [Generative UI catalogs](../reference/generative-ui-catalogs.md) |
| A tool whose input is JSON, not HTML | [JSON instead of HTML](../reference/generative-ai.md#json-instead-of-html) |

## Go further

| To | See |
|---|---|
| Measure a model and a prompt before you ship | [Evaluations](evals.md) |
| Check a dashboard yourself | [Check before you show](../reference/generative-ai.md#check-before-you-show) |
| What the sandbox guarantees | [Security model](security.md) |
