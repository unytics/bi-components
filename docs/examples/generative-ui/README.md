# Generative UI: A2UI, json-render and Markdoc

An agent does not always answer with a whole dashboard. In a chat built on [A2UI](https://a2ui.org) or [json-render](https://json-render.dev), it places components next to the other components of the interface: a card, a text, a button, and a bar chart of BI Components. In [Markdoc](https://markdoc.dev), it writes sentences with tags where a figure or a chart is needed. In every case the agent names measures and dimensions; the engine of the page computes the figures.

These three pages are one recorded conversation, written three times. Same questions, same measures, same data: open them side by side to compare the formats.

| Page | The agent writes | Drawn by |
|---|---|---|
| [A conversation in A2UI](a2ui.html) | A2UI 1.0 messages (`createSurface`, `updateComponents`), with the [A2UI catalog](../../guides/generative-ui-catalogs.md#a2ui) of BI Components and the basic catalog of A2UI (`Card`, `Column`, `Row`, `Text`, `Button`) | the Lit renderer of A2UI |
| [A conversation in json-render](json-render.html) | json-render specs, with the [json-render catalog](../../guides/generative-ui-catalogs.md#json-render) of BI Components and components of the application (`Card`, `Stack`, `Text`, `Button`) | the React renderer of json-render |
| [A conversation in Markdoc](markdoc.html) | Markdoc text: sentences, the [Markdoc tags](../../guides/generative-ui-catalogs.md#markdoc) of BI Components, and one tag of the application (`{% ask-agent %}`, a button) | Markdoc, to HTML |

The A2UI and json-render catalogs are frozen: fixes only. They keep working and get bug fixes, no new features ([what frozen means](https://github.com/unytics/bi-components/blob/main/CONTRIBUTING.md#frozen)). The Markdoc tags are not frozen.

No model and no key: the replies are recorded. Everything after the model is real: each reply is checked by the validator, drawn by the real renderer, and its queries are answered in the page by DuckDB-WASM, on the [sample orders](https://github.com/unytics/bi-components/tree/main/docs/examples/data) and their file of measures.

## What each turn shows

1. **How are sales doing this year?** Key figures with a comparison to last year, and a line chart against last year, in a card with a text. In Markdoc, the figures are also inside the sentences (`{% inline-value %}`).
2. **Where does the revenue come from?** A horizontal bar chart with a breakdown, a doughnut, a stacked area over time, and a button that sends an action to the agent.
3. **Do the countries with a bigger basket sell more?** A scatter chart and a histogram. The first reply names a measure that does not exist: the validator refuses it, the problem goes back to the agent (with the id of its component, or its line in the Markdoc text), and the corrected reply is drawn.
4. **I want to look at one channel and one period.** A period filter, a value filter and a table. The page has one connection: the filters drive every answer above.
5. **The viewer clicks a filter.** The action goes to the agent and is shown in the transcript; the agent's recorded answer to it is drawn.

Open "What the agent sent" under each answer to read the messages, the spec or the text. At the bottom of each page, the instructions of the catalog: what the agent is given in its prompt.

## The files

- `a2ui.js`, `json-render.js`, `markdoc.js`: one file per format. Each comment at the top lists what an application does, in order: the catalog for its measures, each reply checked (`validateA2ui`, `validateSpec`, `validateMarkdoc`), the reply drawn, what the viewer does sent back to the agent.
- `a2ui-conversation.json`, `json-render-conversation.json`, `markdoc-conversation.json`: the recorded replies, turn by turn.
- `transcript.js`: the transcript shared by the three pages: the question, what the agent sent, what the validator sent back, the answer.
- `a2ui.html`, `json-render.html`, `markdoc.html`, `conversation.css`: the pages. Each holds one `<source-table>`, the connection of the application for every answer.

The unit tests check every recorded reply with the validators (`tests/catalogs.test.mjs`, `tests/markdoc.test.mjs`); the browser tests open the three pages (`tests/e2e/run.mjs`, "conversation").

## Run them locally

The pages import npm packages (A2UI, Lit, json-render, React, Markdoc): they are bundled by `npm run build:examples`. From the root of the repository:

``` bash
npm ci && npm run build && npm run build:examples
python3 -m http.server 8000
```

Then open <http://localhost:8000/docs/examples/generative-ui/a2ui.html>.

Guide: [A2UI, json-render and Markdoc catalogs](../../guides/generative-ui-catalogs.md). To choose between these formats, a tool that takes a whole dashboard, and a sandbox: [A2UI, json-render, Markdoc, CopilotKit, AI SDK](../../compare/generative-ui.md).
