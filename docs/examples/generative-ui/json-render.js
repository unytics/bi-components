// A recorded conversation with an agent that writes json-render specs, drawn by @json-render/react: the
// catalog of BI Components for the figures, and a few components of the application (Card, Stack, Text, Button)
// for the rest, in the same spec. @json-render/react ships no components of its own: an application registers
// its own, or a set such as shadcn. No agent and no key: the specs are recorded (json-render-conversation.json).
// The queries of the components are answered in this page by DuckDB-WASM, on the orders and the file of
// measures of ../data. No JSX: it runs bundled as it is.
//
// What an application does, in order:
// 1. the catalog (biCatalog with its own components and actions); catalog.prompt with biRules goes to the model;
// 2. each spec checked (validateSpec): the problems go back to the agent, each with the key of its element;
// 3. the spec rendered with the registry (biRegistry);
// 4. what the viewer does (a filter, a button) goes back to the agent through an action of the catalog.
//
// The connection is the page's: one <source-table> for every spec, so a filter of one answer filters all.
import { createElement as h, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { z } from 'zod';
import { JSONUIProvider, Renderer } from '@json-render/react';
import { biRules, validateSpec, problemsText } from '../../../packages/json-render/index.js';
import { biCatalog, biRegistry } from '../../../packages/json-render/react.js';
import { startConversation } from './transcript.js';

const here = (file) => new URL(file, document.baseURI).href;

// The components of the application, next to those of BI Components
const components = {
  Card: { props: z.object({ title: z.string().nullish() }), slots: ['default'], description: 'A card around its children.' },
  Stack: { props: z.object({ direction: z.enum(['vertical', 'horizontal']).nullish() }), slots: ['default'], description: 'Its children one under the other, or side by side.' },
  Text: { props: z.object({ text: z.string(), variant: z.enum(['body', 'caption']).nullish() }), description: 'A paragraph.' },
  Button: { props: z.object({ label: z.string() }), events: ['press'], description: 'A button: bind "press" to an action.' },
};
const render = {
  Card: ({ props, children }) => h('section', { className: 'app-card' }, props.title ? h('h3', null, props.title) : null, children),
  Stack: ({ props, children }) => h('div', { className: `app-stack app-stack--${props.direction || 'vertical'}` }, children),
  Text: ({ props }) => h('p', { className: `app-text app-text--${props.variant || 'body'}` }, props.text),
  Button: ({ props, emit }) => h('button', { type: 'button', className: 'plain app-button', onClick: () => emit('press') }, props.label),
};
const actions = {
  filtersChanged: {
    params: z.object({ filters: z.record(z.string(), z.unknown()).nullish(), dateRange: z.array(z.string()).nullish() }),
    description: 'Tell the agent what the viewer selected.',
  },
  askAgent: { params: z.object({ question: z.string() }), description: 'Ask the agent a question.' },
};

async function main() {
  const [measures, conversation] = await Promise.all([
    fetch(here('../data/measures.json')).then((response) => response.json()),
    fetch(here('json-render-conversation.json')).then((response) => response.json()),
  ]);

  // 1. The catalog of this application: its measures, its components, its actions
  const catalog = biCatalog({ measures, components, actions });
  document.getElementById('instructions').textContent = catalog.prompt({ customRules: biRules({ measures }) });

  // 3. The registry: no `source`, the page has its <source-table>. 4. The actions go to the transcript
  let conversationApi;
  const tell = (name) => async (params) => conversationApi.action(name, { action: name, params });
  const { registry, handlers } = biRegistry(catalog, {
    components: render,
    actions: { filtersChanged: tell('filtersChanged'), askAgent: tell('askAgent') },
  });

  conversationApi = startConversation({
    conversation,
    transcript: document.getElementById('transcript'),
    kind: () => 'spec',
    // 2. Each spec, checked
    check(spec) {
      const result = validateSpec(spec, { measures });
      return { ok: result.ok, errors: result.errors, problems: result.ok ? '' : problemsText(result.errors) };
    },
    async render(spec, holder) {
      createRoot(holder).render(h(StrictMode, null,
        h(JSONUIProvider, { registry, initialState: spec.state || {}, handlers: handlers(() => undefined, () => ({})) },
          h(Renderer, { spec, registry }))));
    },
  });
  await conversationApi.start();
}

main().catch((error) => {
  const shown = document.getElementById('failed');
  shown.textContent = String(error?.stack || error);
  shown.hidden = false;
});
