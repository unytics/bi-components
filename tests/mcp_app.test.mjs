import test from 'node:test';
import assert from 'node:assert/strict';
import { startMcpApp, showMcpDashboard, hostStyles, componentsFor, NO_ENGINE } from '../src/mcp_app.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
  async function showDashboard(html = '<bar-chart></bar-chart>', hostContext, version) {
    await initialize(hostContext);
    notify('ui/notifications/tool-input', { arguments: { html: '<p>raw</p>' } });
    notify('ui/notifications/tool-result', { content: [{ type: 'text', text: 'Dashboard shown' }], structuredContent: { html, ...(version ? { version } : {}) } });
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

test('hostStyles: false keeps the look of the library and of its resources; the theme of the client still applies', async () => {
  const resources = ['https://mcp.example.com/mcp/static/fonts/inter.css', 'https://mcp.example.com/mcp/static/fonts/inter-latin-wght-normal.woff2'];
  const { showDashboard } = setup({ resources, hostStyles: false });
  const { settings } = await showDashboard('<bar-chart measure="sum(revenue)"></bar-chart>', {
    theme: 'dark', styles: { variables: { '--color-background-primary': '#171717', '--font-sans': 'Anthropic Sans, sans-serif' } },
  });
  assert.equal(settings.css, '');
  assert.equal(settings.theme, 'dark');
  assert.deepEqual(settings.resources, resources);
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

test('no query leaves the conversation: a tag that cites no result of query_data gets a message, and no tool is called', async () => {
  const { showDashboard, requests } = setup();
  const { settings } = await showDashboard('<bar-chart measure="revenue" by="region"></bar-chart>');
  await assert.rejects(settings.resolveQuery({ mode: 'semantic', measures: ['revenue'], dimensions: ['region'] }), (error) => {
    assert.equal(error.message, NO_ENGINE);
    assert.match(error.message, /results of query_data only/);
    return true;
  });
  await sleep(30);
  assert.deepEqual(requests('tools/call'), []);
  // The selection is never told to the model: frozen figures do not change
  assert.equal(settings.onStateChange, undefined);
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


test('componentsFor: the version a result was checked with, from jsDelivr; the files of the server otherwise', () => {
  const components = 'https://example.com/mcp/static/bi-components.js';
  assert.equal(componentsFor('1.11.0', { components, own: '1.12.0' }), 'https://cdn.jsdelivr.net/npm/bi-components@1.11.0/dist/bi-components.js');
  assert.equal(componentsFor('1.12.0-rc.1', { components }), 'https://cdn.jsdelivr.net/npm/bi-components@1.12.0-rc.1/dist/bi-components.js');
  assert.equal(componentsFor('1.12.0', { components, own: '1.12.0' }), components);
  for (const version of [undefined, null, '', '1', 'latest', '1.11.0/../../evil', '1.11.0"><script>', 11]) {
    assert.equal(componentsFor(version, { components, own: '1.12.0' }), components, String(version));
  }
});

test('a result of another version is shown with that version; of none or of the server, with its files; the frame changes with the version', async () => {
  const probed = [];
  const { showDashboard, notify, embedded } = setup({ version: '1.12.0', probe: async (url) => { probed.push(url); return true; } });
  const first = await showDashboard('<bar-chart></bar-chart>', undefined, '1.11.0');
  assert.equal(first.settings.components, 'https://cdn.jsdelivr.net/npm/bi-components@1.11.0/dist/bi-components.js');
  assert.deepEqual(probed, ['https://cdn.jsdelivr.net/npm/bi-components@1.11.0/dist/bi-components.js']);
  notify('ui/notifications/tool-result', { structuredContent: { html: '<line-chart></line-chart>', version: '1.12.0' } });
  await sleep(0);
  assert.equal(first.destroyed, true);
  assert.equal(embedded[1].settings.components, 'https://example.com/bi-components.js');
  notify('ui/notifications/tool-result', { structuredContent: { html: '<pie-chart></pie-chart>' } });
  await sleep(0);
  assert.equal(embedded.length, 2);
  assert.deepEqual(embedded[1].loads, ['<pie-chart></pie-chart>']);
  assert.equal(probed.length, 1);
});

test('a version jsDelivr cannot give (not published, offline): the files of the server', async () => {
  const { showDashboard } = setup({ version: '1.12.0', probe: async () => false });
  const dashboard = await showDashboard('<bar-chart></bar-chart>', undefined, '9.9.9');
  assert.equal(dashboard.settings.components, 'https://example.com/bi-components.js');
});
