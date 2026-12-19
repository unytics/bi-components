import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoGrain, dayOf, timeColumn, previousOf, change, previousSpec, mergePrevious,
  leaderboardRows, looksAdditive, barWidths, sortRows, excludeFilter, toggled, MAX_VALUES,
} from '../src/components/explorer_model.js';

test('autoGrain: from about 10 to 100 points', () => {
  assert.equal(autoGrain(['2026-07-01', '2026-07-31']), 'day');
  assert.equal(autoGrain(['2026-07-01', '2026-09-30']), 'week');
  assert.equal(autoGrain(['2020-01-01', '2026-12-31']), 'month');
  assert.equal(autoGrain(['2010-01-01', '2026-12-31']), 'quarter');
  // The whole data: its bounds when known, else months
  assert.equal(autoGrain(null, ['2025-06-01', '2026-11-30']), 'week');
  assert.equal(autoGrain(null), 'month');
});

test('dayOf: the day of what engines answer', () => {
  assert.equal(dayOf('2026-03-01T00:00:00Z'), '2026-03-01');
  assert.equal(dayOf(new Date('2026-03-01T00:00:00Z')), '2026-03-01');
  assert.equal(dayOf(Date.UTC(2026, 2, 1)), '2026-03-01');
  assert.equal(dayOf(null), null);
  // A timestamp gives its day; a text that only starts like a day stays a text
  assert.equal(dayOf('2026-03-15T13:45:30Z'), '2026-03-15');
  assert.equal(dayOf('2026-01-01 promo'), '2026-01-01 promo');
});

test('timeColumn: date, the column of the periods of every time series; never guessed', () => {
  assert.equal(timeColumn({ columns: [{ name: 'date' }, { name: 'revenue' }], rows: [] }), 'date');
  assert.equal(timeColumn({ columns: [{ name: 'month' }, { name: 'revenue' }], rows: [{ month: 'x', revenue: 1 }] }), null);
  assert.equal(timeColumn({ columns: [] }), null);
  assert.equal(timeColumn(null), null);
});

test('change: delta and ratio against the previous value', () => {
  assert.deepEqual(change(120, 100), { value: 120, previous: 100, delta: 20, ratio: 0.2 });
  assert.equal(change(5, 0).ratio, null);
  assert.equal(change(-5, -10).ratio, 0.5);
  assert.deepEqual(change(5, null), { value: 5, previous: null, delta: null, ratio: null });
});

test('previousOf: the column of role previous of the measure, whatever its name; no other', () => {
  const answer = { columns: [{ name: 'revenue' }, { name: 'revenue_ly', role: 'previous', of: 'revenue' }] };
  assert.equal(previousOf({ revenue_ly: 7 }, answer, 'revenue'), 7);
  assert.equal(previousOf({ revenue_ly: 'x' }, answer, 'revenue'), null);
  // A name that looks like one is not read
  assert.equal(previousOf({ revenue_prev: 3 }, { columns: [{ name: 'revenue' }, { name: 'revenue_prev' }] }, 'revenue'), null);
  assert.equal(previousOf({}, {}, 'revenue'), null);
});

test('previousSpec: a table compares on the period before, named measures do not', () => {
  const spec = { mode: 'table', date_range: ['2026-07-01', '2026-09-30'], limit: 7 };
  assert.deepEqual(previousSpec(spec, 'prev_period'), { mode: 'table', date_range: ['2026-03-31', '2026-06-30'], limit: null });
  assert.deepEqual(previousSpec(spec, 'yoy').date_range, ['2025-07-01', '2025-09-30']);
  assert.equal(previousSpec({ ...spec, mode: 'semantic' }, 'yoy'), null);
  assert.equal(previousSpec({ ...spec, date_range: null }, 'yoy'), null);
  assert.equal(previousSpec(spec, null), null);
});

test('mergePrevious: rows matched on their dimensions, periods on their rank, the columns saying their role', () => {
  const answer = { contract: 2, columns: [{ name: 'country' }, { name: 'revenue' }], rows: [{ country: 'FR', revenue: 10 }, { country: 'ES', revenue: 5 }], meta: { sql: 's' } };
  const merged = mergePrevious(answer, [{ country: 'ES', revenue: 4 }], { measures: ['revenue'], dimensions: ['country'] });
  assert.deepEqual(merged.rows, [{ country: 'FR', revenue: 10, revenue_prev: null }, { country: 'ES', revenue: 5, revenue_prev: 4 }]);
  assert.deepEqual(merged.columns, [{ name: 'country' }, { name: 'revenue' }, { name: 'revenue_prev', role: 'previous', of: 'revenue' }]);
  assert.deepEqual([merged.contract, merged.meta], [2, { sql: 's' }]);
  assert.equal(previousOf(merged.rows[1], merged, 'revenue'), 4);
  const series = mergePrevious(
    { columns: [{ name: 'date' }, { name: 'revenue' }], rows: [{ date: '2026-07-06', revenue: 2 }, { date: '2026-07-13', revenue: 3 }] },
    [{ date: '2026-04-06', revenue: 1 }],
    { measures: ['revenue'], time: true },
  );
  assert.deepEqual(series.rows.map((row) => row.revenue_prev), [1, null]);
});

test('leaderboardRows: the first values, then the selected ones under a rule', () => {
  const rows = [{ c: 'FR', m: 60, m_prev: 50 }, { c: 'DE', m: 30 }, { c: 'IT', m: 10 }];
  const answer = { columns: [{ name: 'c' }, { name: 'm' }, { name: 'm_prev', role: 'previous', of: 'm' }], rows };
  const { rows: out, more } = leaderboardRows({ rows, extra: [{ c: 'IT', m: 10 }], answer, dimension: 'c', measure: 'm', total: 100, size: 2, selected: ['IT'] });
  assert.equal(more, true);
  assert.deepEqual(out.map((row) => [row.value, row.below, row.selected]), [['FR', false, false], ['DE', false, false], ['IT', true, true]]);
  assert.equal(out[0].share, 0.6);
  assert.equal(out[0].ratio, 0.2);
  const average = leaderboardRows({ rows, answer, dimension: 'c', measure: 'm', total: 100, additive: false });
  assert.equal(average.rows[0].share, null);
});

test('looksAdditive: sums yes, averages and distinct counts no', () => {
  assert.equal(looksAdditive([{ values: [60, 40], total: 100 }, { values: [70, 30], total: 100 }]), true);
  // An average: the values add up to more than the total
  assert.equal(looksAdditive([{ values: [300, 280], total: 295 }]), false);
  assert.equal(looksAdditive([{ values: [5, -2], total: 3 }]), false);
  // One value only: nothing proves it
  assert.equal(looksAdditive([{ values: [100], total: 100 }]), false);
});

test('barWidths and sortRows', () => {
  assert.deepEqual(barWidths([50, 100, null, -25]), [0.5, 1, 0, 0.25]);
  const rows = [{ v: 'b', x: 2 }, { v: 'a', x: null }, { v: 'c', x: 5 }];
  assert.deepEqual(sortRows(rows, 'x').map((row) => row.v), ['c', 'b', 'a']);
  assert.deepEqual(sortRows(rows, 'x', true).map((row) => row.v), ['b', 'c', 'a']);
  assert.deepEqual(sortRows(rows, 'v', true).map((row) => row.v), ['a', 'b', 'c']);
});

test('excludeFilter: the values kept, at most MAX_VALUES', () => {
  assert.deepEqual(excludeFilter(['FR', 'ES', 'IT'], ['IT']), ['FR', 'ES']);
  assert.equal(excludeFilter(['FR'], []), null);
  const many = Array.from({ length: MAX_VALUES + 2 }, (_, i) => `v${i}`);
  assert.throws(() => excludeFilter(many, ['v0']), RangeError);
});

test('toggled: a click adds or takes out, Ctrl / Cmd keeps only this value', () => {
  assert.deepEqual(toggled(['FR'], 'ES'), ['FR', 'ES']);
  assert.deepEqual(toggled(['FR', 'ES'], 'FR'), ['ES']);
  assert.deepEqual(toggled(['FR', 'ES'], 'IT', { only: true }), ['IT']);
  assert.deepEqual(toggled(['IT'], 'IT', { only: true }), []);
});
