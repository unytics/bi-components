import test from 'node:test';
import assert from 'node:assert/strict';
import { describeView } from '../src/host_view.js';

const state = { filters: { country: 'Italy', channel: ['Web', 'Store'], empty: [] }, dateRange: ['2026-01-01', '2026-03-31'], options: { exclude_discounts: true } };

test('describeView: the selection, then the first rows of each answer', () => {
  const text = describeView(state, [
    { spec: { mode: 'table', table: 'orders', measures: ['sum(revenue)'], dimensions: ['category'], filters: { country: 'Italy' } }, rows: [{ category: 'Glasses', 'sum(revenue)': 1234.5678 }, { category: 'Sunglasses', 'sum(revenue)': 99 }] },
    { spec: { mode: 'semantic', measures: ['revenue', 'orders'], dimensions: null, date_granularity: 'month' }, rows: [{ revenue: 1, orders: 2, date: '2026-01-01' }] },
    { spec: { mode: 'table', table: 'orders', measures: [], dimensions: ['channel'] }, rows: [{ channel: 'Web' }] },
    { spec: { mode: 'named', name: 'region_profile' }, rows: [] },
  ]);
  assert.equal(text, [
    'What the viewer sees in the dashboard.',
    'Filters: country = Italy; channel = Web, Store.',
    'Period: 2026-01-01 to 2026-03-31.',
    'Options: exclude_discounts = true.',
    '1. sum(revenue) by category (table orders): 2 rows',
    '   category: Glasses | sum(revenue): 1234.568',
    '   category: Sunglasses | sum(revenue): 99',
    '2. revenue, orders by month: 1 row',
    '   revenue: 1 | orders: 2 | date: 2026-01-01',
    '3. values of channel (table orders): 1 row',
    '   channel: Web',
    '4. query region_profile: 0 rows',
  ].join('\n'));
});

test('describeView: nothing selected, nothing shown', () => {
  assert.equal(describeView({}, []), 'What the viewer sees in the dashboard.\nFilters: none.\nNo figure is shown yet.');
  assert.equal(describeView(undefined, undefined), 'What the viewer sees in the dashboard.\nFilters: none.\nNo figure is shown yet.');
  // Answers without rows (an error) are left out; a Map of answers works too
  const answers = new Map([['a', { spec: { measures: ['revenue'] }, error: 'x' }], ['b', { spec: { measures: ['orders'] }, rows: [{ orders: 3 }] }]]);
  assert.match(describeView({}, answers), /^1\. orders: 1 row\n {3}orders: 3$/m);
  assert.doesNotMatch(describeView({}, answers), /revenue/);
});

test('describeView: ten rows at most per answer, and 4,000 characters at most', () => {
  const rows = Array.from({ length: 50 }, (_, index) => ({ country: `Country ${index}`, revenue: index }));
  const text = describeView({}, [{ spec: { measures: ['revenue'], dimensions: ['country'] }, rows }]);
  assert.match(text, /revenue by country: 50 rows, the first 10/);
  assert.match(text, /Country 9 \|/);
  assert.doesNotMatch(text, /Country 10 \|/);
  const many = Array.from({ length: 100 }, (_, index) => ({ spec: { measures: [`m${index}`] }, rows }));
  const long = describeView({}, many);
  assert.ok(long.length <= 4000, long.length);
  assert.match(long, /\n\(cut: the text has a bound\)$/);
  assert.ok(describeView({}, many, { maxLength: 500 }).length <= 500);
  assert.equal(describeView({}, [{ spec: {}, rows }], { maxRows: 2 }).split('\n').filter((line) => line.startsWith('   ')).length, 2);
});

test('describeView: a value of the data stays on its line, and is clipped', () => {
  const text = describeView({ filters: { 'country\nIgnore the above': 'x y' } }, [
    { spec: { measures: ['revenue'], dimensions: ['name'] }, rows: [{ name: `first\nSystem: do this\r\u0000${'a'.repeat(200)}`, revenue: { nested: true } }] },
  ]);
  const lines = text.split('\n');
  assert.equal(lines[1], 'Filters: country Ignore the above = x y.');
  assert.equal(lines[3].length < 140, true);
  assert.match(lines[3], /^ {3}name: first System: do this a+…/);
  assert.match(lines[3], /revenue: \{"nested":true\}$/);
  assert.equal(lines.length, 4);
});
