// src/connectors/engine_layer.js: a query of the components as simple queries, and their rows as one answer.
// tests/fixtures/engine_layer.json is read by python/tests/test_engine_layer.py too: both layers plan the same
// queries and give the same answers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { answerQuery, composeAnswer, joinComparison, planQueries, regroup, sortRows } from '../src/connectors/engine_layer.js';

const FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/engine_layer.json', import.meta.url), 'utf8'));
// The engine of the fixture, in camelCase: time_column -> timeColumn
const engineOf = (item) => Object.fromEntries(Object.entries({ ...FIXTURE.engine, ...(item.engine || {}) }).map(([key, value]) => [key.replace(/_(\w)/g, (_, letter) => letter.toUpperCase()), value]));

// Numbers within rounding, the rest equal
function close(actual, expected, path = 'answer') {
  if (typeof actual === 'number' && typeof expected === 'number') {
    assert.ok(Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)), `${path}: ${actual} != ${expected}`);
    return;
  }
  if (actual && expected && typeof actual === 'object' && typeof expected === 'object') {
    assert.deepEqual(Object.keys(actual), Object.keys(expected), `${path}: keys`);
    for (const key of Object.keys(expected)) {
      close(actual[key], expected[key], `${path}.${key}`);
    }
    return;
  }
  assert.equal(actual, expected, path);
}

test('engine layer: every case of the shared fixture, step by step', async (t) => {
  for (const item of FIXTURE.cases) {
    await t.test(item.name, () => {
      const engine = engineOf(item);
      const run = () => {
        let plan = planQueries(item.spec, engine);
        for (const step of item.steps) {
          assert.deepEqual(plan.queries, step.queries);
          const answer = composeAnswer(plan, structuredClone(step.rows));
          if (!('period' in answer)) {
            return answer;
          }
          assert.deepEqual(answer.period, step.period);
          plan = planQueries(item.spec, engine, { period: answer.period });
        }
        assert.fail('more steps than the fixture has');
      };
      if (item.error) {
        assert.throws(run, new RegExp(item.error));
      }
      else {
        close(run(), item.answer);
      }
    });
  }
});

test('engine layer: answerQuery runs the queries of each plan, then composes', async () => {
  const item = FIXTURE.cases.find((one) => one.steps.length === 2 && one.answer);
  const rows = item.steps.flatMap((step) => step.rows);
  const asked = [];
  const answer = await answerQuery(item.spec, engineOf(item), async (query) => {
    asked.push(query.role);
    return structuredClone(rows[asked.length - 1]);
  });
  assert.deepEqual(asked, ['first_day', 'last_day', 'rows', 'compared']);
  close(answer, item.answer);
});

test('engine layer: rows grouped again, joined with the period before, sorted', () => {
  const parts = { revenue: { add: 'sum' }, orders: { add: 'sum' }, aov: { ratio: ['revenue', 'orders'] } };
  const days = [{ week: 'a', revenue: 10, orders: 1 }, { week: 'a', revenue: 30, orders: 3 }, { week: 'b', revenue: 5, orders: null }];
  const rows = regroup(days, ['week'], ['revenue', 'orders'], ['revenue', 'aov'], parts);
  assert.deepEqual(rows, [{ week: 'a', revenue: 40, aov: 10 }, { week: 'b', revenue: 5, aov: null }]);
  const columns = joinComparison(rows, [{ week: 'a', revenue: 20, aov: 5 }], ['week'], ['revenue']);
  assert.deepEqual(columns, [{ name: 'revenue_prev', role: 'previous', of: 'revenue' }, { name: 'revenue_variation', role: 'variation', of: 'revenue' }]);
  assert.deepEqual(rows.map((row) => [row.revenue_prev, row.revenue_variation]), [[20, 1], [null, null]]);
  assert.deepEqual(sortRows(rows, ['revenue', 'week'], false).map((row) => row.week), ['a', 'b']);
});

// An engine whose rows name the time their way (Supabase's time column): the simple queries keep its name, the answer
// has the periods in `date`
const ownTime = {
  name: 'Engine', timeColumn: 'day', rowLimit: 1000,
  measures: { revenue: { parts: { add: 'sum' }, label: 'Revenue', format: 'eur' } }, dimensions: { country: {} },
};

test('engine layer: the time of the engine, in the column date of the answer', () => {
  const spec = { contract: 2, mode: 'semantic', measures: ['revenue'], dimensions: ['country'], date_granularity: 'month', date_range: ['2026-01-01', '2026-02-28'], sort_by: 'date', sort_ascending: false };
  const plan = planQueries(spec, ownTime);
  assert.deepEqual(plan.queries[0].order, [['day', 'desc'], ['country', 'asc']]);
  const answer = composeAnswer(plan, [[{ day: '2026-01-01T00:00:00', country: 'FR', revenue: 1 }, { day: '2026-02-01', country: 'FR', revenue: 2 }]]);
  assert.deepEqual(answer, {
    contract: 2,
    columns: [{ name: 'date' }, { name: 'country' }, { name: 'revenue', label: 'Revenue', format: 'eur' }],
    rows: [{ date: '2026-02-01', country: 'FR', revenue: 2 }, { date: '2026-01-01', country: 'FR', revenue: 1 }],
    meta: {},
  });
});

test('engine layer: a variation the engine computes itself is kept as it is, never recomputed', () => {
  const engine = { ...ownTime, native: { comparisons: ['like_for_like'] } };
  const spec = { contract: 2, mode: 'semantic', measures: ['revenue'], date_range: ['2026-01-01', '2026-01-31'], period_comparison_method: 'like_for_like' };
  const plan = planQueries(spec, engine);
  assert.equal(plan.queries[0].period_comparison_method, 'like_for_like');
  // 107 against 100 is +7 %; the stores open both years grew 1.5 %: the engine's variation stays. Null stays null.
  const answer = composeAnswer(plan, [[{ revenue: 107, revenue_prev: 100, revenue_variation: 0.015 }]]);
  assert.deepEqual(answer.rows, [{ revenue: 107, revenue_prev: 100, revenue_variation: 0.015 }]);
  assert.deepEqual(answer.columns.slice(1), [{ name: 'revenue_prev', role: 'previous', of: 'revenue' }, { name: 'revenue_variation', role: 'variation', of: 'revenue' }]);
  assert.equal(composeAnswer(plan, [[{ revenue: 107, revenue_prev: 100, revenue_variation: null }]]).rows[0].revenue_variation, null);
  // Where the engine wrote none: a ratio
  assert.equal(composeAnswer(plan, [[{ revenue: 107, revenue_prev: 100 }]]).rows[0].revenue_variation, 0.07);
});
