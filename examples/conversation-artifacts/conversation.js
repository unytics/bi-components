// embedConversation: the Host side of the conversation frame. A prototype kept in this example, not part of the
// library: see docs/todo/done/model-reads-data.md (§7.3) for the function the library may offer later.
//
// The frame is made by embedDashboard, as for any dashboard: sandboxed, no network, bi-components.js in it. Two
// files of this folder run in it too: rows_answer.js and conversation_frame.js, the instant engine and the protocol.
// They are read by the Host and written inline in the document of the frame, before bi-components.js runs (given in
// `resources`, the frame would download them with CORS, which a plain local server does not answer). The library
// refuses nothing here by itself: resolveQuery below refuses every query of the frame.
//
// The Host keeps the text of the document. It adds messages and state entries to its text, then sends them to the
// frame, which adds them to its own copy. It never reads the document of the frame back: saving is keeping `text`.
// `onChange(text)` is called each time that text changes (the Code view of the page shows it).
import { embedDashboard } from '../../assets/bi-components/4405a700f5ed/bi-components-host.js';  // built by `npm run build`

const OWN_TYPES = ['ready', 'open-artifact'];
// What only the Host writes, removed from a message of the model: the state, the cards, the envelope. And what the
// thread does not take: scripts (they could rewrite the figures of other messages) and the sources of a page.
const HOST_ONLY = 'script, bi-artifact-card, bi-message, bi-conversation, source-view, source-table, source-api, source-cube, source-supabase';

const escapeHtml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// In the text of a <script> element: no "<", so that no value can close it
// Readable in the saved text: one key per line, and one line per element of a list (a column, a row of the result).
const scriptJson = (value) => {
  // A value on one line, with a space after each comma and colon: a long row wraps between its fields
  const line = (item) => (Array.isArray(item) ? `[${item.map(line).join(', ')}]`
    : item && typeof item === 'object' ? `{${Object.entries(item).map(([key, inner]) => `${JSON.stringify(key)}: ${line(inner)}`).join(', ')}}`
      : JSON.stringify(item) ?? 'null');
  const text = value && typeof value === 'object' && !Array.isArray(value)
    ? `{\n${Object.entries(value).map(([key, item]) => `  ${line(key)}: ${Array.isArray(item) && item.length
      ? `[\n${item.map((element) => `    ${line(element)}`).join(',\n')}\n  ]`
      : line(item)}`).join(',\n')}\n}`
    : line(value);
  return text.replace(/</g, '\\u003c');
};
// The document of the frame before any message: the two scripts of the frame, inline
const SHELL = Promise.all(['rows_answer.js', 'conversation_frame.js'].map((file) => fetch(new URL(file, import.meta.url)).then((response) => response.text())))
  .then((codes) => codes.map((code) => `<script>${code.replace(/<\/script/gi, '<\\/script')}</script>`).join('\n'));
const STATE = /<script type="application\/json" data-bi-state="(q_[0-9a-f]{8})">([\s\S]*?)<\/script>/g;

export const emptyConversation = (title = 'New conversation') => `<bi-conversation lang="en" title="${escapeHtml(title)}">\n</bi-conversation>\n`;

export function cardHtml({ ref, version, title }) {
  return `<bi-artifact-card ref="${escapeHtml(ref)}" version="${Number(version)}" title="${escapeHtml(title)}"></bi-artifact-card>`;
}

// The HTML of a message of the model, without what only the Host writes. Parsed in an inert document of the Host
// page: nothing in it runs. Returns { html, removed: ['<script data-bi-state="q_...">', ...] }.
export function cleanModelHtml(html) {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const removed = [];
  for (const element of doc.body.querySelectorAll(HOST_ONLY)) {
    if (!element.isConnected) {
      continue;  // inside an element removed already
    }
    const state = element.getAttribute('data-bi-state');
    removed.push(`<${element.localName}${state ? ` data-bi-state="${state}"` : ''}>`);
    element.remove();
  }
  return { html: doc.body.innerHTML.trim(), removed };
}

export function embedConversation(container, { document: saved, css = '', onOpenArtifact, onLog = () => {}, onChange = () => {} } = {}) {
  let text = saved || emptyConversation();
  let ready = false;
  // The last message number of a document: new messages follow it
  const lastId = () => Math.max(0, ...[...text.matchAll(/<bi-message [^>]*id="m(\d+)"/g)].map((match) => Number(match[1])));
  let sequence = lastId();
  const stats = { refusedQueries: 0 };

  const frame = embedDashboard(container, {
    css,
    layout: false,
    title: 'Conversation',
    state: { theme: { mode: 'light' }, variables: { locale: 'en-GB' } },
    // The thread reads its state: it never asks for data. A query from it is refused, and counted
    async resolveQuery(spec) {
      stats.refusedQueries += 1;
      onLog({ direction: 'host', message: { type: 'refused', note: `QUERY_REQ from the conversation frame refused (${spec.table || spec.mode})`, spec } }, true);
      throw new Error('The conversation never asks for data: its figures are in its state');
    },
    onLog: ({ direction, message }) => {
      if (!OWN_TYPES.includes(message.type)) {
        onLog({ direction: direction === 'in' ? 'thread-in' : 'thread-out', message });
      }
    },
  });

  function post(message) {
    if (!ready) {
      return;  // the frame gets the whole text when it is ready
    }
    onLog({ direction: 'thread-out', message });
    frame.iframe.contentWindow?.postMessage(message, '*');
  }

  // The frame of embedDashboard relays what its document sends: the sender is the iframe the Host created
  const listener = async (event) => {
    if (event.source !== frame.iframe.contentWindow || !OWN_TYPES.includes(event.data?.type)) {
      return;
    }
    onLog({ direction: 'thread-in', message: event.data });
    if (event.data.type === 'ready') {
      ready = true;
      post({ type: 'conversation', html: text });
    }
    else if (event.data.type === 'open-artifact') {
      // A request, not an order: the Host checks it (onOpenArtifact returns false to refuse)
      const ref = String(event.data.ref ?? '').slice(0, 50);
      const version = Number(event.data.version);
      if (await onOpenArtifact?.({ ref, version }) === true) {
        post({ type: 'artifact-opened', ref, version });
      }
    }
  };
  window.addEventListener('message', listener);

  // Each state entry comes right after the message of the agent that queried it: the text says which answer made
  // which result (the frame reads the entries wherever they are). Until that message is final, its entries wait here.
  let waiting = [];  // [[id, entry]]
  const stateScript = ([id, entry]) => `<script type="application/json" data-bi-state="${id}">\n${scriptJson(entry)}\n</script>\n`;
  const insertMessage = (fragment, entries = []) => {
    const index = text.lastIndexOf('</bi-conversation>');
    text = `${text.slice(0, index)}${fragment}\n${entries.map(stateScript).join('')}${text.slice(index)}`;
    onChange(text);
  };

  const conversation = {
    frame,
    stats,
    get text() {
      return text;
    },
    // A user message: its text, escaped by the Host
    addMessage({ role = 'user', text: words }) {
      const id = `m${++sequence}`;
      const html = `<p>${escapeHtml(words)}</p>`;
      insertMessage(`<bi-message from="${role}" id="${id}">${html}</bi-message>`);
      post({ type: 'message', id, role, html, done: true });
      return id;
    },
    // The answer to come: shown as a loader while the agent thinks, never saved
    startMessage() {
      const id = `m${++sequence}`;
      post({ type: 'message', id, role: 'assistant', pending: true });
      return id;
    },
    // A piece of text while the agent writes: shown, never saved
    appendText(id, delta) {
      post({ type: 'message', id, role: 'assistant', delta });
    },
    // The final message: cleaned, then saved and shown. `cards`: the artifact cards the Host adds
    finishMessage(id, modelHtml, { cards = [] } = {}) {
      const { html: clean, removed } = cleanModelHtml(modelHtml);
      const html = [clean, ...cards.map(cardHtml)].join('\n');
      insertMessage(`<bi-message from="assistant" id="${id}">${html}</bi-message>`, waiting);
      waiting = [];
      post({ type: 'message', id, role: 'assistant', html, done: true });
      return { html, removed };
    },
    // The only way to the state: an entry the server computed for the person in the conversation
    addState(id, entry) {
      if (!/^q_[0-9a-f]{8}$/.test(id)) {
        throw new Error(`Not an identifier of a result: ${id}`);
      }
      if (conversation.entries()[id]) {
        return false;  // already in the document
      }
      waiting.push([id, entry]);  // saved with the message that cites it (finishMessage)
      post({ type: 'state', id, entry });
      return true;
    },
    artifactOpened({ ref, version }) {
      post({ type: 'artifact-opened', ref, version });
    },
    // The state entries of the document, read from the text of the Host: { q_...: entry }
    entries() {
      return Object.fromEntries([...[...text.matchAll(STATE)].map((match) => [match[1], JSON.parse(match[2])]), ...waiting]);
    },
    // Another document (a saved one) in the same frame: the frame is loaded again, then gets the text
    load(nextText) {
      text = nextText;
      waiting = [];
      onChange(text);
      ready = false;
      sequence = lastId();
      SHELL.then((shell) => frame.load(shell));
    },
    destroy() {
      window.removeEventListener('message', listener);
      frame.destroy();
    },
  };
  SHELL.then((shell) => frame.load(shell));
  return conversation;
}
