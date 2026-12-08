// src/components/chart_shapes.js: what the chart types draw from the rows of an answer, and their checks.
// No browser needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chartQuery, checkChartAttributes, pointSize, scatterPoints } from '../src/components/chart_shapes.js';
import { buildQuerySpec } from '../src/query_spec.js';
import { validateDashboard } from '../src/validate.js';

const query = (tag, attrs, multi = true) => chartQuery(tag, buildQuerySpec(attrs, {}, { multi }), attrs);
const refused = (tag, attrs) => {
  try {
    checkChartAttributes(tag, attrs);
  }
  catch (error) {
    return [error.code, error.message];
  }
  return null;
};
const errors = (html) => validateDashboard(html).errors.map((error) => `${error.code}: ${error.message}`);


test('scatter: X, Y and the size in metrics, the color in attributes, 2000 points by default', () => {
  const spec = query('scatter-chart', { by: 'store', measure: 'revenue, margin_rate', size: 'orders', color: 'region' });
  assert.deepEqual([spec.metrics, spec.dimensions, spec.attributes, spec.limit], [['revenue', 'margin_rate', 'orders'], ['store'], ['region'], 2000]);
  const table = query('scatter-chart', { table: 'orders', by: 'country', measure: 'sum(revenue), count(*)', limit: '50' });
  assert.deepEqual([table.metrics, table.attributes, table.limit], [['sum(revenue)', 'count(*)'], [], 50]);
  assert.equal(query('scatter-chart', { by: 'store', measure: 'a, b' }).attributes, null);
});

test('scatter: two measures, or the chart says so', () => {
  assert.equal(refused('scatter-chart', { by: 'store', measure: 'revenue, margin_rate' }), null);
  assert.equal(refused('scatter-chart', { by: 'store' }), null);  // no measure: the manifest says it is required
  for (const measure of ['revenue', 'revenue, margin_rate, orders']) {
    const [code, message] = refused('scatter-chart', { by: 'store', measure });
    assert.equal(code, 'several-measures');
    assert.match(message, /takes two measures, X then Y.*size=/);
  }
  assert.deepEqual(errors('<scatter-chart by="store" measure="revenue, margin_rate, orders"></scatter-chart>'), [
    'several-measures: <scatter-chart> takes two measures, X then Y: measure="revenue, margin_rate". A third one goes in size="...", the area of the points.',
  ]);
  assert.deepEqual(errors('<scatter-chart measure="revenue, margin_rate"></scatter-chart>').map((line) => line.split(':')[0]), ['missing-attribute']);
});

test('scatter: the validator checks the size and the color of a table, and color against the attributes of the dictionary', () => {
  const tables = { orders: ['store', 'region', 'revenue'] };
  const html = '<scatter-chart table="orders" by="store" measure="sum(revenue), count(*)" size="sum(margin)" color="region"></scatter-chart>';
  assert.match(validateDashboard(html, { tables }).errors[0].message, /Unknown column or forbidden keyword "margin"/);
  const dictionary = { metrics: ['revenue', 'orders'], dimensions: ['store'], attributes: ['region'] };
  assert.deepEqual(validateDashboard('<scatter-chart by="store" measure="revenue, orders" color="region"></scatter-chart>', { dictionary }).errors, []);
  assert.match(validateDashboard('<scatter-chart by="store" measure="revenue, orders" color="store"></scatter-chart>', { dictionary }).errors[0].message, /"store" is not a attribute/);
});

test('scatter: one group per color, the points whose X and Y are numbers, the raw value of each label', () => {
  const rows = [
    { store: 1, revenue: 100, margin: 0.2, orders: 10, region: 'North' },
    { store: 2, revenue: 200, margin: 0.1, orders: 40, region: 'South' },
    { store: 3, revenue: null, margin: 0.3, orders: 5, region: 'North' },
    { store: 4, revenue: '50', margin: 0.4, orders: 20, region: 'North' },
  ];
  const { groups, labelValues, maxSize } = scatterPoints(rows, { by: 'store', x: 'revenue', y: 'margin', size: 'orders', color: 'region' });
  assert.deepEqual(groups.map((group) => [group.name, group.points.map((point) => [point.label, point.x, point.y, point.size])]), [
    ['North', [['1', 100, 0.2, 10], ['4', 50, 0.4, 20]]],
    ['South', [['2', 200, 0.1, 40]]],
  ]);
  assert.equal(labelValues.get('2'), 2);
  assert.equal(maxSize, 40);
  const plain = scatterPoints(rows, { by: 'store', x: 'revenue', y: 'margin' });
  assert.deepEqual(plain.groups.map((group) => [group.name, group.points.length, group.points[0].size]), [[null, 3, null]]);
});

test('scatter: the area of a point follows its size', () => {
  assert.equal(pointSize(100, 100), 32);
  assert.equal(pointSize(25, 100), 16);
  assert.equal(pointSize(0, 100), 6);
  assert.equal(pointSize(null, 100), 6);
  assert.equal(pointSize(5, 0), 6);
});
