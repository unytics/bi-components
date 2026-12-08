// A json-render spec with the catalog of BI Components, rendered by @json-render/react. No agent and no key:
// the spec of the agent is recorded (agent-spec.json). The queries of the components are answered in the browser
// by DuckDB-WASM, on the orders and the file of measures of the examples. No JSX: it runs bundled as it is.
//
// What an application does, in order:
// 1. the catalog for its measures (biCatalog), whose prompt goes to the model with biRules;
// 2. each spec of the agent checked (validateSpec): the problems go back to the agent, each with the key of
//    its element;
// 3. the spec rendered with the registry (biRegistry), whose Dashboard holds the connection;
// 4. what the viewer does (a filter, the period) goes back to the agent through an action of the catalog.
//
// ?spec=unknown-measure shows a spec the validator refuses.
import { createElement as h, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { z } from 'zod';
import { JSONUIProvider, Renderer } from '@json-render/react';
import { biRules, validateSpec, problemsText } from '../../../packages/json-render/index.js';
import { biCatalog, biRegistry } from '../../../packages/json-render/react.js';

const here = (file) => new URL(file, import.meta.url).href;
const show = (id, text) => { document.getElementById(id).textContent = text; };

const example = { told: [], problems: null };
window.example = example;

async function main() {
  const measures = await (await fetch(here('../data/measures.json'))).json();
  const which = new URLSearchParams(location.search).get('spec') || '';
  const spec = await (await fetch(here(`agent-spec${which ? `-${which}` : ''}.json`))).json();

  // 1. The catalog of this application: its measures, and an action that tells the agent what the viewer did
  const catalog = biCatalog({
    measures,
    actions: { tellAgent: { params: z.object({ filters: z.record(z.string(), z.unknown()).nullish() }), description: 'Tell the agent what the viewer selected.' } },
  });
  show('prompt', catalog.prompt({ customRules: biRules({ measures }) }));

  // 2. The spec of the agent, checked
  const result = validateSpec(spec, { measures });
  example.problems = result.errors;
  if (!result.ok) {
    show('problems', problemsText(result.errors));
    document.getElementById('problems').hidden = false;
    return;
  }

  // 3. The registry, with the connection of the Dashboard, and the action
  const { registry, handlers } = biRegistry(catalog, {
    source: { tag: 'source-table', name: 'orders', url: here('../data/orders.csv'), dateColumn: 'date', measuresFile: here('../data/measures.json') },
    actions: {
      tellAgent: async (params) => {
        example.told.push(params);
        show('told', example.told.map((item) => JSON.stringify(item)).join('\n'));
      },
    },
  });
  const root = createRoot(document.getElementById('spec'));
  root.render(h(StrictMode, null,
    h(JSONUIProvider, { registry, initialState: spec.state || {}, handlers: handlers(() => undefined, () => ({})) },
      h(Renderer, { spec, registry }))));
}

main().catch((error) => show('problems', String(error?.stack || error)));
