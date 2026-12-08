// A recorded conversation with an agent that answers in Markdoc: prose, with the tags of BI Components where the
// answer needs a figure, a chart, a table or a filter, and one tag of the application ({% ask-agent %}, a button).
// Each answer is parsed, checked and rendered to HTML by @markdoc/markdoc; the tags become the elements of BI
// Components, which draw themselves. No agent and no key: the answers are recorded (markdoc-conversation.json).
// The queries of the components are answered in this page by DuckDB-WASM, on the orders and the file of measures
// of ../data.
//
// What an application does, in order:
// 1. the Markdoc config: the tags of BI Components (markdocTags), next to the tags of the application;
//    the schema of the tags (markdocSchema) goes to the model;
// 2. each answer checked (validateMarkdoc): Markdoc's checks, then the validator of the library. The problems go
//    back to the agent, each with its line in the text;
// 3. the answer rendered to HTML (Markdoc.renderers.html), which the components draw;
// 4. what the viewer does (a filter, a button) goes back to the agent. HTML has no events to bind in the text:
//    the page follows the dashboard (watchDashboard) and the clicks on its own tags.
//
// The connection is the page's: one <source-table> for every answer, so a filter of one answer filters all.
import Markdoc from '@markdoc/markdoc';
import { markdocTags, markdocSchema, validateMarkdoc } from '../../../packages/markdoc/index.js';
import { loadComponents, watchDashboard } from '../../../packages/core.js';
import { startConversation } from './transcript.js';

const here = (file) => new URL(file, document.baseURI).href;

// The tag of the application, next to those of BI Components: a button that asks the agent a question
const appTags = {
  'ask-agent': {
    render: 'button',
    description: 'A button that asks the agent a question. Its text is the label.',
    attributes: { question: { type: String, required: true, description: 'The question sent to the agent.' } },
    transform(node, config) {
      const { question } = node.transformAttributes(config);
      return new Markdoc.Tag('button', { type: 'button', class: 'plain app-button', 'data-question': question }, node.transformChildren(config));
    },
  },
};

// The problems of validateMarkdoc, as the agent reads them
const problemsText = (errors) => `The answer was not shown. Fix these problems and send it again:\n${errors.map((error) => `- line ${error.line}: ${error.message}`).join('\n')}`;

async function main() {
  const [measures, conversation] = await Promise.all([
    fetch(here('../data/measures.json')).then((response) => response.json()),
    fetch(here('markdoc-conversation.json')).then((response) => response.json()),
  ]);

  // 1. The config of this application, and what the model is given: the schema of the tags
  const config = { tags: { ...markdocTags(), ...appTags } };
  document.getElementById('instructions').textContent = JSON.stringify(markdocSchema().tags, null, 2);

  let conversationApi;
  const transcript = document.getElementById('transcript');

  // 4. The buttons of the application. And the filters: once the viewer acted, what they selected goes to the
  // agent (the defaults of the filters, at start, are no news)
  transcript.addEventListener('click', (event) => {
    const button = event.target.closest?.('button[data-question]');
    if (button) {
      conversationApi.action('askAgent', { action: 'askAgent', params: { question: button.dataset.question } });
    }
  });
  let acted = false;
  const markActed = (event) => {
    if (event.target.closest?.('period-filter, value-filter, bar-chart, doughnut-chart, area-chart, line-chart, scatter-chart, histogram-chart, data-table')) {
      acted = true;
    }
  };
  transcript.addEventListener('pointerdown', markActed, true);
  transcript.addEventListener('keydown', markActed, true);
  watchDashboard(() => ({
    onChange(state, change) {
      if (acted && ['filters', 'dateRange'].includes(change?.type)) {
        conversationApi.action('filtersChanged', { action: 'filtersChanged', params: { filters: state.filters, dateRange: state.dateRange } });
      }
    },
  }));

  conversationApi = startConversation({
    conversation,
    transcript,
    kind: () => 'Markdoc',
    // 2. Each answer, checked
    check(source) {
      const result = validateMarkdoc(source, { measures, setup: 'page', config });
      return { ok: result.ok, errors: result.errors, problems: result.ok ? '' : problemsText(result.errors) };
    },
    // 3. The HTML of the answer: prose, and the elements of BI Components
    async render(source, holder) {
      await loadComponents();  // dist/bi-components.js, a chunk of its own: loaded with the first answer
      holder.classList.add('surface--markdoc');
      holder.innerHTML = Markdoc.renderers.html(Markdoc.transform(Markdoc.parse(source), config));
    },
  });
  await conversationApi.start();
}

main().catch((error) => {
  const shown = document.getElementById('failed');
  shown.textContent = String(error?.stack || error);
  shown.hidden = false;
});
