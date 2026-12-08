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
  const meta = joinComparison(rows, [{ week: 'a', revenue: 20, aov: 5 }], ['week'], ['revenue']);
  assert.deepEqual(meta, { revenue: 'revenue_prev' });
  assert.deepEqual(rows.map((row) => [row.revenue_prev, row.revenue_variation]), [[20, 1], [null, null]]);
  assert.deepEqual(sortRows(rows, ['revenue', 'week'], false).map((row) => row.week), ['a', 'b']);
});
