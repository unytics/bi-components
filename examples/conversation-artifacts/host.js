// The Host: the page of the application. It holds the session, calls the server, keeps the text of the
// conversation and the artifacts, and is the only one to write. Two sandboxed frames, which never talk to each other:
// - the conversation (conversation.js): one frame for the whole thread, which keeps its figures in its state;
// - the artifact panel (embedDashboard): one frame, loaded again for each artifact or version, with no state: it
//   replays its queries, which the Host answers with the signed definitions of the artifact.
import { embedDashboard, extractViews } from '../../assets/bi-components/e2171226c48e/bi-components-host.js';  // built by `npm run build`
import { embedConversation, emptyConversation } from './conversation.js';
import * as server from './mock_server.js';
import { SCENARIOS } from './scenarios.js';

const $ = (id) => document.getElementById(id);
const css = await fetch('../examples.css').then((response) => response.text());
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------------------------------- the log ----------------------------------

const LABELS = {
  'thread-in': 'thread → host', 'thread-out': 'host → thread',
  'panel-in': 'panel → host', 'panel-out': 'host → panel',
  agent: 'agent → host', server: 'host → server', 'server-in': 'server → host', host: 'host',
};
let logged = 0;

function summary(message) {
  const spec = message.spec;
  const parts = [message.type];
  if (message.id) parts.push(message.id);
  if (message.ref) parts.push(`${message.ref} v${message.version}`);
  if (message.delta) parts.push(JSON.stringify(message.delta));
  if (message.done) parts.push('(final)');
  if (message.reqId) parts.push(message.reqId);
  if (spec && typeof spec === 'object') parts.push(`${spec.table || spec.mode} ${JSON.stringify(spec.metrics || [])}${spec.dimensions?.length ? ` by ${spec.dimensions.join(', ')}` : ''}`);
  if (message.type === 'QUERY_RES') parts.push(message.error ? `REJECTED: ${message.error}` : `${message.rows.length} row(s), computed_at ${message.meta?.computed_at}`);
  if (message.type === 'conversation') parts.push(`${message.html.length} characters`);
  if (message.note) parts.push(message.note);
  if (message.type === 'RUNTIME_ERROR') parts.push(message.message);
  return parts.join(' ');
}

function log({ direction, message }, isError = false) {
  logged += 1;
  $('counter').textContent = `(${logged})`;
  const entry = document.createElement('details');
  entry.className = `${direction}${isError || message.error || message.type === 'RUNTIME_ERROR' ? ' error' : ''}`;
  entry.dataset.type = message.type;
  const line = document.createElement('summary');
  line.dataset.direction = LABELS[direction] || direction;
  line.textContent = summary(message);
  const detail = document.createElement('pre');
  detail.textContent = JSON.stringify(message, null, 2);
  entry.append(line, detail);
  $('console').append(entry);
  while ($('console').childElementCount > 400) {
    $('console').firstElementChild.remove();
  }
  $('console').scrollTop = $('console').scrollHeight;
}
const note = (text, isError = false) => log({ direction: 'host', message: { type: 'note', note: text } }, isError);

// ------------------------------ the counters ------------------------------

const counts = { server: 0, serverAtReopen: null };
function showCounts() {
  const sinceReopen = counts.serverAtReopen === null ? '' : ` · since the last reopen: ${counts.server - counts.serverAtReopen}`;
  $('counts').textContent = `Server calls: ${counts.server}${sinceReopen} · queries from the thread refused: ${conversation.stats.refusedQueries}`;
}

// ------------------------------ the artifacts ------------------------------

// ref -> { title, versions: [html, ...] }: what the Host saves. Each version is a document with its signed
// definitions in clear (<source-view name signature>), and no row.
const artifacts = {};
let openArtifact = null;  // { ref, version, views: { q_...: { sql, signature } }, refreshSeen: {} }

const escapeHtml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// The document of an artifact from the HTML of the model: any <source-view> it wrote goes, and each q_... it cites
// becomes a <source-view> signed by the server, taken from the definition of its state entry. Without the rows.
// The time of the figures and "Refresh" are a few lines of script added here: the library has no component for
// meta.computed_at yet.
function buildArtifact(html, entries) {
  const body = extractViews(html).html;
  const ids = [...new Set([...body.matchAll(/\btable="(q_[0-9a-f]{8})"/g)].map((match) => match[1]))];
  const views = ids.map((id) => {
    const { definition } = entries[id] || {};
    if (!definition) {
      throw new Error(`${id} is not a result of this conversation`);
    }
    return `<source-view name="${id}" signature="${escapeHtml(definition.signature)}" refresh="1h">\n${escapeHtml(definition.sql)}\n</source-view>`;
  });
  const first = entries[ids[0]];
  const probe = {
    table: ids[0],
    dimensions: first.columns.filter((column) => column.type === 'text').map((column) => column.name),
    metrics: [first.columns.find((column) => column.type !== 'text').name],
    limit: 1,
  };
  const bar = `<p class="artifact-bar"><span class="computed-at">Figures of …</span> <button type="button" class="refresh">Refresh</button></p>
<script>
(() => {
  // The time of the figures: meta.computed_at of a query of this page. "Refresh" sets an option of the page: every
  // component queries again, and the Host asks the server for fresh figures (refresh: true).
  const start = () => {
    const show = async () => {
      const { meta } = await window.dashboard.query(${JSON.stringify(probe)});
      document.querySelector('.computed-at').textContent = 'Figures of ' + meta.computed_at.slice(11, 19) + ' UTC, ' + meta.computed_at.slice(0, 10);
    };
    window.dashboard.subscribe((change) => change.type === 'options' && show());
    document.querySelector('.refresh').onclick = () => window.dashboard.filters.setOption('refresh', Date.now());
    show();
  };
  window.dashboard ? start() : document.addEventListener('dashboard-ready', start, { once: true });
})();
</script>`;
  return `${views.join('\n')}\n${bar}\n${body.trim()}\n`;
}

const panel = embedDashboard($('panel'), {
  css,
  layout: false,
  title: 'Artifact',
  html: '<p class="lead">No artifact open. Click "Open" on a card of the conversation.</p>',
  state: { theme: { mode: 'light' }, variables: { locale: 'en-GB' } },
  // A query of the artifact frame: names only (table mode on q_...), never SQL. The Host adds the signed definition
  // it read in the document of the artifact, and the session of the viewer; the server checks the signature.
  async resolveQuery(spec) {
    if (spec.mode !== 'table' || !openArtifact?.views[spec.table]) {
      throw new Error(`Not a view of the open artifact: ${spec.table || spec.mode}`);
    }
    const token = panel.state.options.refresh;
    const refresh = token !== undefined && openArtifact.refreshSeen[spec.table] !== token;
    openArtifact.refreshSeen[spec.table] = token;
    const view = openArtifact.views[spec.table];
    counts.server += 1;
    showCounts();
    log({ direction: 'server', message: { type: 'replay', spec, view: { name: spec.table, signature: view.signature }, refresh } });
    await pause(120);  // simulated network
    return server.replay(spec, view, { refresh });
  },
  onLog: ({ direction, message }) => log({ direction: direction === 'in' ? 'panel-in' : 'panel-out', message }),
  onRuntimeError: (message) => console.warn('artifact runtime error', message),
});

// The thread asks to open an artifact: checked here, then loaded in the one panel frame
function openArtifactVersion({ ref, version }) {
  const versions = artifacts[ref]?.versions;
  if (!versions || !Number.isInteger(version) || version < 1 || version > versions.length) {
    note(`open-artifact refused: ${ref} v${version} is not an artifact of this conversation`, true);
    return false;
  }
  const html = versions[version - 1];
  const views = Object.fromEntries(extractViews(html).views.map((view) => [view.name, { sql: view.sql, signature: view.signature }]));
  // extractViews gives name and sql: the signature is read from the same tag
  for (const match of html.matchAll(/<source-view name="(q_[0-9a-f]{8})" signature="([^"]+)"/g)) {
    views[match[1]].signature = match[2];
  }
  openArtifact = { ref, version, views, refreshSeen: {} };
  $('panel-title').textContent = `${artifacts[ref].title} · version ${version}`;
  note(`load ${ref} v${version} in the panel frame (${Object.keys(views).length} signed definition(s) kept by the Host, not sent to the frame)`);
  panel.load(html);
  return true;
}

// ------------------------------ the conversation ------------------------------

let conversation = embedConversation($('thread'), {
  document: emptyConversation('Sales, November 2026'),
  css: css + THREAD_CSS(),
  onOpenArtifact: openArtifactVersion,
  onLog: log,
});
let saved = null;
let pending = null;  // the scenario of the question asked, until the agent answers

function THREAD_CSS() {
  return `
    body { padding: .75rem; }
    bi-conversation { display: flex; flex-direction: column; gap: .75rem; }
    bi-message { display: block; padding: .6rem .8rem; border-radius: .6rem; border: 1px solid var(--bic-border); }
    bi-message[role="user"] { align-self: flex-end; max-width: 80%; background: var(--bic-primary); color: var(--bic-bg); border: 0; }
    bi-message p { margin: .3rem 0; }
    bi-message .pending, .figures-time { font-size: .78rem; opacity: .65; }
    .figures-time { margin-top: 0 !important; }
    artifact-card { display: flex; align-items: center; gap: .6rem; margin-top: .5rem; padding: .5rem .7rem; border: 1px solid var(--bic-border); border-radius: .5rem; }
    artifact-card .version, artifact-card .status { font-size: .8rem; opacity: .7; }
    artifact-card[data-open] { border-color: var(--bic-primary); box-shadow: 0 0 0 2px var(--bic-primary) inset; }
  `;
}

function setBusy(busy, status = '') {
  window.demo.busy = busy;
  $('status').textContent = status;
  $('ask').disabled = busy;
  $('answer').disabled = busy || !pending;
  $('reopen').disabled = busy;
}

function ask() {
  const scenario = SCENARIOS.find(({ id }) => id === $('question').value);
  conversation.addMessage({ role: 'user', text: scenario.question });
  pending = scenario;
  setBusy(false, 'Question asked: simulate the answer of the agent.');
}

// What the agent does, step by step, each step in the log
async function answer() {
  const scenario = pending;
  pending = null;
  setBusy(true, 'The agent is answering…');
  const ids = {};
  const entries = conversation.entries();
  for (const name of scenario.needs) {
    const sql = server.QUERIES[name].sql;
    const known = Object.keys(entries).find((id) => entries[id].definition.sql === sql.replace(/\s+/g, ' ').trim());
    if (known) {
      ids[name] = known;  // already in the state of the conversation: the agent cites it, no new query
      note(`the agent cites ${known}, already in the state of the conversation`);
      continue;
    }
    log({ direction: 'agent', message: { type: 'query_data', sql } });
    await pause(250);
    counts.server += 1;
    log({ direction: 'server', message: { type: 'query_data', sql } });
    const result = server.queryData({ sql });
    await pause(250);
    log({ direction: 'server-in', message: { type: 'query_data result', id: result.id, note: `${result.entry.rows.length} rows; the model reads the excerpt, the Host keeps the entry`, forModel: result.forModel, definition: result.entry.definition } });
    conversation.addState(result.id, result.entry);
    ids[name] = result.id;
    showCounts();
    await pause(200);
  }

  // The message, streamed: its text first, then the checked message with its charts
  const html = scenario.reply(ids);
  const id = conversation.startMessage();
  const words = new DOMParser().parseFromString(html, 'text/html').body.querySelector('p').textContent.match(/\S+\s*/g);
  for (let i = 0; i < words.length; i += 4) {
    conversation.appendText(id, words.slice(i, i + 4).join(''));
    await pause(60);
  }

  const cards = [];
  if (scenario.artifact) {
    const artifactHtml = buildArtifact(scenario.artifact.html(ids), conversation.entries());
    const ref = 'd_1';
    artifacts[ref] = artifacts[ref] || { title: scenario.artifact.title, versions: [] };
    artifacts[ref].versions.push(artifactHtml);
    const version = artifacts[ref].versions.length;
    note(`artifact ${ref} version ${version} saved by the Host: ${artifactHtml.length} characters, signed definitions, no row`);
    cards.push({ ref, version, title: scenario.artifact.title });
  }
  const { removed } = conversation.finishMessage(id, html, { cards });
  for (const tag of removed) {
    note(`removed from the message of the model: ${tag} (only the Host writes the state)`, true);
  }
  showCounts();
  setBusy(false, 'Answered. Ask another question, open the artifact, or save and reopen.');
}

// Saving is keeping the text; reopening is loading it in a fresh frame: the figures come from its state
function saveAndReopen() {
  saved = conversation.text;
  note(`saved: ${saved.length} characters of text, kept by the Host`);
  counts.serverAtReopen = counts.server;
  const refusedBefore = conversation.stats.refusedQueries;
  conversation.load(saved);
  note('the conversation frame is loaded again from the saved text');
  showCounts();
  window.demo.reopened = { refusedBefore };
}

window.demo = { busy: false, get conversation() { return conversation; }, get panel() { return panel; }, counts, artifacts };
for (const scenario of SCENARIOS) {
  $('question').add(new Option(scenario.question, scenario.id));
}
$('ask').onclick = ask;
$('answer').onclick = answer;
$('reopen').onclick = saveAndReopen;
$('show').onclick = () => {
  $('document-text').textContent = conversation.text;
  $('document').showModal();
};
$('clear').onclick = () => {
  $('console').replaceChildren();
  logged = 0;
  $('counter').textContent = '';
};
setBusy(false);
showCounts();
