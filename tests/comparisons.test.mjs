// src/connectors/comparisons.js: the period a period is compared with, by each method, and the helpers that
// group rows again. tests/fixtures/comparison_ranges.json is read by python/tests/test_comparisons.py too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COMPARISON_METHODS, alignedPeriods, comparisonRange, joinComparison, regroup, shiftOf, sortRows, truncate } from '../src/connectors/comparisons.js';

const FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/comparison_ranges.json', import.meta.url), 'utf8'));

test('comparisons: every case of the shared fixture', () => {
  for (const { method, period, range } of FIXTURE.cases) {
    assert.deepEqual(comparisonRange(method, period), range, `${method} ${period}`);
  }
  assert.deepEqual(Object.keys(COMPARISON_METHODS), ['yoy', 'mom', 'prev_period', 'yoy_364']);
  // Every method of the module has cases
  assert.deepEqual([...new Set(FIXTURE.cases.map((item) => item.method))].sort(), Object.keys(COMPARISON_METHODS).sort());
});

test('comparisons: one definition per method, at month and year boundaries and on 29 February', () => {
  // prev_period: the same length, just before
  assert.deepEqual(comparisonRange('prev_period', ['2026-01-01', '2026-01-31']), ['2025-12-01', '2025-12-31']);
  // mom: the same days a month before; 31 March has no 31 February
  assert.deepEqual(comparisonRange('mom', ['2026-03-01', '2026-03-31']), ['2026-02-01', '2026-02-28']);
  assert.deepEqual(comparisonRange('mom', ['2026-01-01', '2026-01-31']), ['2025-12-01', '2025-12-31']);
  // yoy: date for date; 29 February 2024 alone compares with 28 February 2023
  assert.deepEqual(comparisonRange('yoy', ['2024-02-01', '2024-02-29']), ['2023-02-01', '2023-02-28']);
  assert.deepEqual(comparisonRange('yoy', ['2024-02-29', '2024-02-29']), ['2023-02-28', '2023-02-28']);
  assert.deepEqual(comparisonRange('yoy', ['2025-02-28', '2025-03-01']), ['2024-02-28', '2024-03-01']);
  // yoy_364: the same weekdays, 364 days before
  const [start] = comparisonRange('yoy_364', ['2026-03-02', '2026-03-08']);
  assert.equal(start, '2025-03-03');
  assert.equal(new Date(`${start}T00:00:00Z`).getUTCDay(), new Date('2026-03-02T00:00:00Z').getUTCDay());
  assert.deepEqual(comparisonRange('yoy_364', ['2024-12-30', '2025-01-05']), ['2024-01-01', '2024-01-07']);
  assert.throws(() => shiftOf('comparable_stores'), /Unknown comparison method: comparable_stores/);
});

test('comparisons: a week moved by 364 days is a week; by a year it is not', () => {
  assert.equal(alignedPeriods('yoy_364', 'week', 28), true);
  assert.equal(alignedPeriods('yoy', 'week', 28), false);
  assert.equal(alignedPeriods('yoy_364', 'month', 28), false);
  assert.equal(truncate(shiftOf('yoy_364')('2025-03-03', 1), 'week'), '2026-03-02');
});

test('comparisons: rows grouped again, joined with the period before, sorted', () => {
  const parts = { revenue: { add: 'sum' }, orders: { add: 'sum' }, aov: { ratio: ['revenue', 'orders'] } };
  const days = [{ week: 'a', revenue: 10, orders: 1 }, { week: 'a', revenue: 30, orders: 3 }, { week: 'b', revenue: 5, orders: null }];
  const rows = regroup(days, ['week'], ['revenue', 'orders'], ['revenue', 'aov'], parts);
  assert.deepEqual(rows, [{ week: 'a', revenue: 40, aov: 10 }, { week: 'b', revenue: 5, aov: null }]);
  const meta = joinComparison(rows, [{ week: 'a', revenue: 20, aov: 5 }], ['week'], ['revenue']);
  assert.deepEqual(meta, { revenue: 'revenue_prev' });
  assert.deepEqual(rows.map((row) => [row.revenue_prev, row.revenue_variation]), [[20, 1], [null, null]]);
  assert.deepEqual(sortRows(rows, ['revenue', 'week'], false).map((row) => row.week), ['a', 'b']);
});
