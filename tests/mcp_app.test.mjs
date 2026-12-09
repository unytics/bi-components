import test from 'node:test';
import assert from 'node:assert/strict';
import { startMcpApp, showMcpDashboard, mcpAppResource, hostStyles, MCP_APP_MIME_TYPE } from '../src/mcp_app.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const HOST_SCRIPT = 'https://cdn.jsdelivr.net/npm/bi-components@1.11.0/dist/bi-components-host.js';

// A fake client of the MCP Apps protocol: the parent window of the interface. It records what the interface
// posts, answers its requests when the test says so, and sends notifications.
function setup(options = {}) {
  const listeners = new Set();
  const posted = [];
  const client = { postMessage: (message, target) => posted.push({ message: JSON.parse(JSON.stringify(message)), target }) };
  const win = {
    parent: client,
    innerWidth: 700,
    addEventListener: (type, listener) => listeners.add(listener),
    removeEventListener: (type, listener) => listeners.delete(listener),
    setTimeout: (callback, ms) => setTimeout(callback, ms),
    clearTimeout,
  };
  const container = {
    style: {},
    children: [],
    ownerDocument: { defaultView: win, documentElement: null, createElement: (tag) => ({ tag, style: {}, textContent: '' }) },
    replaceChildren(...children) { this.children = children; },
    append(child) { this.children.push(child); },
  };
  const embedded = [];
  const embed = (element, settings) => {
    const dashboard = {
      settings, loads: [], states: [], destroyed: false,
      state: { filters: {}, dateRange: null, options: {}, theme: { mode: settings.theme } },
      load(html) { this.loads.push(html); },
      setState(partial) { this.states.push(partial); Object.assign(this.state, partial); },
      destroy() { this.destroyed = true; },
    };
    embedded.push(dashboard);
    return dashboard;
  };
  const send = (data, source = client) => listeners.forEach((listener) => listener({ source, data }));
  const notify = (method, params) => send({ jsonrpc: '2.0', method, params });
  const requests = (method) => posted.map(({ message }) => message).filter((message) => message.method === method && message.id !== undefined);
  const notifications = (method) => posted.map(({ message }) => message).filter((message) => message.method === method && message.id === undefined);
  const answer = (message, result) => send({ jsonrpc: '2.0', id: message.id, result });
  const app = startMcpApp({ container, win, embed, components: 'https://example.com/bi-components.js', ...options });
  // The usual start: the client answers ui/initialize
  async function initialize(hostContext = { theme: 'light' }) {
    answer(requests('ui/initialize')[0], { protocolVersion: '2026-01-26', hostInfo: { name: 'fake', version: '1' }, hostCapabilities: { serverTools: {} }, hostContext });
    await sleep(0);
  }
  async function showDashboard(html = '<bar-chart></bar-chart>', hostContext) {
    await initialize(hostContext);
    notify('ui/notifications/tool-input', { arguments: { html: '<p>raw</p>' } });
    notify('ui/notifications/tool-result', { content: [{ type: 'text', text: 'Dashboard shown' }], structuredContent: { html } });
    await sleep(0);
    return embedded[0];
  }
  return { app, win, client, container, posted, embedded, send, notify, requests, notifications, answer, initialize, showDashboard, listeners };
}

test('initialize: the interface asks first, then says it is initialized; nothing else before the answer', async () => {
  const { posted, requests, notifications, initialize, container } = setup();
  assert.equal(posted.length, 1);
  const [init] = requests('ui/initialize');
  assert.deepEqual(init.params, { appInfo: { name: 'bi-components', version: '1' }, appCapabilities: { availableDisplayModes: ['inline'] }, protocolVersion: '2026-01-26' });
  assert.equal(posted[0].target, '*');
  assert.equal(posted[0].message.jsonrpc, '2.0');
  assert.equal(container.children[0].textContent, 'Loading the dashboard…');
  assert.equal(notifications('ui/notifications/initialized').length, 0);
  await initialize();
  assert.equal(notifications('ui/notifications/initialized').length, 1);
});

test('initialize: a client that never answers gets a message, not a hang', async () => {
  const { container } = setup({ initializeTimeoutMs: 20 });
  await sleep(40);
  assert.match(container.children[0].textContent, /No MCP Apps client answered: ui\/initialize: no answer after 20 ms/);
});

test('the dashboard of the result of show_dashboard, with the theme, language and colors of the client', async () => {
  const { embedded, showDashboard } = setup({ resources: ['https://cdn.jsdelivr.net/npm/daisyui@5.8.3/daisyui.css'], css: 'body { padding: 1rem; }' });
  const dashboard = await showDashboard('<bar-chart measure="sum(revenue)"></bar-chart>', {
    theme: 'dark', locale: 'fr-FR', containerDimensions: { maxHeight: 900 },
    styles: { variables: { '--color-background-primary': 'light-dark(#fff, #171717)', '--color-text-primary': '#eee', '--font-sans': 'Inter, sans-serif' } },
  });
  assert.equal(embedded.length, 1);
  const { settings } = dashboard;
  assert.equal(settings.html, '<bar-chart measure="sum(revenue)"></bar-chart>');
  assert.equal(settings.theme, 'dark');
  assert.equal(settings.lang, 'fr-FR');
  assert.equal(settings.autoHeight, 900);
  assert.deepEqual(settings.resources, ['https://cdn.jsdelivr.net/npm/daisyui@5.8.3/daisyui.css']);
  assert.equal(settings.components, 'https://example.com/bi-components.js');
  assert.match(settings.css, /html:root\[data-theme\] \{ --bic-bg: light-dark\(#fff, #171717\); --bic-fg: #eee; \}/);
  assert.match(settings.css, /html\[data-theme="dark"\] \{ color-scheme: dark; \}/);
  assert.match(settings.css, /font-family: Inter, sans-serif/);
  assert.match(settings.css, /body \{ padding: 1rem; \}$/);  // the css of the resource comes last
  assert.equal(typeof settings.resolveQuery, 'function');
});

test('the height: the frame follows the dashboard, unless the client fixes it', async () => {
  const unbounded = setup();
  assert.equal((await unbounded.showDashboard('<bar-chart></bar-chart>', {})).settings.autoHeight, true);
  const fixed = setup();
  const dashboard = await fixed.showDashboard('<bar-chart></bar-chart>', { containerDimensions: { height: 500 } });
  assert.equal(dashboard.settings.autoHeight, false);
  assert.equal(fixed.container.style.height, '100vh');
  const high = setup();
  assert.equal((await high.showDashboard('<bar-chart></bar-chart>', { containerDimensions: { maxHeight: 20000 } })).settings.autoHeight, 5000);
});

test('the raw arguments of the model are never shown: only the result the server checked', async () => {
  const { embedded, notify, initialize, container } = setup();
  await initialize();
  notify('ui/notifications/tool-input-partial', { arguments: { html: '<score-card' } });
  notify('ui/notifications/tool-input', { arguments: { html: '<score-card measure="x"></score-card>' } });
  await sleep(0);
  assert.equal(embedded.length, 0);
  notify('ui/notifications/tool-result', { content: [{ type: 'text', text: 'ok' }] });
  await sleep(0);
  assert.equal(embedded.length, 0);
  assert.equal(container.children[0].textContent, 'The tool result holds no dashboard.');
  // A refused dashboard: the errors the server gave the model, as text
  notify('ui/notifications/tool-result', { isError: true, content: [{ type: 'text', text: 'line 3: <img onerror=alert(1)>' }], structuredContent: { html: '<bar-chart></bar-chart>' } });
  await sleep(0);
  assert.equal(embedded.length, 0);
  assert.equal(container.children[0].textContent, 'line 3: <img onerror=alert(1)>');
  assert.equal(container.children[0].tag, 'p');
});

test('a result that arrives before the answer to ui/initialize waits for it', async () => {
  const { embedded, notify, initialize } = setup();
  notify('ui/notifications/tool-result', { structuredContent: { html: '<bar-chart></bar-chart>' } });
  await sleep(0);
  assert.equal(embedded.length, 0);
  await initialize({ theme: 'dark' });
  await sleep(0);
  assert.equal(embedded[0].settings.theme, 'dark');
});

test('only the client is listened to: not the frame of the dashboard, nor any other window', async () => {
  const { embedded, send, initialize, posted } = setup();
  await initialize();
  const frame = { postMessage() {} };
  for (const data of [
    { jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { structuredContent: { html: '<p>from the frame</p>' } } },
    { jsonrpc: '2.0', id: 7, method: 'ping' },
  ]) {
    send(data, frame);
    send(data, null);
  }
  // Nor what is not JSON-RPC 2.0
  send({ method: 'ui/notifications/tool-result', params: { structuredContent: { html: 'x' } } });
  send('ui/notifications/tool-result');
  await sleep(0);
  assert.equal(embedded.length, 0);
  assert.equal(posted.length, 2);  // ui/initialize, initialized
});

test('requests of the client: ping and teardown are answered, any other is not found', async () => {
  const { send, posted, initialize } = setup();
  await initialize();
  send({ jsonrpc: '2.0', id: 'a', method: 'ping', params: {} });
  send({ jsonrpc: '2.0', id: 'b', method: 'ui/resource-teardown', params: { reason: 'closed' } });
  send({ jsonrpc: '2.0', id: 'c', method: 'tools/call', params: { name: 'x' } });
  const answers = posted.slice(-3).map(({ message }) => message);
  assert.deepEqual(answers[0], { jsonrpc: '2.0', id: 'a', result: {} });
  assert.deepEqual(answers[1], { jsonrpc: '2.0', id: 'b', result: {} });
  assert.deepEqual(answers[2], { jsonrpc: '2.0', id: 'c', error: { code: -32601, message: 'Method not found: tools/call' } });
});

test('queries: those of a render leave in one call of run_queries, and each gets its own answer or error', async () => {
  const { showDashboard, requests, answer } = setup();
  const { settings } = await showDashboard();
  const specs = [
    { mode: 'table', table: 'orders', metrics: ['sum(revenue)'], dimensions: ['country'] },
    { mode: 'table', table: 'orders', metrics: ['secret'], dimensions: [] },
    { mode: 'table', table: 'orders', metrics: ['count(*)'], dimensions: [] },
  ];
  const results = specs.map((spec) => settings.resolveQuery(spec).then((value) => ({ value }), (error) => ({ error: error.message })));
  await sleep(30);
  const calls = requests('tools/call');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].params.name, 'run_queries');
  assert.deepEqual(calls[0].params.arguments, { queries: { q1: specs[0], q2: specs[1], q3: specs[2] } });
  answer(calls[0], {
    content: [{ type: 'text', text: '3 answers' }],
    structuredContent: { answers: { q1: { rows: [{ country: 'Italy', 'sum(revenue)': 5 }], meta: {} }, q2: { error: 'Unknown column: secret' }, q3: { rows: [{ 'count(*)': 9 }] } } },
  });
  assert.deepEqual(await Promise.all(results), [
    { value: { rows: [{ country: 'Italy', 'sum(revenue)': 5 }], meta: {} } },
    { error: 'Unknown column: secret' },
    { value: { rows: [{ 'count(*)': 9 }], meta: {} } },
  ]);
});

test('queries: 100 at most in a call, the next ones in another', async () => {
  const { showDashboard, requests, answer } = setup({ maxQueriesPerCall: 2 });
  const { settings } = await showDashboard();
  const results = [1, 2, 3].map((index) => settings.resolveQuery({ mode: 'table', table: 't', metrics: [`m${index}`] }));
  await sleep(30);
  const calls = requests('tools/call');
  assert.deepEqual(calls.map((call) => Object.keys(call.params.arguments.queries)), [['q1', 'q2'], ['q3']]);
  calls.forEach((call) => answer(call, { structuredContent: { answers: Object.fromEntries(Object.keys(call.params.arguments.queries).map((id) => [id, { rows: [{ id }] }])) } }));
  assert.deepEqual((await Promise.all(results)).map(({ rows }) => rows[0].id), ['q1', 'q2', 'q3']);
});

test('queries: a refused call, an error of the tool, a missing answer and a timeout reach the components that asked', async () => {
  const { showDashboard, requests, send, answer } = setup({ timeoutMs: 40 });
  const { settings } = await showDashboard();
  const spec = { mode: 'table', table: 't', metrics: ['m'] };
  const refused = settings.resolveQuery(spec).catch((error) => error.message);
  await sleep(20);
  send({ jsonrpc: '2.0', id: requests('tools/call')[0].id, error: { code: -32000, message: 'Tool call denied by the user' } });
  assert.equal(await refused, 'Tool call denied by the user');

  const failed = settings.resolveQuery(spec).catch((error) => error.message);
  await sleep(20);
  answer(requests('tools/call')[1], { isError: true, content: [{ type: 'text', text: 'Too many queries' }] });
  assert.equal(await failed, 'Too many queries');

  const missing = settings.resolveQuery(spec).catch((error) => error.message);
  await sleep(20);
  answer(requests('tools/call')[2], { structuredContent: { answers: {} } });
  assert.equal(await missing, 'No answer for this query');

  const late = settings.resolveQuery(spec).catch((error) => error.message);
  assert.equal(await late, 'tools/call: no answer after 40 ms');
  // The answer after the timeout settles nothing, and throws nothing
  answer(requests('tools/call')[3], { structuredContent: { answers: { q4: { rows: [] } } } });
});

test('theme: a change of the client is pushed to the dashboard, without a reload', async () => {
  const { showDashboard, notify } = setup();
  const dashboard = await showDashboard('<bar-chart></bar-chart>', { theme: 'light' });
  notify('ui/notifications/host-context-changed', { displayMode: 'inline' });
  assert.deepEqual(dashboard.states, []);
  notify('ui/notifications/host-context-changed', { theme: 'dark' });
  assert.deepEqual(dashboard.states, [{ theme: { mode: 'dark' } }]);
  assert.equal(dashboard.loads.length, 0);
});

test('a second result shows another dashboard in the same frame', async () => {
  const { showDashboard, notify, embedded } = setup();
  const dashboard = await showDashboard('<bar-chart></bar-chart>');
  notify('ui/notifications/tool-result', { structuredContent: { html: '<line-chart></line-chart>' } });
  await sleep(0);
  assert.equal(embedded.length, 1);
  assert.deepEqual(dashboard.loads, ['<line-chart></line-chart>']);
});

test('the model is told what the viewer sees, 1 s after the last change, from what the Host holds', async () => {
  const { showDashboard, requests, answer } = setup({ contextDelayMs: 30 });
  const dashboard = await showDashboard();
  const { settings } = dashboard;
  const spec = { mode: 'table', table: 'orders', metrics: ['sum(revenue)'], dimensions: ['country'], filters: {} };
  const asked = settings.resolveQuery(spec);
  await sleep(15);
  answer(requests('tools/call')[0], { structuredContent: { answers: { q1: { rows: [{ country: 'Italy', 'sum(revenue)': 5 }, { country: 'Spain', 'sum(revenue)': 3 }] } } } });
  await asked;
  assert.equal(requests('ui/update-model-context').length, 0);  // no change of selection yet
  // Two clicks in a row: one update, after the last one and its answers
  dashboard.state.filters = { country: 'Spain' };
  settings.onStateChange(dashboard.state);
  await sleep(10);
  dashboard.state.filters = { country: 'Italy' };
  settings.onStateChange(dashboard.state);
  const again = settings.resolveQuery({ ...spec, filters: { country: 'Italy' } });
  await sleep(15);
  answer(requests('tools/call')[1], { structuredContent: { answers: { q2: { rows: [{ country: 'Italy', 'sum(revenue)': 5 }] } } } });
  await again;
  await sleep(50);
  const updates = requests('ui/update-model-context');
  assert.equal(updates.length, 1);
  const [{ type, text }] = updates[0].params.content;
  assert.equal(type, 'text');
  assert.match(text, /Filters: country = Italy\./);
  // The latest answer of the chart only: the same query with another selection replaced it
  assert.match(text, /1\. sum\(revenue\) by country \(table orders\): 1 row\n {3}country: Italy \| sum\(revenue\): 5$/);
  // A client that refuses the update breaks nothing
  answer(updates[0], undefined);
});

test('describe: false sends nothing to the model', async () => {
  const { showDashboard, requests } = setup({ contextDelayMs: 10, describe: false });
  const dashboard = await showDashboard();
  dashboard.settings.onStateChange(dashboard.state);
  await sleep(30);
  assert.equal(requests('ui/update-model-context').length, 0);
});

test('the size of the interface is reported to the client when it changes', async () => {
  const frames = [];
  const observers = [];
  const root = { style: {}, getBoundingClientRect: () => ({ height: 420.3 }) };
  // A second interface, in a window that has a document
  const app = setup();
  app.app.destroy();
  const { container, win } = app;
  Object.assign(win, {
    requestAnimationFrame: (callback) => frames.push(callback),
    ResizeObserver: class {
      constructor(callback) { observers.push(callback); }
      observe() {}
    },
  });
  container.ownerDocument.documentElement = root;
  container.ownerDocument.body = {};
  startMcpApp({ container, win, embed: () => ({}) });
  const init = app.posted.at(-1).message;
  app.answer(init, { hostContext: {} });
  await sleep(0);
  observers[0]();
  observers[0]();
  frames.splice(0).forEach((callback) => callback());
  const sizes = app.posted.map(({ message }) => message).filter((message) => message.method === 'ui/notifications/size-changed');
  assert.deepEqual(sizes.map((message) => message.params), [{ width: 700, height: 421 }]);
});

test('hostStyles: only values that cannot end the rule', () => {
  assert.equal(hostStyles({}), '');
  assert.equal(hostStyles({ styles: { variables: { '--color-background-primary': 'red; } body { display: none' } } }), '');
  assert.equal(hostStyles({ styles: { variables: { '--color-text-primary': '</style><script>' } } }), '');
  assert.equal(hostStyles({ styles: { variables: { '--color-text-primary': 'url(x) /* y' } } }), '');
  assert.equal(hostStyles({ styles: { variables: { '--color-text-primary': 'x'.repeat(301) } } }), '');
  assert.match(hostStyles({ styles: { variables: { '--color-text-danger': 'oklch(60% 0.2 25)', '--color-unknown': 'red' } } }), /\{ --bic-error: oklch\(60% 0\.2 25\); \}$/m);
});

test('showMcpDashboard needs an element', () => {
  assert.throws(() => showMcpDashboard(null), /needs the element/);
});

test('mcpAppResource: the page of the interface, and the origins it may load from', () => {
  const resource = mcpAppResource({
    script: HOST_SCRIPT,
    resources: ['https://cdn.jsdelivr.net/npm/daisyui@5.8.3/daisyui.css', 'https://assets.example.com/brand.css'],
    css: '</script><script>alert(1)</script>',
  });
  assert.equal(resource.uri, 'ui://bi-components/dashboard.html');
  assert.equal(resource.mimeType, MCP_APP_MIME_TYPE);
  assert.equal(MCP_APP_MIME_TYPE, 'text/html;profile=mcp-app');
  assert.deepEqual(resource._meta, { ui: { csp: { resourceDomains: ['https://cdn.jsdelivr.net', 'https://assets.example.com'] }, prefersBorder: false } });
  assert.match(resource.text, /^<!doctype html>/);
  assert.match(resource.text, new RegExp(`import \\{ showMcpDashboard \\} from "${HOST_SCRIPT.replace(/[./]/g, '\\$&')}";`));
  // Nothing given can close the <script>
  assert.equal(resource.text.match(/<\/script>/g).length, 1);
  assert.match(resource.text, /\\u003c\/script>\\u003cscript>alert\(1\)\\u003c\/script>/);
  assert.equal(mcpAppResource({ script: HOST_SCRIPT, uri: 'ui://sales/dashboard' }).uri, 'ui://sales/dashboard');
  assert.equal(mcpAppResource({ script: HOST_SCRIPT, domain: 'https://dashboards.example.com' })._meta.ui.domain, 'https://dashboards.example.com');
});

test('mcpAppResource refuses what the client could not load', () => {
  assert.throws(() => mcpAppResource(), /needs script/);
  assert.throws(() => mcpAppResource({ script: 'https://cdn.jsdelivr.net/npm/bi-components@1.11.0/dist/' }), /needs script/);
  assert.throws(() => mcpAppResource({ script: '/dist/bi-components-host.js' }), /must be a full address/);
  assert.throws(() => mcpAppResource({ script: 'file:///dist/bi-components-host.js' }), /http\(s\) address/);
  assert.throws(() => mcpAppResource({ script: HOST_SCRIPT, resources: 'x.css' }), /list of addresses/);
  assert.throws(() => mcpAppResource({ script: HOST_SCRIPT, resources: ['data:text/css,x'] }), /http\(s\) address/);
  assert.throws(() => mcpAppResource({ script: HOST_SCRIPT, uri: 'https://example.com/ui' }), /starts with ui:\/\//);
});
