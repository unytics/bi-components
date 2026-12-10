// The Host: the page of the application. It holds the session, calls the server, keeps the text of the
// conversation and the artifacts, and is the only one to write. Two sandboxed frames, which never talk to each other:
// - the conversation (conversation.js): one frame for the whole thread, which keeps its figures in its state;
// - the artifact panel (embedDashboard): one frame, loaded again for each artifact or version, with no state: it
//   replays its queries, which the Host passes to the server: named measures with the period and the filters of the
//   page, and, for a <source-view>, its definition read in the saved artifact, which the server checks again at
//   each run.
// The conversation is played one step at a time (scenarios.js): there is no model in this page.
import { embedDashboard, extractViews, validateDashboard } from '../../assets/bi-components/b73848b6f763/bi-components-host.js';  // built by `npm run build`
import { embedConversation, emptyConversation } from './conversation.js';
import * as server from './mock_server.js';
import { CONVERSATION, QUERIES } from './scenarios.js';

const $ = (id) => document.getElementById(id);
// The look of the playground, which is the look of the library: conversation.css of BI Components for the thread
// (the page links it too, for its panel), and the default theme for the artifact, with the layout.css that
// embedDashboard gives every frame. The frame of the thread gets conversation.css inline in `css`: as `resources`, a
// sandboxed frame would download it with CORS, which a plain local server does not answer.
const conversationCss = await fetch('../../dist/conversation.css').then((response) => response.text());
// The pace of the demo: ?speed=10 plays it ten times faster (the end-to-end test does)
const SPEED = Math.max(1, Number(new URLSearchParams(location.search).get('speed')) || 1);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms / SPEED));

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
  if (message.ref) parts.push(`${message.ref}${message.version ? ` v${message.version}` : ''}`);
  if (message.delta) parts.push(JSON.stringify(message.delta));
  if (message.done) parts.push('(final)');
  if (message.reqId) parts.push(message.reqId);
  if (spec && typeof spec === 'object') parts.push(`${spec.table || spec.mode} ${JSON.stringify(spec.metrics || [])}${spec.dimensions?.length ? ` by ${spec.dimensions.join(', ')}` : ''}${spec.date_range ? ` period ${spec.date_range.join(' to ')}` : ' all periods'}${Object.keys(spec.filters || {}).length ? ` filters ${JSON.stringify(spec.filters)}` : ''}${spec.period_comparison_method ? ` compared ${spec.period_comparison_method}` : ''}`);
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

// ------------------------------ the Code views ------------------------------

const escapeHtml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Colors for a Code view (<span data-token> of conversation.css), as in the playground. The text is escaped first: it is shown, never interpreted.
function highlight(source) {
  return escapeHtml(source)
    .replace(/(&lt;!--[\s\S]*?--&gt;)/g, '<span data-token="comment">$1</span>')
    .replace(/(&lt;\/?)([a-zA-Z][\w-]*)/g, '$1<span data-token="tag">$2</span>')
    .replace(/([\w-]+)=(&quot;[^&]*?&quot;)/g, '<span data-token="attr">$1</span>=<span data-token="string">$2</span>');
}

// What each Code view shows: the text the Host holds. It never reads the document of a frame.
const code = {
  thread: () => conversation.text,
  // The saved artifact: its tags of named measures and filters, its <source-view> with their SQL, no row. Or what the frame received: the same page without the <source-view> (embedDashboard keeps them), with the
  // bar the Host adds.
  panel: () => {
    if (!openArtifact) {
      return '<!-- No artifact open. Click "Open" on a card of the conversation. -->';
    }
    return views.panelCode === 'received' ? extractViews(openArtifact.loaded).html.trim() : openArtifact.saved.trim();
  },
};
const views = { thread: 'preview', panel: 'preview', panelCode: 'saved' };

function showViews() {
  for (const pane of ['thread', 'panel']) {
    const isCode = views[pane] === 'code';
    for (const button of document.querySelectorAll(`[data-pane="${pane}"] [data-view]`)) {
      button.setAttribute('aria-pressed', String(button.dataset.view === views[pane]));
    }
    $(`${pane}-code`).hidden = !isCode;
    // The frame stays loaded (its figures and state are kept), but is not shown under the code: a frame can be drawn
    // over what comes after it in some browsers
    $(pane).style.visibility = isCode ? 'hidden' : '';
    $(`${pane}-copy`).hidden = !isCode;
    if (isCode) {
      $(`${pane}-code-text`).innerHTML = highlight(code[pane]());
    }
  }
  for (const button of document.querySelectorAll('[data-panel-code]')) {
    button.setAttribute('aria-pressed', String(button.dataset.panelCode === views.panelCode));
  }
}

function copy(pane) {
  (navigator.clipboard?.writeText(code[pane]()) ?? Promise.reject()).then(
    () => { $('status').textContent = 'Copied.'; },
    () => { $('status').textContent = 'Copy is not available here: select the text instead.'; },
  );
}

// ------------------------------ the artifacts ------------------------------

// ref -> { title, versions: [html, ...] }: what the Host saves. Each version is the page the model wrote, once the
// server has checked its <source-view>, and no row.
let artifacts = {};
let openArtifact = null;  // { ref, version, saved, loaded, views: { name: { sql, dateColumn } }, refreshSeen }

// The attribute of the <source-view> tags of a saved artifact that extractViews does not give: the date column the
// period of the page applies to
function viewAttributes(html) {
  return Object.fromEntries([...html.matchAll(/<source-view\b([^>]*)>/gi)].map((match) => [
    match[1].match(/\bname="([^"]*)"/)?.[1],
    { dateColumn: match[1].match(/\bdate-column="([^"]*)"/)?.[1] },
  ]));
}

// The time of the figures and "Refresh": a few lines the Host adds to the page when it loads it in the panel, not
// saved with it. The library has no component for meta.computed_at yet. The probe is the query of the first
// component of the page with a measure (a named measure, or an expression on a view), cut to one row.
function withBar(html) {
  const body = extractViews(html).html;
  const first = body.match(/<[a-z-]+\s[^>]*\bmeasure="[^"]*"[^>]*>/)?.[0] || '';
  const attribute = (name) => first.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] || '';
  const probe = {
    ...(attribute('table') ? { table: attribute('table') } : {}),
    dimensions: attribute('by').split(',').filter(Boolean),
    metrics: [attribute('table') ? attribute('measure') : attribute('measure').split(',')[0]],
    limit: 1,
  };
  return `${html.trim()}
<p class="artifact-bar"><span class="computed-at">Figures of …</span> <button type="button" class="refresh">Refresh</button></p>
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
</script>
`;
}

const PANEL_EMPTY = '<p>No artifact open. When the agent has made a dashboard, click its card in the conversation.</p>';
// As the panel of the playground: layout.css (embedDashboard gives it) and the default theme. The page of the agent
// has no CSS: its tags in reading order. The bar of the time of the figures is the Host's.
const PANEL_CSS = `
.artifact-bar { display: flex; align-items: center; gap: .6rem; margin: 0; font-size: .8rem; color: var(--bic-muted); }
.artifact-bar button { font: inherit; color: inherit; background: var(--bic-bg); border: 1px solid var(--bic-border); border-radius: 6px; padding: .2em .7em; cursor: pointer; }
`;
const panel = embedDashboard($('panel'), {
  css: PANEL_CSS,
  title: 'Artifact',
  html: PANEL_EMPTY,
  state: { theme: { mode: 'light' }, variables: { locale: 'en-GB' } },
  // A query of the artifact frame, never SQL: named measures (mode semantic), with the period and the filters of
  // the page, or table mode on the name of a view of the artifact, with expressions. For a view, the Host adds the
  // definition it read in the saved artifact; the server checks its SQL again, at each run, and applies the rights
  // of the viewer, whose session goes with each query (one viewer in this demo).
  async resolveQuery(spec) {
    const view = spec.mode === 'table' ? openArtifact?.views[spec.table] : null;
    if (spec.mode !== 'semantic' && !view) {
      throw new Error(`Not a view of the open artifact: ${spec.table || spec.mode}`);
    }
    // "Refresh" is one new token in the options of the page: the first query that carries it asks the server for
    // the figures of now, the others read them
    const token = panel.state.options.refresh;
    const refresh = token !== undefined && openArtifact.refreshSeen !== token;
    openArtifact.refreshSeen = token;
    counts.server += 1;
    showCounts();
    if (refresh) {
      log({ direction: 'server', message: { type: 'refresh', note: `fresh figures: ${server.refresh()}` } });
    }
    log({ direction: 'server', message: spec.mode === 'semantic'
      ? { type: 'measures', spec }
      : { type: 'replay', spec, note: '(the Host adds the SQL of the view; the server checks it again and applies the rights of the viewer)', view: { name: spec.table, sql: view.sql } } });
    await pause(120);  // simulated network
    if (spec.mode === 'semantic') {
      return server.query(spec);
    }
    try {
      const answer = server.replay(spec, view);
      log({ direction: 'server-in', message: { type: 'replay result', note: `${spec.table}: SQL checked again (one SELECT, allowed tables, no date), rights of the viewer applied (every store), filters of the page as names and values: ${answer.rows.length} row(s)` } });
      return answer;
    }
    catch (error) {
      log({ direction: 'server-in', message: { type: 'replay refused', note: error.message } }, true);
      throw error;
    }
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
  const saved = versions[version - 1];
  const attributes = viewAttributes(saved);
  const definitions = Object.fromEntries(extractViews(saved).views.map((view) => [view.name, { sql: view.sql, ...attributes[view.name] }]));
  openArtifact = { ref, version, saved, loaded: withBar(saved), views: definitions, refreshSeen: panel.state.options.refresh };
  showPanelHead();
  const kept = Object.keys(definitions).length;
  note(`load ${ref} v${version} in the panel frame: ${kept ? `${kept} view definition(s) kept by the Host, not sent to the frame` : 'named measures only, nothing kept by the Host'}`);
  panel.load(openArtifact.loaded);
  showViews();
  return true;
}

// The header of the panel, as in the playground: the title, "Version n of m", previous and next
function showPanelHead() {
  const versions = openArtifact ? artifacts[openArtifact.ref].versions.length : 0;
  $('panel-title').textContent = openArtifact ? artifacts[openArtifact.ref].title : 'No artifact open';
  $('version').textContent = openArtifact ? `Version ${openArtifact.version} of ${versions}` : '';
  $('version-previous').disabled = !openArtifact || openArtifact.version <= 1;
  $('version-next').disabled = !openArtifact || openArtifact.version >= versions;
}

function showVersion(step) {
  const target = { ref: openArtifact.ref, version: openArtifact.version + step };
  if (openArtifactVersion(target)) {
    conversation.artifactOpened(target);  // its card is highlighted in the thread
  }
}

// ------------------------------ the conversation ------------------------------

// The thread: conversation.css (<bi-conversation>, <bi-message from>, <bi-artifact-card>), in the default theme, as in the
// playground. Below, only what is this example's: the frame is a page of its own, and the time of the figures.
const THREAD_CSS = `${conversationCss}
html, body { margin: 0; padding: 0; background: var(--bic-ground); }
/* The font of the page, which the charts read too (as layout.css gives a dashboard) */
body { font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }
bi-conversation { padding-top: 20px; }
bi-message p.figures-time, bi-message p.pending { margin: 0 0 14px; font: 400 12px/1.4 system-ui, sans-serif; color: var(--bic-muted); }
`;

const conversation = embedConversation($('thread'), {
  document: emptyConversation(CONVERSATION.title),
  css: THREAD_CSS,
  onOpenArtifact: openArtifactVersion,
  onLog: log,
  onChange: () => views.thread === 'code' && showViews(),
});

// The turns of the conversation: one click plays one, the question of the person, then the agent thinks (a loader
// in the thread, its queries in the log) and writes its answer, piece by piece
const STEPS = CONVERSATION.turns;
let position = 0;  // the number of turns played

function showStep() {
  const done = position === STEPS.length;
  $('step').textContent = position === 0 ? 'Start the conversation' : done ? 'Restart' : 'Continue';
  $('step-count').textContent = position === 0 ? `${STEPS.length} turns` : `Turn ${position} / ${STEPS.length}`;
  $('step-next').textContent = done ? 'Next: a new, empty conversation.' : `Next: the person asks “${STEPS[position].user}”`;
}

function setBusy(busy, status = '') {
  window.demo.busy = busy;
  $('status').textContent = status;
  $('step').disabled = busy;
  $('reopen').disabled = busy;
}

// What the agent does, step by step, each step in the log
async function agentAnswers(turn) {
  // The answer to come, as a loader, while the agent thinks: at least a second, its queries included
  const id = conversation.startMessage();
  const thinking = pause(1200 + 600 * Math.random());
  const ids = {};
  const queries = QUERIES((name) => server.SQL[name]);
  for (const name of turn.needs) {
    const request = queries[name];
    const known = server.queryId(request);
    if (conversation.entries()[known]) {
      ids[name] = known;  // already in the state of the conversation: the agent cites it, no new query
      note(`the agent cites ${known}, already in the state of the conversation`);
      continue;
    }
    // Named measures when the engine has them, SQL for the rest: either way, the result is kept with its period
    const shown = request.sql ? { type: 'query_data', sql: request.sql } : { type: 'query_data', note: 'named measures', spec: { mode: 'semantic', ...request } };
    log({ direction: 'agent', message: shown });
    await pause(250);
    counts.server += 1;
    log({ direction: 'server', message: shown });
    const result = server.queryData(request);
    await pause(250);
    log({ direction: 'server-in', message: { type: 'query_data result', id: result.id, note: `${result.entry.rows.length} row(s); the model reads the excerpt, the Host keeps the entry`, forModel: result.forModel } });
    conversation.addState(result.id, result.entry);
    log({ direction: 'host', message: { type: 'state entry', id: result.id, note: 'added to the document of the conversation, then sent to the thread' } });
    ids[name] = result.id;
    showCounts();
    await pause(200);
  }
  await thinking;

  // The message, streamed: its text first, then the checked message with its charts and tables
  const html = turn.reply(ids);
  log({ direction: 'agent', message: { type: 'message', note: `${html.length} characters of HTML, streamed` } });
  const words = new DOMParser().parseFromString(html, 'text/html').body.querySelector('p').textContent.match(/\S+\s*/g);
  for (let i = 0; i < words.length; i += 3) {
    conversation.appendText(id, words.slice(i, i + 3).join(''));
    await pause(70);
  }

  // Only when the person asked for a dashboard: the page the model wrote, with the named measures of the engine
  // (its capabilities), checked by the Host, then saved once the server has checked its <source-view>,
  // if it has any. One dashboard in this conversation: a change is its next version.
  const cards = [];
  if (turn.artifact) {
    const ref = 'd_1';
    const capabilities = server.capabilities();
    note(`the agent reads the capabilities of the engine: measures ${capabilities.dictionary.measures.map((item) => item.name).join(', ')}; dimensions ${capabilities.dictionary.dimensions.map((item) => item.name).join(', ')}`);
    const written = turn.artifact.html((name) => server.SQL[name]);
    const names = extractViews(written).views.map((view) => view.name);
    const measures = [...new Set([...written.matchAll(/<[a-z-]+ (?![^>]*\btable=)[^>]*\bmeasure="([^"]*)"/g)].flatMap((match) => match[1].split(',')))];
    log({ direction: 'agent', message: { type: 'save_artifact', ref, note: `${turn.artifact.title}: ${written.length} characters, named measures ${measures.join(', ')}${names.length ? `, source-view ${names.join(', ')}` : ', no source-view'}`, html: written } });
    // The Host checks the page against what the engine accepts, before it saves it
    const { errors } = validateDashboard(written, { setup: 'sandbox', capabilities });
    note(`validateDashboard with the capabilities of the engine: ${errors.length ? errors.map((error) => error.message).join('; ') : 'no error'}`, errors.length > 0);
    await pause(250);
    counts.server += 1;
    log({ direction: 'server', message: { type: 'save_artifact', ref, note: names.length ? `check ${names.length} source-view(s)` : 'no source-view to check' } });
    const { html: savedHtml, checked } = server.saveArtifact(written);
    await pause(250);
    log({ direction: 'server-in', message: { type: 'save_artifact result', ref, note: checked.length ? `checked: ${checked.map((view) => `${view.name} (one SELECT, tables ${view.tables.join(', ')}, no date)`).join('; ')}` : 'checked: named measures only', checked } });
    artifacts[ref] = artifacts[ref] || { title: turn.artifact.title, versions: [] };
    artifacts[ref].versions.push(savedHtml);
    const version = artifacts[ref].versions.length;
    note(`artifact ${ref} version ${version} saved by the Host: ${savedHtml.length} characters, ${checked.length ? 'the SQL of its views, checked again at each run, ' : ''}no row`);
    cards.push({ ref, version, title: turn.artifact.title });
    showPanelHead();  // "Version 1 of 2" when the first version is open
    showCounts();
  }
  const { removed } = conversation.finishMessage(id, html, { cards });
  for (const tag of removed) {
    note(`removed from the message of the model: ${tag} (only the Host writes the state)`, true);
  }
  return cards.length > 0;
}

async function step() {
  if (position === STEPS.length) {
    restart();
    return;
  }
  const turn = STEPS[position];
  setBusy(true, 'The agent is answering…');
  conversation.addMessage({ role: 'user', text: turn.user });
  await pause(300);
  const withCard = await agentAnswers(turn);
  position += 1;
  showCounts();
  showStep();
  const last = position === STEPS.length ? ' The conversation is over: save and reopen it, or restart.' : '';
  setBusy(false, `Answered.${withCard ? ' Click the new card to load the dashboard in the panel.' : ''}${last}`);
}

// A new, empty conversation: the server, the artifacts and the panel start over
function restart() {
  server.reset();
  artifacts = {};
  window.demo.artifacts = artifacts;
  openArtifact = null;
  position = 0;
  counts.server = 0;
  counts.serverAtReopen = null;
  window.demo.reopened = null;
  conversation.stats.refusedQueries = 0;
  $('console').replaceChildren();
  logged = 0;
  $('counter').textContent = '';
  showPanelHead();
  panel.load(PANEL_EMPTY);
  conversation.load(emptyConversation(CONVERSATION.title));
  note('a new, empty conversation');
  showStep();
  showCounts();
  showViews();
  setBusy(false, '');
}

// Saving is keeping the text; reopening is loading it in a fresh frame: the figures come from its state
function saveAndReopen() {
  const saved = conversation.text;
  note(`saved: ${saved.length} characters of text, kept by the Host`);
  counts.serverAtReopen = counts.server;
  const refusedBefore = conversation.stats.refusedQueries;
  conversation.load(saved);
  note('the conversation frame is loaded again from the saved text');
  showCounts();
  window.demo.reopened = { refusedBefore };
}

window.demo = {
  firstQuestion: STEPS[0].user,
  busy: false, counts, artifacts, steps: STEPS.length,
  get conversation() { return conversation; },
  get panel() { return panel; },
  get position() { return position; },
};
$('step').onclick = step;
$('reopen').onclick = saveAndReopen;
for (const button of document.querySelectorAll('[data-pane] [data-view]')) {
  button.onclick = () => {
    views[button.closest('[data-pane]').dataset.pane] = button.dataset.view;
    showViews();
  };
}
for (const button of document.querySelectorAll('[data-panel-code]')) {
  button.onclick = () => {
    views.panelCode = button.dataset.panelCode;
    showViews();
  };
}
document.querySelector('[data-pane="thread"] bi-panel-title').textContent = CONVERSATION.title;
$('version-previous').onclick = () => showVersion(-1);
$('version-next').onclick = () => showVersion(1);
// The theme of the dashboards, as in the account menu of the playground
for (const button of document.querySelectorAll('#theme button')) {
  button.onclick = () => {
    for (const other of document.querySelectorAll('#theme button')) {
      other.setAttribute('aria-pressed', String(other === button));
    }
    panel.setState({ theme: { ...panel.state.theme, mode: button.dataset.mode } });
  };
}
$('thread-copy').onclick = () => copy('thread');
$('panel-copy').onclick = () => copy('panel');
$('clear').onclick = () => {
  $('console').replaceChildren();
  logged = 0;
  $('counter').textContent = '';
};
setBusy(false);
showStep();
showCounts();
showViews();
