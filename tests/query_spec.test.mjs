import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseMeasures, parseSort, buildQuerySpec, comparisonMethod, isAggregate, splitAlias, displayName, optionValue, waitingOption } from '../src/query_spec.js';

test('parseMeasures ignores commas inside SQL parentheses', () => {
  assert.deepEqual(parseMeasures('sum(ca), round(avg(marge), 2)'), ['sum(ca)', 'round(avg(marge), 2)']);
  assert.deepEqual(parseMeasures('revenue,gross_margin , average_basket'), ['revenue', 'gross_margin', 'average_basket']);
  // Same output as the reference regular expression on its nominal case
  const raw = 'round(avg(marge), 2), sum(volume)';
  assert.deepEqual(parseMeasures(raw), raw.split(/,(?![^()]*\))/).map((s) => s.trim()).filter(Boolean));
});

test('parseMeasures also handles nested calls and quoted commas', () => {
  assert.deepEqual(parseMeasures('round(sum(a) / sum(b), 2), count(*)'), ['round(sum(a) / sum(b), 2)', 'count(*)']);
  assert.deepEqual(parseMeasures("string_agg(name, ', '), max(x)"), ["string_agg(name, ', ')", 'max(x)']);
  assert.deepEqual(parseMeasures(''), []);
  assert.deepEqual(parseMeasures(undefined), []);
});

test('parseSort reads the historical "expression desc" syntax', () => {
  assert.deepEqual(parseSort('sum(cost) desc'), { sort_by: 'sum(cost)', sort_ascending: false });
  assert.deepEqual(parseSort('date ASC'), { sort_by: 'date', sort_ascending: true });
  assert.deepEqual(parseSort('month'), { sort_by: 'month', sort_ascending: null });
  assert.deepEqual(parseSort(''), { sort_by: null, sort_ascending: null });
});

// Shared with the Python package, which ports these two functions (python/tests/test_fixtures.py reads the same file)
const shared = JSON.parse(readFileSync(new URL('./fixtures/query_spec.json', import.meta.url), 'utf8'));

test('isAggregate', () => {
  for (const { text, result } of shared.filter((fixture) => fixture.function === 'is_aggregate')) {
    assert.equal(isAggregate(text), result, text);
  }
});

test('table attribute -> mode "table"', () => {
  const spec = buildQuerySpec(
    { table: 'stocks', measure: 'avg(stock_value)', by: 'company', 'breakdown-by': 'sector', 'sort-by': 'avg(stock_value) desc', limit: '20' },
    { filters: { country: ['US', 'FR'], company: 'AMZN' }, dateRange: ['2026-01-01', '2026-11-30'] },
  );
  assert.deepEqual(spec, {
    mode: 'table',
    table: 'stocks',
    metrics: ['avg(stock_value)'],
    dimensions: ['company'],
    breakdown: 'sector',
    attributes: [],
    filters: { country: ['US', 'FR'] },  // the chart's own dimension is not applied to itself
    date_range: ['2026-01-01', '2026-11-30'],
    sort_by: 'avg(stock_value)',
    sort_ascending: false,
    limit: 20,
    breakdown_limit: 6,
  });
});

test('defaultBreakdownLimit: the number of breakdown values when breakdown-limit is not given', () => {
  const attrs = { table: 't', measure: 'sum(a)', by: 'x', 'breakdown-by': 'y' };
  assert.equal(buildQuerySpec(attrs).breakdown_limit, 6);
  assert.equal(buildQuerySpec(attrs, {}, { defaultBreakdownLimit: 12 }).breakdown_limit, 12);
  assert.equal(buildQuerySpec({ ...attrs, 'breakdown-limit': '3' }, {}, { defaultBreakdownLimit: 12 }).breakdown_limit, 3);
});

test('charts keep a single measure, tables accept several', () => {
  const attrs = { table: 't', measure: 'sum(a), round(avg(b), 2)', by: 'x' };
  assert.deepEqual(buildQuerySpec(attrs, {}, { multi: true }).metrics, ['sum(a)', 'round(avg(b), 2)']);
  assert.deepEqual(buildQuerySpec({ table: 't', measure: 'round(avg(b), 2)' }).metrics, ['round(avg(b), 2)']);
  // The names of version 1 are read by nobody
  assert.deepEqual(buildQuerySpec({ table: 't', value: 'max(nb_stars)' }).metrics, []);
  const v1 = buildQuerySpec({ table: 't', measure: 'sum(x)', by: 'd', breakdown_by: 'c', order_by: 'd', sort_asc: '', date_column: 'day' });
  assert.deepEqual([v1.breakdown, v1.sort_by, v1.date_column], [null, null, undefined]);
});

test('the filter on breakdown-by is not applied to the chart: it keeps every series, as it keeps every value of by', () => {
  const state = { filters: { channel: 'Web', country: ['France'], brand: 'Vision Plus' } };
  const chart = buildQuerySpec({ table: 'orders', measure: 'sum(revenue)', by: 'country', 'breakdown-by': 'channel' }, state, { excludeBreakdownFilter: true });
  assert.deepEqual(chart.filters, { brand: 'Vision Plus' });
  const semantic = buildQuerySpec({ measure: 'revenue', time: 'month', 'breakdown-by': 'channel' }, state, { excludeBreakdownFilter: true });
  assert.deepEqual(semantic.filters, { country: ['France'], brand: 'Vision Plus' });
  // A pivot table (breakdown-by on <data-table>) applies it: it does not filter on its columns
  assert.deepEqual(buildQuerySpec({ table: 'orders', measure: 'sum(revenue)', by: 'country', 'breakdown-by': 'channel' }, state).filters, { channel: 'Web', brand: 'Vision Plus' });
});

test('no table attribute -> mode "semantic", aligned with the Python signature', () => {
  const spec = buildQuerySpec(
    { measure: 'revenue', by: 'region', 'breakdown-by': 'channel', compare: 'year', 'sort-by': 'revenue', limit: '5' },
    { filters: { brand: 'Vision Plus', region: 'Bretagne' }, dateRange: ['2026-01-01', '2026-11-30'] },
  );
  assert.deepEqual(spec, {
    mode: 'semantic',
    metrics: ['revenue'],
    dimensions: ['region', 'channel'],
    attributes: null,
    date_granularity: null,
    date_range: ['2026-01-01', '2026-11-30'],
    filters: { brand: 'Vision Plus' },
    period_comparison_method: 'yoy',
    sort_by: 'revenue',
    sort_ascending: false,
    limit: 5,
  });
});

test('semantic score card: null dimensions / filters, only documented attributes reach the spec', () => {
  const spec = buildQuerySpec({ measure: 'revenue', is_admin: 'true', user_scope: 'all' }, {});
  assert.equal(spec.dimensions, null);
  assert.equal(spec.attributes, null);
  assert.equal(spec.filters, null);
  assert.equal(spec.date_range, null);
  assert.equal('is_admin' in spec, false);
  assert.equal('user_scope' in spec, false);
  assert.equal('params' in spec, false);
});

test('semantic data table: attributes and several measures', () => {
  const spec = buildQuerySpec(
    { by: 'store_code', attributes: 'city,brand', measure: 'revenue,gross_margin,average_basket', 'sort-by': 'city' },
    {}, { multi: true },
  );
  assert.deepEqual(spec.dimensions, ['store_code']);
  assert.deepEqual(spec.attributes, ['city', 'brand']);
  assert.deepEqual(spec.metrics, ['revenue', 'gross_margin', 'average_basket']);
  assert.equal(spec.sort_ascending, true);  // sorting on a non-metric column goes A -> Z
});

test('time / compare: explicit value, or global option when the attribute is empty', () => {
  const options = { date_granularity: 'week', period_comparison_method: 'mom' };
  assert.equal(buildQuerySpec({ measure: 'm', time: 'month' }, { options }).date_granularity, 'month');
  assert.equal(buildQuerySpec({ measure: 'm', time: '' }, { options }).date_granularity, 'week');
  assert.equal(buildQuerySpec({ measure: 'm' }, { options }).date_granularity, null);
  assert.equal(buildQuerySpec({ measure: 'm', compare: '' }, { options }).period_comparison_method, 'mom');
  assert.equal(buildQuerySpec({ measure: 'm' }, { options }).period_comparison_method, null);
  // The old attribute is read by nobody
  assert.equal(buildQuerySpec({ measure: 'm', granularity: 'month' }, { options }).date_granularity, null);
});

test('compare: words in the page, the names of the engines on the wire', () => {
  const method = (compare, option) => buildQuerySpec({ measure: 'm', compare }, { options: { period_comparison_method: option } }).period_comparison_method;
  assert.equal(method('year'), 'yoy');
  assert.equal(method('month'), 'mom');
  assert.equal(method('previous'), 'prev_period');
  // An option of the page may hold a word or a name of the engine
  assert.equal(method('', 'previous'), 'prev_period');
  // "auto", removed in 1.8.0: compare alone follows the page
  assert.throws(() => method('auto', 'yoy'), /compare="auto": write compare="year", "month" or "previous" \(or compare alone/);
  assert.equal(method('', undefined), null);
  // The names of 1.5 are refused in the attribute: the component says what to write
  assert.throws(() => method('yoy'), /compare="yoy": write compare="year", "month" or "previous"/);
  assert.equal(comparisonMethod(undefined, 'yoy'), null);
});

test('time with table: the engine truncates the date column', () => {
  const spec = buildQuerySpec({ table: 'orders', measure: 'sum(revenue)', time: 'month' }, {});
  assert.equal(spec.date_granularity, 'month');
  assert.deepEqual(spec.dimensions, []);
  assert.equal(buildQuerySpec({ table: 'orders', measure: 'sum(revenue)', time: '' }, { options: { date_granularity: 'week' } }).date_granularity, 'week');
  // Without time, the field is not there: a server written for 1.5 gets the same query as before
  assert.equal('date_granularity' in buildQuerySpec({ table: 'orders', measure: 'sum(revenue)', by: 'country' }, {}), false);
});

test('a direction in sort-by, and the default sort', () => {
  assert.equal(buildQuerySpec({ measure: 'm', by: 'd', 'sort-by': 'm asc' }).sort_ascending, true);
  const byDefault = buildQuerySpec({ table: 't', measure: 'sum(x)', by: 'month' }, {}, { defaultSort: { sort_by: 'month', sort_ascending: true } });
  assert.equal(byDefault.sort_by, 'month');
  assert.equal(byDefault.sort_ascending, true);
});

test('splitAlias only reads a trailing, top-level alias', () => {
  for (const { text, result } of shared.filter((fixture) => fixture.function === 'split_alias')) {
    assert.deepEqual(splitAlias(text), result, text);
  }
  assert.equal(displayName('sum(ca) as ca'), 'ca');
  assert.equal(displayName('sum(ca)'), 'sum(ca)');
});

test('sort-by may name the alias of a measure or dimension', () => {
  const attrs = { table: 'orders', by: "date_trunc('month', date) as Month", measure: 'sum(revenue) as Total, count(*)' };
  const byMeasure = buildQuerySpec({ ...attrs, 'sort-by': 'total desc' }, {}, { multi: true });
  assert.equal(byMeasure.sort_by, 'sum(revenue) as Total');
  assert.equal(byMeasure.sort_ascending, false);
  const byDefault = buildQuerySpec({ ...attrs, 'sort-by': 'Total' }, {}, { multi: true });
  assert.equal(byDefault.sort_ascending, false);  // a measure: biggest first
  const byDimension = buildQuerySpec({ ...attrs, 'sort-by': 'Month' }, {}, { multi: true });
  assert.equal(byDimension.sort_by, "date_trunc('month', date) as Month");
  assert.equal(byDimension.sort_ascending, true);
  assert.equal(buildQuerySpec({ ...attrs, 'sort-by': 'count(*) desc' }, {}, { multi: true }).sort_by, 'count(*)');
});

test('param-* attributes travel in spec.params, in both modes', () => {
  const semantic = buildQuerySpec({ measure: 'revenue', 'param-scope': 'like_for_like', 'param-with-tax': '', 'param-draft': 'false', 'param-': 'ignored' }, {});
  assert.deepEqual(semantic.params, { scope: 'like_for_like', with_tax: true, draft: false });
  const table = buildQuerySpec({ table: 'orders', measure: 'sum(revenue)', by: 'country', 'param-currency': 'EUR' }, {});
  assert.deepEqual(table.params, { currency: 'EUR' });
  assert.equal('params' in buildQuerySpec({ measure: 'revenue' }, {}), false);
});


test('repeat-by: the query of breakdown-by, 12 values at most', () => {
  const table = buildQuerySpec({ table: 'orders', measure: 'sum(revenue)', by: 'channel', 'repeat-by': 'country' }, { filters: { channel: 'Web', country: 'France' } }, { multi: true });
  assert.equal(table.breakdown, 'country');
  assert.equal(table.breakdown_limit, 12);
  // The filter on by is not applied, the one on the repeated dimension is
  assert.deepEqual(table.filters, { country: 'France' });
  assert.equal(buildQuerySpec({ table: 'orders', measure: 'sum(revenue)', by: 'channel', 'breakdown-by': 'country' }).breakdown_limit, 6);
  assert.equal(buildQuerySpec({ table: 'orders', measure: 'sum(revenue)', by: 'channel', 'repeat-by': 'country', 'breakdown-limit': '4' }).breakdown_limit, 4);
  const semantic = buildQuerySpec({ measure: 'revenue', time: 'month', 'repeat-by': 'region' }, {}, { multi: true });
  assert.deepEqual([semantic.dimensions, semantic.date_granularity], [['region'], 'month']);
});

test('measure-option, by-option, breakdown-by-option: the value of the option replaces the attribute', () => {
  const options = { metric: 'orders', axis: 'country', split: 'channel' };
  const chosen = buildQuerySpec({ 'measure-option': 'metric', 'by-option': 'axis', 'breakdown-by-option': 'split' }, { options });
  assert.deepEqual([chosen.metrics, chosen.dimensions], [['orders'], ['country', 'channel']]);
  // The option wins over the attribute, which is used while the option has no value
  assert.deepEqual(buildQuerySpec({ measure: 'revenue', 'measure-option': 'metric' }, { options }).metrics, ['orders']);
  assert.deepEqual(buildQuerySpec({ measure: 'revenue', 'measure-option': 'metric' }, { options: {} }).metrics, ['revenue']);
  assert.deepEqual(buildQuerySpec({ measure: 'revenue', 'measure-option': 'metric' }, {}).metrics, ['revenue']);
  // With table, the option holds an SQL expression; the filter of the chosen dimension is not applied to it
  const table = buildQuerySpec({ table: 'orders', 'measure-option': 'metric', 'by-option': 'axis' }, { options: { metric: 'sum(revenue) as Revenue', axis: 'country' }, filters: { country: 'France', channel: 'Web' } });
  assert.deepEqual([table.metrics, table.dimensions, table.filters], [['sum(revenue) as Revenue'], ['country'], { channel: 'Web' }]);
  // One measure per choice on a component that shows one
  assert.deepEqual(buildQuerySpec({ 'measure-option': 'metric' }, { options: { metric: 'revenue' } }, { multi: false }).metrics, ['revenue']);
});

test('waitingOption: the option a component waits for, when nothing else gives it a measure or a dimension', () => {
  assert.equal(waitingOption({ 'measure-option': 'metric' }, {}), 'metric');
  assert.equal(waitingOption({ 'measure-option': 'metric' }, { metric: 'revenue' }), null);
  assert.equal(waitingOption({ 'measure-option': 'metric', measure: 'revenue' }, {}), null);
  assert.equal(waitingOption({ 'measure-option': 'metric', value: 'revenue' }, {}), null);
  assert.equal(waitingOption({ measure: 'revenue', 'by-option': 'axis' }, { axis: '' }), 'axis');
  assert.equal(waitingOption({ measure: 'revenue', 'by-option': 'axis', by: 'country' }, {}), null);
  assert.equal(waitingOption({ measure: 'revenue' }, {}), null);
  assert.equal(optionValue({ 'measure-option': ' metric ' }, 'measure', { metric: 'orders' }), 'orders');
  assert.equal(optionValue({}, 'measure', { metric: 'orders' }), undefined);
});
