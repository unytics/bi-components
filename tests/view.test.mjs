import test from 'node:test';
import assert from 'node:assert/strict';
import { createDashboard } from '../src/dashboard.js';
import { readsView, resolveAttributes, resolveValue, viewNames, viewReference } from '../src/view.js';
import { clearFilters, excludedDimensions, removeFilter, rowState, selectAll, selectionOf, switchMode, toggleValue } from '../src/selection.js';

test('a view reference: $name, $name|fallback, $$ for a plain $', () => {
  assert.deepEqual(viewReference('$measure'), { name: 'measure', fallback: null });
  assert.deepEqual(viewReference('$sort|revenue desc'), { name: 'sort', fallback: 'revenue desc' });
  assert.equal(viewReference('$$100 club'), null);
  assert.equal(viewReference('revenue'), null);
  assert.equal(viewReference('$1abc'), null);
  assert.equal(resolveValue('$$100 club', {}), '$100 club');
  assert.equal(resolveValue('$measure|revenue', {}), 'revenue');
  assert.equal(resolveValue('$measure|revenue', { measure: 'orders' }), 'orders');
  assert.equal(resolveValue('$measure', {}), null);
  // An empty value leaves the attribute out
  assert.equal(resolveValue('$compare|previous', { compare: '' }), null);
  assert.deepEqual(resolveAttributes({ measure: '$m|revenue', by: 'country', compare: '$c' }, {}), { measure: 'revenue', by: 'country' });
  assert.equal(readsView({ by: 'country' }), false);
  assert.deepEqual(viewNames({ measure: '$m|revenue', sort: '$sort' }), ['m', 'sort']);
});

test('the view of a dashboard: set, removed with null, one notification per change', () => {
  const { dashboard } = createDashboard({ query: async () => ({ contract: 2, columns: [], rows: [] }) });
  const changes = [];
  dashboard.subscribe((change) => changes.push(change.type));
  dashboard.filters.setView('measure', 'orders');
  dashboard.filters.setView('measure', 'orders');
  assert.deepEqual(dashboard.filters.getView(), { measure: 'orders' });
  dashboard.filters.setView('measure', null);
  assert.deepEqual(dashboard.filters.getView(), {});
  assert.deepEqual(changes, ['view', 'view']);
});

function withValues(values) {
  const asked = [];
  const { dashboard } = createDashboard({
    query: async (spec) => {
      asked.push(spec);
      return { contract: 2, columns: [{ name: spec.dimensions[0] }], rows: values.map((value) => ({ [spec.dimensions[0]]: value })) };
    },
  });
  return { dashboard, asked };
}

test('a selection: click, Ctrl + click, exclude and back, select all, remove, clear', async () => {
  const { dashboard, asked } = withValues(['FR', 'ES', 'IT', 'DE']);
  const { filters } = dashboard;
  toggleValue(dashboard, 'country', 'FR');
  toggleValue(dashboard, 'country', 'ES');
  assert.deepEqual(filters.get('country'), ['FR', 'ES']);
  toggleValue(dashboard, 'country', 'IT', { only: true });
  assert.equal(filters.get('country'), 'IT');
  // Exclude: the filter holds the values kept, the dimension is named in the view
  await switchMode(dashboard, 'country');
  assert.deepEqual(filters.get('country'), ['FR', 'ES', 'DE']);
  assert.deepEqual(excludedDimensions(filters.getView()), ['country']);
  assert.deepEqual(asked.at(-1).filters, {});
  const selection = selectionOf(filters.getAll(), filters.getView(), 'country');
  assert.equal(selection.mode, 'exclude');
  assert.deepEqual(rowState(selection, 'IT'), { checked: false, excluded: true });
  assert.deepEqual(rowState(selection, 'FR'), { checked: false, excluded: false });
  // In exclude mode, a click takes a value out of the kept ones
  toggleValue(dashboard, 'country', 'DE');
  assert.deepEqual(filters.get('country'), ['FR', 'ES']);
  // Back: the excluded values are checked
  await switchMode(dashboard, 'country');
  assert.deepEqual(filters.get('country'), ['IT', 'DE']);
  assert.deepEqual(filters.getView(), {});
  selectAll(dashboard, 'country', ['FR']);
  assert.deepEqual(filters.get('country'), ['IT', 'DE', 'FR']);
  removeFilter(dashboard, 'country');
  assert.equal(filters.get('country'), undefined);
  filters.set('channel', 'Web');
  filters.setView('exclude', 'channel');
  clearFilters(dashboard);
  assert.deepEqual([filters.getAll(), filters.getView()], [{}, {}]);
});

test('an exclusion needs at most MAX_VALUES values: it is written as the values kept', async () => {
  const { dashboard } = withValues(Array.from({ length: 1001 }, (_, index) => `v${index}`));
  dashboard.filters.set('sku', 'v1');
  await assert.rejects(switchMode(dashboard, 'sku'), RangeError);
});
