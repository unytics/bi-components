// The chat kit of BI Components: the bricks of a conversational app, and a page made of them. A thread of messages,
// a composer, the calls of the model folded under each answer, its frozen visuals each in a sandboxed frame
// (mountVisual), and a panel for the live dashboards it saves (mountArtifactPanel). Its look is chat.css.
//
//   import { createChat, createClient } from 'bi-components/chat';   // dist/bi-components-chat.js, next to bi-components-host.js
//   const chat = createChat(document.getElementById('chat'), { api: '/api' });
//
// The bricks, public and stable (their breaks follow the major version, from 2.0.0):
// - createChat(root, settings): the thread and the panel, the hard part (the stream, the calls of the model, the
//   frozen visuals, the frames, the bundle, the state). With `sidebar: true`, a simple sidebar too (New chat, the
//   conversations, the artifacts, the skills); without, the shell is the host's: it opens a conversation
//   (chat.open, chat.openConversation), starts one (chat.newChat), opens an artifact (chat.showArtifact) or a skill (chat.showSkill) and hears
//   when one is saved (onSave);
// - createClient({ api, request }): the routes of bi_components.chat (create_chat_app), for the shell of a host: the
//   conversations, the artifacts, the skills, the settings of the kit's page, and ask. createChat uses it
//   (chat.client); every request of both goes through `request(url, { json, headers, ...init })`, one place for the
//   headers of a host;
// - readAnswer(response, onEvent): the answer of api/ask, Server-Sent Events or JSON, with `contract`;
// - artifactOutline(html), thumbnailHtml(outline), artifactCardHtml(artifact), skillCardHtml(skill): the cards of
//   a page of artifacts or of skills, in chat.css (.bic-cards, .bic-card);
// - textHtml(markdown) (the text of an answer or of a skill, escaped), artifactsOf(conversation) (its dashboards and
//   their versions), escapeHtml(text): for the pages of a shell.
//
// It renders the parts of bi_components.agent (`Agent`): { type: 'text' | 'thinking' | 'tool' | 'visual' | 'artifact', ... },
// as they come: with `api`, it asks POST <api>/ask { contract, question, history, model? } with `Accept:
// text/event-stream`, and shows the events of `Agent.stream` as the server sends them (the thinking in a block that
// folds once the answer starts, the text as it is written, each call as it starts and ends, each visual and dashboard
// when it is ready); the last one is { contract, type: 'done', parts, history, title }. The panel asks POST
// <api>/queries, one request per query. The contract of every route: docs/reference/python/conversation.md#routes.
// Not in bi-components.js nor in the host module: a page that brings its own chat (Open WebUI, the AI SDK, an MCP
// App) never loads it.
import { mountVisual, mountArtifactPanel, httpResolver, writeUrlState } from './bi-components-host.js';
import { CONTRACT, showContract } from './capabilities.js';
import { mountDialogs } from './chat_dialogs.js';
import { checkBase, formatAddress, historyMode, parseAddress } from './chat_routes.js';

// The addresses of the kit (`history`): parseAddress(url, base), formatAddress(route, base), for the links of a shell
export { formatAddress, parseAddress };

const ICONS = {
  newChat: '<path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.4 2.6a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4Z"/>',
  sidebar: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
  pencil: '<path d="M21.2 6.8a2.8 2.8 0 0 0-4-4L3.8 16.2a2 2 0 0 0-.5.8l-1.3 4.4a.5.5 0 0 0 .6.6l4.4-1.3a2 2 0 0 0 .8-.5z"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
  book: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  retry: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  share: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M19 8v6"/><path d="M16 11h6"/>',
  send: '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
  mail: '<path d="M22 2 11 13"/><path d="m22 2-7 20-4-9-9-4Z"/>',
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

// A text of `texts` with its {names} filled: fill('The server answered {status}', { status: 500 })
const fill = (text, values) => String(text).replace(/\{(\w+)\}/g, (all, name) => (name in values ? String(values[name]) : all));

// An answer or an event of api/ask, refused when it is of another contract (or of none): a server of another version
function answered(data) {
  if (data?.contract !== CONTRACT) {
    throw new Error(`The server answered with contract ${showContract(data?.contract).slice(0, 50)}: this page reads contract ${CONTRACT}. Run the server and the page on the same version of BI Components; a server of your own writes "contract": ${CONTRACT} in each event and answer of api/ask (sse() and Turn.to_dict() of bi_components.agent do).`);
  }
  return data;
}

// The answer of POST <api>/ask: Server-Sent Events (each event given to `onEvent`, the last one, `done`, is the
// answer) or JSON, each with `contract` (refused without it, or with another). An `error` event is thrown, as an
// Error with its message. Returns { parts, history, title }. `texts`: failed, cutShort (TEXTS).
export async function readAnswer(response, onEvent = () => {}, texts = {}) {
  const words = { ...TEXTS, ...texts };
  if (!(response.headers.get('content-type') || '').includes('text/event-stream') || !response.body) {
    const answer = answered(await response.json());
    return { parts: answer.parts, history: answer.history, title: answer.title };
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
      let event;
      try {
        event = answered(JSON.parse(data));
      }
      catch (error) {
        reader.cancel().catch(() => {});
        throw error;
      }
      if (event.type === 'error') {
        reader.cancel().catch(() => {});
        throw new Error(event.message || words.failed);
      }
      if (event.type === 'done') {
        reader.cancel().catch(() => {});
        return { parts: event.parts, history: event.history, title: event.title };
      }
      onEvent(event);
    }
    if (done) { throw new Error(words.cutShort); }
  }
}

// The words of the interface: the thread, the composer, the panel, the sidebar, the errors and the buttons. Give
// yours in `texts` (a page entirely in the language of its people). {status}, {count}: filled in.
export const TEXTS = Object.freeze({
  title: 'New chat',
  placeholder: 'Reply...',
  // The page of a new conversation
  greeting: 'What would you like to know?',
  newPlaceholder: 'Ask a question about your data...',   // your `placeholder` when you give only that one
  recentArtifacts: 'Recent artifacts',
  viewArtifacts: 'View all',
  newChat: 'New chat',
  send: 'Send',
  status: '',
  note: '',
  offline: 'No model connected',
  quota: '{percent}% of your quota used',
  quotaOf: '{label}: {percent}% used',
  quotaResets: 'It starts again on {date}',
  dashboard: 'Dashboard',
  visual: 'Visual',
  back: 'Chat',
  backTitle: 'Back to the conversation',
  backPage: 'Back',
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
  call: 'call',
  calls: 'calls',
  refused: '{count} refused',
  stop: 'Stop',
  stopped: 'Stopped.',
  noAnswer: 'The model gave no answer.',
  interrupted: 'The answer was interrupted.',
  failed: 'The model could not answer. Try again in a moment.',
  cutShort: 'The answer was cut short.',
  noModel: 'No model is connected.',
  serverError: 'The server answered {status}',
  model: 'Model',
  card: 'Dashboard',
  open: 'Open',
  version: 'Version',
  // The panel (mountArtifactPanel)
  view: 'View',
  preview: 'Preview',
  code: 'Code',
  previous: 'Previous version',
  next: 'Next version',
  empty: 'No dashboard yet',
  emptyText: 'No dashboard yet.',
  codeText: 'The HTML of the dashboard, as the model wrote it.',
  of: 'of',
  // The windows around an artifact or a skill: with whom it is shared, its versions
  share: 'Share',
  shareTitle: 'Share “{title}”',
  shareWith: 'Person or group',
  shareLevel: 'Level',
  owner: 'Owner',
  transfer: 'Make owner',
  confirmTransfer: 'Make {name} the owner? You will no longer be.',
  unshare: 'Remove access',
  versions: 'Versions',
  versionsTitle: 'Versions of “{title}”',
  restore: 'Restore',
  restored: 'Version restored',
  conflict: 'Changed by {name} on {date}.',
  someone: 'someone else',
  reload: 'Reload',
  closeWindow: 'Close',
  // The window of a send: an output of the artifact, to a destination
  sendTitle: 'Send “{title}”',
  sendOutput: 'Output',
  sendTo: 'To',
  sendNow: 'Send now',
  sendTest: 'Send me a test',
  sending: 'Rendering, then sending...',
  sends: 'Sends',
  noSend: 'Nothing sent yet.',
  sendTested: 'test',
  noDestination: 'You have no destination for this output.',
  sendEmails: 'Email addresses',
  sendEmailsHint: 'name@company.com, ...',
  // The schedules of an artifact
  schedules: 'Schedules',
  noSchedule: 'No schedule yet.',
  addSchedule: 'New schedule',
  scheduleEvery: 'Repeat',
  everyDay: 'Every day',
  everyWeek: 'Some days of the week',
  everyMonth: 'A day of the month',
  scheduleDay: 'Day (1 to 28)',
  scheduleOnDay: 'Day {day} of the month',
  scheduleAt: '{days} at {time} ({timezone})',
  scheduleTime: 'Time',
  scheduleZone: 'Time zone',
  scheduleWhat: 'What is sent, and where',
  scheduleMine: 'Sent with your rights, as they are at that moment.',
  scheduleRights: 'Sent with the rights of {name}',
  scheduleNext: 'next {date}',
  scheduled: 'scheduled',
  suspended: 'suspended',
  suspend: 'Suspend',
  resume: 'Resume',
  confirmDeleteSchedule: 'Delete this schedule?',
  scheduleWaiting: 'New version by {name}, not sent yet',
  scheduleWaitingTo: 'The previous one is still sent to {destinations}',
  scheduleConfirm: 'Send this version from now on',
  scheduleConfirmed: 'This version is sent from now on',
  // The window of the destinations
  destinations: 'Destinations',
  destinationsText: 'Where your dashboards can be sent.',
  addDestination: 'Add a destination',
  destinationName: 'Name',
  destinationKind: 'Channel',
  destinationUrl: 'Webhook address',
  destinationKeep: 'Leave empty to keep it',
  destinationSecret: 'Kept on the server, never shown again.',
  test: 'Test',
  edit: 'Edit',
  save: 'Save',
  confirmDeleteDestination: 'Delete {name}? Nothing can be sent to it any more.',
  // The sidebar
  sidebar: 'Chats',
  openSidebar: 'Show sidebar',
  closeSidebar: 'Hide sidebar',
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
  skill: 'Skill',
  closeSkill: 'Close the skill',
  useSkill: 'Use in a new conversation',
  skillQuestion: 'Follow the skill {name} (id {id}): ',   // what the question starts with
  confirmDeleteSkill: 'Delete this skill?',
  skillDeleted: 'Skill deleted',
  loadFailed: 'Could not load the list.',
  notSaved: 'The conversation could not be saved.',
  missing: 'No such conversation',
  // The addresses (`history`): a conversation, an artifact that is not there
  unavailable: 'This conversation is not available',
  artifactGone: 'This artifact is no longer available',
  artifactGoneText: 'It was deleted, or it is not yours to open.',
  notFound: 'Page not found',
  notFoundText: 'No artifact has this address.',
  skillNotFoundText: 'No skill has this address.',
});
// The words of the panel, given to mountArtifactPanel as its labels
const PANEL_TEXTS = ['view', 'preview', 'code', 'copy', 'previous', 'next', 'empty', 'emptyText', 'codeText', 'version', 'of'];

// --- the conversations ---

// A new id: 16 hexadecimal digits, as the stores of bi_components give (an id of their rules: 1 to 128 lowercase
// letters, digits, ".", "-" and "_", never "/")
export function newId() {
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// A conversation as it is saved (PUT <api>/conversations/{id}, or the browser): what the page holds of it, with
// `contract`. The answer being written is not saved: the page saves after each answer. `metadata`: the host's, a
// JSON object kept as it is (16 KB at most on the server), {} by default.
export function savedConversation(conversation) {
  return {
    contract: CONTRACT,
    title: String(conversation.title ?? ''),
    messages: (conversation.messages || []).filter((message) => !message.pending).map(({ live, ...message }) => message),
    history: conversation.history || [],
    model: conversation.model ?? null,
    metadata: conversation.metadata ?? {},
  };
}

// A conversation as the server or the browser gives it back, refused when it is of another contract (or of none):
// saved by another version of BI Components
export function openedConversation(data, where = 'The server') {
  if (data?.contract !== CONTRACT) {
    throw new Error(`${where} gave a conversation of contract ${showContract(data?.contract)}: this page reads contract ${CONTRACT}. Load the page of the version of BI Components that saved it, or save it again with this one.`);
  }
  return { id: data.id, title: data.title, messages: data.messages || [], history: data.history || [], metadata: data.metadata || {}, ...(data.model ? { model: data.model } : {}) };
}

// The conversations kept in the browser, when the server keeps none: one item of `storage` (localStorage),
// { contract, conversations: [{ id, title, created_at, updated_at, messages, history, model, metadata }] }, the most recent
// first. An item of another contract is left as it is, and refused: `refused` says so, and nothing is written over it
// until `clear()`. The same methods as `client.conversations`: list, open, save, rename, delete.
export function browserConversations(storage, key = 'bic-chat-conversations', { max = 50, texts = {} } = {}) {
  const words = { ...TEXTS, ...texts };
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
  const missing = () => Object.assign(new Error(words.missing), { status: 404 });
  return {
    where: 'browser',
    async list() {
      return { conversations: read().conversations.map(({ id, title, created_at, updated_at, messages, metadata }) => ({ id, title, created_at, updated_at, message_count: messages.length, metadata: metadata || {} })), next_cursor: null };
    },
    async open(id) {
      const found = read().conversations.find((item) => item.id === id);
      if (!found) { throw missing(); }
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
      if (!found) { throw missing(); }
      found.title = title;
      write(data);
    },
    async delete(id) {
      const data = read();
      write({ ...data, conversations: data.conversations.filter((item) => item.id !== id) });
    },
    clear() { storage.removeItem(key); },
  };
}

// --- the client of the routes ---

// The request every call of the kit sends, unless a page gives its own (`request` of createChat and createClient,
// same signature: it may add headers, a token, a base address, and call this one): `json` is a body, sent as JSON.
// Returns the fetch Response.
export function defaultRequest(url, { json, headers, ...init } = {}) {
  return fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: { ...(json !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
  });
}

// The routes of bi_components.chat (create_chat_app), for the page of the kit and the shell of a host, through one
// function, `request(url, { json, headers, ...init })` (defaultRequest by default). `api`: their address ('api',
// '/chat/api'...). Each method resolves with the JSON of the route, or throws an Error with the `detail` of the
// server and its `status` (404: the caller has no such store, or no such object). The contract of each route:
// docs/reference/python/conversation.md#routes.
//   conversations: list({ cursor, limit }), open(id), save(id, savedConversation(conversation)), rename(id, title), delete(id)
//   artifacts: list({ cursor, limit }) (each with its outline, outputs and conversation), open(id, version?) (with
//   its `versions` and `actions`), versions(id), restore(id, version, expectedVersion)
//   skills: list(), open(id), delete(id)       directory(text)
//   sharing: open(kind, id), share(kind, id, principal, level), unshare(kind, id, principal), transfer(kind, id, owner)
//   artifacts.sendable(id, version): what may be sent and where; artifacts.send(id, { version, deliveries, test, body })
//   destinations: list(), add({ name, kind, url }), update(id, { name, url }), delete(id), test(id)
//   settings(): what the page of the kit gives createChat (title, models, note, visual, dashboard), contract checked
//   quota(): the quotas of the person, [{ label, percent, exceeded, resets_at }] ([]: none), contract checked
//   modelInput(): what the model receives with each question of this caller, { system, tools }, contract checked
//   ask(question, { onEvent, signal, body }): POST ask, with `contract`, read by readAnswer
//   queries(queries, { artifact, body, signal }): POST queries, the answers of the engine (a panel that asks its own way)
export function createClient({ api = 'api', request = defaultRequest, texts = {} } = {}) {
  if (typeof request !== 'function') {
    throw new TypeError('createClient: request is a function request(url, { json, headers, ...init }) that returns a Response (defaultRequest by default)');
  }
  const words = { ...TEXTS, ...texts };
  const base = String(api).replace(/\/$/, '');
  const call = (path, init) => request(`${base}${path}`, init);
  const json = async (response) => {
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw Object.assign(new Error(typeof data.detail === 'string' ? data.detail : fill(words.serverError, { status: response.status })), { status: response.status, ...(data.latest ? { latest: data.latest } : {}) });
    }
    return data;
  };
  const contracted = async (path, what) => {
    const { contract, ...data } = await call(path).then(json);
    if (contract !== CONTRACT) {
      throw new Error(`The server gave ${what} contract ${showContract(contract).slice(0, 50)}: this page reads contract ${CONTRACT}. Run the server and the page on the same version of BI Components.`);
    }
    return data;
  };
  const query = (params = {}) => {
    const kept = Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== '');
    return kept.length ? `?${new URLSearchParams(kept.map(([name, value]) => [name, String(value)]))}` : '';
  };
  const one = (kind, id, params) => `/${kind}/${encodeURIComponent(id)}${query(params)}`;
  return {
    api: base,
    request,
    conversations: {
      where: 'server',
      list: ({ cursor, limit } = {}) => call(`/conversations${query({ limit, cursor })}`).then(json),
      open: (id) => call(one('conversations', id)).then(json).then((data) => openedConversation(data)),
      save: (id, body) => call(one('conversations', id), { method: 'PUT', json: body }).then(json),
      rename: (id, title) => call(one('conversations', id), { method: 'PATCH', json: { title } }).then(json),
      delete: (id) => call(one('conversations', id), { method: 'DELETE' }).then(json),
    },
    artifacts: {
      list: ({ cursor, limit, output, destination } = {}) => call(`/artifacts${query({ limit, cursor, output, destination })}`).then(json),
      open: (id, version) => call(one('artifacts', id, { version })).then(json),
      versions: (id) => call(`${one('artifacts', id)}/versions`).then(json),
      restore: (id, version, expected) => call(`${one('artifacts', id)}/versions`, { method: 'POST', json: { version, expected_version: expected } }).then(json),
      sendable: (id, version) => call(`/artifacts/${encodeURIComponent(id)}/send${query({ version })}`).then(json),
      send: (id, { version, deliveries, test = false, body = {} }) =>
        call(`${one('artifacts', id)}/send`, { method: 'POST', json: { ...body, version, deliveries, test } }).then(json),
    },
    // When the outputs of an artifact are sent by themselves
    schedules: {
      list: (artifact) => call(`${one('artifacts', artifact)}/schedules`).then(json),
      save: (artifact, schedule, { body = {} } = {}) => call(`${one('artifacts', artifact)}/schedules`, { method: 'POST', json: { ...body, ...schedule } }).then(json),
      update: (id, changes, { body = {} } = {}) => call(one('schedules', id), { method: 'PATCH', json: { ...body, ...changes } }).then(json),
      delete: (id) => call(one('schedules', id), { method: 'DELETE' }).then(json),
    },
    destinations: {
      list: () => call('/destinations').then(json),
      add: (destination) => call('/destinations', { method: 'POST', json: destination }).then(json),
      update: (id, changes) => call(one('destinations', id), { method: 'PATCH', json: changes }).then(json),
      delete: (id) => call(one('destinations', id), { method: 'DELETE' }).then(json),
      test: (id) => call(`${one('destinations', id)}/test`, { method: 'POST' }).then(json),
    },
    // With whom an object is shared (`kind`: 'artifacts', 'skills' or 'destinations')
    sharing: {
      open: (kind, id) => call(`${one(kind, id)}/sharing`).then(json),
      share: (kind, id, principal, level) => call(`${one(kind, id)}/sharing`, { method: 'POST', json: { principal, level } }).then(json),
      unshare: (kind, id, principal) => call(`${one(kind, id)}/sharing${query({ principal })}`, { method: 'DELETE' }).then(json),
      transfer: (kind, id, owner) => call(`${one(kind, id)}/sharing`, { method: 'PUT', json: { owner } }).then(json),
    },
    directory: (text) => call(`/directory${query({ q: text })}`).then(json),
    skills: {
      list: () => call('/skills').then(json),
      open: (id) => call(one('skills', id)).then(json),
      delete: (id) => call(one('skills', id), { method: 'DELETE' }).then(json),
    },
    modelInput: () => contracted('/model-input', 'what the model receives with'),
    settings: () => contracted('/settings', 'settings of'),
    quota: () => contracted('/quota', 'the quotas with').then(({ quotas }) => {
      if (!Array.isArray(quotas)) { throw new Error('The server gave no list of quotas: { contract, quotas: [{ label, percent, exceeded, resets_at }] }. Run the server and the page on the same version of BI Components.'); }
      return quotas;
    }),
    async ask(question, { onEvent, signal, body = {} } = {}) {
      const response = await call('/ask', { method: 'POST', signal, headers: { accept: 'text/event-stream' }, json: { ...body, ...question, contract: CONTRACT } });
      if (!response.ok) {
        const detail = response.status === 404 ? null : await response.json().then((data) => data?.detail, () => null);
        throw Object.assign(new Error(response.status === 404 ? words.noModel : response.status < 500 && typeof detail === 'string' ? detail : words.failed), { status: response.status });
      }
      return readAnswer(response, onEvent, words);
    },
    // The queries of a dashboard ({ id: spec }), with `artifact` ({ id, version }: the dashboard they are the figures
    // of, for the measures of the server) and the fields of `body` beside them: the JSON of the route, { answers, ... }
    queries: (queries, { artifact, body = {}, signal } = {}) => call('/queries', {
      method: 'POST', signal, json: { ...body, queries, ...(artifact?.id ? { artifact: { id: artifact.id, version: artifact.version ?? null } } : {}) },
    }).then(json),
  };
}

// --- the cards of a page of artifacts or of skills ---

// The components an outline draws, by the kind of their glyph; the others (filters, sources, outputs) are not drawn
const OUTLINE_KINDS = {
  'score-card': 'kpi', 'line-chart': 'line', 'area-chart': 'line', 'bar-chart': 'bar', 'bar-chart-grid': 'bar',
  'histogram-chart': 'bar', 'waterfall-chart': 'bar', 'funnel-chart': 'bar', 'pie-chart': 'pie', 'doughnut-chart': 'pie',
  'scatter-chart': 'scatter', 'data-table': 'table', 'heatmap-chart': 'table', 'measures-explorer': 'table', 'bi-markdown': 'text',
};
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const TAG = /<(\/?)([a-zA-Z][^\s/>]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;

// The outline of a dashboard, drawn on its card: its first `rows` rows, each the kinds of its components (kpi, line,
// bar, pie, scatter, table, text), as layout.css lays them out (a <bi-row>, consecutive score cards on one row; the
// first panel of a <tab-group>). Read from its HTML, with no DOM: no query, no frame, in a browser or Node.
export function artifactOutline(html, { rows = 4, perRow = 4 } = {}) {
  const text = String(html || '').replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  const found = [];
  const stack = [];
  let run = null;   // consecutive score cards share a row: { depth, row }
  const start = (tag) => {
    const parent = stack.at(-1);
    let hidden = Boolean(parent?.hidden);
    if (parent?.tag === 'tab-group') {   // a tab group shows its first panel: what the others hold is not drawn
      parent.panels += 1;
      hidden = hidden || parent.panels > 1;
    }
    const row = stack.findLast((entry) => entry.row !== null)?.row;
    const kind = OUTLINE_KINDS[tag];
    const running = run !== null && run.depth === stack.length ? run : null;
    run = null;
    if (kind && !hidden) {
      if (row) { row.push(kind); }
      else if (running && kind === 'kpi') { running.row.push(kind); run = running; }
      else {
        found.push([kind]);
        run = kind === 'kpi' ? { depth: stack.length, row: found.at(-1) } : null;
      }
    }
    if (VOID.has(tag)) { return; }
    const entry = { tag, hidden, panels: 0, row: null };
    if (tag === 'bi-row' && !hidden) {
      entry.row = [];
      found.push(entry.row);
    }
    stack.push(entry);
  };
  for (const [, closing, name, attributes] of text.matchAll(TAG)) {
    const tag = name.toLowerCase();
    if (closing) {
      if (stack.some((entry) => entry.tag === tag)) {
        while (stack.pop().tag !== tag) { /* closed with it */ }
      }
      continue;
    }
    start(tag);
    if (/\/\s*$/.test(attributes) && !VOID.has(tag) && stack.at(-1)?.tag === tag) {
      stack.pop();
    }
  }
  return found.filter((row) => row.length).map((row) => row.slice(0, perRow)).slice(0, rows);
}

const GLYPHS = {
  kpi: '<i><b></b><s></s></i>',
  line: '<svg viewBox="0 0 40 20" preserveAspectRatio="none"><path d="M1 16 9 11l7 3 8-8 7 4 8-7"/></svg>',
  bar: '<svg viewBox="0 0 40 20" preserveAspectRatio="none"><rect x="2" y="9" width="6" height="11"/><rect x="11" y="4" width="6" height="16"/><rect x="20" y="11" width="6" height="9"/><rect x="29" y="6" width="6" height="14"/></svg>',
  pie: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="8"/><path d="M10 2a8 8 0 0 1 7.6 10.5L10 10z"/></svg>',
  scatter: '<svg viewBox="0 0 40 20"><circle cx="6" cy="14" r="1.8"/><circle cx="14" cy="9" r="1.8"/><circle cx="21" cy="12" r="1.8"/><circle cx="28" cy="6" r="1.8"/><circle cx="34" cy="8" r="1.8"/></svg>',
  table: '<i><s></s><s></s><s></s></i>',
  text: '<i><s></s><s></s></i>',
};

// The thumbnail of a dashboard: its outline (artifactOutline), a glyph per component, in .bic-thumb; a bar and a
// line when it has none
export const thumbnailHtml = (outline) => `<span class="bic-thumb" aria-hidden="true">${(outline?.length ? outline : [['bar'], ['line']]).map((row) =>
  `<span class="bic-thumb-row"${row.every((kind) => kind === 'kpi') ? ' data-kpis' : ''}>${row.map((kind) => `<span class="bic-glyph" data-kind="${escapeHtml(GLYPHS[kind] ? kind : 'bar')}">${GLYPHS[kind] || GLYPHS.bar}</span>`).join('')}</span>`).join('')}</span>`;

const smallsHtml = (details) => (details || []).filter(Boolean).map((detail) => `<small>${escapeHtml(detail)}</small>`).join('');

// The card of an artifact, for a grid of them (<ul class="bic-cards">): a <li class="bic-card"> whose button
// (data-action="open-artifact", data-id, data-version) holds its thumbnail, its title, its `tags` (the kinds of its
// outputs...) and its `details` (where it comes from, its date...), all text; `foot`: HTML of yours under it (a
// button of its own). `artifact`: { id, version, title, outline } (or its `html`, read by artifactOutline).
export function artifactCardHtml(artifact, { action = 'open-artifact', tags = [], details = [], foot = '', texts = {} } = {}) {
  const words = { ...TEXTS, ...texts };
  const outline = artifact.outline ?? (typeof artifact.html === 'string' ? artifactOutline(artifact.html) : null);
  return `<li class="bic-card"><button type="button" class="bic-card-open" data-action="${escapeHtml(action)}" data-id="${escapeHtml(artifact.id)}"${artifact.version != null ? ` data-version="${escapeHtml(artifact.version)}"` : ''}>
    ${thumbnailHtml(outline)}<span class="bic-card-text"><b>${escapeHtml(artifact.title || words.card)}</b>${tags.length ? `<span class="bic-card-tags">${tags.map((tag) => `<span class="bic-card-tag">${escapeHtml(tag)}</span>`).join('')}</span>` : ''}${smallsHtml(details)}</span>
  </button>${foot ? `<div class="bic-card-foot">${foot}</div>` : ''}</li>`;
}

// The card of a skill: its name, its description, its `details` (text); `foot` as for an artifact. The button:
// .bic-card-skill, data-action="open-skill", data-id.
export function skillCardHtml(skill, { action = 'open-skill', details = [], foot = '' } = {}) {
  return `<li class="bic-card"><button type="button" class="bic-card-open bic-card-skill" data-action="${escapeHtml(action)}" data-id="${escapeHtml(skill.id)}">
    <b>${escapeHtml(skill.name)}</b><span class="bic-card-description">${escapeHtml(skill.description || '')}</span>${smallsHtml(details)}
  </button>${foot ? `<div class="bic-card-foot">${foot}</div>` : ''}</li>`;
}

// When a quota starts again, in the words of the page; '' for never
const quotaResets = ({ resets_at: at }, words, lang) => {
  if (!at) { return ''; }
  const style = at.length === 10 ? { dateStyle: 'long', timeZone: 'UTC' } : { dateStyle: 'long', timeStyle: 'short' };   // a day, or a time
  return fill(words.quotaResets, { date: new Intl.DateTimeFormat(lang, style).format(new Date(at)) });
};
const quotaText = (quota, words) => fill(quota.label ? words.quotaOf : words.quota, quota);
const mostUsed = (quotas) => quotas.reduce((most, one) => (one.percent > most.percent ? one : most));

// The quotas of the person (client.quota()), where you want them, the account menu for instance: <div class="bic-quota">,
// a round gauge (the most used), then a bar per quota with the date it starts again. '' without a quota. `lang`: that of
// the dates (the language of the browser by default)
export function quotaHtml(quotas, { texts = {}, lang } = {}) {
  if (!quotas?.length) { return ''; }
  const words = { ...TEXTS, ...texts };
  const share = ({ percent }) => Math.min(Math.max(Number(percent) || 0, 0), 100);
  const most = mostUsed(quotas);
  const over = (quota) => (quota.exceeded ? ' data-exceeded' : '');
  return `<div class="bic-quota"><span class="bic-quota-gauge" role="img" aria-label="${escapeHtml(quotaText(most, words))}"${over(most)}><svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15.5"/>${
    share(most) ? `<circle class="bic-quota-used" cx="18" cy="18" r="15.5" pathLength="100" stroke-dasharray="${share(most)} 100"/>` : ''}</svg><b aria-hidden="true">${share(most)}%</b></span><ul>${quotas.map((quota) =>
    `<li${over(quota)}><span>${escapeHtml(quotaText(quota, words))}</span><span class="bic-quota-bar" aria-hidden="true"><i style="width: ${share(quota)}%"></i></span>${smallsHtml([quotaResets(quota, words, lang)])}</li>`).join('')}</ul></div>`;
}

// The dashboards of a conversation: each artifact (id), with its versions in the order they were saved; the artifact
// saved last comes last, a new version of an earlier one included
export function artifactsOf(conversation) {
  const found = new Map();
  for (const message of conversation?.messages || []) {
    for (const part of message.parts || []) {
      if (part.type === 'artifact') {
        const versions = [...(found.get(part.id) || []), part];
        found.delete(part.id);
        found.set(part.id, versions);
      }
    }
  }
  return found;
}

// The calls of the model, one line each: what it sent (never the HTML, shown by the visual or the panel) and what came back
export function toolCallsHtml(calls, texts = {}) {
  const words = { ...TEXTS, ...texts };
  const names = Array.from(new Set(calls.map((call) => call.name))).join(', ');
  const refused = calls.filter((call) => call.error).length;
  return `<bi-tool-calls><details><summary>${calls.length} ${escapeHtml(calls.length === 1 ? words.call : words.calls)}: ${escapeHtml(names)}${refused ? ` (${escapeHtml(fill(words.refused, { count: refused }))})` : ''}</summary><ol>${calls.map((call) =>
    `<li${call.error ? ' data-error' : ''}><b>${escapeHtml(call.name)}</b>${call.input ? `<code>${escapeHtml(call.input)}</code>` : ''}<code>${escapeHtml(call.output)}</code></li>`).join('')}</ol></details></bi-tool-calls>`;
}

// The thinking of the model, in a block folded under its label: a click opens it
const thinkingHtml = (text, label) =>
  `<bi-thinking><details><summary>${escapeHtml(label)}</summary><div class="bic-thinking-text">${textHtml(text)}</div></details></bi-thinking>`;

// `settings` (all optional; the full list, with the routes: docs/reference/generative-ai.md#createchat):
//   - api: the address of the routes of bi_components.chat (`<api>/ask`, `<api>/queries`, `<api>/conversations`...);
//     or ask(question, { onEvent, signal }) and resolveQuery(spec) of your own: `question` is { contract, question,
//     history, model? }, `onEvent(event)` gets each event of the answer as it streams, `signal` aborts it (Stop);
//   - request(url, { json, headers, ...init }): sends every request of the chat (ask, the queries of the panel, the
//     conversations, the artifacts, the skills), and returns the fetch Response: the one place for the headers, a
//     token, the settings of a host (defaultRequest by default);
//   - body(): what goes with each question and each query besides them (who is looking, the engine...);
//   - conversation: the one shown first, { id, title, messages, history, metadata }; a new one by default.
//     `conversation.metadata` is the host's: a JSON object (16 KB at most on the server) it sets on chat.conversation
//     (the account, the scope chosen...), saved with the conversation, given back when it opens (onOpen), never read
//     by the kit. Written by the page: the server checks anything it carries through caller(request);
//   - visual: the options of mountVisual (resources, lang, theme, components, bundle); dashboard: those of the
//     panel's embedDashboard; state(artifact, current): the state a live dashboard opens with;
//   - texts: the words of the interface, the panel's included (TEXTS); status, note: the line of the composer, the
//     line under it (HTML); connected: the dot of the status in green;
//   - models: the names of the models of the server, the first by default: with several, a selector in place of the
//     status, whose choice stays with the conversation (`conversation.model`) and goes with each question (`model`);
//     with one, its name as the status; with none, texts.offline;
//   - quota: true (GET <api>/settings gives it) for the quota of the person under the composer (the most used of several), read from <api>/quota at
//     the start and after each question (nothing without one); false: show it yourself, quotaHtml(await chat.client.quota());
//   - sidebar: true for a sidebar before the thread: New chat, the conversations of the person (open, rename,
//     delete), their artifacts and their skills, from <api> (or { api }: another address). Collapsed on a narrow
//     screen, and by the person (its button, Ctrl+B or Cmd+B), in every view alike. Without it, the shell is yours:
//     chat.newChat(), chat.open(conversation), chat.openConversation(id), chat.showArtifact(id, version), chat.client;
//   - onSidebar(open): with a sidebar of your own (`sidebar: false`), the kit keeps whether it is open (kept in
//     localStorage; closed at first on a narrow screen), listens to Ctrl+B, puts the button that shows it in the
//     header of each of its views, and tells you at each change: read chat.sidebarOpen at the start.
//     chat.sidebarButtonHtml('hide') is the button for the top of your sidebar, chat.sidebarButtonHtml() the one for
//     the header of your pages: the kit handles their clicks, and shows the one that applies;
//   - history: { base } (GET <api>/settings gives it): one address per resource under `base`, the path the page is
//     served at (src/chat_routes.js: new, chat/<id>?artifact=<id>&version=<n>, artifact/<id>), so that a reload,
//     Back and Forward show what was on screen; a relative `api` is then read from `base`, never from the address of
//     the page. false (or none: the default without a base) writes no address. With it: titleSuffix (after the title
//     of the tab), onRoute(url) (an address under `base` that is not the kit's: a page of the host, true when it
//     shows it; null when the kit shows its own again), chat.navigate(url, { replace }) for the pages of the host;
//     the drafts and the closed panels kept in localStorage;
//   - storageKey: the prefix of every key of the kit in localStorage ('bic-chat': bic-chat-conversations, the
//     conversations kept in the browser when the server keeps none; bic-chat-page, the drafts and the closed
//     panels; bic-chat-sidebar), one per person on a shared machine; chat.clearLocal() removes them (at sign-out);
//   - conversations: a store of your own in place of the kit's ({ open(id), and list, save, rename, delete for the
//     sidebar and `save` }): the conversations an address names that are not all on the server of the kit;
//   - save: whether each conversation is saved when a question is asked and after its answer (the server, or the browser when it keeps none):
//     with the sidebar by default;
//   - recentArtifacts: false for no card of the recent artifacts on the page of a new conversation (its greeting is
//     texts.greeting); onViewArtifacts(): shows your page of the artifacts, behind View all;
//   - onSubmit(question): false to keep the question (a dialog of your own); onNewChat() (in place of a new chat),
//     onAnswer(conversation, message),
//     onSave(conversation) (it is saved), onOpen(conversation) (never for the empty conversation of the start, never
//     during createChat), onWide(wide) (the artifact alone, full width), onView(id) (the view of the panel).
// Returns the chat: { root, main, header, title, thread, composer, panel, sidebar, client, conversations (the store
// in use), conversation, asking, ready (the state of the address shown), open, openConversation, newChat, send,
// save, showArtifact, refresh, navigate, clearLocal, sidebarOpen, sidebarButtonHtml, setSidebar, setPanel, setWide, setTheme, toast, copy, render, destroy }.
export function createChat(root, settings = {}) {
  if ('newChatButton' in settings) {
    throw new TypeError('createChat: newChatButton is gone, and so is the + of the composer (it read as attaching a file). New chat is at the top of the sidebar: sidebar: true. A page with its own list of conversations starts one with chat.newChat().');
  }
  if ('onRetry' in settings) {
    throw new TypeError('createChat: onRetry is gone: remove it. Retry is under the last answer when an error or Stop cut it, and asks its question again; an answer that ended has none.');
  }
  if ('labels' in settings) {
    throw new TypeError('createChat: labels is gone: put the words of the panel in texts, with those of the thread (texts: { empty, emptyText, codeText, preview, code... }, see TEXTS).');
  }
  if (settings.sidebar && typeof settings.sidebar === 'object' && 'storageKey' in settings.sidebar) {
    throw new TypeError(`createChat: sidebar.storageKey is gone: give storageKey: 'my-prefix' beside the other settings, the prefix of every key of the kit in localStorage (the conversations kept in the browser are then under my-prefix-conversations; bic-chat-conversations by default).`);
  }
  if (settings.onViewArtifacts !== undefined && typeof settings.onViewArtifacts !== 'function') {
    throw new TypeError('createChat: onViewArtifacts is a function onViewArtifacts(): shows your page of the artifacts');
  }
  const texts = { ...TEXTS, ...settings.texts };
  if (settings.texts?.placeholder !== undefined && settings.texts.newPlaceholder === undefined) { texts.newPlaceholder = texts.placeholder; }
  const view = root.ownerDocument.defaultView;
  const narrowQuery = view.matchMedia(settings.narrow || '(max-width: 920px)');
  const narrow = () => narrowQuery.matches;
  const body = () => (typeof settings.body === 'function' ? settings.body() : settings.body || {});
  // The addresses of the kit: with a base, one per resource (src/chat_routes.js); and every address the kit builds
  // (its routes, the components of the frames) from `api` and the settings, a relative one read from the base: never
  // from the address of the page, which changes
  const routing = historyOf(settings.history);
  const resolved = (address) => (routing && typeof address === 'string' && !/^([a-z][a-z\d+.-]*:|\/)/i.test(address)
    ? `${routing.base}${address.replace(/^\.\//, '')}` : address);
  const clean = (address) => resolved(String(address).replace(/\/$/, ''));
  const api = settings.api === undefined ? null : clean(settings.api);
  const storageKey = settings.storageKey ?? 'bic-chat';
  if (typeof storageKey !== 'string' || !/^[\w.:@-]{1,200}$/.test(storageKey)) {
    throw new TypeError(`createChat: storageKey is the prefix of the keys of the kit in localStorage, letters, digits, ".", ":", "@", "-" and "_" (one per person: 'bic-chat-' + their id), not ${JSON.stringify(storageKey)?.slice(0, 80)}`);
  }
  if (settings.conversations !== undefined && typeof settings.conversations?.open !== 'function') {
    throw new TypeError('createChat: conversations is a store of your own, { open(id) } at least (and list, save, rename, delete for the sidebar and `save`), as browserConversations gives one');
  }
  if (settings.onRoute !== undefined && typeof settings.onRoute !== 'function') {
    throw new TypeError('createChat: onRoute is a function onRoute(url): a page of the host under the base of the history, true when the host shows it');
  }
  // Every request of the page to its server goes through here: what each must carry (headers, fields of the
  // body) is added in this one place
  const request = settings.request ?? defaultRequest;
  if (typeof request !== 'function') {
    throw new TypeError('createChat: request is a function request(url, { json, headers, ...init }) that returns a Response (defaultRequest by default)');
  }
  // The client of the routes: the conversations, the artifacts and the skills at the address of the sidebar (that of
  // the chat by default); ask at that of the chat
  const sidebarOn = Boolean(settings.sidebar);
  const clientApi = settings.sidebar?.api !== undefined ? clean(settings.sidebar.api) : api;
  const client = clientApi !== null ? createClient({ api: clientApi, request, texts }) : null;
  const asking = api === null ? null : api === clientApi ? client : createClient({ api, request, texts });
  const ask = settings.ask || (asking && ((question, options = {}) => asking.ask(question, { ...options, body: body() })));
  // The queries of the panel say which saved artifact they are the figures of (`artifact`: {id, version}), for the
  // measures of the server (query_origin() in Python), never for access
  const resolveQuery = settings.resolveQuery || (api !== null ? (spec, { artifact } = {}) => httpResolver(`${api}/queries`, {
    body: () => ({ ...body(), ...(artifact?.id ? { artifact: { id: artifact.id, version: artifact.version ?? null } } : {}) }),
    fetch: (url, init) => request(url, init),
  })(spec) : null);
  const fresh = () => ({ id: newId(), title: texts.title, messages: [], history: [], metadata: {}, live: true });
  // Where the conversations are saved: the server, or the browser when it keeps none (404) or there is no server
  const saving = settings.save ?? sidebarOn;
  const storage = (() => {
    try { return view.localStorage; }
    catch { return null; }   // a sandboxed document without storage
  })();
  const browser = () => browserConversations(storage, `${storageKey}-conversations`, { texts });
  let store = settings.conversations || (client ? client.conversations : browser());
  const toBrowser = (error) => {
    if (error?.status === 404 && store.where === 'server' && store === client?.conversations) {
      store = browser();
      return true;
    }
    return false;
  };
  // The models of the server: a selector when there are several, the name of the one as the status
  const named = Array.isArray(settings.models) ? settings.models.map(String) : null;
  const models = named && named.length > 1 ? named : null;
  const modelOf = (conversation) => (models?.includes(conversation.model) ? conversation.model : models?.[0]);
  const connected = settings.connected ?? Boolean(named?.length);
  const statusHtml = models
    ? `<i></i><select class="bic-chat-model" aria-label="${escapeHtml(texts.model)}">${models.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('')}</select>`
    : named ? `<i></i>${escapeHtml(named[0] ?? texts.offline)}`
      : settings.status ?? escapeHtml(texts.status);


  // The sidebar, the kit's or the host's (onSidebar): open or not, in every view alike. The choice of the person is
  // kept for the wide screens; a narrow one, where it is over the view, starts closed
  if (settings.onSidebar !== undefined && typeof settings.onSidebar !== 'function') {
    throw new TypeError('createChat: onSidebar is a function onSidebar(open): your sidebar is to show, or to hide');
  }
  const barred = sidebarOn || Boolean(settings.onSidebar);
  const sidebarKey = `${storageKey}-sidebar`;
  function keptSidebar() {
    try {
      const data = JSON.parse(storage?.getItem(sidebarKey) ?? 'null');
      return data?.contract === CONTRACT ? data.open !== false : true;
    }
    catch { return true; }
  }
  let sidebarOpen = barred && !narrow() && keptSidebar();
  const mac = /Mac|iPhone|iPad/.test(view.navigator.userAgent);
  // The button that hides the sidebar ('hide', at its top) or shows it ('show', first in the header of a view): only
  // the one that applies is visible (setSidebar), its click handled wherever it is in the page
  function sidebarButtonHtml(which = 'show') {
    if (which !== 'show' && which !== 'hide') {
      throw new TypeError(`chat.sidebarButtonHtml takes 'show' (the header of a page) or 'hide' (the top of the sidebar), not ${JSON.stringify(which)?.slice(0, 80)}`);
    }
    const label = escapeHtml(which === 'show' ? texts.openSidebar : texts.closeSidebar);
    return `<button type="button" class="bic-sidebar-button" data-bic-sidebar="${which}" aria-expanded="${sidebarOpen}" title="${label} (${mac ? '⌘B' : 'Ctrl+B'})" aria-label="${label}"${sidebarOpen === (which === 'show') ? ' hidden' : ''}>${icon('sidebar', 18)}</button>`;
  }

  root.classList.add('bic-chat');
  root.dataset.panel = 'closed';
  root.dataset.wide = 'false';
  if (barred) {
    root.dataset.sidebar = sidebarOpen ? 'open' : 'closed';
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
    ${sidebarButtonHtml('hide')}
  </div>
  <div class="bic-chat-sidebar-scroll">
    ${sectionHtml('conversations', texts.conversations)}
    ${sectionHtml('artifacts', texts.artifacts)}
    ${sectionHtml('skills', texts.skills)}
  </div>
  <button type="button" class="bic-chat-new bic-chat-sidebar-foot" data-action="open-destinations" hidden>${icon('mail', 18)}<span>${escapeHtml(texts.destinations)}</span></button>
</nav>`;
  const headerButtons = !sidebarOn ? (barred ? sidebarButtonHtml() : '') : `${sidebarButtonHtml()}
    <button type="button" class="bic-chat-icon bic-chat-header-new" data-action="new-chat" title="${escapeHtml(texts.newChat)}" aria-label="${escapeHtml(texts.newChat)}">${icon('newChat', 18)}</button>`;
  root.innerHTML = `${sidebarHtml}<main class="bic-chat-main">
  <bi-panel-header class="bic-chat-header">
    ${headerButtons}
    <bi-panel-title class="bic-chat-title"><span data-slot="title"></span></bi-panel-title>
    <bi-panel-actions><button type="button" data-action="open-panel" hidden>${icon('dashboard')}${escapeHtml(texts.dashboard)}</button></bi-panel-actions>
  </bi-panel-header>
  <div class="bic-chat-scroll"><bi-conversation class="bic-chat-thread"></bi-conversation></div>
  <h2 class="bic-chat-greeting">${icon('dashboard', 30)}<span>${escapeHtml(texts.greeting)}</span></h2>
  <div class="bic-chat-composer-wrap">
    <form class="bic-chat-composer">
      <textarea rows="1" placeholder="${escapeHtml(texts.placeholder)}" aria-label="${escapeHtml(texts.placeholder.replace(/[.…]+$/, ''))}"></textarea>
      <div class="bic-chat-composer-bar">
        <span class="bic-chat-status"${connected ? ' data-connected' : ''}>${statusHtml}</span>
        <button type="submit" class="bic-chat-send" title="${escapeHtml(texts.send)}" aria-label="${escapeHtml(texts.send)}" disabled>${icon('send', 18, 2.25)}</button>
        <button type="button" class="bic-chat-send bic-chat-stop" data-action="stop" title="${escapeHtml(texts.stop)}" aria-label="${escapeHtml(texts.stop)}" hidden>${icon('stop', 18)}</button>
      </div>
    </form>
    <p class="bic-chat-note">${settings.note ?? escapeHtml(texts.note)}</p>
    <p class="bic-chat-quota" hidden></p>
  </div>
  <section class="bic-chat-recent" aria-label="${escapeHtml(texts.recentArtifacts)}" hidden>
    <header><h3>${escapeHtml(texts.recentArtifacts)}</h3>${settings.onViewArtifacts ? `<button type="button" data-action="view-artifacts">${escapeHtml(texts.viewArtifacts)}</button>` : ''}</header>
    <ul class="bic-cards" role="list"></ul>
  </section>
</main>
<bi-artifact-panel role="region" aria-label="${escapeHtml(texts.dashboard)}"></bi-artifact-panel>
<section class="bic-chat-skill" aria-label="${escapeHtml(texts.skill)}" hidden>
  <bi-panel-header>
    ${barred ? sidebarButtonHtml() : ''}
    <bi-panel-title class="bic-chat-title"></bi-panel-title>
    <bi-panel-actions><button type="button" class="bic-chat-icon" data-action="close-skill" title="${escapeHtml(texts.closeSkill)}" aria-label="${escapeHtml(texts.closeSkill)}">${icon('close', 18)}</button></bi-panel-actions>
  </bi-panel-header>
  <div class="bic-chat-skill-scroll"><div class="bic-chat-skill-page">
    <p class="bic-chat-skill-description"></p>
    <div class="bic-chat-skill-actions"></div>
    <div class="bic-chat-skill-body bic-chat-text"></div>
  </div></div>
</section>`;
  const $ = (selector) => root.querySelector(selector);
  const scroll = $('.bic-chat-scroll');
  const thread = $('.bic-chat-thread');
  const form = $('.bic-chat-composer');
  const input = form.querySelector('textarea');
  const modelSelect = form.querySelector('.bic-chat-model');
  modelSelect?.addEventListener('change', () => { chat.conversation.model = modelSelect.value; });

  const chat = {
    root, main: $('.bic-chat-main'), header: $('.bic-chat-header'), title: $('.bic-chat-title'), thread, composer: form,
    sidebar: $('.bic-chat-sidebar'), client, conversation: settings.conversation || fresh(), asking: false, visuals: [], theme: settings.visual?.theme || 'light',
  };
  // The components of the frames, from the settings: a relative address read from the base of the history
  // The language of the frames: `lang`, else that of the page (<html lang>); `visual` and `dashboard` may give theirs.
  // A frame sends Ctrl+B back to the page (onSidebarKey) when the page has a sidebar
  const lang = settings.lang || root.ownerDocument.documentElement.lang || 'en';
  const frameSettings = { lang, ...(barred ? { onSidebarKey: () => toggleSidebar() } : {}) };
  const withComponents = (options) => (typeof options?.components === 'string' ? { ...options, components: resolved(options.components) } : options);
  const visualSettings = withComponents(settings.visual);
  const dashboardSettings = withComponents(settings.dashboard);
  if (routing && dashboardSettings?.onStateChange === writeUrlState) {
    throw new TypeError('createChat: with history, the kit writes the values of the view of the dashboard shown in its address (v.<name>=<value>): leave writeUrlState out of dashboard.onStateChange, or give history: false to write the address yourself.');
  }
  // A frozen visual: its frame titled, in the theme of the chat
  const visualOptions = (part) => ({ ...frameSettings, ...visualSettings, title: part.title || texts.visual, theme: chat.theme });
  // conversation id -> { id, index } of the dashboard in the panel (its last one by default), or { gone: { id,
  // version } }: an artifact its address names that is not in the conversation
  const selected = new Map();
  // The artifact alone, full width, outside the thread (its address: artifact/<id>): { id, artifact, versions,
  // latest, conversation: { id, title } | null }, or { id, version, missing: true } for one not found; null when the
  // thread is shown
  let page = null;
  // The skill on screen (its address: skill/<id>): { id, skill }, or { id, missing: true } for one not found
  let skillPage = null;
  // The values of the view of the dashboard shown (v.<name>=<value> in its address): those the address gave when it
  // opened it (`pendingView`, for its next load), then those the person chose (onStateChange of its frame)
  let viewValues = {};
  let pendingView = null;
  let shownKey = null;      // 'id:version' of the dashboard in the frame of the panel
  let rendering = false;

  // The panel: the live dashboard of the conversation, its views, its versions; back, expand and close around it
  const panel = mountArtifactPanel($('bi-artifact-panel'), {
    resolveQuery: resolveQuery || undefined,
    options: {
      ...frameSettings,
      ...dashboardSettings,
      onStateChange(state) {
        dashboardSettings?.onStateChange?.(state);
        viewChanged(state);
      },
    },
    state(artifact, current) {
      const own = settings.state?.(artifact, current) || {};
      const asked = pendingView?.key === `${artifact.id}:${artifact.version}` ? pendingView.view : null;
      pendingView = null;
      return asked && Object.keys(asked).length ? { ...own, view: asked } : own;
    },
    labels: Object.fromEntries(PANEL_TEXTS.map((name) => [name, texts[name]])),
    onCopy: copy,
    onVersion(artifact, index) {
      if (page) {
        page.artifact = artifact;
      }
      else {
        selected.set(chat.conversation.id, { id: artifact.id, index });
      }
      renderPanel();
      sync('replace');
    },
    onView: (id) => settings.onView?.(id),
  });
  chat.panel = panel;
  panel.header.insertAdjacentHTML('afterbegin', `<button type="button" class="bic-chat-back" data-action="close-panel" title="${escapeHtml(texts.backTitle)}" aria-label="${escapeHtml(texts.backTitle)}">${icon('left', 18)}<span class="bic-chat-back-label">${escapeHtml(texts.back)}</span></button>`);
  if (barred) { panel.header.insertAdjacentHTML('afterbegin', sidebarButtonHtml()); }
  panel.actions.insertAdjacentHTML('beforeend', `<button type="button" class="bic-chat-icon" data-action="artifact-versions" title="${escapeHtml(texts.versions)}" aria-label="${escapeHtml(texts.versions)}" hidden>${icon('clock', 17)}</button>
    <button type="button" class="bic-chat-icon" data-action="share-artifact" title="${escapeHtml(texts.share)}" aria-label="${escapeHtml(texts.share)}" hidden>${icon('share', 17)}</button>
    <button type="button" class="bic-chat-icon" data-action="send-artifact" title="${escapeHtml(texts.send)}" aria-label="${escapeHtml(texts.send)}" hidden>${icon('mail', 17)}</button>
    <button type="button" class="bic-chat-wide-on" data-action="expand" title="${escapeHtml(texts.expandTitle)}">${icon('expand')}${escapeHtml(texts.expand)}</button>
    <button type="button" class="bic-chat-wide-off" data-action="show-chat" title="${escapeHtml(texts.shrinkTitle)}">${icon('chat')}${escapeHtml(texts.shrink)}</button>
    <button type="button" class="bic-chat-icon bic-chat-close" data-action="close-panel" title="${escapeHtml(texts.close)}" aria-label="${escapeHtml(texts.close)}">${icon('close', 18)}</button>`);

  // What the person may do with an artifact, and its versions, as the server says: id -> { versions, actions, asked },
  // asked once for each version shown (`asked`): a new version may bring an output, thus Send. Its frame has Versions, Share and Send accordingly
  const facts = new Map();
  panel.header.insertAdjacentHTML('afterend', '<div class="bic-chat-waiting" role="status" hidden></div>');
  // Under the header, on the latest version: someone else saved it, and schedules still send the one before
  function markWaiting(artifact, about) {
    const place = $('.bic-chat-waiting');
    const latest = about?.versions?.at(-1);
    const waiting = latest?.version === artifact?.version ? about?.waiting || [] : [];
    place.hidden = !waiting.length;
    if (!waiting.length) { place.innerHTML = ''; return; }
    const confirmable = waiting.filter((one) => one.may_confirm);
    const places = new Set((confirmable.length ? confirmable : waiting).flatMap((one) => one.destinations));
    place.innerHTML = `<span><b>${escapeHtml(fill(texts.scheduleWaiting, { name: latest.author || texts.someone }))}</b> <small>${escapeHtml(fill(texts.scheduleWaitingTo, { destinations: Array.from(places).join(', ') }))}</small></span>${
      confirmable.length ? `<button type="button" class="bic-chat-plain" data-action="confirm-schedules">${escapeHtml(texts.scheduleConfirm)}</button>` : ''}`;
  }
  async function confirmSchedules() {
    const artifact = panel.artifact;
    const waiting = facts.get(artifact.id).waiting.filter((one) => one.may_confirm);
    $('.bic-chat-waiting button').disabled = true;
    try {
      for (const one of waiting) { await client.schedules.update(one.id, { version: artifact.version }, { body: body() }); }
      toast(texts.scheduleConfirmed);
    }
    catch (error) { toast(error.message || texts.failed); }
    relearn(artifact.id);
  }
  // Its schedules changed: asked again
  function relearn(id) {
    facts.delete(id);
    learn();
  }
  function markFrame() {
    const artifact = panel.artifact;
    const about = artifact && facts.get(artifact.id);
    $('[data-action="artifact-versions"]').hidden = !(about?.versions?.length > 1);
    $('[data-action="share-artifact"]').hidden = !about?.actions?.includes('share');
    $('[data-action="send-artifact"]').hidden = !['send', 'schedule'].some((action) => about?.actions?.includes(action));
    markWaiting(artifact, about);
  }
  async function learn() {
    const artifact = panel.artifact;
    markFrame();
    if (!client || !artifact || root.dataset.panel !== 'open') { return; }
    const about = facts.get(artifact.id);
    if (about?.asked.includes(artifact.version) || about?.versions.some((one) => one.version === artifact.version)) { return; }
    const asked = [...(about?.asked || []), artifact.version];
    const before = { versions: about?.versions || [], actions: about?.actions || [], waiting: about?.waiting, asked };
    facts.set(artifact.id, before);
    const found = await client.artifacts.versions(artifact.id).catch(() => null);
    if (facts.get(artifact.id) !== before) { return; }   // a later version was asked meanwhile: its answer is the one
    if (found) { facts.set(artifact.id, { versions: found.versions, actions: found.actions, waiting: found.waiting, asked }); }
    markFrame();
  }
  const latestOf = (id) => facts.get(id)?.versions.at(-1)?.version ?? 0;
  const dialogs = client ? mountDialogs(root, {
    client, texts, fill, icon, lang: () => lang, body,
    async onVersion(id, version) {
      if (version === undefined) { toast(texts.restored); }
      try { await openSaved(id, version); }
      catch (error) { toast(error.message || texts.failed); }
    },
    onChange(kind, id, actions) {
      if (kind === 'artifacts') { facts.set(id, { versions: [], asked: [], ...facts.get(id), actions }); markFrame(); }
      else if (kind === 'skills' && skillPage?.id === id) { skillPage.skill.actions = actions; renderSkillActions(); }
    },
    onSchedules: relearn,
  }) : null;
  // The window of the destinations: of the sidebar, or of the account menu of the host
  const openDestinations = ({ onClose } = {}) => (dialogs ? attemptDialog(dialogs.destinations(onClose)) : Promise.resolve());
  const attemptDialog = (work) => work.catch((error) => toast(error.message || texts.failed));

  // In the chat; in the page when the host shows a page of its own in place of the chat
  function placeToast() {
    const home = root.getClientRects().length ? root : root.ownerDocument.body;
    if (chat.toastElement?.parentNode !== home) { home.append(chat.toastElement); }
  }

  function toast(text) {
    chat.toastElement?.remove();
    chat.toastElement = Object.assign(root.ownerDocument.createElement('div'), { className: 'bic-chat-toast', textContent: text });
    placeToast();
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
        html.push(toolCallsHtml(calls, texts));
      }
      else if (part.type === 'visual') {
        html.push(`<bi-visual>${part.title ? `<figcaption>${escapeHtml(part.title)}</figcaption>` : ''}<div data-visual="${visuals.length}"></div></bi-visual>`);
        visuals.push(part);
      }
      else if (part.type === 'artifact') {
        html.push(cardHtml(part));
      }
    }
    if (retriable(message, number)) { html.push(retryHtml()); }
    html.push(actionsHtml(number));
    element.innerHTML = html.join('');
    // Mounted once the element is in the page (embedDashboard writes its frame there)
    element.mountVisuals = () => visuals.forEach((part, index) => {
      chat.visuals.push(mountVisual(element.querySelector(`[data-visual="${index}"]`), part, visualOptions(part)));
    });
    return element;
  }

  const cardHtml = (part) => `<bi-artifact-card><button type="button" data-action="show-artifact" data-id="${escapeHtml(part.id)}" data-version="${escapeHtml(part.version)}">
          <span class="bic-artifact-card-icon">${icon('dashboard', 20, 1.5)}</span>
          <span class="bic-artifact-card-text"><b>${escapeHtml(part.title)}</b><small>${escapeHtml(texts.card)} · ${escapeHtml(texts.version)} ${escapeHtml(part.version)}</small></span>
          <span class="bic-artifact-card-open">${escapeHtml(texts.open)}</span></button></bi-artifact-card>`;

  // The last answer, cut by an error (of the model, the server, the network) or by Stop: Retry asks its question again
  // in its place. An answer that ended has none, nor one where a query was refused: the model read the refusal
  const retriable = (message, number) => Boolean(message.failed || message.stopped) && number === chat.conversation.messages.length - 1;
  const retryHtml = () => `<button type="button" class="bic-chat-retry" data-action="retry-question">${icon('retry', 15)}${escapeHtml(texts.retry)}</button>`;

  function actionsHtml(number) {
    return `<div class="bic-chat-actions">
      <button type="button" class="bic-chat-icon small" data-action="copy-message" data-number="${number}" title="${escapeHtml(texts.copy)}" aria-label="${escapeHtml(texts.copy)}">${icon('copy', 15)}</button>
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
        line.innerHTML = toolCallsHtml(last.calls, texts);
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
        chat.visuals.push(mountVisual(node.lastElementChild, part, visualOptions(part)));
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
              remember('closed', conversation.id, false);
              if (chat.conversation === conversation && !page) {
                if (!narrow()) {
                  root.dataset.panel = 'open';
                  if (panel.view !== 'preview') { panel.setView('preview'); }
                }
                renderPanel();
                sync('replace');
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

  // The page of a new conversation: the greeting, the composer in the middle, the recent artifacts under it; from its
  // first question, the thread. Never while the page reads what its address names
  function markNew() {
    const empty = !chat.conversation.messages.length && (shown || !routing);
    root.toggleAttribute('data-new', empty);
    input.placeholder = empty ? texts.newPlaceholder : texts.placeholder;
    return empty;
  }

  // The most recent artifacts, a card each: those of the list of the sidebar, else asked to the server. None, or a
  // server that keeps none: nothing is shown
  const RECENT = 3;
  let recentAsked = 0;
  let recentNone = settings.recentArtifacts === false || !client;   // or a server that keeps no artifact: asked once
  async function loadRecent() {
    if (recentNone) { return; }
    const ticket = ++recentAsked;
    const items = sidebar ? sidebar.artifacts() : await client.artifacts.list({ limit: RECENT }).then((page) => page.artifacts || [], (error) => {
      recentNone = error.status === 404;
      return [];
    });
    if (ticket === recentAsked) { renderRecent(items); }
  }

  function renderRecent(items) {
    const section = $('.bic-chat-recent');
    const recent = settings.recentArtifacts === false ? [] : items.slice(0, RECENT);
    section.hidden = !recent.length;
    section.querySelector('ul').innerHTML = recent.map((item) => artifactCardHtml(item, { action: 'open-recent-artifact', details: [ago(item.updated_at || item.created_at)], texts })).join('');
  }

  // How long ago, in the language of the page: "17 hr. ago"
  function ago(date) {
    const seconds = (new Date(date).getTime() - Date.now()) / 1000;
    if (!date || Number.isNaN(seconds)) { return ''; }
    const [unit, size] = [['year', 31536000], ['month', 2592000], ['day', 86400], ['hour', 3600], ['minute', 60]].find(([, length]) => Math.abs(seconds) >= length) || ['minute', 60];
    return new Intl.RelativeTimeFormat(lang, { numeric: 'auto', style: 'short' }).format(Math.trunc(seconds / size), unit);
  }

  function renderThread() {
    chat.visuals.forEach((visual) => visual.destroy());
    chat.visuals = [];
    $('[data-slot="title"]').textContent = chat.conversation.title;
    const elements = chat.conversation.messages.map(messageElement);
    // Its last question has no answer (the page was closed or reloaded before it came): said, with Retry
    if (chat.conversation.messages.at(-1)?.role === 'user') {
      const notice = root.ownerDocument.createElement('bi-message');
      notice.setAttribute('from', 'assistant');
      notice.className = 'bic-chat-interrupted';
      notice.innerHTML = `<p>${escapeHtml(texts.interrupted)}</p>${retryHtml()}`;
      elements.push(notice);
    }
    thread.replaceChildren(...elements);
    elements.forEach((element) => element.mountVisuals?.());
    if (markNew()) { loadRecent(); }
  }

  // The card of the dashboard on screen
  function markCards() {
    const current = panel.artifact;
    for (const button of root.querySelectorAll('[data-action="show-artifact"]')) {
      button.setAttribute('aria-current', String(Boolean(current) && button.dataset.id === current.id && Number(button.dataset.version) === current.version));
    }
  }

  // --- the panel ---

  // The dashboard of the panel: the artifact alone (`page`), or the one chosen in the conversation (its last one by
  // default); an artifact the address names that is not there, or not found, says so
  function renderPanel() {
    let artifact = null;
    let versions = [];
    let empty = null;
    const chosen = page ? null : selected.get(chat.conversation.id);
    if (page) {
      artifact = page.artifact || null;
      versions = page.versions || [];
      empty = page.missing ? { title: texts.notFound, text: texts.notFoundText } : null;
    }
    else if (chosen?.gone) {
      empty = { title: texts.artifactGone, text: texts.artifactGoneText };
    }
    else {
      const all = artifactsOf(chat.conversation);
      versions = all.get(chosen?.id) || Array.from(all.values()).at(-1) || [];
      const index = chosen && all.has(chosen.id) ? Math.min(Math.max(chosen.index, 0), versions.length - 1) : versions.length - 1;
      artifact = versions[index] || null;
    }
    const key = artifact ? `${artifact.id}:${artifact.version}` : null;
    if (key !== shownKey) {
      shownKey = key;
      viewValues = {};   // another dashboard: the values of the view of the one before are not its own
    }
    rendering = true;
    try {
      panel.show(artifact, versions, empty);
    }
    finally {
      rendering = false;
    }
    // The artifact of the address of the conversation: the one the panel shows, kept when the panel closes
    if (!page && root.dataset.panel === 'open' && (artifact || chosen?.gone)) {
      shownArtifacts.set(chat.conversation.id, chosen?.gone || { id: artifact.id, version: artifact === versions.at(-1) ? null : artifact.version });
    }
    root.toggleAttribute('data-alone', Boolean(page && !page.conversation));
    $('.bic-chat-back-label').textContent = page ? texts.backPage : texts.back;
    $('[data-action="open-panel"]').hidden = root.dataset.panel === 'open';
    learn();
    markCards();
    sidebar?.mark();
    tabTitle();
  }

  // The values of the view the person chose in the dashboard shown: in its address, the same entry of the history
  function viewChanged(state) {
    if (!panel || !panel.artifact) {
      return;
    }
    viewValues = { ...state.view };
    if (!rendering) {
      sync('replace');
    }
  }

  function setPanel(open) {
    leaveSkill();
    if (page) {
      if (!open) { closePage(); }
      return;
    }
    root.dataset.panel = open ? 'open' : 'closed';
    remember('closed', chat.conversation.id, !open);
    renderPanel();
    sync('replace');
  }

  // The artifact alone, full width: entered (`setWide(true)`, Expand), or left for its conversation (`setWide(false)`)
  function setWide(wide) {
    if (wide && !page) { expand(); }
    else if (!wide && page) { showChat(); }
  }

  function enterPage(next) {
    leaveSkill();
    const before = Boolean(page);
    if (!before) { behind = root.dataset.panel; }
    page = next;
    root.dataset.wide = 'true';
    root.dataset.panel = 'open';
    if (panel.view !== 'preview') { panel.setView('preview'); }
    if (!page.missing && page.artifact) {
      pendingView = pendingView?.key === `${page.artifact.id}:${page.artifact.version}` ? pendingView : null;
    }
    renderPanel();
    if (!before) { settings.onWide?.(true); }
  }
  let behind = 'closed';   // the panel of the conversation behind the artifact alone

  function leavePage() {
    if (!page) { return; }
    page = null;
    root.dataset.wide = 'false';
    root.dataset.panel = behind;
    root.removeAttribute('data-alone');
    settings.onWide?.(false);
  }

  // A skill, to read: a view as the artifact alone, in place of the thread and the panel, the sidebar beside it
  function enterSkill(next) {
    leavePage();
    skillPage = next;
    root.setAttribute('data-skill', '');
    const { name, description = '', body = '' } = next.missing ? { name: texts.notFound, description: texts.skillNotFoundText } : next.skill;
    const section = $('.bic-chat-skill');
    section.hidden = false;
    section.querySelector('bi-panel-title').textContent = name;
    section.querySelector('.bic-chat-skill-description').textContent = description || '';
    renderSkillActions();
    section.querySelector('.bic-chat-skill-body').innerHTML = textHtml(body || '');
    section.querySelector('.bic-chat-skill-scroll').scrollTop = 0;
    sidebar?.mark();
    tabTitle();
  }

  // What the person may do with the skill: use it, share it and delete it when its `actions` say so (the policy of the
  // server: never in a read-only layer), once confirmed
  function renderSkillActions({ confirm = false } = {}) {
    const button = (action, style, name, text) => `<button type="button" class="${style}" data-action="${action}">${name ? icon(name, 15) : ''}${escapeHtml(text)}</button>`;
    $('.bic-chat-skill-actions').innerHTML = skillPage.missing ? '' : confirm
      ? `<span>${escapeHtml(texts.confirmDeleteSkill)}</span>${button('confirm-delete-skill', 'bic-chat-danger', '', texts.delete)}${button('cancel-delete-skill', 'bic-chat-plain', '', texts.cancel)}`
      : `${button('use-skill', 'bic-chat-plain', 'chat', texts.useSkill)}${(skillPage.skill.actions || []).includes('share') ? button('share-skill', 'bic-chat-plain', 'share', texts.share) : ''}${(skillPage.skill.actions || []).includes('delete') ? button('delete-skill', 'bic-chat-plain', 'trash', texts.delete) : ''}`;
  }

  function askDeleteSkill(confirm) {
    renderSkillActions({ confirm });
    $(`.bic-chat-skill-actions [data-action="${confirm ? 'confirm-delete-skill' : 'delete-skill'}"]`)?.focus();
  }

  // A new conversation (the host's, with onNewChat), its question begun with the skill to follow: the person writes
  // the rest. A host that opened none (a dialog of its own) keeps the skill on screen
  async function useSkill() {
    const { id, skill } = skillPage;
    await newChat();
    if (skillPage) { return; }
    input.value = fill(texts.skillQuestion, { name: skill.name, id });
    input.dispatchEvent(new view.Event('input', { bubbles: true }));
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }

  // Deleted for good, then back to what opened it. One already gone (404) is deleted
  async function deleteSkill() {
    const { id } = skillPage;
    for (const button of $('.bic-chat-skill-actions').querySelectorAll('button')) { button.disabled = true; }
    try { await client.skills.delete(id); }
    catch (error) {
      if (error.status !== 404) {
        if (skillPage?.id === id) { askDeleteSkill(false); }
        toast(error.message || texts.failed);
        return;
      }
    }
    sidebar?.skillDeleted(id);
    if (skillPage?.id === id) { closeSkill(); }
    toast(texts.skillDeleted);
  }

  function leaveSkill() {
    if (!skillPage) { return; }
    skillPage = null;
    root.removeAttribute('data-skill');
    $('.bic-chat-skill').hidden = true;
  }

  // A skill of the caller (client.skills.open), on screen: a new entry of the history
  async function showSkill(id) {
    if (!client) {
      throw new Error(`createChat: there is no api to read the skill ${id} from`);
    }
    const skill = await client.skills.open(id);
    leaveHost();
    enterSkill({ id: skill.id ?? id, skill });
    sync('auto');
    return skill;
  }

  // Close the skill: back to what opened it, as Back; opened by its address: the conversation on screen, or a new one
  function closeSkill() {
    if (!skillPage) { return; }
    if (routing && view.history.state?.back) {
      view.history.back();
      return;
    }
    show(shown ? chat.conversation : fresh());
  }

  // Expand: the artifact of the panel alone (a new entry of the history), its conversation behind it
  function expand() {
    const artifact = panel.artifact;
    if (!artifact || page) { return; }
    const versions = panel.versions;
    const conversation = shown && chat.conversation.messages.length ? { id: chat.conversation.id, title: chat.conversation.title } : null;
    enterPage({ id: artifact.id, artifact, versions, latest: versions.at(-1)?.version ?? artifact.version, conversation });
    sync('push');
  }

  // The queries of the dashboard shown (in the panel, or alone) asked again, with the `body` of now: its selection, its
  // values of view and the address stay, and what the person may do with it (someone else may have signed in). The
  // visuals of the thread are frozen: the figures the model read
  function refresh() {
    facts.clear();
    learn();
    rendering = true;
    try { panel.refresh(); }
    finally { rendering = false; }
  }

  // Show the conversation of the artifact alone, its panel on that artifact
  async function showChat() {
    if (!page?.conversation) {
      closePage();
      return;
    }
    const { conversation: target, artifact } = page;
    let conversation = chat.conversation;
    if (!shown || conversation.id !== target.id) {
      try { conversation = await load(target.id); }
      catch (error) {
        toast(error.status === 404 ? texts.unavailable : error.message || texts.failed);
        return;
      }
    }
    choose(conversation, artifact ? { artifact: artifact.id, version: artifact.version } : {});
    remember('closed', conversation.id, false);
    show(conversation, { panel: true });
  }

  // Close the artifact alone: back to what opened it, as Back (a page of the host, a conversation, its panel). Opened
  // by its address: its conversation, the panel closed, or the conversation that was on screen, or a new one
  async function closePage() {
    if (routing && view.history.state?.back) {
      view.history.back();
      return;
    }
    // Without `history`, nothing says what opened it: the conversation on screen behind it
    const target = !routing && shown ? null : page?.conversation;
    if (target) {
      try {
        const conversation = shown && chat.conversation.id === target.id ? chat.conversation : await load(target.id);
        remember('closed', conversation.id, true);
        show(conversation, { panel: false });
        return;
      }
      catch { /* gone: as one alone */ }
    }
    show(shown ? chat.conversation : fresh(), { panel: behind === 'open' });
  }

  // The artifact the address of a conversation names, chosen in its panel: { artifact, version, view }
  function choose(conversation, { artifact, version = null, view: values = {} } = {}) {
    if (!artifact) {
      return;
    }
    const versions = artifactsOf(conversation).get(artifact);
    const index = versions ? (version ? versions.findIndex((part) => part.version === version) : versions.length - 1) : -1;
    if (index < 0) {
      selected.set(conversation.id, { gone: { id: artifact, version } });
      shownArtifacts.set(conversation.id, { id: artifact, version });
      return;
    }
    selected.set(conversation.id, { id: artifact, index });
    shownArtifacts.set(conversation.id, { id: artifact, version: index === versions.length - 1 ? null : versions[index].version });
    pendingView = { key: `${artifact}:${versions[index].version}`, view: values };
  }

  // A conversation on screen: the thread drawn again, unless it is the one there (back from the artifact alone or a
  // page of the host). `panel`: open or closed, else as the conversation asks (open on its last artifact, unless the
  // person closed it); `address`: 'auto' (a new entry of the history for another page), 'replace', or false
  function show(conversation, { panel: open, address = 'auto', notify = true, redraw = false } = {}) {
    const same = !redraw && shown && chat.conversation === conversation;
    leavePage();
    leaveSkill();
    leaveHost();
    if (same) {
      if (open !== undefined) { root.dataset.panel = open ? 'open' : 'closed'; }
      renderPanel();
      sync(address);
      return;
    }
    known.set(conversation.id, conversation);
    chat.conversation = conversation;
    shown = true;
    if (modelSelect) {
      modelSelect.value = modelOf(conversation);
    }
    const hasArtifacts = artifactsOf(conversation).size > 0 || selected.get(conversation.id)?.gone;
    root.dataset.panel = (open ?? (!narrow() && hasArtifacts && !kept().closed.includes(conversation.id))) ? 'open' : 'closed';
    if (panel.view !== 'preview') {
      panel.setView('preview');
    }
    renderThread();
    renderPanel();
    // Scrolled to the last exchange: the last question at the top
    scroll.scrollTop = 0;
    const last = Array.from(thread.querySelectorAll('bi-message[from="user"]')).at(-1);
    if (last) {
      scroll.scrollTop = Math.max(0, last.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 16);
    }
    restoreDraft();
    sync(address);
    if (notify) {
      settings.onOpen?.(conversation);
    }
  }

  // A conversation the page holds, on screen (a new entry of the history with `history`)
  function open(conversation) {
    show(conversation, { redraw: true });
  }

  function newChat() {
    if (settings.onNewChat) {
      return settings.onNewChat();
    }
    show(fresh());
    if (sidebarOn && narrow()) {
      setSidebar(false, { focus: false });
    }
    input.focus();
  }

  // `keep`: the choice of the person, kept for the next visit (never that of a narrow screen)
  function setSidebar(open, { focus = true, keep = true } = {}) {
    if (!barred) { return; }
    const changed = sidebarOpen !== Boolean(open);
    sidebarOpen = Boolean(open);
    root.dataset.sidebar = sidebarOpen ? 'open' : 'closed';
    const buttons = Array.from(root.ownerDocument.querySelectorAll('[data-bic-sidebar]')).filter(ownButton);
    for (const button of buttons) {
      button.setAttribute('aria-expanded', String(sidebarOpen));
      button.hidden = sidebarOpen === (button.dataset.bicSidebar === 'show');
    }
    if (keep && changed && !narrow()) {
      try { storage?.setItem(sidebarKey, JSON.stringify({ contract: CONTRACT, open: sidebarOpen })); }
      catch { /* full, or refused: not kept */ }
    }
    if (changed) { settings.onSidebar?.(sidebarOpen); }
    if (focus) {
      ((sidebarOpen && $('.bic-chat-sidebar .bic-chat-new')) || buttons.find((button) => button.getClientRects().length))?.focus();
    }
  }
  // A button of this chat: in it, or in the page of its host (never in another chat)
  const ownButton = (button) => [null, root].includes(button.closest('.bic-chat'));

  // The quota of the person, under the composer. Without one, it is not asked again; one that cannot be read stays as it was
  let limited = Boolean(settings.quota && asking);
  async function showQuota() {
    if (!limited) { return; }
    try {
      const quotas = await asking.quota();
      limited = quotas.length > 0;
      const place = $('.bic-chat-quota');
      place.hidden = !limited;
      if (!limited) { return; }
      const most = mostUsed(quotas);
      place.toggleAttribute('data-exceeded', most.exceeded);
      place.textContent = quotaText(most, texts);
      place.title = quotas.map((one) => [quotas.length > 1 ? quotaText(one, texts) : '', quotaResets(one, texts, lang)].filter(Boolean).join(' · ')).join('\n');
    }
    catch { /* the question is what matters: the server refuses it itself */ }
  }

  function setAsking(asking) {
    if (chat.asking && !asking) { showQuota(); }
    chat.asking = asking;
    form.querySelector('.bic-chat-send[type="submit"]').hidden = asking;
    form.querySelector('.bic-chat-stop').hidden = !asking;
  }

  // The last question, left without an answer or with one that was cut, asked again in its place
  function retryQuestion() {
    const { messages } = chat.conversation;
    const cut = messages.at(-1)?.failed || messages.at(-1)?.stopped ? 1 : 0;
    const asked = messages.at(-1 - cut);
    if (asked?.role !== 'user' || chat.asking || settings.onSubmit?.(asked.text) === false) { return; }
    for (let count = 0; count <= cut; count += 1) {
      thread.children[messages.length - 1]?.remove();
      messages.pop();
    }
    send(asked.text);
  }

  async function send(question) {
    const conversation = chat.conversation;
    $('.bic-chat-interrupted')?.remove();
    $('.bic-chat-retry')?.remove();
    const first = conversation.messages.length === 0;
    const pending = { role: 'assistant', pending: true };
    pending.live = liveAnswer(conversation);
    pending.parts = pending.live.parts;   // the dashboards it saved are in the panel at once (artifactsOf)
    conversation.messages.push({ role: 'user', text: question }, pending);
    markNew();
    known.set(conversation.id, conversation);
    // Its own address as soon as it is asked, before the first word of the answer: `new` leaves the history
    if (shown && !page) {
      sync(first ? 'replace' : 'auto');
    }
    const controller = new AbortController();
    chat.stop = () => controller.abort();
    setAsking(true);
    const shownMessages = [messageElement(conversation.messages.at(-2), conversation.messages.length - 2), messageElement(pending, conversation.messages.length - 1)];
    thread.append(...shownMessages);
    scroll.scrollTo({ top: scroll.scrollHeight, behavior: 'instant' });   // then followed as the answer streams
    if (saving) {
      save(conversation, { quiet: true });   // the question survives a reload; a failure is told with the answer
    }
    let message;
    let streamed = false;
    try {
      if (!ask) {
        throw new Error(texts.noModel);
      }
      const asked = { contract: CONTRACT, question, history: conversation.history || [], ...(models ? { model: (conversation.model = modelOf(conversation)) } : {}) };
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
      message = { role: 'assistant', parts: [...before, { type: 'text', text: said }], ...(controller.signal.aborted ? { stopped: true } : ask ? { failed: true } : {}) };
    }
    const number = conversation.messages.indexOf(pending);
    conversation.messages[number] = message;
    pending.live.stop();
    chat.stop = null;
    setAsking(false);
    const saved = message.parts.some((part) => part.type === 'artifact');
    if (saved && !streamed) {
      selected.delete(conversation.id);  // the newest dashboard
      remember('closed', conversation.id, false);
    }
    if (chat.conversation === conversation) {
      const current = thread.children[number];
      if (streamed && current?.hasAttribute('streaming')) {
        pending.live.finish(number);
      }
      else {
        const element = messageElement(message, number);
        (current || shownMessages[1]).replaceWith(element);
        element.mountVisuals?.();
      }
      if (saved && !streamed && !narrow() && !page) {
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
      sync('replace');
    }
    settings.onAnswer?.(conversation, message);
    if (saving) {
      save(conversation);
    }
    return message;
  }

  // --- the conversations: opened by their id, saved after each answer ---

  // The conversation `id`: the one this page holds, else from the store (the server, the browser when it keeps none,
  // or the store of the host). Throws an Error with its `status` (404: no such conversation)
  async function load(id) {
    if (known.has(id)) {
      return known.get(id);
    }
    try {
      return await store.open(id);
    }
    catch (error) {
      if (!toBrowser(error)) { throw error; }
      return store.open(id);
    }
  }

  // The conversation `id`, from the server (or the browser, when it keeps none), opened in the thread
  async function openConversation(id) {
    if (shown && chat.conversation.id === id && !page && !skillPage && !hosting) {
      return chat.conversation;
    }
    const conversation = await load(id);
    show(conversation);
    return conversation;
  }

  // Saved as the page holds it (savedConversation), then onSave(conversation): true, or false when it could not be
  // (a toast says why). One at a time for a conversation: the answer is never written over by its question. Until the
  // answer names the conversation, its first question does
  const saves = new Map();
  function save(conversation = chat.conversation, { quiet = false } = {}) {
    if (!conversation.messages.length) { return Promise.resolve(false); }
    const kept = savedConversation(conversation);
    if (conversation.title === texts.title && conversation.messages[0].role === 'user') {
      kept.title = String(conversation.messages[0].text).trim().slice(0, 60);
    }
    const saved = (saves.get(conversation.id) || Promise.resolve()).catch(() => {}).then(() => write(conversation, kept, quiet));
    saves.set(conversation.id, saved);
    return saved;
  }
  async function write(conversation, kept, quiet) {
    try {
      await store.save(conversation.id, kept);
    }
    catch (error) {
      if (!toBrowser(error)) {
        if (!quiet) { toast(error.message || texts.notSaved); }
        return false;
      }
      return write(conversation, kept, quiet);
    }
    sidebar?.saved({ ...conversation, title: kept.title });
    settings.onSave?.(conversation);
    return true;
  }

  // A saved artifact, its last version by default: always alone, full width (its address: artifact/<id>), a new entry
  // of the history. Its versions are those of the conversation on screen when it holds it, else read from the server
  // (client.artifacts.open). Its card in the thread opens it in the panel instead, beside the conversation
  async function showArtifact(id, version) {
    const versions = shown ? artifactsOf(chat.conversation).get(id) : null;
    const found = version === undefined || version === null ? (latestOf(id) > versions?.at(-1)?.version ? null : versions?.at(-1)) : versions?.find((one) => one.version === Number(version));
    if (found) {
      leaveHost();
      enterPage({ id, artifact: found, versions, latest: versions.at(-1).version, conversation: { id: chat.conversation.id, title: chat.conversation.title } });
      sync('auto');
      return found;
    }
    if (!client) {
      throw new Error(`createChat: the artifact ${id} is not in the conversation, and there is no api to read it from`);
    }
    return openSaved(id, version);
  }

  // The artifact as the server gives it, with what the person may do with it: { artifact, versions, latest, conversation }
  async function readSaved(id, version) {
    const saved = await client.artifacts.open(id, version ?? undefined);
    const alone = { type: 'artifact', id: saved.id, version: saved.version, title: saved.title, html: saved.html };
    facts.set(saved.id, { versions: saved.versions || [], actions: saved.actions || [], waiting: saved.waiting || [], asked: [saved.version] });
    return { id: saved.id, artifact: alone, versions: [alone], latest: saved.versions?.at(-1)?.version ?? saved.version, conversation: saved.conversation || null };
  }

  async function openSaved(id, version) {
    const next = await readSaved(id, version);
    leaveHost();
    enterPage(next);
    sync('auto');
    return next.artifact;
  }

  // --- the address: one per resource, under the base of the history (src/chat_routes.js) ---

  const known = new Map();             // the conversations this page holds, by id: Back and Forward find them here
  const shownArtifacts = new Map();    // conversation id -> { id, version } of the artifact of its address
  let shown = false;                   // a conversation was shown (not only the empty one of the start)
  let hosting = false;                 // a page of the host is on screen (onRoute)
  let lastRoute = null;
  let started = false;                 // the address was read (applyRoute at the start)
  let applying = 0;
  if (settings.conversation) {
    known.set(settings.conversation.id, settings.conversation);
  }

  // The route of what is on screen
  function currentRoute() {
    if (hosting) {
      return lastRoute;
    }
    if (skillPage) {
      return { page: 'skill', id: skillPage.id };
    }
    if (page) {
      if (page.missing) {
        return { page: 'artifact', id: page.id, version: page.version ?? null, view: {} };
      }
      const version = page.artifact.version === page.latest ? null : page.artifact.version;
      return { page: 'artifact', id: page.id, version, view: viewValues };
    }
    const conversation = chat.conversation;
    if (!conversation.messages.length) {
      return { page: 'new' };
    }
    const artifact = shownArtifacts.get(conversation.id);
    return { page: 'chat', id: conversation.id, artifact: artifact?.id || null, version: artifact?.version ?? null, view: artifact ? viewValues : {} };
  }

  // What an entry of the history keeps, a reload included: the conversation of the artifact alone, and `back`, that the
  // kit pushed it: the entry before it is an address of this page, where closing the artifact alone goes
  function entryState(pushed, conversation = null) {
    const back = pushed || view.history.state?.back === true;
    return back || conversation ? { ...(conversation ? { conversation } : {}), ...(back ? { back } : {}) } : null;
  }

  // The address of what is on screen, in the history: `mode` 'auto' (a new entry for another page, the same one for
  // the same page), 'push', 'replace' or false (nothing written)
  function sync(mode = 'auto') {
    if (!routing || !started || mode === false) {
      return;
    }
    const route = currentRoute();
    if (!route) {
      return;
    }
    const address = formatAddress(route, routing.base);
    const decided = mode === 'auto' ? historyMode(lastRoute, route, routing.base) : mode;
    if (address !== view.location.pathname + view.location.search && decided !== 'none') {
      const state = entryState(decided === 'push', page?.conversation);
      try {
        view.history[decided === 'push' ? 'pushState' : 'replaceState'](state, '', address);
      }
      catch { /* a document that cannot change its address: the page works, the address is late */ }
    }
    lastRoute = route;
    tabTitle();
  }

  // The title of the tab: the artifact shown, else the conversation, and the suffix of the host
  function tabTitle() {
    if (!routing || hosting || !started) {
      return;
    }
    const named = skillPage ? (skillPage.missing ? texts.notFound : skillPage.skill.name) : page ? (page.missing ? texts.notFound : page.artifact?.title)
      : root.dataset.panel === 'open' && panel.artifact ? panel.artifact.title : chat.conversation.title;
    root.ownerDocument.title = `${named || texts.untitled}${settings.titleSuffix ?? ''}`;
  }

  function leaveHost() {
    if (hosting) {
      hosting = false;
      settings.onRoute?.(null);
    }
  }

  // An address that names nothing the page can show: a new conversation, in place of it in the history
  function unknown(error, { start }) {
    show(fresh(), { address: 'replace', notify: !start, panel: false });
    if (error !== null) {
      toast(error?.status === 404 || !error ? texts.unavailable : error.message || texts.unavailable);
    }
  }

  // Shows the state an address names, without a new entry of the history (the start, Back, Forward, navigate)
  async function applyRoute(route, { start = false } = {}) {
    const ticket = ++applying;
    if (start) {
      await null;   // after createChat returned: onOpen never runs during it
      started = true;
      if (ticket !== applying) {
        return;   // the host navigated meanwhile
      }
    }
    if (!route || route.page === 'root') {
      if (start && settings.conversation) {
        show(settings.conversation, { address: 'replace', notify: Boolean(settings.conversation.messages?.length) });
      }
      else {
        show(fresh(), { address: 'replace', notify: !start });
      }
      return;
    }
    if (route.page === 'host') {
      const url = new URL(formatAddress(route, routing.base), view.location.origin);
      lastRoute = route;
      leavePage();   // onWide(false), as any other way out of the artifact alone
      leaveSkill();
      if (settings.onRoute?.(url) === true) {
        hosting = true;
        if (chat.toastElement?.isConnected) { placeToast(); }
        sidebar?.mark();
        return;
      }
      hosting = false;
      unknown(null, { start });
      return;
    }
    if (route.page === 'new') {
      if (shown && !page && !skillPage && !hosting && !chat.conversation.messages.length) {
        sync('replace');
        return;
      }
      show(fresh(), { address: 'replace', notify: !start });
      return;
    }
    if (route.page === 'chat') {
      let conversation;
      try {
        if (!route.id) { throw Object.assign(new Error(texts.unavailable), { status: 404 }); }
        conversation = await load(route.id);
      }
      catch (error) {
        if (ticket === applying) { unknown(error, { start }); }
        return;
      }
      if (ticket !== applying) {
        return;
      }
      if (route.artifact) {
        choose(conversation, { artifact: route.artifact, version: route.version, view: route.view });
      }
      const closed = kept().closed.includes(conversation.id);
      show(conversation, { address: 'replace', panel: route.artifact ? !closed && !narrow() : undefined });
      return;
    }
    if (route.page === 'skill') {
      let next;
      try {
        if (!route.id || !client) { throw Object.assign(new Error(texts.notFound), { status: 404 }); }
        next = { id: route.id, skill: await client.skills.open(route.id) };
      }
      catch (error) {
        if (error.status !== 404 && error.status !== 400) { toast(error.message || texts.failed); }
        next = { id: route.id || '', missing: true };
      }
      if (ticket !== applying) {
        return;
      }
      leaveHost();
      enterSkill(next);
      if (next.missing) {
        lastRoute = route;   // the address stays as it is
        return;
      }
      sync('replace');
      return;
    }
    // artifact/<id>: in the conversation on screen, or the one of Back; else read from the server
    if (page && !page.missing && page.id === route.id && (route.version ?? page.latest) === page.artifact.version) {
      leaveHost();
      sync('replace');
      return;
    }
    const inConversation = shown && route.id ? artifactsOf(chat.conversation).get(route.id) : null;
    const local = inConversation && (route.version ? inConversation.find((part) => part.version === route.version) : latestOf(route.id) > inConversation.at(-1).version ? null : inConversation.at(-1));
    let next;
    if (local) {
      next = { id: route.id, artifact: local, versions: inConversation, latest: inConversation.at(-1).version, conversation: { id: chat.conversation.id, title: chat.conversation.title } };
    }
    else {
      try {
        if (!route.id || !client) { throw Object.assign(new Error(texts.notFound), { status: 404 }); }
        next = await readSaved(route.id, route.version);
        next.conversation = next.conversation || view.history.state?.conversation || null;
      }
      catch (error) {
        if (error.status !== 404 && error.status !== 400) { toast(error.message || texts.failed); }
        next = { id: route.id || '', version: route.version, missing: true };
      }
    }
    if (ticket !== applying) {
      return;
    }
    if (!next.missing) {
      pendingView = { key: `${next.artifact.id}:${next.artifact.version}`, view: route.view };
    }
    leaveHost();
    enterPage(next);
    if (next.missing) {
      lastRoute = route;   // the address stays as it is
      tabTitle();
      return;
    }
    sync('replace');
  }

  // An address of the page, opened through the history of the kit: a page of the host (onRoute), or one of the kit
  function navigate(url, { replace = false } = {}) {
    if (!routing) {
      throw new TypeError('chat.navigate writes the address of the page: give history: { base } to createChat (create_chat_app gives it in GET api/settings)');
    }
    const target = new URL(String(url), `${view.location.origin}${routing.base}`);
    const route = target.origin === view.location.origin ? parseAddress(target, routing.base) : null;
    if (!route) {
      throw new TypeError(`chat.navigate: ${String(url).slice(0, 200)} is not an address under ${routing.base}`);
    }
    const address = target.pathname + target.search;
    if (address !== view.location.pathname + view.location.search) {
      try {
        view.history[replace ? 'replaceState' : 'pushState'](entryState(!replace), '', address);
      }
      catch { /* the address is late */ }
    }
    return applyRoute(route);
  }

  // --- what the page keeps in the browser, with `history`: the drafts, the conversations whose panel was closed ---

  const LOCAL_MAX = 50;
  const localKey = `${storageKey}-page`;
  let localRefused = false;
  // { drafts: { id: text }, closed: [id] }, with `contract`: a version of another contract is not read (a warning
  // says so), and the next change replaces it
  function kept() {
    let text = null;
    try { text = routing ? storage?.getItem(localKey) ?? null : null; }
    catch { text = null; }
    if (text === null) {
      return { drafts: {}, closed: [] };
    }
    let data;
    try { data = JSON.parse(text); }
    catch { data = null; }
    if (data?.contract !== CONTRACT || typeof data.drafts !== 'object' || !data.drafts || !Array.isArray(data.closed)) {
      if (!localRefused) {
        localRefused = true;
        console.warn(`The drafts kept in this browser (${localKey}) are of contract ${showContract(data?.contract).slice(0, 50)}: this page reads contract ${CONTRACT}. They are not read, and the next draft replaces them.`);
      }
      return { drafts: {}, closed: [] };
    }
    return { drafts: data.drafts, closed: data.closed };
  }
  function keep(change) {
    if (!routing || !storage) {
      return;
    }
    const data = kept();
    change(data);
    const ids = Object.keys(data.drafts);
    for (const id of ids.slice(0, Math.max(0, ids.length - LOCAL_MAX))) {
      delete data.drafts[id];
    }
    try {
      storage.setItem(localKey, JSON.stringify({ contract: CONTRACT, drafts: data.drafts, closed: data.closed.slice(-LOCAL_MAX) }));
    }
    catch { /* full, or refused: nothing kept */ }
  }
  // The panel of a conversation closed by the person (true), or opened again (false)
  function remember(what, id, closed) {
    if (!routing || kept().closed.includes(id) === closed) {
      return;
    }
    keep((data) => {
      data.closed = data.closed.filter((one) => one !== id);
      if (closed) { data.closed.push(id); }
    });
  }
  // The draft of a conversation, under its id; that of a new one, under "new"
  const draftKey = () => (chat.conversation.messages.length ? `chat:${chat.conversation.id}` : 'new');
  function restoreDraft() {
    if (!routing) {
      return;
    }
    input.value = kept().drafts[draftKey()] || '';
    input.style.height = 'auto';
    input.style.height = input.value ? `${input.scrollHeight}px` : '';
    form.querySelector('.bic-chat-send').disabled = input.value.trim() === '';
  }
  function keepDraft() {
    const key = draftKey();
    const text = input.value.slice(0, 20000);
    if ((kept().drafts[key] || '') === (text.trim() ? text : '')) {
      return;
    }
    keep((data) => {
      delete data.drafts[key];
      if (text.trim()) { data.drafts[key] = text; }
    });
  }
  // Everything the kit keeps in this browser under storageKey: at sign-out
  function clearLocal() {
    for (const key of [localKey, sidebarKey, `${storageKey}-conversations`]) {
      try { storage?.removeItem(key); }
      catch { /* nothing kept */ }
    }
  }

  // --- the sidebar: New chat, the conversations, the artifacts, the skills (createClient) ---

  function mountSidebar() {
    const nav = $('.bic-chat-sidebar');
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
      return `<li class="bic-chat-item" data-id="${id}"><button type="button" class="bic-chat-item-open" data-action="open-conversation" data-id="${id}">${title}</button>
        <span class="bic-chat-item-actions">
          <button type="button" class="bic-chat-icon small" data-action="rename-conversation" data-id="${id}" title="${escapeHtml(texts.rename)}" aria-label="${escapeHtml(`${texts.rename}: ${titleOf(item)}`)}">${icon('pencil', 15)}</button>
          <button type="button" class="bic-chat-icon small" data-action="delete-conversation" data-id="${id}" title="${escapeHtml(texts.delete)}" aria-label="${escapeHtml(`${texts.delete}: ${titleOf(item)}`)}">${icon('trash', 15)}</button>
        </span></li>`;
    }

    function render(name) {
      const list = lists[name];
      const html = name === 'conversations' ? list.items.map(rowHtml)
        : name === 'artifacts' ? list.items.map((item) => `<li class="bic-chat-item"><button type="button" class="bic-chat-item-open" data-action="open-saved-artifact" data-id="${escapeHtml(item.id)}">${icon('dashboard', 15)}<span>${escapeHtml(item.title || texts.untitled)}</span></button></li>`)
          : list.items.map((item) => `<li class="bic-chat-item"><button type="button" class="bic-chat-item-open" data-action="open-skill" data-id="${escapeHtml(item.id)}" title="${escapeHtml(item.description || '')}">${icon('book', 15)}<span>${escapeHtml(item.name)}</span></button></li>`);
      part(`[data-list="${name}"]`).innerHTML = html.join('');
      part(`[data-more="${name}"]`).hidden = !list.cursor;
      if (name === 'conversations' && !list.items.length && !part('[data-note="conversations"]').textContent) {
        note('conversations', texts.noConversation);
      }
      mark();
    }

    // What is on screen, highlighted: the conversation, the artifact alone or the skill; none on a page of the host
    function mark() {
      const current = hosting ? {} : skillPage ? { action: 'open-skill', id: skillPage.id } : page ? { action: 'open-saved-artifact', id: page.id } : { action: 'open-conversation', id: chat.conversation.id };
      for (const button of nav.querySelectorAll('.bic-chat-item-open')) {
        button.setAttribute('aria-current', button.dataset.action === current.action && button.dataset.id === current.id ? 'page' : 'false');
      }
    }

    // A list, its first page or the next one. 404: the server keeps none (the conversations go to the browser; the
    // artifacts or the skills are not shown)
    async function load(name, more = false) {
      const list = lists[name];
      const cursor = more ? list.cursor : null;
      try {
        const page = name === 'conversations' ? await store.list({ cursor }) : await client[name].list(name === 'artifacts' ? { cursor } : undefined);
        list.items = more ? [...list.items, ...page[name]] : page[name];
        list.cursor = page.next_cursor || null;
        part(`[data-section="${name}"]`).hidden = false;
        note(name, '');
      }
      catch (error) {
        if (name === 'conversations' && toBrowser(error)) {
          return load(name);
        }
        if (error.status === 404) {
          part(`[data-section="${name}"]`).hidden = true;
          list.items = [];
          if (name === 'artifacts') { renderRecent([]); }
          return null;
        }
        list.items = [];
        list.cursor = null;
        note(name, error.message || texts.loadFailed, store.where === 'browser' && name === 'conversations'
          ? ` <button type="button" class="bic-chat-plain" data-action="clear-browser">${escapeHtml(texts.delete)}</button>` : '');
      }
      render(name);
      if (name === 'artifacts') { renderRecent(list.items); }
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
          const renamed = await attempt(() => store.rename(id, title).then(() => true));
          if (renamed !== null) {
            item.title = title;
            if (chat.conversation.id === id) {
              chat.conversation.title = title;
              $('[data-slot="title"]').textContent = title;
              tabTitle();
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

    const sidebarActions = {
      'open-conversation': (target) => attempt(async () => {
        await openConversation(target.dataset.id);
        closeOnNarrow();
      }),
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
        const removed = await attempt(() => store.delete(id).then(() => true));
        if (removed) {
          lists.conversations.items = lists.conversations.items.filter((item) => item.id !== id);
          known.delete(id);
          if (chat.conversation.id === id) {
            show(fresh(), { address: 'replace' });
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
      // An artifact: alone, full width; Show conversation opens the one that holds it
      'open-saved-artifact': (target) => attempt(async () => {
        await showArtifact(target.dataset.id);
        closeOnNarrow();
      }),
      // A skill: its name, its description and its instructions, to read
      'open-skill': (target) => attempt(async () => {
        await showSkill(target.dataset.id);
        closeOnNarrow();
      }),
    };

    return {
      actions: sidebarActions,
      load() {
        load('conversations');
        if (client) {
          load('artifacts');
          load('skills');
          // Destinations: only where the person has some, or may add one
          client.destinations.list().then(({ destinations = [], kinds = [] }) => { part('[data-action="open-destinations"]').hidden = !kinds.length && !destinations.length; }, () => {});
        }
        else {
          part('[data-section="artifacts"]').hidden = true;
          part('[data-section="skills"]').hidden = true;
        }
      },
      mark,
      artifacts: () => lists.artifacts.items,
      skillDeleted(id) {
        lists.skills.items = lists.skills.items.filter((item) => item.id !== id);
        render('skills');
      },
      // A conversation saved: first in the list; the artifacts again, when it saved one
      saved(conversation) {
        const items = lists.conversations.items.filter((item) => item.id !== conversation.id);
        lists.conversations.items = [{ id: conversation.id, title: conversation.title }, ...items];
        note('conversations', '');
        render('conversations');
        if (client && store.where === 'server' && !part('[data-section="artifacts"]').hidden && artifactsOf(conversation).size) {
          load('artifacts');
        }
      },
    };
  }
  const sidebar = sidebarOn ? mountSidebar() : null;

  const actions = {
    'new-chat': newChat,
    'retry-question': retryQuestion,
    'open-panel': () => setPanel(true),
    'close-panel': () => setPanel(false),
    expand: () => setWide(true),
    'show-chat': () => setWide(false),
    'close-skill': closeSkill,
    'use-skill': useSkill,
    'share-artifact': () => attemptDialog(dialogs.share('artifacts', panel.artifact.id, panel.artifact.title)),
    'share-skill': () => attemptDialog(dialogs.share('skills', skillPage.id, skillPage.skill.name)),
    'artifact-versions': () => attemptDialog(dialogs.versions(panel.artifact.id, panel.artifact.title, panel.artifact.version)),
    'send-artifact': () => attemptDialog(dialogs.send(panel.artifact.id, panel.artifact.title, panel.artifact.version)),
    'confirm-schedules': () => confirmSchedules(),
    'open-destinations': () => openDestinations(),
    'delete-skill': () => askDeleteSkill(true),
    'cancel-delete-skill': () => askDeleteSkill(false),
    'confirm-delete-skill': deleteSkill,
    'open-recent-artifact': (target) => showArtifact(target.dataset.id).catch((error) => toast(error.message || texts.failed)),
    'view-artifacts': () => settings.onViewArtifacts(),
    stop: () => chat.stop?.(),
    'copy-message': (target) => {
      const message = chat.conversation.messages[Number(target.dataset.number)];
      copy((message.parts || []).filter((part) => part.type === 'text').map((part) => part.text).join('\n\n'));
    },
    ...sidebar?.actions,
    // A card of the thread: its artifact in the panel, the same entry of the history
    'show-artifact': (target) => {
      choose(chat.conversation, { artifact: target.dataset.id, version: Number(target.dataset.version) });
      remember('closed', chat.conversation.id, false);
      root.dataset.panel = 'open';
      if (panel.view !== 'preview') {
        panel.setView('preview');
      }
      renderPanel();
      sync('replace');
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
    if (event.key === 'Escape' && narrow() && sidebarOpen && !event.defaultPrevented) {
      setSidebar(false);
    }
  };
  const onNarrow = () => setSidebar(!narrow() && keptSidebar(), { focus: false, keep: false });
  // Its buttons, in the pages of the host too, and Ctrl+B (Cmd+B on a Mac, where Ctrl+B moves in a text). The focus
  // stays where it is with the keys, unless what holds it is hidden
  const ownerDocument = root.ownerDocument;
  const onSidebarClick = (event) => {
    const button = event.target.closest?.('[data-bic-sidebar]');
    if (button && ownButton(button)) { setSidebar(button.dataset.bicSidebar === 'show'); }
  };
  function toggleSidebar() {
    setSidebar(!sidebarOpen, { focus: false });
    const held = ownerDocument.activeElement;
    if (held && held !== ownerDocument.body && !held.getClientRects().length) { setSidebar(sidebarOpen); }
  }
  const onShortcut = (event) => {
    if (event.key?.toLowerCase() !== 'b' || !(mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey) || event.altKey || event.shiftKey
      || event.defaultPrevented || event.target.isContentEditable) { return; }
    event.preventDefault();
    if (!event.repeat) { toggleSidebar(); }
  };
  if (barred) {
    ownerDocument.addEventListener('click', onSidebarClick);
    ownerDocument.addEventListener('keydown', onShortcut);
    root.addEventListener('keydown', onKey);
    narrowQuery.addEventListener?.('change', onNarrow);
  }

  // The composer: Enter sends, Shift+Enter is a new line; it grows with the text; with `history`, the draft of each
  // conversation is kept
  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = `${input.scrollHeight}px`;
    form.querySelector('.bic-chat-send').disabled = input.value.trim() === '';
    if (routing && started) {
      keepDraft();
    }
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

  // Back and Forward: the state of the address, shown again (one listener, the kit's: the pages of the host are told
  // by onRoute)
  const onPop = () => applyRoute(parseAddress(view.location, routing.base));

  Object.assign(chat, {
    open,
    newChat,
    setSidebar: (open, { focus } = {}) => setSidebar(open, { focus }),
    sidebarButtonHtml,
    refresh,
    send,
    toast,
    copy,
    setPanel,
    setWide,
    render: () => { renderThread(); renderPanel(); },
    renderPanel,
    openConversation,
    save: (conversation) => save(conversation),
    showArtifact,
    showSkill,
    openDestinations,
    navigate,
    clearLocal,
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
      ownerDocument.removeEventListener('click', onSidebarClick);
      ownerDocument.removeEventListener('keydown', onShortcut);
      narrowQuery.removeEventListener?.('change', onNarrow);
      if (routing) {
        view.removeEventListener('popstate', onPop);
      }
      chat.visuals.forEach((visual) => visual.destroy());
      panel.destroy();
      root.replaceChildren();
    },
  });
  // The store of the conversations in use: client.conversations, or the browser when the server keeps none
  Object.defineProperty(chat, 'sidebarOpen', { get: () => sidebarOpen, enumerable: true });
  Object.defineProperty(chat, 'conversations', { get: () => store, enumerable: true });
  // What the address names, once shown (`ready`); without `history`, the conversation given (onOpen after createChat
  // returned), else an empty one, never told
  if (routing) {
    renderThread();
    $('[data-slot="title"]').textContent = '';
    view.addEventListener('popstate', onPop);
    chat.ready = applyRoute(parseAddress(view.location, routing.base), { start: true });
  }
  else {
    const first = chat.conversation;
    show(first, { notify: false });
    chat.ready = Promise.resolve().then(() => {
      if (settings.conversation && chat.conversation === first) { settings.onOpen?.(first); }
    });
  }
  sidebar?.load();
  showQuota();
  return chat;
}

// The `history` setting: { base }, or none
function historyOf(history) {
  if (history === undefined || history === null || history === false) {
    return null;
  }
  if (typeof history !== 'object' || Array.isArray(history)) {
    throw new TypeError(`createChat: history is { base: '/chat/' } (the path the page is served at, from the root of the site: create_chat_app gives it in GET api/settings), or false to write no address; not ${JSON.stringify(history)?.slice(0, 80)}`);
  }
  const unknownKeys = Object.keys(history).filter((key) => key !== 'base');
  if (unknownKeys.length) {
    throw new TypeError(`createChat: history has one setting, base, not ${unknownKeys.join(', ').slice(0, 100)}`);
  }
  return { base: checkBase(history.base) };
}
