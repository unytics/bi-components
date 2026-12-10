// Frozen figures (table="q_..."): what the base component of every chart and table reads to stay inert. The clicks
// themselves are checked in a browser (tests/e2e/run.mjs, "frozen figures").
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.HTMLElement ??= class {};
const { ChartElement } = await import('../src/components/base_chart.js');
const { createDashboard } = await import('../src/dashboard.js');

// A component with these attributes, on a dashboard, without a DOM
function component(attributes, dashboard) {
  const element = Object.create(ChartElement.prototype);
  element.getAttribute = (name) => (Object.hasOwn(attributes, name) ? attributes[name] : null);
  Object.defineProperty(element, 'attributes', { value: Object.entries(attributes).map(([name, value]) => ({ name, value })) });
  element.dashboard = dashboard;
  return element;
}

test('frozen: a component that reads a result of query_data', () => {
  const { dashboard } = createDashboard({ query: async () => ({ rows: [] }) });
  assert.equal(component({ table: 'q_1a2b3c4d', by: 'country', measure: 'revenue' }, dashboard).frozen, true);
  assert.equal(component({ table: ' q_1a2b3c4d ', by: 'country', measure: 'revenue' }, dashboard).frozen, true);
  assert.equal(component({ table: 'orders', by: 'country', measure: 'sum(revenue)' }, dashboard).frozen, false);
  assert.equal(component({ by: 'country', measure: 'revenue' }, dashboard).frozen, false);
});

test('frozen: no selection is highlighted, even from a filter set by another component', () => {
  const { dashboard } = createDashboard({ query: async () => ({ rows: [] }) });
  dashboard.filters.toggle('country', 'Italy');
  const frozen = component({ table: 'q_1a2b3c4d', by: 'country', measure: 'revenue' }, dashboard);
  const live = component({ table: 'orders', by: 'country', measure: 'sum(revenue)' }, dashboard);
  assert.deepEqual(frozen.selected_values('country'), []);
  assert.deepEqual(live.selected_values('country'), ['Italy']);
  // A condition on the dimension (a range) selects no value
  dashboard.filters.set('country', { contains: 'It' });
  assert.deepEqual(live.selected_values('country'), []);
});

test('frozen: the filters and the period of the page are not in its query; a live one takes them', () => {
  const { dashboard } = createDashboard({ query: async () => ({ rows: [] }) });
  dashboard.filters.toggle('channel', 'Web');
  dashboard.filters.setDateRange(['2026-01-01', '2026-06-30']);
  const frozen = component({ table: 'q_1a2b3c4d', by: 'country', measure: 'revenue' }, dashboard).build_spec();
  const live = component({ table: 'orders', by: 'country', measure: 'sum(revenue)' }, dashboard).build_spec();
  assert.deepEqual(frozen.filters ?? {}, {});
  assert.equal(frozen.date_range ?? null, null);
  assert.deepEqual(live.filters, { channel: 'Web' });
  assert.deepEqual(live.date_range, ['2026-01-01', '2026-06-30']);
});

test('frozen: a change of the filters draws nothing again; other changes do', () => {
  const { dashboard } = createDashboard({ query: async () => ({ rows: [] }) });
  const renders = [];
  const frozen = component({ table: 'q_1a2b3c4d', by: 'country', measure: 'revenue' }, dashboard);
  frozen.render = (options) => renders.push(['frozen', options]);
  const live = component({ table: 'orders', by: 'country', measure: 'sum(revenue)' }, dashboard);
  live.render = (options) => renders.push(['live', options]);
  for (const type of ['filters', 'dateRange']) {
    frozen.on_change({ type });
    live.on_change({ type });
  }
  frozen.on_change({ type: 'options' });
  assert.deepEqual(renders.map(([who]) => who), ['live', 'live', 'frozen']);
});
