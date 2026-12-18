// The chat kit of BI Components: an optional starting point for a conversational app, to copy and adapt. A thread of
// messages, a composer, the calls of the model folded under each answer, its frozen visuals each in a sandboxed
// frame (mountVisual), and a panel for the live dashboards it saves (mountArtifactPanel). Its look is chat.css.
//
//   import { createChat } from 'bi-components/chat';            // dist/bi-components-chat.js, next to bi-components-host.js
//   const chat = createChat(document.getElementById('chat'), { api: '/api' });
//
// It renders the parts of bi_components.agent (`Agent`): { type: 'text' | 'thinking' | 'tool' | 'visual' | 'artifact', ... },
// as they come: with `api`, it asks POST <api>/ask { question, history, model? } with `Accept: text/event-stream`, and shows
// the events of `Agent.stream` as the server sends them (the thinking in a block that folds once the answer starts,
// the text as it is written, each call as it starts and ends, each visual and dashboard when it is ready); the last
// one is { parts, history, title }. A server that answers JSON is read as before. The panel asks POST <api>/queries,
// one request per query; `python -m bi_components chat` serves both. Or give `ask(request, { onEvent, signal })` and
// `resolveQuery(spec)` of your own (`readAnswer(response, onEvent)` reads either answer). Not in bi-components.js nor in the host module: a page that brings its own chat
// (Open WebUI, the AI SDK, an MCP App) never loads it.
//
// With `sidebar: true`, a sidebar before the thread: New chat, the conversations of the person (open, rename, delete),
// their artifacts (opened in the panel) and their skills (read), from <api>/conversations, <api>/artifacts and
// <api>/skills (bi_components.chat serves them, on the stores of `Caller`). A server without a store of
// conversations (404): they are kept in the browser (localStorage), with `contract`.
import { mountVisual, mountArtifactPanel, httpResolver } from './bi-components-host.js';
import { CONTRACT, showContract } from './capabilities.js';

const ICONS = {
  newChat: '<path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.4 2.6a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4Z"/>',
  sidebar: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
  pencil: '<path d="M21.2 6.8a2.8 2.8 0 0 0-4-4L3.8 16.2a2 2 0 0 0-.5.8l-1.3 4.4a.5.5 0 0 0 .6.6l4.4-1.3a2 2 0 0 0 .8-.5z"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
  book: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  retry: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  send: '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  expand: '<path d="M15 3h6v6"/><path d="m21 3-7 7"/><path d="m3 21 7-7"/><path d="M9 21H3v-6"/>',
  chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  dashboard: '<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>',
  stop: '<rect width="10" height="10" x="7" y="7" rx="1.5" fill="currentColor" stroke="none"/>',
};
export const icon = (name, size = 16, stroke = 1.75) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || name}</svg>`;
export const escapeHtml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// The text of the model, as Markdown, the little of it a chat answer uses: paragraphs, lists (- or 1.), headings (#),
// tables (as GitHub writes them), **bold**, *italic* and `code`. Everything is escaped first: no HTML of the model
// ever reaches the page. Its own reader, not the one of <bi-markdown> (src/markdown.js), which reads no table.
const inline = (text) => escapeHtml(text)
  .replace(/`([^`\n]+)`/g, '<code>$1</code>')
  .replace(/\*\*(?=\S)([^*]*?\S)\*\*/g, '<strong>$1</strong>')
  .replace(/(^|[^*\w])\*(?=\S)([^*\n]*?\S)\*(?![*\w])/g, '$1<em>$2</em>');
const ITEM = /^\s{0,3}(?:([-*+])|(\d{1,3})[.)])\s+(.*)$/;
const HEADING = /^\s{0,3}#{1,6}\s+(.*?)\s*#*$/;

// The cells of a row of a table: the pipes at its ends are optional, \| is a pipe in a cell, and so is a pipe inside
// `code` (a run of backticks up to the next run of the same length). Read once, from left to right.
export function cellsOf(row) {
  const text = row.trim().replace(/^\|/, '');
  const cells = [];
  let cell = '';
  let ended = false;   // the last character was a pipe between two cells
  let i = 0;
  while (i < text.length) {
    ended = false;
    if (text[i] === '\\' && text[i + 1] === '|') { cell += '|'; i += 2; }
    else if (text[i] === '|') { cells.push(cell); cell = ''; ended = true; i += 1; }
    else if (text[i] === '`') {
      let run = 1;
      while (text[i + run] === '`') { run += 1; }
      let close = i + run;
      for (;;) {
        close = text.indexOf('`', close);
        let length = 0;
        while (close >= 0 && text[close + length] === '`') { length += 1; }
        if (close < 0 || length === run) { break; }
        close += length;
      }
      const end = close < 0 ? i + run : close + run;
      cell += text.slice(i, end).replace(/\\\|/g, '|');
      i = end;
    }
    else { cell += text[i]; i += 1; }
  }
  if (!ended) { cells.push(cell); }
  return cells.map((one) => one.trim());
}
// The alignments of a table from its second row (---, :---, :---:, ---:), if it is one for this header
const DELIMITER = /^:?-+:?$/;
function alignmentsOf(header, row) {
  if (!header.includes('|') || !row.includes('|')) { return null; }
  const cells = cellsOf(row);
  if (cells.length !== cellsOf(header).length || !cells.every((cell) => DELIMITER.test(cell))) { return null; }
  return cells.map((cell) => (cell.endsWith(':') ? (cell.startsWith(':') ? 'center' : 'right') : cell.startsWith(':') ? 'left' : ''));
}
// A table: a row the size of the header has its cells, a shorter one is padded, the cells past it are dropped.
// Scrolls sideways in its box when wider than the message.
function tableHtml(header, alignments, rows) {
  const cell = (tag, scope) => (text, index) => `<${tag}${scope}${alignments[index] ? ` data-align="${alignments[index]}"` : ''}>${inline(text ?? '')}</${tag}>`;
  const row = (cells, tag, scope) => `<tr>${alignments.map((_, index) => cell(tag, scope)(cells[index], index)).join('')}</tr>`;
  return `<div class="bic-chat-table"><table><thead>${row(cellsOf(header), 'th', ' scope="col"')}</thead>${
    rows.length ? `<tbody>${rows.map((one) => row(cellsOf(one), 'td', '')).join('')}</tbody>` : ''}</table></div>`;
}

// One block (the text between two blank lines): its lines grouped into paragraphs, lists, headings and tables.
// `open`: the block is being written; the start of a table (its header, its row of alignments not complete yet) is
// not shown until it is one, so that it does not show as text first.
export function blockHtml(block, { open = false } = {}) {
  const html = [];
  let list = null;
  let lines = [];
  const flush = () => {
    if (lines.length) { html.push(`<p>${lines.map(inline).join('<br>')}</p>`); lines = []; }
    if (list) { html.push(`<${list.tag}>${list.items.map((item) => `<li>${inline(item)}</li>`).join('')}</${list.tag}>`); list = null; }
  };
  const all = block.split('\n');
  for (let index = 0; index < all.length; index += 1) {
    const line = all[index];
    const item = line.match(ITEM);
    const heading = !item && line.match(HEADING);
    const alignments = !item && !heading && index + 1 < all.length ? alignmentsOf(line, all[index + 1]) : null;
    if (alignments) {
      flush();
      let end = index + 2;
      while (end < all.length && !ITEM.test(all[end]) && !HEADING.test(all[end])) { end += 1; }
      html.push(tableHtml(line, alignments, all.slice(index + 2, end).filter((row) => row.trim())));
      index = end - 1;
    }
    else if (open && !item && !heading && line.trim().startsWith('|') && (index === all.length - 1 || (index === all.length - 2 && /^[\s|:-]*$/.test(all[index + 1])))) {
      break;
    }
    else if (item) {
      const tag = item[1] ? 'ul' : 'ol';
      if (lines.length || list?.tag !== tag) { flush(); list = { tag, items: [] }; }
      list.items.push(item[3]);
    }
    else if (heading) { flush(); html.push(`<h4>${inline(heading[1])}</h4>`); }
    else if (list && /^\s+\S/.test(line)) { list.items[list.items.length - 1] += ` ${line.trim()}`; }
    else if (line.trim()) { if (list) { flush(); } lines.push(line.trim()); }
  }
  flush();
  return html.join('');
}
const blocksOf = (text) => text.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n+/).filter((block) => block.trim());
export const textHtml = (text) => blocksOf(String(text)).map((block) => blockHtml(block)).join('');

// The answer of POST <api>/ask: Server-Sent Events (each event given to `onEvent`, the last one, `done`, is the
// answer) or JSON. An `error` event is thrown, as an Error with its message.
export async function readAnswer(response, onEvent = () => {}) {
  if (!(response.headers.get('content-type') || '').includes('text/event-stream') || !response.body) {
    return response.json();
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
    let end;
    while ((end = buffer.search(/\r?\n\r?\n/)) >= 0) {
      const lines = buffer.slice(0, end).split(/\r?\n/);
      buffer = buffer.slice(end).replace(/^\r?\n\r?\n/, '');
      const data = lines.filter((line) => line.startsWith('data:')).map((line) => line.slice(5).replace(/^ /, '')).join('\n');
      if (!data) { continue; }
      const event = JSON.parse(data);
      if (event.type === 'error') { throw new Error(event.message || 'The model could not answer.'); }
      if (event.type === 'done') {
        reader.cancel().catch(() => {});
        return { parts: event.parts, history: event.history, title: event.title };
      }
      onEvent(event);
    }
    if (done) { throw new Error('The answer was cut short.'); }
  }
}

const TEXTS = {
  title: 'New chat',
  placeholder: 'Reply...',
  newChat: 'New chat',
  send: 'Send',
  status: '',
  note: '',
  dashboard: 'Dashboard',
  back: 'Chat',
  backTitle: 'Back to the conversation',
  expand: 'Expand',
  expandTitle: 'Show the dashboard alone, without the conversation',
  shrink: 'Show conversation',
  shrinkTitle: 'Bring the conversation back',
  close: 'Close the dashboard',
  copy: 'Copy',
  retry: 'Retry',
  copied: 'Copied',
  noCopy: 'Copy is not available here',
  answering: 'The model is answering',
  thinking: 'Thinking',
  thought: 'Thoughts',
  stop: 'Stop',
  stopped: 'Stopped.',
  noAnswer: 'The model gave no answer.',
  failed: 'The model could not answer. Try again in a moment.',
  noModel: 'No model is connected.',
  model: 'Model',
  card: 'Dashboard',
  open: 'Open',
  version: 'Version',
  sidebar: 'Chats',
  openSidebar: 'Open the sidebar',
  closeSidebar: 'Close the sidebar',
  conversations: 'Conversations',
  noConversation: 'No conversation yet.',
  artifacts: 'Artifacts',
  skills: 'Skills',
  more: 'Show more',
  rename: 'Rename',
  delete: 'Delete',
  cancel: 'Cancel',
  confirmDelete: 'Delete this conversation?',
  untitled: 'Untitled',
  closeSkill: 'Close the skill',
  loadFailed: 'Could not load the list.',
  notSaved: 'The conversation could not be saved.',
};

// --- the conversations of the sidebar ---

// A new id: 16 hexadecimal digits, as the stores of bi_components give (an id of their rules: 1 to 128 lowercase
// letters, digits, ".", "-" and "_", never "/")
export function newId() {
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// A conversation as it is saved (PUT <api>/conversations/{id}, or the browser): what the page holds of it, with
// `contract`. The answer being written is not saved: the page saves after each answer.
export function savedConversation(conversation) {
  return {
    contract: CONTRACT,
    title: String(conversation.title ?? ''),
    messages: (conversation.messages || []).filter((message) => !message.pending).map(({ live, ...message }) => message),
    history: conversation.history || [],
    model: conversation.model ?? null,
  };
}

// A conversation as the server or the browser gives it back, refused when it is of another contract (or of none):
// saved by another version of BI Components
export function openedConversation(data, where = 'The server') {
  if (data?.contract !== CONTRACT) {
    throw new Error(`${where} gave a conversation of contract ${showContract(data?.contract)}: this page reads contract ${CONTRACT}. Load the page of the version of BI Components that saved it, or save it again with this one.`);
  }
  return { id: data.id, title: data.title, messages: data.messages || [], history: data.history || [], ...(data.model ? { model: data.model } : {}) };
}

// The conversations kept in the browser, when the server keeps none: one item of `storage` (localStorage),
// { contract, conversations: [{ id, title, created_at, updated_at, messages, history, model }] }, the most recent
// first. An item of another contract is left as it is, and refused: `refused` says so, and nothing is written over it
// until `clear()`.
export function browserConversations(storage, key = 'bic-chat-conversations', { max = 50 } = {}) {
  const read = () => {
    const text = storage.getItem(key);
    if (text === null) { return { contract: CONTRACT, conversations: [] }; }
    let data;
    try { data = JSON.parse(text); }
    catch { data = null; }
    if (data?.contract !== CONTRACT || !Array.isArray(data.conversations)) {
      throw new Error(`The conversations kept in this browser are of contract ${showContract(data?.contract)}: this page reads contract ${CONTRACT}. They are left as they are: open them with the version of BI Components that saved them, or delete them.`);
    }
    return data;
  };
  const write = (data) => storage.setItem(key, JSON.stringify(data));
  const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  return {
    where: 'browser',
    async list() {
      return { conversations: read().conversations.map(({ id, title, created_at, updated_at, messages }) => ({ id, title, created_at, updated_at, message_count: messages.length })), next_cursor: null };
    },
    async get(id) {
      const found = read().conversations.find((item) => item.id === id);
      if (!found) { throw new Error('No such conversation'); }
      return openedConversation({ contract: CONTRACT, ...found }, 'This browser');
    },
    async save(id, body) {
      const data = read();
      const previous = data.conversations.find((item) => item.id === id);
      const { contract, ...kept } = body;
      const item = { id, ...kept, created_at: previous?.created_at || now(), updated_at: now() };
      write({ contract: CONTRACT, conversations: [item, ...data.conversations.filter((one) => one.id !== id)].slice(0, max) });
      return item;
    },
    async rename(id, title) {
      const data = read();
      const found = data.conversations.find((item) => item.id === id);
      if (!found) { throw new Error('No such conversation'); }
      found.title = title;
      write(data);
    },
    async remove(id) {
      const data = read();
      write({ ...data, conversations: data.conversations.filter((item) => item.id !== id) });
    },
    clear() { storage.removeItem(key); },
  };
}

// The conversations of the server: <api>/conversations, through `request(path, init)` (the one place that sends
// what every request of the page carries). 404 on the list: the server keeps none.
export function serverConversations(request) {
  const json = async (response) => {
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw Object.assign(new Error(typeof data.detail === 'string' ? data.detail : `The server answered ${response.status}`), { status: response.status });
    }
    return data;
  };
  const path = (id) => `/conversations/${encodeURIComponent(id)}`;
  return {
    where: 'server',
    list: (cursor) => request(`/conversations${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`).then(json),
    get: (id) => request(path(id)).then(json).then((data) => openedConversation(data)),
    save: (id, body) => request(path(id), { method: 'PUT', json: body }).then(json),
    rename: (id, title) => request(path(id), { method: 'PATCH', json: { title } }).then(json),
    remove: (id) => request(path(id), { method: 'DELETE' }).then(json),
  };
}

// The dashboards of a conversation: each artifact (id), with its versions in the order they were saved
export function artifactsOf(conversation) {
  const found = new Map();
  for (const message of conversation?.messages || []) {
    for (const part of message.parts || []) {
      if (part.type === 'artifact') {
        found.set(part.id, [...(found.get(part.id) || []), part]);
      }
    }
  }
  return found;
}

// The calls of the model, one line each: what it sent (never the HTML, shown by the visual or the panel) and what came back
export function toolCallsHtml(calls) {
  const names = Array.from(new Set(calls.map((call) => call.name))).join(', ');
  const refused = calls.filter((call) => call.error).length;
  return `<bi-tool-calls><details><summary>${calls.length} ${calls.length === 1 ? 'call' : 'calls'}: ${escapeHtml(names)}${refused ? ` (${refused} refused)` : ''}</summary><ol>${calls.map((call) =>
    `<li${call.error ? ' data-error' : ''}><b>${escapeHtml(call.name)}</b>${call.input ? `<code>${escapeHtml(call.input)}</code>` : ''}<code>${escapeHtml(call.output)}</code></li>`).join('')}</ol></details></bi-tool-calls>`;
}

// The thinking of the model, in a block folded under its label: a click opens it
const thinkingHtml = (text, label) =>
  `<bi-thinking><details><summary>${escapeHtml(label)}</summary><div class="bic-thinking-text">${textHtml(text)}</div></details></bi-thinking>`;

// `settings`:
//   - api: the address of the endpoints (`<api>/ask`, `<api>/queries`); or ask(request, { onEvent, signal }) and
//     resolveQuery(spec): `onEvent(event)` for each event of the answer as it streams (optional), `signal` aborts it
//     (the Stop button);
//   - body(): what goes with each question and each query besides them (who is looking, the engine...);
//   - conversation: the one shown first, { id, title, messages, history }; a new one by default;
//   - visual: the options of mountVisual (resources, lang, theme); dashboard: those of the panel's embedDashboard;
//   - state(artifact, current): the state a live dashboard opens with;
//   - texts: the words of the interface (TEXTS); status, note: the line of the composer, the line under it (HTML);
//     connected: the dot of the status in green;
//   - models: the names of the models a person chooses from, the first by default: a selector in place of the status,
//     whose choice stays with the conversation (`conversation.model`) and goes with each question (`model`);
//   - sidebar: true for a sidebar before the thread: New chat, the conversations of the person (open, rename,
//     delete; saved after each answer), their artifacts and their skills, from <api> (or { api } for another
//     address); the conversations in the browser when the server keeps none. Collapsed on a narrow screen: a button
//     of the header opens it, another starts a new chat. Without it, no sidebar: a page with its own list of
//     conversations starts one with chat.newChat() and opens one with chat.open(conversation);
//   - onSubmit(question): false to keep the question (a dialog of your own); onNewChat(), onRetry(message),
//     onAnswer(conversation), onWide(wide), onOpen(conversation): your hooks.
// Returns the chat: { root, main, header, title, thread, composer, panel, sidebar, conversation, open, newChat, send,
// showArtifact, setTheme, toast, render, destroy }.
export function createChat(root, settings = {}) {
  if ('newChatButton' in settings) {
    throw new TypeError('createChat: newChatButton is gone, and so is the + of the composer (it read as attaching a file). New chat is at the top of the sidebar: sidebar: true. A page with its own list of conversations starts one with chat.newChat().');
  }
  const texts = { ...TEXTS, ...settings.texts };
  const view = root.ownerDocument.defaultView;
  const narrowQuery = view.matchMedia(settings.narrow || '(max-width: 920px)');
  const narrow = () => narrowQuery.matches;
  const body = () => (typeof settings.body === 'function' ? settings.body() : settings.body || {});
  const api = settings.api === undefined ? null : String(settings.api).replace(/\/$/, '');
  // Every request of the page to its server goes through here: what each must carry (headers, fields of the
  // body) is added in this one place. `json`: a body, sent as JSON.
  const request = (url, { json, headers, ...init } = {}) => fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: { ...(json !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
  });
  const ask = settings.ask || (api !== null && (async (question, { onEvent, signal } = {}) => {
    const response = await request(`${api}/ask`, { method: 'POST', signal, headers: { accept: 'text/event-stream' }, json: { ...body(), ...question } });
    if (!response.ok) {
      throw new Error(response.status === 404 ? texts.noModel : texts.failed);
    }
    return readAnswer(response, onEvent);
  }));
  // The queries of the panel say which saved artifact they are the figures of (`artifact`: {id, version}), for the
  // measures of the server (query_origin() in Python), never for access
  const resolveQuery = settings.resolveQuery || (api !== null ? (spec, { artifact } = {}) => httpResolver(`${api}/queries`, {
    body: () => ({ ...body(), ...(artifact?.id ? { artifact: { id: artifact.id, version: artifact.version ?? null } } : {}) }),
    fetch: (url, init) => request(url, init),
  })(spec) : null);
  const fresh = () => ({ id: newId(), title: texts.title, messages: [], history: [], live: true });
  // The sidebar: its address (that of the chat by default), or none (the conversations in the browser only)
  const sidebarOn = Boolean(settings.sidebar);
  const sidebarApi = !sidebarOn ? null : settings.sidebar.api !== undefined ? String(settings.sidebar.api).replace(/\/$/, '') : api;
  // The models to choose from: a selector, when there are several
  const models = Array.isArray(settings.models) && settings.models.length > 1 ? settings.models.map(String) : null;
  const modelOf = (conversation) => (models?.includes(conversation.model) ? conversation.model : models?.[0]);
  const statusHtml = models
    ? `<i></i><select class="bic-chat-model" aria-label="${escapeHtml(texts.model)}">${models.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('')}</select>`
    : settings.status ?? escapeHtml(texts.status);

  root.classList.add('bic-chat');
  root.dataset.panel = 'closed';
  root.dataset.wide = 'false';
  if (sidebarOn) {
    root.dataset.sidebar = narrow() ? 'closed' : 'open';
  }
  const sectionHtml = (name, label) => `<section class="bic-chat-section" data-section="${name}" aria-labelledby="bic-chat-${name}-label"${name === 'conversations' ? '' : ' hidden'}>
      <h2 class="bic-chat-section-label" id="bic-chat-${name}-label">${escapeHtml(label)}</h2>
      <ul class="bic-chat-list" data-list="${name}"></ul>
      <p class="bic-chat-section-note" data-note="${name}" role="status"></p>
      <button type="button" class="bic-chat-more" data-action="more" data-more="${name}" hidden>${escapeHtml(texts.more)}</button>
    </section>`;
  const sidebarHtml = !sidebarOn ? '' : `<nav class="bic-chat-sidebar" aria-label="${escapeHtml(texts.sidebar)}">
  <div class="bic-chat-sidebar-top">
    <button type="button" class="bic-chat-new" data-action="new-chat">${icon('newChat', 18)}<span>${escapeHtml(texts.newChat)}</span></button>
    <button type="button" class="bic-chat-icon bic-chat-sidebar-close" data-action="toggle-sidebar" aria-expanded="true" title="${escapeHtml(texts.closeSidebar)}" aria-label="${escapeHtml(texts.closeSidebar)}">${icon('sidebar', 18)}</button>
  </div>
  <div class="bic-chat-sidebar-scroll">
    ${sectionHtml('conversations', texts.conversations)}
    ${sectionHtml('artifacts', texts.artifacts)}
    ${sectionHtml('skills', texts.skills)}
  </div>
</nav>
<dialog class="bic-chat-skill" aria-labelledby="bic-chat-skill-title">
  <header><h2 id="bic-chat-skill-title"></h2><button type="button" class="bic-chat-icon" data-action="close-skill" title="${escapeHtml(texts.closeSkill)}" aria-label="${escapeHtml(texts.closeSkill)}">${icon('close', 18)}</button></header>
  <p class="bic-chat-skill-description"></p>
  <div class="bic-chat-skill-body bic-chat-text"></div>
</dialog>`;
  const headerButtons = !sidebarOn ? '' : `<button type="button" class="bic-chat-icon bic-chat-sidebar-open" data-action="toggle-sidebar" aria-expanded="false" title="${escapeHtml(texts.openSidebar)}" aria-label="${escapeHtml(texts.openSidebar)}">${icon('sidebar', 18)}</button>
    <button type="button" class="bic-chat-icon bic-chat-header-new" data-action="new-chat" title="${escapeHtml(texts.newChat)}" aria-label="${escapeHtml(texts.newChat)}">${icon('newChat', 18)}</button>`;
  root.innerHTML = `${sidebarHtml}<main class="bic-chat-main">
  <bi-panel-header class="bic-chat-header">
    ${headerButtons}
    <bi-panel-title class="bic-chat-title"><span data-slot="title"></span></bi-panel-title>
    <bi-panel-actions><button type="button" data-action="open-panel" hidden>${icon('dashboard')}${escapeHtml(texts.dashboard)}</button></bi-panel-actions>
  </bi-panel-header>
  <div class="bic-chat-scroll"><bi-conversation class="bic-chat-thread"></bi-conversation></div>
  <div class="bic-chat-composer-wrap">
    <form class="bic-chat-composer">
      <textarea rows="1" placeholder="${escapeHtml(texts.placeholder)}" aria-label="${escapeHtml(texts.placeholder.replace(/\.+$/, ''))}"></textarea>
      <div class="bic-chat-composer-bar">
        <span class="bic-chat-status"${settings.connected ? ' data-connected' : ''}>${statusHtml}</span>
        <button type="submit" class="bic-chat-send" title="${escapeHtml(texts.send)}" aria-label="${escapeHtml(texts.send)}" disabled>${icon('send', 18, 2.25)}</button>
        <button type="button" class="bic-chat-send bic-chat-stop" data-action="stop" title="${escapeHtml(texts.stop)}" aria-label="${escapeHtml(texts.stop)}" hidden>${icon('stop', 18)}</button>
      </div>
    </form>
    <p class="bic-chat-note">${settings.note ?? escapeHtml(texts.note)}</p>
  </div>
</main>
<bi-artifact-panel role="region" aria-label="${escapeHtml(texts.dashboard)}"></bi-artifact-panel>`;
  const $ = (selector) => root.querySelector(selector);
  const scroll = $('.bic-chat-scroll');
  const thread = $('.bic-chat-thread');
  const form = $('.bic-chat-composer');
  const input = form.querySelector('textarea');
  const modelSelect = form.querySelector('.bic-chat-model');
  modelSelect?.addEventListener('change', () => { chat.conversation.model = modelSelect.value; });

  const chat = {
    root, main: $('.bic-chat-main'), header: $('.bic-chat-header'), title: $('.bic-chat-title'), thread, composer: form,
    sidebar: $('.bic-chat-sidebar'), conversation: settings.conversation || fresh(), asking: false, visuals: [], theme: settings.visual?.theme || 'light',
  };
  // conversation id -> { id, index } of the dashboard in the panel (its last one by default), or { alone }: an
  // artifact opened from the sidebar that is in no conversation
  const selected = new Map();

  // The panel: the live dashboard of the conversation, its views, its versions; back, expand and close around it
  const panel = mountArtifactPanel($('bi-artifact-panel'), {
    resolveQuery: resolveQuery || undefined,
    options: settings.dashboard,
    state: settings.state,
    labels: settings.labels,
    onCopy: copy,
    onVersion(artifact, index) {
      selected.set(chat.conversation.id, { id: artifact.id, index });
      markCards();
    },
    onView: (id) => settings.onView?.(id),
  });
  chat.panel = panel;
  panel.header.insertAdjacentHTML('afterbegin', `<button type="button" class="bic-chat-back" data-action="close-panel" title="${escapeHtml(texts.backTitle)}" aria-label="${escapeHtml(texts.backTitle)}">${icon('left', 18)}<span class="bic-chat-back-label">${escapeHtml(texts.back)}</span></button>`);
  panel.actions.insertAdjacentHTML('beforeend', `<button type="button" class="bic-chat-wide-on" data-action="toggle-wide" title="${escapeHtml(texts.expandTitle)}">${icon('expand')}${escapeHtml(texts.expand)}</button>
    <button type="button" class="bic-chat-wide-off" data-action="toggle-wide" title="${escapeHtml(texts.shrinkTitle)}">${icon('chat')}${escapeHtml(texts.shrink)}</button>
    <button type="button" class="bic-chat-icon bic-chat-close" data-action="close-panel" title="${escapeHtml(texts.close)}" aria-label="${escapeHtml(texts.close)}">${icon('close', 18)}</button>`);

  function toast(text) {
    chat.toastElement?.remove();
    chat.toastElement = Object.assign(root.ownerDocument.createElement('div'), { className: 'bic-chat-toast', textContent: text });
    root.append(chat.toastElement);
    setTimeout(() => chat.toastElement?.remove(), 1600);
  }

  function copy(text) {
    (navigator.clipboard?.writeText(text) ?? Promise.reject()).then(() => toast(texts.copied), () => toast(texts.noCopy));
  }

  // --- the thread ---

  function messageElement(message, number) {
    const element = root.ownerDocument.createElement('bi-message');
    element.setAttribute('from', message.role);
    if (message.role === 'user') {
      element.textContent = message.text;
      return element;
    }
    if (message.pending) {
      return message.live ? message.live.attach(element) : (element.setAttribute('pending', ''), element.setAttribute('aria-label', texts.answering), element);
    }
    const parts = message.parts || [];
    const html = [];
    const visuals = [];
    for (let index = 0; index < parts.length; index += 1) {
      const part = parts[index];
      if (part.type === 'text') {
        html.push(`<div class="bic-chat-text">${blocksOf(part.text).map((block) => `<div class="bic-chat-block">${blockHtml(block)}</div>`).join('')}</div>`);
      }
      else if (part.type === 'thinking') {
        html.push(thinkingHtml(part.text, texts.thought));
      }
      else if (part.type === 'tool') {
        const calls = [part];
        while (parts[index + 1]?.type === 'tool') {
          calls.push(parts[++index]);
        }
        html.push(toolCallsHtml(calls));
      }
      else if (part.type === 'visual') {
        html.push(`<bi-visual>${part.title ? `<figcaption>${escapeHtml(part.title)}</figcaption>` : ''}<div data-visual="${visuals.length}"></div></bi-visual>`);
        visuals.push(part);
      }
      else if (part.type === 'artifact') {
        html.push(`<bi-artifact-card><button type="button" data-action="show-artifact" data-id="${escapeHtml(part.id)}" data-version="${escapeHtml(part.version)}">
          <span class="bic-artifact-card-icon">${icon('dashboard', 20, 1.5)}</span>
          <span class="bic-artifact-card-text"><b>${escapeHtml(part.title)}</b><small>${escapeHtml(texts.card)} · ${escapeHtml(texts.version)} ${escapeHtml(part.version)}</small></span>
          <span class="bic-artifact-card-open">${escapeHtml(texts.open)}</span></button></bi-artifact-card>`);
      }
    }
    html.push(actionsHtml(number));
    element.innerHTML = html.join('');
    // Mounted once the element is in the page (embedDashboard writes its frame there)
    element.mountVisuals = () => visuals.forEach((part, index) => {
      chat.visuals.push(mountVisual(element.querySelector(`[data-visual="${index}"]`), part, { ...settings.visual, theme: chat.theme }));
    });
    return element;
  }

  const cardHtml = (part) => `<bi-artifact-card><button type="button" data-action="show-artifact" data-id="${escapeHtml(part.id)}" data-version="${escapeHtml(part.version)}">
          <span class="bic-artifact-card-icon">${icon('dashboard', 20, 1.5)}</span>
          <span class="bic-artifact-card-text"><b>${escapeHtml(part.title)}</b><small>${escapeHtml(texts.card)} · ${escapeHtml(texts.version)} ${escapeHtml(part.version)}</small></span>
          <span class="bic-artifact-card-open">${escapeHtml(texts.open)}</span></button></bi-artifact-card>`;

  function actionsHtml(number) {
    return `<div class="bic-chat-actions">
      <button type="button" class="bic-chat-icon small" data-action="copy-message" data-number="${number}" title="${escapeHtml(texts.copy)}" aria-label="${escapeHtml(texts.copy)}">${icon('copy', 15)}</button>
      ${settings.onRetry ? `<button type="button" class="bic-chat-icon small" data-action="retry" data-number="${number}" title="${escapeHtml(texts.retry)}" aria-label="${escapeHtml(texts.retry)}">${icon('retry', 15)}</button>` : ''}
    </div>`;
  }

  // An answer as it streams: the parts so far (the fold of the events, as Agent.stream makes them), written in an
  // element as they come. The text grows in its last block only (the blocks before it are written once): no
  // flicker. attach(element) writes it all in a new element (the conversation was shown again meanwhile).
  function liveAnswer(conversation) {
    const parts = [];            // the parts so far; a call started and not ended is a placeholder (`pending`)
    let element = null;
    let segments = [];           // what the element shows, in order: { kind, node, part | calls }
    let frame = 0;
    let thinkingChoice = null;   // the person opened or closed the thinking: theirs to keep
    const view = root.ownerDocument.defaultView;

    const add = (html) => {
      element.removeAttribute('pending');
      element.removeAttribute('aria-label');
      element.insertAdjacentHTML('beforeend', html);
      return element.lastElementChild;
    };
    const chipHtml = (part) => `<span class="bic-tool-chip" data-state="${part.pending ? 'running' : part.error ? 'error' : 'done'}">${escapeHtml(part.name)}</span>`;

    // The text of a part: its finished blocks written once, its last block written again as it grows (`open` until
    // the part is done: a table it starts shows once it is one)
    function writeText(segment) {
      const box = segment.kind === 'thinking' ? segment.node.querySelector('.bic-thinking-text') : segment.node;
      const blocks = blocksOf(segment.part.text);
      const written = segment.blocks;
      for (let index = 0; index < blocks.length; index += 1) {
        const open = !segment.done && index === blocks.length - 1;
        if (written[index] === blocks[index] && written.open !== index) {
          continue;
        }
        const html = blockHtml(blocks[index], { open });
        const same = written[index] === blocks[index] && written.html === html;
        written.open = open ? index : -1;
        if (same) {
          continue;
        }
        let node = box.children[index];
        if (!node) {
          node = root.ownerDocument.createElement('div');
          node.className = 'bic-chat-block';
          box.append(node);
        }
        node.innerHTML = html;
        written[index] = blocks[index];
        written.html = html;
      }
    }
    function flush() {
      frame = 0;
      for (const segment of segments) {
        if (segment.dirty) {
          segment.dirty = false;
          writeText(segment);
        }
      }
    }
    // The thread follows the answer as it grows (its text, a frame that takes its height), unless the person scrolled up
    let pinned = true;
    const onScroll = () => { pinned = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 80; };
    const pin = () => {
      if (pinned && element?.isConnected) {
        scroll.scrollTo({ top: scroll.scrollHeight, behavior: 'instant' });   // a smooth scroll would lag behind the text
      }
    };
    const resized = typeof ResizeObserver === 'function' ? new ResizeObserver(pin) : null;
    scroll.addEventListener('scroll', onScroll, { passive: true });
    function follow(change) {
      change();
      pin();
    }

    function open(kind, part) {
      // What streamed before settles: the thinking folds (unless the person chose), the calls become their line
      const last = segments.at(-1);
      if (last?.blocks && !last.done) {
        last.done = true;
        writeText(last);
      }
      if (last?.kind === 'thinking' && last.live) {
        last.live = false;
        last.node.removeAttribute('live');
        last.node.querySelector('summary').textContent = texts.thought;
        last.node.querySelector('details').open = thinkingChoice ?? false;
      }
      if (last?.kind === 'tool' && last.live) {
        last.live = false;
        const line = root.ownerDocument.createElement('div');
        line.innerHTML = toolCallsHtml(last.calls);
        last.node.replaceWith(last.node = line.firstElementChild);
      }
      if (!kind) {
        return null;
      }
      let segment;
      if (kind === 'thinking') {
        const node = add(`<bi-thinking live><details${thinkingChoice ?? true ? ' open' : ''}><summary>${escapeHtml(`${texts.thinking}…`)}</summary><div class="bic-thinking-text"></div></details></bi-thinking>`);
        node.querySelector('summary').addEventListener('click', () => { thinkingChoice = !node.querySelector('details').open; });
        segment = { kind, node, part, blocks: [], live: true };
      }
      else if (kind === 'text') {
        // Announced as it is written, politely; the thinking is not
        segment = { kind, node: add('<div class="bic-chat-text" aria-live="polite"></div>'), part, blocks: [] };
      }
      else if (kind === 'tool') {
        segment = { kind, node: add('<bi-tool-calls live><span class="bic-tool-chips"></span></bi-tool-calls>'), calls: [], live: true };
      }
      else if (kind === 'visual') {
        const node = add(`<bi-visual>${part.title ? `<figcaption>${escapeHtml(part.title)}</figcaption>` : ''}<div></div></bi-visual>`);
        chat.visuals.push(mountVisual(node.lastElementChild, part, { ...settings.visual, theme: chat.theme }));
        segment = { kind, node, part };
      }
      else {
        segment = { kind, node: add(cardHtml(part)), part };
      }
      segments.push(segment);
      return segment;
    }

    // One part in the element: a delta of text joins the part before it; a call joins the line of calls before it
    function show(part, { delta = false } = {}) {
      const last = segments.at(-1);
      if (part.type === 'tool') {
        const line = last?.kind === 'tool' && last.live ? last : open('tool');
        line.calls.push(part);
        line.node.querySelector('.bic-tool-chips').insertAdjacentHTML('beforeend', chipHtml(part));
        return;
      }
      const segment = delta && last?.kind === part.type ? last : open(part.type, part);
      if (part.type === 'thinking' || part.type === 'text') {
        segment.dirty = true;
        if (!frame) {
          frame = (view.requestAnimationFrame || setTimeout)(() => follow(flush));
        }
      }
    }

    const live = {
      parts,
      started: false,
      stop() {
        resized?.disconnect();
        scroll.removeEventListener('scroll', onScroll);
      },
      event(event) {
        live.started = true;
        follow(() => {
          if (event.type === 'thinking' || event.type === 'text') {
            const last = parts.at(-1);
            if (last?.type === event.type) {
              last.text += event.text || '';
              if (element) { show(last, { delta: true }); }
            }
            else {
              parts.push({ type: event.type, text: event.text || '' });
              if (element) { show(parts.at(-1)); }
            }
          }
          else if (event.type === 'tool_call') {
            parts.push({ type: 'tool', name: event.name, input: event.input || '', output: '', error: false, pending: true });
            if (element) { show(parts.at(-1)); }
          }
          else if (event.type === 'part' && event.part?.type === 'tool') {
            // The call ended: its part takes the place of its placeholder, and its chip says how it went
            const index = parts.findIndex((part) => part.pending && part.name === event.part.name);
            if (index < 0) {
              parts.push(event.part);
              if (element) { show(event.part); }
              return;
            }
            const placeholder = parts[index];
            parts[index] = event.part;
            for (const segment of segments) {
              const at = segment.calls?.indexOf(placeholder) ?? -1;
              if (at >= 0) {
                segment.calls[at] = event.part;
                const chip = segment.node.querySelectorAll('.bic-tool-chip')[at];
                if (chip) { chip.dataset.state = event.part.error ? 'error' : 'done'; }
              }
            }
          }
          else if (event.type === 'part' && event.part) {
            parts.push(event.part);
            if (element) { show(event.part); }
            if (event.part.type === 'artifact') {
              selected.delete(conversation.id);   // the newest dashboard, in the panel as soon as it is saved
              if (chat.conversation === conversation) {
                if (!narrow()) {
                  root.dataset.panel = 'open';
                  if (panel.view !== 'preview') { panel.setView('preview'); }
                }
                renderPanel();
              }
            }
          }
        });
      },
      attach(target) {
        resized?.disconnect();
        resized?.observe(target);
        element = target;
        segments = [];
        element.setAttribute('streaming', '');
        element.setAttribute('pending', '');
        element.setAttribute('aria-label', texts.answering);
        parts.forEach((part) => show(part));
        if (frame) { flush(); }
        return element;
      },
      // The answer is complete: the element stays (its visuals keep their frames), what streamed settles
      finish(number) {
        if (frame) { (view.cancelAnimationFrame || clearTimeout)(frame); }
        flush();
        open(null);
        element.removeAttribute('streaming');
        element.removeAttribute('pending');
        element.removeAttribute('aria-label');
        element.insertAdjacentHTML('beforeend', actionsHtml(number));
        live.stop();
      },
    };
    return live;
  }

  function renderThread() {
    chat.visuals.forEach((visual) => visual.destroy());
    chat.visuals = [];
    $('[data-slot="title"]').textContent = chat.conversation.title;
    const elements = chat.conversation.messages.map(messageElement);
    thread.replaceChildren(...elements);
    elements.forEach((element) => element.mountVisuals?.());
  }

  // The card of the dashboard on screen
  function markCards() {
    const current = panel.artifact;
    for (const button of root.querySelectorAll('[data-action="show-artifact"]')) {
      button.setAttribute('aria-current', String(Boolean(current) && button.dataset.id === current.id && Number(button.dataset.version) === current.version));
    }
  }

  // --- the panel ---

  function renderPanel() {
    const all = artifactsOf(chat.conversation);
    const chosen = selected.get(chat.conversation.id);
    if (chosen?.alone) {
      panel.show(chosen.alone, [chosen.alone]);
      $('[data-action="open-panel"]').hidden = root.dataset.panel === 'open';
      markCards();
      return;
    }
    const versions = all.get(chosen?.id) || Array.from(all.values()).at(-1) || [];
    const index = chosen && all.has(chosen.id) ? Math.min(Math.max(chosen.index, 0), versions.length - 1) : versions.length - 1;
    const artifact = versions[index] || null;
    panel.show(artifact, versions);
    $('[data-action="open-panel"]').hidden = root.dataset.panel === 'open';
    markCards();
  }

  function setPanel(open) {
    root.dataset.panel = open ? 'open' : 'closed';
    renderPanel();
  }

  function setWide(wide) {
    root.dataset.wide = String(wide);
    settings.onWide?.(wide);
  }

  function open(conversation) {
    chat.conversation = conversation;
    if (modelSelect) {
      modelSelect.value = modelOf(conversation);
    }
    root.dataset.panel = !narrow() && artifactsOf(conversation).size > 0 ? 'open' : 'closed';
    if (panel.view !== 'preview') {
      panel.setView('preview');
    }
    renderThread();
    renderPanel();
    scroll.scrollTop = 0;
    sidebar?.mark();
    settings.onOpen?.(conversation);
  }

  function newChat() {
    if (settings.onNewChat) {
      settings.onNewChat();
      return;
    }
    open(fresh());
    if (sidebarOn && narrow()) {
      setSidebar(false, { focus: false });
    }
    input.focus();
  }

  function setSidebar(shown, { focus = true } = {}) {
    if (!sidebarOn) { return; }
    root.dataset.sidebar = shown ? 'open' : 'closed';
    for (const button of root.querySelectorAll('[data-action="toggle-sidebar"]')) {
      button.setAttribute('aria-expanded', String(shown));
    }
    if (focus) {
      (shown ? $('.bic-chat-sidebar .bic-chat-new') : $('.bic-chat-sidebar-open'))?.focus();
    }
  }

  function setAsking(asking) {
    chat.asking = asking;
    form.querySelector('.bic-chat-send[type="submit"]').hidden = asking;
    form.querySelector('.bic-chat-stop').hidden = !asking;
  }

  async function send(question) {
    const conversation = chat.conversation;
    const pending = { role: 'assistant', pending: true };
    pending.live = liveAnswer(conversation);
    pending.parts = pending.live.parts;   // the dashboards it saved are in the panel at once (artifactsOf)
    conversation.messages.push({ role: 'user', text: question }, pending);
    const controller = new AbortController();
    chat.stop = () => controller.abort();
    setAsking(true);
    const shown = [messageElement(conversation.messages.at(-2), conversation.messages.length - 2), messageElement(pending, conversation.messages.length - 1)];
    thread.append(...shown);
    scroll.scrollTo({ top: scroll.scrollHeight, behavior: 'instant' });   // then followed as the answer streams
    let message;
    let streamed = false;
    try {
      if (!ask) {
        throw new Error(texts.noModel);
      }
      const asked = { question, history: conversation.history || [], ...(models ? { model: (conversation.model = modelOf(conversation)) } : {}) };
      const answer = await ask(asked, { onEvent: pending.live.event, signal: controller.signal });
      conversation.history = answer.history;
      if (conversation.title === texts.title && answer.title) {
        conversation.title = answer.title;
      }
      message = { role: 'assistant', parts: answer.parts?.length ? answer.parts : [{ type: 'text', text: texts.noAnswer }] };
      streamed = pending.live.started && Boolean(answer.parts?.length);
    }
    catch (error) {
      // What came before the error or the Stop stays; the question is not in the history the model gets next
      const before = pending.live.parts.filter((part) => !part.pending && (part.type !== 'text' || part.text.trim()));
      const said = controller.signal.aborted ? texts.stopped : error.message || texts.failed;
      message = { role: 'assistant', parts: [...before, { type: 'text', text: said }], ...(controller.signal.aborted ? { stopped: true } : {}) };
    }
    const number = conversation.messages.indexOf(pending);
    conversation.messages[number] = message;
    pending.live.stop();
    chat.stop = null;
    setAsking(false);
    const saved = message.parts.some((part) => part.type === 'artifact');
    if (saved && !streamed) {
      selected.delete(conversation.id);  // the newest dashboard
    }
    if (chat.conversation === conversation) {
      const current = thread.children[number];
      if (streamed && current?.hasAttribute('streaming')) {
        pending.live.finish(number);
      }
      else {
        const element = messageElement(message, number);
        (current || shown[1]).replaceWith(element);
        element.mountVisuals?.();
      }
      if (saved && !streamed && !narrow()) {
        root.dataset.panel = 'open';
        if (panel.view !== 'preview') {
          panel.setView('preview');
        }
      }
      renderPanel();
      $('[data-slot="title"]').textContent = conversation.title;
      if (!streamed) {
        scroll.scrollTop = scroll.scrollHeight;   // a streamed answer was followed as it came, unless the person scrolled up
      }
    }
    settings.onAnswer?.(conversation, message);
    sidebar?.save(conversation);
    return message;
  }

  // --- the sidebar: New chat, the conversations, the artifacts, the skills ---

  function mountSidebar() {
    const nav = $('.bic-chat-sidebar');
    const dialog = $('.bic-chat-skill');
    const call = (path, init) => request(`${sidebarApi}${path}`, init);
    const json = async (response) => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw Object.assign(new Error(typeof data.detail === 'string' ? data.detail : `The server answered ${response.status}`), { status: response.status });
      }
      return data;
    };
    const browser = () => browserConversations(view.localStorage, settings.sidebar.storageKey || 'bic-chat-conversations');
    let store = sidebarApi !== null ? serverConversations(call) : browser();
    const lists = { conversations: { items: [], cursor: null }, artifacts: { items: [], cursor: null }, skills: { items: [], cursor: null } };
    let editing = null;      // the id of the conversation being renamed
    let confirming = null;   // the id of the conversation whose deletion is asked
    const part = (selector) => nav.querySelector(selector);
    const note = (name, text, html = '') => {
      const element = part(`[data-note="${name}"]`);
      element.textContent = text || '';
      if (html) { element.insertAdjacentHTML('beforeend', html); }
    };
    const titleOf = (item) => item.title || texts.untitled;

    function rowHtml(item) {
      const id = escapeHtml(item.id);
      const title = escapeHtml(titleOf(item));
      if (confirming === item.id) {
        return `<li class="bic-chat-item" data-id="${id}" data-confirm><b class="bic-chat-item-title">${title}</b><span class="bic-chat-item-confirm">${escapeHtml(texts.confirmDelete)}</span>
          <button type="button" class="bic-chat-danger" data-action="confirm-delete" data-id="${id}">${escapeHtml(texts.delete)}</button>
          <button type="button" class="bic-chat-plain" data-action="cancel-delete" data-id="${id}">${escapeHtml(texts.cancel)}</button></li>`;
      }
      if (editing === item.id) {
        return `<li class="bic-chat-item" data-id="${id}"><input class="bic-chat-rename" data-id="${id}" value="${title}" aria-label="${escapeHtml(texts.rename)}" maxlength="200"></li>`;
      }
      return `<li class="bic-chat-item" data-id="${id}"><button type="button" class="bic-chat-item-open" data-action="open-conversation" data-id="${id}" aria-current="${item.id === chat.conversation.id ? 'page' : 'false'}">${title}</button>
        <span class="bic-chat-item-actions">
          <button type="button" class="bic-chat-icon small" data-action="rename-conversation" data-id="${id}" title="${escapeHtml(texts.rename)}" aria-label="${escapeHtml(`${texts.rename}: ${titleOf(item)}`)}">${icon('pencil', 15)}</button>
          <button type="button" class="bic-chat-icon small" data-action="delete-conversation" data-id="${id}" title="${escapeHtml(texts.delete)}" aria-label="${escapeHtml(`${texts.delete}: ${titleOf(item)}`)}">${icon('trash', 15)}</button>
        </span></li>`;
    }

    function render(name) {
      const list = lists[name];
      const html = name === 'conversations' ? list.items.map(rowHtml)
        : name === 'artifacts' ? list.items.map((item) => `<li class="bic-chat-item"><button type="button" class="bic-chat-item-open" data-action="open-saved-artifact" data-id="${escapeHtml(item.id)}" data-version="${escapeHtml(item.version)}"${item.conversation?.id ? ` data-conversation="${escapeHtml(item.conversation.id)}"` : ''}>${icon('dashboard', 15)}<span>${escapeHtml(item.title || texts.untitled)}</span></button></li>`)
          : list.items.map((item) => `<li class="bic-chat-item"><button type="button" class="bic-chat-item-open" data-action="open-skill" data-id="${escapeHtml(item.id)}" title="${escapeHtml(item.description || '')}">${icon('book', 15)}<span>${escapeHtml(item.name)}</span></button></li>`);
      part(`[data-list="${name}"]`).innerHTML = html.join('');
      part(`[data-more="${name}"]`).hidden = !list.cursor;
      if (name === 'conversations' && !list.items.length && !part('[data-note="conversations"]').textContent) {
        note('conversations', texts.noConversation);
      }
    }

    // A list, its first page or the next one. 404: the server keeps none (the conversations go to the browser; the
    // artifacts or the skills are not shown)
    async function load(name, more = false) {
      const list = lists[name];
      try {
        const page = name === 'conversations' ? await store.list(more ? list.cursor : null)
          : await call(`/${name}${more && list.cursor ? `?cursor=${encodeURIComponent(list.cursor)}` : ''}`).then(json);
        list.items = more ? [...list.items, ...page[name]] : page[name];
        list.cursor = page.next_cursor || null;
        part(`[data-section="${name}"]`).hidden = false;
        note(name, '');
      }
      catch (error) {
        if (error.status === 404 && name === 'conversations' && store.where === 'server') {
          store = browser();
          return load(name);
        }
        if (error.status === 404 || name !== 'conversations' && sidebarApi === null) {
          part(`[data-section="${name}"]`).hidden = true;
          return null;
        }
        list.items = [];
        list.cursor = null;
        note(name, error.message || texts.loadFailed, store.where === 'browser' && name === 'conversations'
          ? ` <button type="button" class="bic-chat-plain" data-action="clear-browser">${escapeHtml(texts.delete)}</button>` : '');
      }
      render(name);
      return null;
    }

    async function attempt(work) {
      try {
        return await work();
      }
      catch (error) {
        toast(error.message || texts.failed);
        return null;
      }
    }
    const closeOnNarrow = () => { if (narrow()) { setSidebar(false, { focus: false }); } };

    async function openConversation(id) {
      if (chat.conversation.id !== id) {
        const conversation = await store.get(id);
        open(conversation);
      }
      closeOnNarrow();
    }

    function startEditing(id) {
      editing = id;
      confirming = null;
      render('conversations');
      const field = part('.bic-chat-rename');
      field.focus();
      field.select();
      let done = false;
      const finish = async (keep) => {
        if (done) { return; }
        done = true;
        editing = null;
        const title = field.value.replace(/\s+/g, ' ').trim().slice(0, 200);
        const item = lists.conversations.items.find((one) => one.id === id);
        if (keep && title && item && title !== item.title) {
          const renamed = await attempt(() => store.rename(id, title));
          if (renamed !== null) {
            item.title = title;
            if (chat.conversation.id === id) {
              chat.conversation.title = title;
              $('[data-slot="title"]').textContent = title;
            }
          }
        }
        render('conversations');
        part(`[data-action="rename-conversation"][data-id="${CSS.escape(id)}"]`)?.focus();
      };
      field.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') { event.preventDefault(); finish(true); }
        else if (event.key === 'Escape') { event.preventDefault(); finish(false); }
      });
      field.addEventListener('blur', () => finish(true));
    }

    const actions = {
      'open-conversation': (target) => attempt(() => openConversation(target.dataset.id)),
      'rename-conversation': (target) => startEditing(target.dataset.id),
      'delete-conversation': (target) => {
        confirming = target.dataset.id;
        render('conversations');
        part('[data-action="confirm-delete"]')?.focus();
      },
      'cancel-delete': (target) => {
        confirming = null;
        render('conversations');
        part(`[data-action="delete-conversation"][data-id="${CSS.escape(target.dataset.id)}"]`)?.focus();
      },
      'confirm-delete': async (target) => {
        const id = target.dataset.id;
        confirming = null;
        const removed = await attempt(() => store.remove(id).then(() => true));
        if (removed) {
          lists.conversations.items = lists.conversations.items.filter((item) => item.id !== id);
          if (chat.conversation.id === id) {
            open(fresh());
          }
        }
        render('conversations');
        (part('[data-action="open-conversation"]') || part('.bic-chat-new'))?.focus();
      },
      'clear-browser': () => {
        store.clear?.();
        note('conversations', '');
        load('conversations');
      },
      more: (target) => load(target.dataset.more, true),
      // An artifact: in its conversation when the server says which one holds it, else alone in the panel
      'open-saved-artifact': (target) => attempt(async () => {
        const { id, conversation } = target.dataset;
        if (conversation) {
          await openConversation(conversation);
          const versions = artifactsOf(chat.conversation).get(id);
          if (versions?.length) {
            chat.showArtifact(id, (versions.find((one) => String(one.version) === target.dataset.version) || versions.at(-1)).version);
            closeOnNarrow();
            return;
          }
        }
        const saved = await call(`/artifacts/${encodeURIComponent(id)}`).then(json);
        selected.set(chat.conversation.id, { alone: { type: 'artifact', id: saved.id, version: saved.version, title: saved.title, html: saved.html } });
        root.dataset.panel = 'open';
        if (panel.view !== 'preview') { panel.setView('preview'); }
        renderPanel();
        closeOnNarrow();
      }),
      // A skill: its name, its description and its instructions, to read
      'open-skill': (target) => attempt(async () => {
        const skill = await call(`/skills/${encodeURIComponent(target.dataset.id)}`).then(json);
        dialog.querySelector('h2').textContent = skill.name;
        dialog.querySelector('.bic-chat-skill-description').textContent = skill.description || '';
        dialog.querySelector('.bic-chat-skill-body').innerHTML = textHtml(skill.body || '');
        if (dialog.showModal) { dialog.showModal(); }
        else { dialog.setAttribute('open', ''); }
      }),
      'close-skill': () => (dialog.close ? dialog.close() : dialog.removeAttribute('open')),
    };

    return {
      actions,
      load() {
        load('conversations');
        if (sidebarApi !== null) {
          load('artifacts');
          load('skills');
        }
      },
      // The conversation on screen, highlighted
      mark() {
        for (const button of nav.querySelectorAll('[data-action="open-conversation"]')) {
          button.setAttribute('aria-current', button.dataset.id === chat.conversation.id ? 'page' : 'false');
        }
      },
      // After each answer: saved, first in the list; the artifacts again, when it saved one
      async save(conversation) {
        if (!conversation.messages.length) { return; }
        const kept = await attempt(() => store.save(conversation.id, savedConversation(conversation)).then(() => true));
        if (!kept) { return; }
        const items = lists.conversations.items.filter((item) => item.id !== conversation.id);
        lists.conversations.items = [{ id: conversation.id, title: conversation.title }, ...items];
        note('conversations', '');
        render('conversations');
        if (sidebarApi !== null && !part('[data-section="artifacts"]').hidden && artifactsOf(conversation).size) {
          load('artifacts');
        }
      },
    };
  }
  const sidebar = sidebarOn ? mountSidebar() : null;

  const actions = {
    'new-chat': newChat,
    'toggle-sidebar': () => setSidebar(root.dataset.sidebar !== 'open'),
    'open-panel': () => setPanel(true),
    'close-panel': () => {
      if (root.dataset.wide === 'true') {
        setWide(false);
      }
      setPanel(false);
    },
    'toggle-wide': () => setWide(root.dataset.wide !== 'true'),
    stop: () => chat.stop?.(),
    'copy-message': (target) => {
      const message = chat.conversation.messages[Number(target.dataset.number)];
      copy((message.parts || []).filter((part) => part.type === 'text').map((part) => part.text).join('\n\n'));
    },
    retry: (target) => settings.onRetry?.(chat.conversation.messages[Number(target.dataset.number)]),
    ...sidebar?.actions,
    'show-artifact': (target) => {
      const versions = artifactsOf(chat.conversation).get(target.dataset.id) || [];
      selected.set(chat.conversation.id, { id: target.dataset.id, index: versions.findIndex((part) => part.version === Number(target.dataset.version)) });
      root.dataset.panel = 'open';
      if (panel.view !== 'preview') {
        panel.setView('preview');
      }
      renderPanel();
    },
  };
  const onClick = (event) => {
    const target = event.target.closest('[data-action]');
    if (target && !target.disabled && root.contains(target) && actions[target.dataset.action]) {
      actions[target.dataset.action](target, event);
    }
  };
  root.addEventListener('click', onClick);
  // A narrow screen: the sidebar over the thread, Escape closes it; wide again, it is back
  const onKey = (event) => {
    if (event.key === 'Escape' && sidebarOn && narrow() && root.dataset.sidebar === 'open' && !event.defaultPrevented && !root.querySelector('dialog[open]')) {
      setSidebar(false);
    }
  };
  const onNarrow = () => setSidebar(!narrow(), { focus: false });
  if (sidebarOn) {
    root.addEventListener('keydown', onKey);
    narrowQuery.addEventListener?.('change', onNarrow);
  }

  // The composer: Enter sends, Shift+Enter is a new line; it grows with the text
  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = `${input.scrollHeight}px`;
    form.querySelector('.bic-chat-send').disabled = input.value.trim() === '';
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const question = input.value.trim();
    if (settings.onSubmit?.(question) === false || !question || chat.asking) {
      return;
    }
    input.value = '';
    input.dispatchEvent(new Event('input'));
    send(question);
  });

  Object.assign(chat, {
    open,
    newChat,
    setSidebar,
    send,
    toast,
    copy,
    setPanel,
    setWide,
    render: () => { renderThread(); renderPanel(); },
    renderPanel,
    showArtifact(id, version) {
      actions['show-artifact']({ dataset: { id, version: String(version) } });
    },
    // Pushed to the running dashboards: no reload, no flicker, no query
    setTheme(mode) {
      chat.theme = mode;
      for (const dashboard of [panel.dashboard, ...chat.visuals]) {
        dashboard.setState({ theme: { ...dashboard.state.theme, mode } });
      }
    },
    destroy() {
      root.removeEventListener('click', onClick);
      root.removeEventListener('keydown', onKey);
      narrowQuery.removeEventListener?.('change', onNarrow);
      chat.visuals.forEach((visual) => visual.destroy());
      panel.destroy();
      root.replaceChildren();
    },
  });
  open(chat.conversation);
  sidebar?.load();
  return chat;
}
