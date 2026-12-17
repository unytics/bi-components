// Observability: the events of embedDashboard (`onEvent`) and of a <source-api> page (`bic:event`).
// The cases of describeQuery are shared with python/tests/test_batch.py (tests/fixtures/events.json).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describeQuery, emitEvent } from '../src/events.js';
import { HostBridge, embedDashboard } from '../src/connectors/host-bridge.js';
import { createHttpConnector } from '../src/connectors/http-api.js';

const fixtures = JSON.parse(readFileSync(new URL('./fixtures/events.json', import.meta.url), 'utf8'));
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const ROW_VALUE = 'Store Lyon-Part-Dieu 4 812,50';  // a value that must never be in an event

for (const fixture of fixtures) {
  test(`describeQuery: ${fixture.name}`, () => {
    assert.deepEqual(describeQuery(fixture.spec), fixture.event);
  });
}

// Without `duration_ms` and `time`, which change from run to run
const stable = (events) => events.map(({ time, duration_ms, ...event }) => {
  assert.match(time, ISO);
  if (duration_ms !== undefined) {
    assert.ok(Number.isInteger(duration_ms) && duration_ms >= 0, `duration_ms ${duration_ms}`);
  }
  return event;
});

function setup(options = {}) {
  const sent = [];
  const events = [];
  const frame = { postMessage: (message) => sent.push(message) };
  const bridge = new HostBridge({
    iframe: { contentWindow: frame },
    target: null,
    resolveQuery: async (spec) => {
      if (spec.measures?.includes('margin')) {
        throw new Error('Unknown measures: margin');
      }
      return { contract: 2, columns: [{ name: 'store' }, { name: 'revenue' }], rows: [{ store: ROW_VALUE, revenue: 4812.5 }, { store: 'Store Nice', revenue: 12 }], meta: {} };
    },
    onEvent: (event) => events.push(event),
    dashboardId: 'sales-42',
    ...options,
  });
  const receive = (data) => bridge.handleMessage({ source: frame, data: { contract: 2, ...data }, origin: 'null' });
  return { bridge, sent, events, receive };
}

test('the Host: each query answered or refused, the first figure, the end of the first render', async () => {
  const { events, receive } = setup();
  await receive({ type: 'BRIDGE_READY' });
  await receive({ type: 'QUERY_REQ', reqId: 'q1', spec: { contract: 2, mode: 'semantic', measures: ['revenue'], dimensions: ['store'], filters: { store_code: ['M001'] }, period_comparison_method: 'yoy' } });
  await receive({ type: 'QUERY_REQ', reqId: 'q2', spec: { contract: 2, mode: 'semantic', measures: ['margin'] } });
  await receive({ type: 'QUERY_REQ', reqId: 'q3', spec: { contract: 2, mode: 'sql', query: 'select 1' } });
  await receive({ type: 'QUERY_REQ', reqId: 'q4', spec: { contract: 2, mode: 'semantic', measures: ['revenue'] } });
  await receive({ type: 'DASHBOARD_READY' });
  await receive({ type: 'RUNTIME_ERROR', message: 'x is not defined', line: 12 });
  assert.deepEqual(stable(events), [
    { type: 'query', dashboard: 'sales-42', mode: 'semantic', measures: ['revenue'], dimensions: ['store'], filters: ['store_code'], compare: 'yoy', row_count: 2 },
    { type: 'first_figure', dashboard: 'sales-42' },
    { type: 'query_refused', dashboard: 'sales-42', mode: 'semantic', measures: ['margin'], dimensions: [], refused_by: 'resolveQuery', error: 'Unknown measures: margin' },
    { type: 'query_refused', dashboard: 'sales-42', mode: null, measures: [], dimensions: [], refused_by: 'browser', error: 'Unsupported query mode: sql' },
    { type: 'query', dashboard: 'sales-42', mode: 'semantic', measures: ['revenue'], dimensions: [], row_count: 2 },
    { type: 'ready', dashboard: 'sales-42' },
    { type: 'runtime_error', dashboard: 'sales-42', message: 'x is not defined', line: 12 },
  ]);
  // Names and counts: no row, no value of a filter
  const logged = JSON.stringify(events);
  assert.ok(!logged.includes(ROW_VALUE) && !logged.includes('M001') && !logged.includes('4812'));
  assert.ok(events.filter((event) => event.duration_ms !== undefined).length === 6);
});

test('the Host: too many queries is a refusal of the browser', async () => {
  const { events, receive } = setup({ maxPendingQueries: 0 });
  await receive({ type: 'QUERY_REQ', reqId: 'q1', spec: { contract: 2, mode: 'semantic', measures: ['revenue'] } });
  assert.deepEqual(stable(events), [
    { type: 'query_refused', dashboard: 'sales-42', mode: 'semantic', measures: ['revenue'], dimensions: [], refused_by: 'browser', error: 'Too many queries are running' },
  ]);
});

test('an onEvent that throws or rejects never breaks the dashboard', async () => {
  const errors = [];
  const original = console.error;
  console.error = (...args) => errors.push(args);
  try {
    for (const onEvent of [() => { throw new Error('logger down'); }, async () => { throw new Error('logger down'); }, 'not a function']) {
      const { sent, receive } = setup({ onEvent });
      await receive({ type: 'QUERY_REQ', reqId: 'q1', spec: { contract: 2, mode: 'semantic', measures: ['revenue'] } });
      await receive({ type: 'DASHBOARD_READY' });
      assert.equal(sent.at(-1).rows.length, 2);
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.ok(errors.length >= 2);
  }
  finally {
    console.error = original;
  }
});

test('emitEvent adds the type, the time and the dashboard', () => {
  const events = [];
  emitEvent((event) => events.push(event), undefined, 'validation', { ok: false, errors: ['Unknown measure: margn'] });
  assert.deepEqual(stable(events), [{ type: 'validation', dashboard: null, ok: false, errors: ['Unknown measure: margn'] }]);
});

function fakePage() {
  const listeners = new Set();
  const document = {
    defaultView: { addEventListener: (type, listener) => listeners.add(listener), removeEventListener: (type, listener) => listeners.delete(listener) },
    createElement: (tag) => {
      const attributes = {};
      return {
        tag, attributes, style: {}, srcdoc: '',
        contentWindow: { postMessage: () => {} },
        setAttribute: (name, value) => { attributes[name] = String(value); },
        getAttribute: (name) => attributes[name] ?? null,
        remove: () => {},
        replaceWith(next) { container.children[container.children.indexOf(this)] = next; },
      };
    },
  };
  const container = { ownerDocument: document, children: [], append: (child) => container.children.push(child) };
  const receive = async (message) => {
    for (const listener of [...listeners]) {
      await listener({ source: container.children[0].contentWindow, data: { contract: 2, ...message } });
    }
  };
  return { container, receive };
}

test('embedDashboard: load, an id per dashboard, the events of the application in the same stream', async () => {
  const events = [];
  const { container, receive } = fakePage();
  const dashboard = embedDashboard(container, {
    components: 'https://cdn.example.com/bi-components.js',
    html: '<score-card measure="revenue"></score-card>',
    resolveQuery: async () => ({ contract: 2, columns: [{ name: 'revenue' }], rows: [{ revenue: 1 }] }),
    onEvent: (event) => events.push(event),
    dashboardId: 'first',
  });
  await receive({ type: 'BRIDGE_READY' });
  await receive({ type: 'QUERY_REQ', reqId: 'q1', spec: { contract: 2, mode: 'semantic', measures: ['revenue'] } });
  dashboard.emit('validation', { ok: true, errors: [] });
  dashboard.configure({ dashboardId: 'second' });
  dashboard.load('<bar-chart measure="revenue" by="region"></bar-chart>');
  await receive({ type: 'BRIDGE_READY' });
  await receive({ type: 'QUERY_REQ', reqId: 'q1', spec: { contract: 2, mode: 'semantic', measures: ['revenue'], dimensions: ['region'] } });
  assert.deepEqual(stable(events).map(({ type, dashboard: id }) => `${id}:${type}`), [
    'first:load', 'first:query', 'first:first_figure', 'first:validation',
    'second:load', 'second:query', 'second:first_figure',
  ]);
  assert.equal(events[0].html_length, 43);
});

test('a <source-api> page: each query and the first figure are a bic:event on the document', async () => {
  const events = [];
  const document = { baseURI: 'https://example.com/', dispatchEvent: (event) => events.push(event) };
  const fetch = async (url, init) => {
    const { queries } = JSON.parse(init.body);
    const answers = Object.fromEntries(Object.entries(queries).map(([id, spec]) => [id, spec.measures.includes('margin') ? { contract: 2, error: 'Unknown measures: margin' } : { contract: 2, columns: [{ name: 'revenue' }], rows: [{ revenue: ROW_VALUE }], meta: {} }]));
    return { ok: true, status: 200, json: async () => ({ answers }) };
  };
  const dashboard = createHttpConnector({ url: '/api/queries' }, { win: { setTimeout, clearTimeout, document }, fetch });
  await Promise.allSettled([dashboard.query({ mode: 'semantic', measures: ['revenue'] }), dashboard.query({ mode: 'semantic', measures: ['margin'] })]);
  dashboard.ready();
  assert.ok(events.every((event) => event.type === 'bic:event' || event.type === 'dashboard-rendered'));
  assert.deepEqual(stable(events.filter((event) => event.type === 'bic:event').map((event) => event.detail)), [
    { type: 'query', dashboard: null, mode: 'semantic', measures: ['revenue'], dimensions: [], row_count: 1 },
    { type: 'first_figure', dashboard: null },
    { type: 'query_refused', dashboard: null, mode: 'semantic', measures: ['margin'], dimensions: [], refused_by: 'server', error: 'Unknown measures: margin' },
    { type: 'ready', dashboard: null },
  ]);
  assert.ok(!JSON.stringify(events.map((event) => event.detail)).includes(ROW_VALUE));
});
