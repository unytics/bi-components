// A tag that cites a result of query_data (table="q_...") reads its entry of state in the page, never the engine
// (src/state_results.js, and window.dashboard.query in src/dashboard.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { answerFromState, readState, isStateResult } from '../src/state_results.js';
import { createDashboard } from '../src/dashboard.js';

const ENTRY = {
  columns: [
    { name: 'region', type: 'text', label: 'Region' },
    { name: 'revenue', type: 'number', label: 'Revenue', format: 'eur' },
    { name: 'tickets', type: 'number', label: 'Tickets', format: 'int' },
  ],
  rows: [
    { region: 'North', revenue: 350500, tickets: 5790 },
    { region: 'Paris area', revenue: 554800, tickets: 7640 },
    { region: 'South', revenue: 428700, tickets: 6290 },
  ],
  meta: { computed_at: '2026-12-09T10:00:00Z', row_count: 3 },
};

// A document with entries of state, as the server writes them
function fakeDocument(entries) {
  const elements = Object.entries(entries).map(([id, text]) => ({ textContent: text, getAttribute: (name) => (name === 'data-bi-state' ? id : null) }));
  return {
    documentElement: { lang: 'fr', dataset: {}, closest: () => ({ getAttribute: () => 'fr' }), getAttribute: () => 'fr' },
    head: null,
    querySelectorAll: (selector) => (selector.includes('data-bi-state') ? elements : []),
    getElementById: () => null,
  };
}

test('the name of a result: q_ and 8 hexadecimal digits', () => {
  assert.ok(isStateResult('q_1a2b3c4d'));
  assert.ok(isStateResult(' q_1a2b3c4d '));
  for (const name of ['q_1a2b3c4', 'q_1A2B3C4D', 'sales', 'q_1a2b3c4d5', '', null]) {
    assert.ok(!isStateResult(name), String(name));
  }
});

test('answerFromState: the columns asked, never aggregated again, with the labels, formats and time of the result', () => {
  const answer = answerFromState('q_1a2b3c4d', ENTRY, { mode: 'table', table: 'q_1a2b3c4d', metrics: ['revenue'], dimensions: ['region'], sort_by: 'revenue', sort_ascending: false, limit: 2 });
  assert.deepEqual(answer.rows, [{ region: 'Paris area', revenue: 554800 }, { region: 'South', revenue: 428700 }]);
  assert.deepEqual(answer.meta, { labels: { region: 'Region', revenue: 'Revenue' }, formats: { revenue: 'eur' }, computed_at: '2026-12-09T10:00:00Z', row_count: 3 });
  // by must cover the grain: a total of a result by region would be an aggregation
  assert.throws(() => answerFromState('q_1a2b3c4d', ENTRY, { metrics: ['revenue'], dimensions: [] }), /one row per region: "by" must name region/);
  assert.throws(() => answerFromState('q_1a2b3c4d', ENTRY, { metrics: ['margin'], dimensions: ['region'] }), /has no column margin\. Its columns: region, revenue, tickets/);
  assert.throws(() => answerFromState('q_1a2b3c4d', ENTRY, { metrics: ['revenue'], dimensions: ['region'], date_granularity: 'month' }), /"time" cannot regroup it/);
});

test('readState: the entry of a result in the document, or null', () => {
  const doc = fakeDocument({ q_1a2b3c4d: JSON.stringify(ENTRY), q_00000000: '{not json' });
  assert.deepEqual(readState(doc, 'q_1a2b3c4d'), ENTRY);
  assert.equal(readState(doc, 'q_00000000'), null);
  assert.equal(readState(doc, 'q_ffffffff'), null);
  assert.equal(readState(doc, 'sales'), null);
});

test('window.dashboard.query: a result of the page is read there, without the engine; a missing one is "not kept"', async (t) => {
  const asked = [];
  const engine = { query: async (spec) => { asked.push(spec); return { rows: [{ revenue: 1 }], meta: {} }; } };
  const previous = globalThis.document;
  t.after(() => { globalThis.document = previous; });
  globalThis.document = fakeDocument({ q_1a2b3c4d: JSON.stringify(ENTRY) });
  const dashboard = createDashboard(engine).dashboard;
  const answer = await dashboard.query({ table: 'q_1a2b3c4d', metrics: ['tickets'], dimensions: ['region'] });
  assert.deepEqual(answer.rows.map((row) => row.tickets), [5790, 7640, 6290]);
  await assert.rejects(dashboard.query({ table: 'q_ffffffff', metrics: ['revenue'], dimensions: [] }), /Chiffres non conservés : le résultat q_ffffffff n'est pas dans cette page/);
  assert.deepEqual(asked, [], 'no query reaches the engine');
  // Any other table, and the named measures, go to the engine as before
  await dashboard.query({ table: 'sales', metrics: ['sum(revenue)'], dimensions: [] });
  await dashboard.query({ metrics: ['revenue'], dimensions: [] });
  assert.deepEqual(asked.map((spec) => spec.mode), ['table', 'semantic']);
});
