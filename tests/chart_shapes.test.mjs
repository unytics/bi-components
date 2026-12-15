// src/components/chart_shapes.js: what the chart types draw from the rows of an answer, and their checks.
// No browser needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  binWidth, boundsQuery, chartQuery, checkChartAttributes, funnelSteps, heatmapCells, histogramBars, pointSize, readBounds, scatterPoints,
  selectedBin, binFilter, waterfallSteps,
} from '../src/components/chart_shapes.js';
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


test('scatter: X, Y and the size in measures, the color in attributes, 2000 points by default', () => {
  const spec = query('scatter-chart', { by: 'store', measure: 'revenue, margin_rate', size: 'orders', color: 'region' });
  assert.deepEqual([spec.measures, spec.dimensions, spec.attributes, spec.limit], [['revenue', 'margin_rate', 'orders'], ['store'], ['region'], 2000]);
  const table = query('scatter-chart', { table: 'orders', by: 'country', measure: 'sum(revenue), count(*)', limit: '50' });
  assert.deepEqual([table.measures, table.attributes, table.limit], [['sum(revenue)', 'count(*)'], [], 50]);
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
  const dictionary = { measures: ['revenue', 'orders'], dimensions: ['store'], attributes: ['region'] };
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


test('histogram: one dimension, count(*) by default with table, bins from bin-width, 1000 bins at most in their order', () => {
  const spec = query('histogram-chart', { table: 'orders', by: 'amount, other', 'bin-width': '50' }, false);
  assert.deepEqual([spec.measures, spec.dimensions, spec.bins, spec.sort_by, spec.sort_ascending, spec.limit], [['count(*)'], ['amount'], { amount: 50 }, 'amount', true, 1000]);
  // bins="20": no width yet, the chart reads the bounds first
  const auto = query('histogram-chart', { table: 'orders', by: 'revenue / quantity as price', bins: '20', measure: 'sum(quantity)' }, false);
  assert.equal(auto.bins, undefined);
  assert.deepEqual(auto.measures, ['sum(quantity)']);
  const semantic = query('histogram-chart', { by: 'basket_amount', measure: 'orders', 'bin-width': '0.5' }, false);
  assert.deepEqual([semantic.mode, semantic.measures, semantic.dimensions, semantic.bins], ['semantic', ['orders'], ['basket_amount'], { basket_amount: 0.5 }]);
});

test('histogram: the bounds are read with the filters of the chart, from the expression without its alias', () => {
  const spec = { ...query('histogram-chart', { table: 'orders', by: 'revenue / quantity as price', where: 'channel = 1' }, false), filters: { country: 'France' }, date_range: ['2026-01-01', '2026-01-31'] };
  const bounds = boundsQuery({ ...spec, bins: { 'revenue / quantity as price': 5 } });
  assert.deepEqual(bounds.measures, ['min(revenue / quantity) as min', 'max(revenue / quantity) as max']);
  assert.deepEqual([bounds.dimensions, bounds.filters, bounds.date_range, bounds.where, bounds.bins, bounds.limit, bounds.sort_by], [[], { country: 'France' }, ['2026-01-01', '2026-01-31'], 'channel = 1', undefined, null, null]);
  assert.deepEqual(readBounds([{ 'min(revenue / quantity) as min': 2.5, 'max(revenue / quantity) as max': 80 }]), { min: 2.5, max: 80 });
  assert.equal(readBounds([{ 'min(x) as min': null, 'max(x) as max': null }]), null);
  assert.equal(readBounds([]), null);
});

test('histogram: a round width for about this many bins', () => {
  assert.equal(binWidth(0, 1000, 20), 50);
  assert.equal(binWidth(0, 1000), 50);
  assert.equal(binWidth(3.2, 9.7, 10), 1);
  assert.equal(binWidth(0.001, 0.01, 20), 0.0005);
  assert.equal(binWidth(5, 2000, 20), 100);
  assert.equal(binWidth(-50, 50, 20), 5);
  assert.equal(binWidth(0, 30, 10), 5);
  // One value: one bin, of the size of the value
  assert.equal(binWidth(7, 7), 1);
  assert.equal(binWidth(350, 350), 100);
  assert.equal(binWidth(0, 0), 1);
  for (const [min, max, count] of [[0, 997, 20], [12.5, 18890, 30], [-3, 4, 7]]) {
    const width = binWidth(min, max, count);
    assert.ok((max - min) / width <= count, `${min} ${max} ${count}: ${width}`);
    assert.match(String(width / 10 ** Math.floor(Math.log10(width))), /^(1|2|5)$/);
  }
});

test('histogram: one bar per bin, from its start to its end, in order; a row with no value is in no bin', () => {
  const rows = [{ amount: 100, n: 4 }, { amount: 0, n: 2 }, { amount: null, n: 9 }, { amount: 0.30000000000000004, n: 1 }];
  assert.deepEqual(histogramBars(rows, { by: 'amount', measure: 'n', width: 50 }), [
    { start: 0, end: 50, value: 2 },
    { start: 0.30000000000000004, end: 50.3, value: 1 },
    { start: 100, end: 150, value: 4 },
  ]);
  assert.deepEqual(histogramBars([{ x: 0.2, n: 1 }], { by: 'x', measure: 'n', width: 0.1 }), [{ start: 0.2, end: 0.3, value: 1 }]);
});

test('histogram: bin-width a number above 0, bins a whole number, and without table bin-width and a measure', () => {
  assert.equal(refused('histogram-chart', { table: 'orders', by: 'amount' }), null);
  assert.equal(refused('histogram-chart', { table: 'orders', by: 'amount', bins: '12' }), null);
  assert.equal(refused('histogram-chart', { by: 'amount', measure: 'orders', 'bin-width': '50' }), null);
  assert.deepEqual(refused('histogram-chart', { table: 'orders', by: 'amount', 'bin-width': '0' }), ['invalid-value', 'bin-width takes a number above 0: bin-width="50".']);
  assert.equal(refused('histogram-chart', { table: 'orders', by: 'amount', 'bin-width': 'wide' })[0], 'invalid-value');
  assert.deepEqual(refused('histogram-chart', { table: 'orders', by: 'amount', bins: '0' }), ['invalid-value', 'bins takes a whole number of bins, from 1 to 1000: bins="20".']);
  assert.deepEqual(refused('histogram-chart', { by: 'amount', measure: 'orders' }), ['missing-attribute', '<histogram-chart> without table needs bin-width="...": the width cannot be read from the bounds of a named dimension.']);
  assert.deepEqual(refused('histogram-chart', { by: 'amount', 'bin-width': '5' }), ['missing-attribute', '<histogram-chart> without table needs a measure: measure="orders".']);
  assert.deepEqual(errors('<histogram-chart by="basket_amount" measure="orders"></histogram-chart>'), [
    'missing-attribute: <histogram-chart> without table needs bin-width="...": the width cannot be read from the bounds of a named dimension.',
  ]);
  assert.deepEqual(errors('<histogram-chart by="basket_amount" measure="orders" bins="20" bin-width="5"></histogram-chart>').map((line) => line.split(':')[0]), ['wrong-mode']);
  assert.deepEqual(errors('<histogram-chart table="orders" by="revenue" measure="count(*), sum(x)"></histogram-chart>').map((line) => line.split(':')[0]), ['several-measures']);
  // The query is checked as a Host checks it, with its bins
  assert.deepEqual(validateDashboard('<histogram-chart table="orders" by="revenue" bin-width="10"></histogram-chart>', { tables: { orders: ['revenue'] } }).errors, []);
});


test('histogram: a click on a bar filters on its bin, a second click clears it; the selected bar', () => {
  const bars = histogramBars([{ amount: 0, n: 3 }, { amount: 0.1, n: 5 }, { amount: 0.2, n: 1 }], { by: 'amount', measure: 'n', width: 0.1 });
  assert.deepEqual(binFilter(bars[1], undefined), { between: [0.1, 0.2] });
  assert.deepEqual(binFilter(bars[1], 'France'), { between: [0.1, 0.2] });
  assert.deepEqual(binFilter(bars[1], { between: [0, 0.1] }), { between: [0.1, 0.2] });  // another bin: replaced
  assert.equal(binFilter(bars[1], { between: [0.1, 0.2] }), null);  // the same bin: cleared
  assert.equal(selectedBin(bars, binFilter(bars[2], null)), 2);
  assert.equal(selectedBin(bars, { between: [0.1, null] }), -1);  // a range set by a <value-filter type="range">: no bar
  assert.equal(selectedBin(bars, { contains: '0.1' }), -1);
  assert.equal(selectedBin(bars, [0.1, 0.2]), -1);
  assert.equal(selectedBin(bars, null), -1);
});

test('heatmap: two dimensions, or one and time; one measure', () => {
  assert.equal(refused('heatmap-chart', { by: 'weekday, hour', measure: 'orders' }), null);
  assert.equal(refused('heatmap-chart', { by: 'store', time: 'month', measure: 'orders' }), null);
  assert.equal(refused('heatmap-chart', { by: 'store', time: '', measure: 'orders' }), null);  // time alone follows the page
  for (const attrs of [{ by: 'store' }, { by: 'a, b', time: 'month' }, { by: 'a, b, c' }]) {
    assert.deepEqual(refused('heatmap-chart', { ...attrs, measure: 'orders' }), ['invalid-value', '<heatmap-chart> takes two dimensions, by="weekday, hour", or one dimension and time: by="store" time="month".'], attrs.by);
  }
  assert.deepEqual(errors('<heatmap-chart by="store" measure="orders"></heatmap-chart>').map((line) => line.split(':')[0]), ['invalid-value']);
  assert.deepEqual(errors('<heatmap-chart by="weekday, hour" measure="orders, revenue"></heatmap-chart>').map((line) => line.split(':')[0]), ['several-measures']);
  const spec = query('heatmap-chart', { table: 'orders', by: 'category', time: 'month', measure: 'count(*)' }, false);
  assert.deepEqual([spec.measures, spec.dimensions, spec.date_granularity], [['count(*)'], ['category'], 'month']);
});

test('heatmap: one cell per row with a value, the labels of each axis A to Z or in the order of the rows', () => {
  const rows = [
    { day: 'Tue', hour: 10, n: 4 },
    { day: 'Mon', hour: 9, n: 2 },
    { day: 'Mon', hour: 10, n: null },
    { day: 'Tue', hour: 9, n: 7 },
  ];
  const sorted = heatmapCells(rows, { x: 'day', y: 'hour', measure: 'n' });
  assert.deepEqual([sorted.xLabels, sorted.yLabels], [['Mon', 'Tue'], ['9', '10']]);
  assert.deepEqual(sorted.cells, [['Tue', '10', 4], ['Mon', '9', 2], ['Tue', '9', 7]]);
  assert.deepEqual([sorted.min, sorted.max, sorted.values.y.get('10')], [2, 7, 10]);
  const asReturned = heatmapCells(rows, { x: 'day', y: 'hour', measure: 'n', sorted: false });
  assert.deepEqual([asReturned.xLabels, asReturned.yLabels], [['Tue', 'Mon'], ['10', '9']]);
  assert.deepEqual(heatmapCells([], { x: 'a', y: 'b', measure: 'n' }).max, 0);
});


test('funnel: several measures without by, one measure with by', () => {
  assert.equal(refused('funnel-chart', { measure: 'visits, carts, orders' }), null);
  assert.equal(refused('funnel-chart', { by: 'step', measure: 'users' }), null);
  assert.equal(refused('funnel-chart', {}), null);  // no measure: the manifest says it is required
  assert.deepEqual(refused('funnel-chart', { by: 'step', measure: 'users, orders' }), ['several-measures', '<funnel-chart> with by takes one measure: by="step" measure="users". Without by, each measure is a step: measure="visits, carts, orders".']);
  assert.deepEqual(refused('funnel-chart', { measure: 'users' }), ['several-measures', '<funnel-chart> without by takes a measure per step: measure="visits, carts, orders". With one measure, add by="step".']);
  assert.deepEqual(errors('<funnel-chart measure="users"></funnel-chart>').map((line) => line.split(':')[0]), ['several-measures']);
  assert.deepEqual(query('funnel-chart', { measure: 'visits, carts, orders' }).measures, ['visits', 'carts', 'orders']);
});

test('funnel: each step with its share of the first and of the step before', () => {
  const steps = funnelSteps([{ visits: 1000, carts: 380, orders: 95 }], { measures: ['visits', 'carts', 'orders'], labels: { carts: 'Carts' } });
  assert.deepEqual(steps, [
    { name: 'visits', raw: undefined, value: 1000, share: 1, previous: null },
    { name: 'Carts', raw: undefined, value: 380, share: 0.38, previous: 0.38 },
    { name: 'orders', raw: undefined, value: 95, share: 0.095, previous: 0.25 },
  ]);
  const byStep = funnelSteps([{ step: 1, users: 40 }, { step: 2, users: 0 }, { step: 3, users: 10 }], { measures: ['users'], by: 'step' });
  assert.deepEqual(byStep.map((step) => [step.name, step.raw, step.share, step.previous]), [['1', 1, 1, null], ['2', 2, 0, 0], ['3', 3, 0.25, null]]);
  assert.equal(funnelSteps([{ a: 0, b: 5 }], { measures: ['a', 'b'] })[1].share, null);
});


test('waterfall: a start then changes without by, one measure with by', () => {
  assert.equal(refused('waterfall-chart', { measure: 'revenue_2025, price_effect, volume_effect' }), null);
  assert.equal(refused('waterfall-chart', { by: 'month', measure: 'net_new_customers' }), null);
  assert.deepEqual(refused('waterfall-chart', { by: 'month', measure: 'a, b' })[0], 'several-measures');
  assert.deepEqual(refused('waterfall-chart', { measure: 'revenue' }), ['several-measures', '<waterfall-chart> without by takes a start then changes: measure="revenue_2025, price_effect, volume_effect". With one measure, add by="month".']);
  assert.deepEqual(errors('<waterfall-chart by="month" measure="a, b"></waterfall-chart>').map((line) => line.split(':')[0]), ['several-measures']);
  assert.deepEqual(errors('<waterfall-chart measure="a, b" total="Margin"></waterfall-chart>'), []);
  assert.deepEqual(query('waterfall-chart', { measure: 'a, b, c' }).measures, ['a', 'b', 'c']);
});

test('waterfall: each bar from where the bars before left the sum, a change across zero drawn whole', () => {
  assert.deepEqual(waterfallSteps([100, 20, -50, -0.1], { start: true, total: true }), [
    { value: 100, low: 0, high: 100, kind: 'start' },
    { value: 20, low: 100, high: 120, kind: 'up' },
    { value: -50, low: 70, high: 120, kind: 'down' },
    { value: -0.1, low: 69.9, high: 70, kind: 'down' },
    { value: 69.9, low: 0, high: 69.9, kind: 'total' },
  ]);
  assert.deepEqual(waterfallSteps([10, -30, null, '5']).map((step) => [step.low, step.high, step.kind]), [[0, 10, 'up'], [-20, 10, 'down'], [-20, -20, 'up'], [-20, -15, 'up']]);
  assert.deepEqual(waterfallSteps([], { total: true }), [{ value: 0, low: 0, high: 0, kind: 'total' }]);
  assert.deepEqual(waterfallSteps([-40], { start: true })[0], { value: -40, low: -40, high: 0, kind: 'start' });
});
