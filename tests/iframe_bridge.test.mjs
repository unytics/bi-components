import test from 'node:test';
import assert from 'node:assert/strict';
import { createIframeBridge } from '../src/connectors/iframe-bridge.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A fake iframe window: records what is posted to the Host and lets the test answer.
function setup({ sync = true } = {}) {
  const listeners = {};
  const posted = [];
  const host = { postMessage: (message, target) => posted.push({ ...message, target }) };
  const win = {
    parent: host,
    addEventListener: (type, callback) => (listeners[type] ||= []).push(callback),
    setTimeout(callback, ms) {
      const timer = setTimeout(callback, ms);
      return ms >= 1000 ? timer.unref() : timer;  // do not keep the test process alive for long safety timers
    },
    clearTimeout,
  };
  const dashboard = createIframeBridge(win);
  const receive = (data, source = host) => listeners.message.forEach((callback) => callback({ source, data: data && typeof data === 'object' && !('contract' in data) ? { contract: 2, ...data } : data }));
  const requests = () => posted.filter((message) => message.type === 'QUERY_REQ');
  if (sync) {
    receive({ type: 'STATE_SYNC', payload: { filters: {}, dateRange: ['2026-01-01', '2026-11-30'], options: {}, variables: {}, theme: { mode: 'light' } } });
  }
  return { dashboard, posted, receive, requests, listeners };
}

const card = (measure, extra = {}) => ({
  mode: 'semantic', measures: [measure], dimensions: null, attributes: null, date_granularity: null,
  date_range: ['2026-01-01', '2026-11-30'], filters: null, period_comparison_method: 'yoy', ...extra,
});

test('announces itself and waits for the first STATE_SYNC before querying', async () => {
  const { dashboard, posted, receive, requests } = setup({ sync: false });
  assert.deepEqual(posted[0], { contract: 2, type: 'BRIDGE_READY', target: '*' });
  const pending = dashboard.query({ mode: 'semantic', measures: ['revenue'], dimensions: ['region'] });
  await sleep(5);
  assert.equal(requests().length, 0);
  receive({ type: 'STATE_SYNC', payload: { filters: { channel: 'Web' }, dateRange: null, options: {}, variables: { profile: 'idf' }, theme: { mode: 'dark' } } });
  await sleep(5);
  assert.equal(requests().length, 1);
  assert.deepEqual(requests()[0].spec.filters, { channel: 'Web' });  // global state filled in for custom scripts
  assert.equal(dashboard.variables.profile, 'idf');
  assert.equal(dashboard.theme.mode, 'dark');
  receive({ type: 'QUERY_RES', reqId: requests()[0].reqId, columns: [{ name: 'region' }, { name: 'revenue' }], rows: [{ region: 'Bretagne', revenue: 1 }], meta: {} });
  assert.deepEqual((await pending).rows, [{ region: 'Bretagne', revenue: 1 }]);
});

test('score cards sharing the same context are batched into one QUERY_REQ', async () => {
  const { dashboard, receive, requests } = setup();
  const results = Promise.all([
    dashboard.query(card('revenue')),
    dashboard.query(card('gross_margin')),
    dashboard.query(card('margin_rate')),
    dashboard.query(card('revenue', { params: { scope: 'like_for_like' } })),  // other context: separate request
    dashboard.query(card('revenue', { dimensions: ['region'] })),           // has dimensions: never batched
  ]);
  await sleep(40);
  const sent = requests();
  assert.equal(sent.length, 3);
  const batch = sent.find((request) => request.batched === 3);
  assert.deepEqual(batch.spec.measures, ['revenue', 'gross_margin', 'margin_rate']);
  assert.equal(batch.spec.period_comparison_method, 'yoy');
  // The columns of a comparison say whose they are by `of`, whatever their names: a server may name them its way
  const batchColumns = [
    { name: 'revenue', format: 'eur' }, { name: 'revenue_prev', role: 'previous', of: 'revenue' },
    { name: 'gross_margin', format: 'eur' }, { name: 'last_year_margin', role: 'previous', of: 'gross_margin' },
    { name: 'margin_rate', format: 'pct', variation: 'absolute' }, { name: 'margin_rate_prev', role: 'previous', of: 'margin_rate' },
    { name: 'rate_change', role: 'variation', of: 'margin_rate' },
  ];
  for (const request of sent) {
    const answer = request.spec.dimensions
      ? { columns: [{ name: 'region' }, { name: 'revenue', format: 'eur' }], rows: [{ region: 'Bretagne', revenue: 5 }] }
      : { columns: batchColumns, rows: [{ revenue: 100, revenue_prev: 80, gross_margin: 40, last_year_margin: 50, margin_rate: 0.4, margin_rate_prev: 0.5, rate_change: -0.1 }] };
    receive({ type: 'QUERY_RES', reqId: request.reqId, ...answer, meta: { sql: 'select' } });
  }
  const [ca, marge, taux, constant, byRegion] = await results;
  // Each caller only gets its own measure, and the columns whose `of` is that measure
  assert.deepEqual(ca.rows, [{ revenue: 100, revenue_prev: 80 }]);
  assert.deepEqual(ca.columns, [{ name: 'revenue', format: 'eur' }, { name: 'revenue_prev', role: 'previous', of: 'revenue' }]);
  assert.deepEqual(ca.meta, { sql: 'select' });
  assert.deepEqual(marge.rows, [{ gross_margin: 40, last_year_margin: 50 }]);
  assert.deepEqual(marge.columns.map((column) => column.name), ['gross_margin', 'last_year_margin']);
  assert.deepEqual(taux.rows, [{ margin_rate: 0.4, margin_rate_prev: 0.5, rate_change: -0.1 }]);
  assert.deepEqual(taux.columns, batchColumns.slice(4));
  assert.deepEqual(constant.rows, [{ revenue: 100, revenue_prev: 80 }]);
  assert.deepEqual(byRegion.rows, [{ region: 'Bretagne', revenue: 5 }]);
  assert.deepEqual(byRegion.columns, [{ name: 'region' }, { name: 'revenue', format: 'eur' }]);
});

test('batching compares the whole query except its measures, unknown fields included', async () => {
  const { dashboard, requests } = setup();
  const silent = (promise) => promise.catch(() => {});
  silent(dashboard.query(card('revenue', { params: { scope: 'like_for_like' } })));
  silent(dashboard.query(card('gross_margin', { params: { scope: 'like_for_like' } })));
  silent(dashboard.query(card('margin_rate', { params: { scope: 'all' } })));           // differs on a field the library does not know
  silent(dashboard.query(card('sales_count', { sort_by: 'sales_count', limit: 1, params: { scope: 'all' } })));  // sort / limit do not matter
  await sleep(40);
  const sent = requests().map((request) => [request.spec.measures, request.spec.params.scope]);
  assert.deepEqual(sent, [[['revenue', 'gross_margin'], 'like_for_like'], [['margin_rate', 'sales_count'], 'all']]);
});

test('queries sent in different ticks are not merged', async () => {
  const { dashboard, requests } = setup();
  dashboard.query(card('revenue')).catch(() => {});
  await sleep(40);
  dashboard.query(card('gross_margin')).catch(() => {});
  await sleep(40);
  assert.deepEqual(requests().map((request) => request.spec.measures), [['revenue'], ['gross_margin']]);
});

test('a newer query of the same component replaces the previous one', async () => {
  const { dashboard, receive, requests } = setup();
  const spec = { mode: 'semantic', measures: ['revenue'], dimensions: ['region'] };
  const first = dashboard.query(spec, { key: 'chart-1' });
  await sleep(5);
  const second = dashboard.query({ ...spec, filters: { channel: 'Web' } }, { key: 'chart-1' });
  await assert.rejects(first, { name: 'AbortError' });
  await sleep(5);
  const [stale, fresh] = requests();
  receive({ type: 'QUERY_RES', reqId: stale.reqId, columns: [{ name: 'region' }, { name: 'revenue' }], rows: [{ region: 'stale', revenue: 0 }], meta: {} });  // ignored
  receive({ type: 'QUERY_RES', reqId: fresh.reqId, columns: [{ name: 'region' }, { name: 'revenue' }], rows: [{ region: 'fresh', revenue: 1 }], meta: {} });
  assert.deepEqual((await second).rows, [{ region: 'fresh', revenue: 1 }]);
});

test('errors and timeouts reject the promise', async () => {
  const { dashboard, receive, requests } = setup();
  const refused = dashboard.query({ mode: 'table', table: 'sales', measures: ['sum(x)'], dimensions: [] });
  await sleep(5);
  receive({ type: 'QUERY_RES', reqId: requests()[0].reqId, error: 'Table mode is disabled' });
  await assert.rejects(refused, /Table mode is disabled/);
  await assert.rejects(dashboard.query({ mode: 'semantic', measures: ['revenue'], dimensions: ['region'] }, { timeoutMs: 20 }), /No answer after 0.02 s/);
});

test('messages from another window are ignored', async () => {
  const { dashboard, receive, requests } = setup();
  const pending = dashboard.query({ mode: 'semantic', measures: ['revenue'], dimensions: ['region'] }, { timeoutMs: 60 });
  await sleep(5);
  receive({ type: 'QUERY_RES', reqId: requests()[0].reqId, columns: [{ name: 'forged' }], rows: [{ forged: true }], meta: {} }, { postMessage() {} });
  receive({ type: 'STATE_SYNC', payload: { variables: { admin: true } } }, { postMessage() {} });
  assert.equal(dashboard.variables.admin, undefined);
  await assert.rejects(pending, /No answer after/);
});

test('contract: every message and query says it; a Host of another contract, or of none, is not read', async () => {
  const { dashboard, posted, receive, requests } = setup();
  const message = 'The engine answered contract 3, this page reads contract 2: update the engine or the version of BI Components on the page.';
  const first = dashboard.query({ mode: 'semantic', measures: ['revenue'], dimensions: ['region'] });
  const second = dashboard.query({ mode: 'semantic', measures: ['orders'], dimensions: ['region'] });
  const third = dashboard.query({ mode: 'semantic', measures: ['units'], dimensions: ['region'] });
  await sleep(5);
  assert.ok(posted.every((one) => one.contract === 2));
  assert.ok(requests().every((request) => request.spec.contract === 2));
  const [a, b, c] = requests();
  receive({ contract: 3, type: 'QUERY_RES', reqId: a.reqId, rows: [{ revenue: 1 }], meta: {} });
  receive({ contract: undefined, type: 'QUERY_RES', reqId: b.reqId, rows: [{ orders: 1 }], meta: {} });
  receive({ type: 'QUERY_RES', reqId: c.reqId, columns: [{ name: 'region' }, { name: 'units' }], rows: [{ region: 'Bretagne', units: 1 }], meta: {} });
  await assert.rejects(first, { message });
  await assert.rejects(second, { message: message.replace('contract 3', 'contract none') });
  assert.deepEqual(await third, { contract: 2, columns: [{ name: 'region' }, { name: 'units' }], rows: [{ region: 'Bretagne', units: 1 }], meta: {} });
  // Any other message of another contract is ignored
  receive({ contract: 3, type: 'STATE_SYNC', payload: { variables: { admin: true } } });
  assert.equal(dashboard.variables.admin, undefined);
});

test('user interactions are sent to the Host as FILTER_SET, Host pushes are not echoed', () => {
  const { dashboard, posted, receive } = setup();
  let notifications = 0;
  dashboard.subscribe(() => notifications++);
  dashboard.filters.toggle('region', 'Bretagne');
  dashboard.filters.toggle('region', 'Occitanie', { multi: true });
  const sets = posted.filter((message) => message.type === 'FILTER_SET');
  assert.equal(sets.length, 2);
  assert.deepEqual(sets[1], { contract: 2, type: 'FILTER_SET', filters: { region: ['Bretagne', 'Occitanie'] }, dateRange: ['2026-01-01', '2026-11-30'], options: {}, view: {}, target: '*' });
  receive({ type: 'STATE_SYNC', payload: { filters: {}, theme: { mode: 'dark' } } });
  assert.equal(posted.filter((message) => message.type === 'FILTER_SET').length, 2);
  assert.equal(notifications, 4);
  dashboard.ready();
  assert.equal(posted.at(-1).type, 'DASHBOARD_READY');
});

test('runtime errors are reported to the Host', () => {
  const { posted, listeners } = setup();
  listeners.error[0]({ message: 'boom', lineno: 12, error: new Error('boom') });
  listeners.unhandledrejection[0]({ reason: new Error('async boom') });
  const errors = posted.filter((message) => message.type === 'RUNTIME_ERROR');
  assert.equal(errors[0].message, 'boom');
  assert.equal(errors[0].line, 12);
  assert.match(errors[0].stack, /boom/);
  assert.equal(errors[1].message, 'async boom');
});

test('download: offered only when the Host says it takes them, and sent as DOWNLOAD_REQ', async () => {
  const { dashboard, posted, receive } = setup();
  // The Host of setup() says nothing about downloads: no method, so no button in the components
  assert.equal(dashboard.download, undefined);
  for (const capabilities of [undefined, null, {}, { downloads: false }, { downloads: 'true' }, { downloads: 1 }]) {
    receive({ type: 'STATE_SYNC', payload: { filters: {}, capabilities } });
    assert.equal(dashboard.download, undefined, JSON.stringify(capabilities));
  }
  // Only the Host can say so
  receive({ type: 'STATE_SYNC', payload: { capabilities: { downloads: true } } }, { postMessage() {} });
  assert.equal(dashboard.download, undefined);

  const changes = [];
  dashboard.subscribe((change) => changes.push(change.type));
  receive({ type: 'STATE_SYNC', payload: { filters: {}, capabilities: { downloads: true } } });
  receive({ type: 'STATE_SYNC', payload: { filters: {}, capabilities: { downloads: true } } });
  assert.deepEqual(changes, ['capabilities']);  // once: the components show their button
  await dashboard.download({ name: 'revenue.csv', type: 'text/csv', content: 'a,b\r\n', other: 'not sent' });
  assert.deepEqual(posted.at(-1), { contract: 2, type: 'DOWNLOAD_REQ', file: { name: 'revenue.csv', type: 'text/csv', content: 'a,b\r\n' }, target: '*' });
  // `capabilities` is not a part of the state of the dashboard
  assert.equal(dashboard.variables.capabilities, undefined);

  // A Host that stops taking them
  receive({ type: 'STATE_SYNC', payload: { filters: {} } });
  assert.equal(dashboard.download, undefined);
  assert.deepEqual(changes, ['capabilities', 'capabilities']);
});

test('print: the frame answers PRINT_REQ with a copy of its page, only for a Host that prints', async () => {
  const listeners = {};
  const posted = [];
  const host = { postMessage: (message) => posted.push(message) };
  // A page with a heading, a script and a component that gives its own copy
  const component = { nodeType: 1, localName: 'bar-chart', print_html: () => '<div class="bic-print"><svg></svg></div>' };
  const heading = { nodeType: 1, localName: 'h1', attributes: [{ name: 'class', value: 'big "one"' }], childNodes: [{ nodeType: 3, data: 'Sales & <margin>' }] };
  const script = { nodeType: 1, localName: 'script', attributes: [], childNodes: [{ nodeType: 3, data: 'alert(1)' }] };
  let loading = true;
  const document = {
    querySelector: () => (loading ? {} : null),
    head: { querySelectorAll: () => [{ textContent: ':root { --bic-bg: #fff; }' }] },
    body: { childNodes: [heading, script, component] },
  };
  const win = { parent: host, document, addEventListener: (type, callback) => (listeners[type] ||= []).push(callback), setTimeout, clearTimeout };
  createIframeBridge(win);
  const receive = (data, source = host) => listeners.message.forEach((callback) => callback({ source, data: data && typeof data === 'object' && !('contract' in data) ? { contract: 2, ...data } : data }));
  const prints = () => posted.filter((message) => message.type === 'PRINT_RES');

  receive({ type: 'STATE_SYNC', payload: { theme: { mode: 'light' } } });
  receive({ type: 'PRINT_REQ', reqId: 'p1' });
  await sleep(100);
  assert.deepEqual(prints(), [], 'no copy for a Host that did not say it prints');

  receive({ type: 'STATE_SYNC', payload: { capabilities: { print: true } } });
  receive({ type: 'PRINT_REQ', reqId: 'p2' }, { postMessage() {} });  // not the Host
  receive({ type: 'PRINT_REQ', reqId: 'p3' });
  await sleep(100);
  assert.deepEqual(prints(), [], 'the copy waits for the components still loading');
  loading = false;
  await sleep(100);
  assert.deepEqual(prints(), [{
    contract: 2,
    type: 'PRINT_RES',
    reqId: 'p3',
    html: '<style>:root { --bic-bg: #fff; }</style>\n<h1 class="big &quot;one&quot;">Sales &amp; &lt;margin&gt;</h1><div class="bic-print"><svg></svg></div>',
  }]);
});

test('SIZE: the height of the content, measured with height: max-content, sent when it changes', () => {
  const posted = [];
  const observers = [];
  let content = 640.2;
  const root = {
    style: { height: '100%' },
    getBoundingClientRect: () => ({ height: root.style.height === 'max-content' ? content : 300 }),
  };
  const frames = [];
  const win = {
    parent: { postMessage: (message) => posted.push(message) },
    document: { documentElement: root, body: {} },
    addEventListener() {},
    setTimeout: (callback, ms) => setTimeout(callback, ms).unref(),
    clearTimeout,
    requestAnimationFrame: (callback) => frames.push(callback),
    ResizeObserver: class {
      constructor(callback) { this.callback = callback; this.targets = []; observers.push(this); }
      observe(target) { this.targets.push(target); }
    },
  };
  createIframeBridge(win);
  assert.deepEqual(observers[0].targets, [root, win.document.body]);
  const sizes = () => posted.filter((message) => message.type === 'SIZE');
  // Several changes before the next frame drawn: one measure
  observers[0].callback();
  observers[0].callback();
  assert.equal(frames.length, 1);
  frames.shift()();
  assert.deepEqual(sizes(), [{ contract: 2, type: 'SIZE', height: 641 }]);
  assert.equal(root.style.height, '100%');  // put back
  // The same height again: nothing sent
  observers[0].callback();
  frames.shift()();
  assert.equal(sizes().length, 1);
  content = 200;
  observers[0].callback();
  frames.shift()();
  assert.deepEqual(sizes().at(-1), { contract: 2, type: 'SIZE', height: 200 });
});

test('copy: offered only when the Host says it copies, sent as COPY_REQ, resolved with its answer', async () => {
  const { dashboard, posted, receive } = setup();
  assert.equal(dashboard.copy, undefined);
  for (const capabilities of [undefined, {}, { copy: false }, { copy: 'true' }, { downloads: true, links: true }]) {
    receive({ type: 'STATE_SYNC', payload: { filters: {}, capabilities } });
    assert.equal(dashboard.copy, undefined, JSON.stringify(capabilities));
  }
  receive({ type: 'STATE_SYNC', payload: { capabilities: { copy: true } } }, { postMessage() {} });
  assert.equal(dashboard.copy, undefined);
  receive({ type: 'STATE_SYNC', payload: { filters: {}, capabilities: { copy: true } } });
  assert.equal(typeof dashboard.copy, 'function');
  const first = dashboard.copy('{"blocks":[]}');
  const request = posted.at(-1);
  assert.equal(request.type, 'COPY_REQ');
  assert.equal(request.text, '{"blocks":[]}');
  // Another window cannot answer for the Host
  receive({ type: 'COPY_RES', reqId: request.reqId, ok: true }, { postMessage() {} });
  receive({ type: 'COPY_RES', reqId: request.reqId, ok: 'yes' });
  assert.equal(await first, false);  // only true is a copy
  const second = dashboard.copy('[]');
  receive({ type: 'COPY_RES', reqId: posted.at(-1).reqId, ok: true });
  assert.equal(await second, true);
  assert.notEqual(posted.at(-1).reqId, request.reqId);
  receive({ type: 'STATE_SYNC', payload: { filters: {}, capabilities: {} } });
  assert.equal(dashboard.copy, undefined);
});

test('no sendOutput: the frame never asks the Host to send, whatever the Host says it does', () => {
  const { dashboard, receive } = setup();
  for (const capabilities of [undefined, {}, { send: true }, { webhooks: ['slack'] }]) {
    receive({ type: 'STATE_SYNC', payload: { filters: {}, capabilities } });
    assert.equal(dashboard.sendOutput, undefined, JSON.stringify(capabilities));
    assert.equal(dashboard.sendWebhook, undefined, JSON.stringify(capabilities));
  }
});

test('open: offered only when the Host says it takes links, and sent as OPEN_REQ', async () => {
  const { dashboard, posted, receive } = setup();
  // Without it, a table draws its links as text
  assert.equal(dashboard.open, undefined);
  for (const capabilities of [undefined, null, {}, { links: false }, { links: 'true' }, { links: ['https://shop.example.com/'] }, { downloads: true }]) {
    receive({ type: 'STATE_SYNC', payload: { filters: {}, capabilities } });
    assert.equal(dashboard.open, undefined, JSON.stringify(capabilities));
  }
  // Only the Host can say so
  receive({ type: 'STATE_SYNC', payload: { capabilities: { links: true } } }, { postMessage() {} });
  assert.equal(dashboard.open, undefined);

  const changes = [];
  dashboard.subscribe((change) => changes.push(change.type));
  receive({ type: 'STATE_SYNC', payload: { filters: {}, capabilities: { links: true } } });
  receive({ type: 'STATE_SYNC', payload: { filters: {}, capabilities: { links: true } } });
  assert.deepEqual(changes, ['capabilities']);  // once: the tables draw their links
  assert.equal(dashboard.download, undefined);
  await dashboard.open('https://shop.example.com/stores/M001');
  assert.deepEqual(posted.at(-1), { contract: 2, type: 'OPEN_REQ', url: 'https://shop.example.com/stores/M001', target: '*' });
  // Whatever it is given, a text crosses the frame: the Host checks it
  await dashboard.open({ toString: () => 'javascript:alert(1)' });
  assert.deepEqual(posted.at(-1), { contract: 2, type: 'OPEN_REQ', url: 'javascript:alert(1)', target: '*' });

  receive({ type: 'STATE_SYNC', payload: { filters: {}, capabilities: { downloads: true } } });
  assert.equal(dashboard.open, undefined);
  assert.equal(typeof dashboard.download, 'function');
  assert.deepEqual(changes, ['capabilities', 'capabilities']);
});

test('a STATE_SYNC with a key of another version is not read, and the frame says so to the Host', () => {
  const { dashboard, posted, receive } = setup();
  const errors = [];
  const original = console.error;
  console.error = (message) => errors.push(message);
  try {
    receive({ type: 'STATE_SYNC', payload: { filters: { region: ['West'] }, variables: { admin: true }, layout: 'wide' } });
  }
  finally {
    console.error = original;
  }
  assert.equal(dashboard.variables.admin, undefined);
  const message = 'STATE_SYNC has "layout", which this version of BI Components does not read: the Host and the dashboard frame load different versions of it. Load the same version in both.';
  assert.deepEqual(errors, [message]);
  assert.deepEqual(posted.filter((one) => one.type === 'RUNTIME_ERROR').map((one) => one.message), [message]);
  receive({ type: 'STATE_SYNC', payload: { variables: { admin: true }, view: { tab: 'b' }, capabilities: { later: true } } });
  assert.equal(dashboard.variables.admin, true);
});

test('Ctrl+B goes to a Host that takes it, and no other key', () => {
  const { posted, receive, listeners } = setup();
  const press = (keys) => {
    let prevented = false;
    listeners.keydown.forEach((callback) => callback({ key: 'b', ctrlKey: true, target: {}, preventDefault() { prevented = true; }, ...keys }));
    return prevented;
  };
  const sent = () => posted.filter((message) => message.type === 'SIDEBAR_KEY').length;
  assert.deepEqual([press({}), sent()], [false, 0]);   // a Host that did not ask: the frame keeps the key
  receive({ type: 'STATE_SYNC', payload: { filters: {}, capabilities: { sidebarKey: true } } });
  assert.deepEqual([press({}), sent()], [true, 1]);
  for (const other of [{ key: 'c' }, { ctrlKey: false }, { shiftKey: true }, { altKey: true }, { metaKey: true }, { target: { isContentEditable: true } }, { defaultPrevented: true }]) {
    assert.deepEqual([press(other), sent()], [false, 1], JSON.stringify(other));
  }
  assert.deepEqual([press({ repeat: true }), sent()], [true, 1]);
});
