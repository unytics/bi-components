// A recorded conversation with an agent that writes A2UI 1.0, drawn by the Lit renderer of A2UI: the catalog of
// BI Components for the figures, the basic catalog of A2UI (Card, Column, Row, Text, Button) for the rest, in
// the same surfaces. No agent and no key: the messages are recorded (a2ui-conversation.json). The queries of the
// components are answered in this page by DuckDB-WASM, on the orders and the file of measures of ../data.
//
// What an application does, in order:
// 1. the catalog for its measures (biCatalog); its instructions go into the prompt of the agent;
// 2. each message of the agent checked (validateA2ui) before it is processed: the problems go back to the agent,
//    each with the id of its component, and the agent writes the message again;
// 3. the messages given to the MessageProcessor of A2UI, each surface drawn by <a2ui-surface>;
// 4. what the viewer does (a filter, a button) goes back to the agent as an A2UI action.
//
// The connection is the page's: one <source-table> for every surface, so a filter of one answer filters all.
import { html, render } from 'lit';
import '@a2ui/lit';
import { MessageProcessor } from '@a2ui/web_core';
import { basicCatalog } from '@a2ui/web_core/catalogs/basic/v1';
import { validateA2ui, problemsText } from '../../../packages/a2ui/index.js';
import { biCatalog } from '../../../packages/a2ui/lit.js';
import { startConversation } from './transcript.js';

const CATALOG_ID = 'https://unytics.io/bi-components/examples/generative-ui/catalog.json';
const here = (file) => new URL(file, document.baseURI).href;

async function main() {
  const [measures, conversation] = await Promise.all([
    fetch(here('../data/measures.json')).then((response) => response.json()),
    fetch(here('a2ui-conversation.json')).then((response) => response.json()),
  ]);

  // 1. The catalog of this application: its measures and its id. No `source`: the page has its <source-table>
  const catalog = biCatalog({ catalogId: CATALOG_ID, measures });
  document.getElementById('instructions').textContent = catalog.instructions;

  // 3. The surfaces, each in the turn that created it. 4. The actions go to the transcript, as to an agent
  let conversationApi;
  const processor = new MessageProcessor([catalog, basicCatalog], undefined, {
    outboundListener: (message) => conversationApi.action(message.action?.name ?? 'message', message),
    unifiedOutbound: true,
  });
  const holders = new Map();
  processor.onSurfaceCreated((surface) => {
    const holder = holders.get(surface.id);
    if (holder) {
      render(html`<a2ui-surface .surface=${surface}></a2ui-surface>`, holder);
    }
  });

  // 2. Every message the agent sent so far, accepted: an update is checked with the surface it changes
  const accepted = [];
  const surfacesOf = (messages) => new Set(messages.map((message) => (message.createSurface ?? message.updateComponents ?? message.deleteSurface)?.surfaceId));

  conversationApi = startConversation({
    conversation,
    transcript: document.getElementById('transcript'),
    kind: (messages) => messages.map((message) => Object.keys(message).find((key) => key !== 'version')).join(', '),
    check(messages) {
      const touched = surfacesOf(messages);
      const result = validateA2ui([...accepted, ...messages], { catalogId: CATALOG_ID, measures });
      const errors = result.errors.filter((error) => touched.has(error.surfaceId));
      return { ok: !errors.length, errors, problems: errors.length ? problemsText(errors) : '' };
    },
    async render(messages, holder) {
      accepted.push(...messages);
      for (const message of messages) {
        if (message.createSurface) {
          holders.set(message.createSurface.surfaceId, holder);
        }
        else if (message.updateComponents) {
          holder.append(Object.assign(document.createElement('p'), { className: 'hint', textContent: `Applied to the surface "${message.updateComponents.surfaceId}" above.` }));
        }
      }
      processor.processMessages(messages);
    },
  });
  await conversationApi.start();
}

main().catch((error) => {
  const shown = document.getElementById('failed');
  shown.textContent = String(error?.stack || error);
  shown.hidden = false;
});
