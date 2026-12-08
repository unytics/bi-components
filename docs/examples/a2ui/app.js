// An A2UI surface with the catalog of BI Components, rendered by the Lit renderer of A2UI. No agent and no key:
// the message of the agent is recorded (agent-message.json). The queries of the components are answered in the
// browser by DuckDB-WASM, on the orders and the file of measures of the examples.
//
// What an application does, in order:
// 1. the catalog for its measures (biCatalog), with its connection: here a file, often a <source-api>;
// 2. each message of the agent checked (validateA2ui) before it is processed: the problems go back to the agent,
//    each with the id of its component;
// 3. the messages given to the MessageProcessor of A2UI, the surfaces drawn by <a2ui-surface>;
// 4. what the viewer does (a filter, the period) goes back to the agent as an A2UI action.
//
// ?message=unknown-measure shows a message the validator refuses.
import { html, render } from 'lit';
import '@a2ui/lit';
import { MessageProcessor } from '@a2ui/web_core';
import { basicCatalog } from '@a2ui/web_core/catalogs/basic/v1';
import { validateA2ui, problemsText } from '../../../packages/a2ui/index.js';
import { biCatalog } from '../../../packages/a2ui/lit.js';

const CATALOG_ID = 'https://unytics.io/bi-components/examples/a2ui/catalog.json';
const here = (file) => new URL(file, import.meta.url).href;
const show = (id, text) => { document.getElementById(id).textContent = text; };

const example = { outbound: [], problems: null };
window.example = example;

async function main() {
  const measures = await (await fetch(here('../data/measures.json'))).json();
  const which = new URLSearchParams(location.search).get('message') || '';
  const messages = await (await fetch(here(`agent-message${which ? `-${which}` : ''}.json`))).json();

  // 1. The catalog of this application: its measures, its id, its connection
  const catalog = biCatalog({
    catalogId: CATALOG_ID,
    measures,
    source: { tag: 'source-table', name: 'orders', url: here('../data/orders.csv'), 'date-column': 'date', 'measures-file': here('../data/measures.json') },
  });
  show('instructions', catalog.instructions);

  // 2. The message of the agent, checked
  const result = validateA2ui(messages, { catalogId: CATALOG_ID, measures });
  example.problems = result.errors;
  if (!result.ok) {
    show('problems', problemsText(result.errors));
    document.getElementById('problems').hidden = false;
    return;
  }

  // 3. The surfaces. Actions go to the agent: here, a panel
  const processor = new MessageProcessor([catalog, basicCatalog], undefined, {
    outboundListener: (message) => {
      example.outbound.push(message);
      show('outbound', example.outbound.map((item) => JSON.stringify(item, null, 2)).join('\n\n'));
    },
    unifiedOutbound: true,
  });
  const surfaces = [];
  processor.onSurfaceCreated((surface) => {
    surfaces.push(surface);
    render(html`${surfaces.map((item) => html`<a2ui-surface .surface=${item}></a2ui-surface>`)}`, document.getElementById('surfaces'));
  });
  processor.processMessages(messages);
}

main().catch((error) => show('problems', String(error?.stack || error)));
