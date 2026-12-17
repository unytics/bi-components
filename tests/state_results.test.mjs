// A tag that cites a result of query_data (table="q_...") reads its entry of state in the page, never the engine
// (src/state_results.js, and window.dashboard.query in src/dashboard.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { answerFromState, readState, isStateResult } from '../src/state_results.js';
import { createDashboard } from '../src/dashboard.js';
import { columnsFor } from '../src/answer.js';

const ENTRY = {
  contract: 2,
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

test('answerFromState: the columns asked, never aggregated again, described with the labels and formats of the result', () => {
  const answer = answerFromState('q_1a2b3c4d', ENTRY, { mode: 'table', table: 'q_1a2b3c4d', measures: ['revenue'], dimensions: ['region'], sort_by: 'revenue', sort_ascending: false, limit: 2 });
  assert.deepEqual(answer.rows, [{ region: 'Paris area', revenue: 554800 }, { region: 'South', revenue: 428700 }]);
  // An answer of contract 2: its columns, without the type of the entry (its grain)
  assert.deepEqual(answer.columns, [{ name: 'region', label: 'Region' }, { name: 'revenue', label: 'Revenue', format: 'eur' }]);
  assert.deepEqual(answer.meta, { computed_at: '2026-12-09T10:00:00Z', row_count: 3 });
  assert.equal(answer.contract, 2);
  // by must cover the grain: a total of a result by region would be an aggregation
  assert.throws(() => answerFromState('q_1a2b3c4d', ENTRY, { measures: ['revenue'], dimensions: [] }), /one row per region: "by" must name region/);
  assert.throws(() => answerFromState('q_1a2b3c4d', ENTRY, { measures: ['margin'], dimensions: ['region'] }), /has no column margin\. Its columns: region, revenue, tickets/);
  assert.throws(() => answerFromState('q_1a2b3c4d', ENTRY, { measures: ['revenue'], dimensions: ['region'], date_granularity: 'month' }), /"time" cannot regroup it/);
});

test('answerFromState: "column as Label" reads the column and shows the label; sort-by names the label or the column', () => {
  const spec = { measures: ['revenue as CA 2026', 'tickets as Tickets vendus'], dimensions: ['region as Région'], sort_by: 'tickets', sort_ascending: false };
  const answer = answerFromState('q_1a2b3c4d', ENTRY, spec);
  // The rows keep the names the tag wrote: the components find their columns there
  assert.deepEqual(answer.rows[0], { 'region as Région': 'Paris area', 'revenue as CA 2026': 554800, 'tickets as Tickets vendus': 7640 });
  assert.deepEqual(answer.rows.map((row) => row['region as Région']), ['Paris area', 'South', 'North']);
  assert.deepEqual(answer.columns, [
    { name: 'region as Région', label: 'Région' },
    { name: 'revenue as CA 2026', label: 'CA 2026', format: 'eur' },
    { name: 'tickets as Tickets vendus', label: 'Tickets vendus', format: 'int' },
  ]);
  // sort-by="CA 2026 asc": buildQuerySpec gives the measure that carries the label
  const ascending = answerFromState('q_1a2b3c4d', ENTRY, { ...spec, sort_by: 'revenue as CA 2026', sort_ascending: true });
  assert.deepEqual(ascending.rows.map((row) => row['revenue as CA 2026']), [350500, 428700, 554800]);
  // A label never stands for a column of the result: the column must exist
  assert.throws(() => answerFromState('q_1a2b3c4d', ENTRY, { measures: ['margin as Marge'], dimensions: ['region'] }), /has no column margin as Marge\. Its columns: region, revenue, tickets/);
  // The grain is covered by a dimension under a label
  assert.doesNotThrow(() => answerFromState('q_1a2b3c4d', ENTRY, { measures: ['revenue'], dimensions: ['region as Région'] }));
});

test('answerFromState: a result of two columns of grain is drawn by both', () => {
  const entry = {
    contract: 2,
    columns: [{ name: 'region', type: 'text' }, { name: 'mois', type: 'date' }, { name: 'ca', type: 'number' }],
    rows: [{ region: 'North', mois: '2026-10-01', ca: 1 }, { region: 'North', mois: '2026-11-01', ca: 2 }, { region: 'South', mois: '2026-10-01', ca: 3 }],
    meta: {},
  };
  const answer = answerFromState('q_1a2b3c4d', entry, { measures: ['ca as CA'], dimensions: ['region', 'mois'] });
  assert.deepEqual(answer.rows, [{ region: 'North', mois: '2026-10-01', 'ca as CA': 1 }, { region: 'North', mois: '2026-11-01', 'ca as CA': 2 }, { region: 'South', mois: '2026-10-01', 'ca as CA': 3 }]);
  assert.throws(() => answerFromState('q_1a2b3c4d', entry, { measures: ['ca'], dimensions: ['region'] }), /one row per region, mois: "by" must name mois/);
});

test('answerFromState: an entry kept with another contract, or with none, is not read: ask for the result again', () => {
  const spec = { measures: ['revenue'], dimensions: ['region'] };
  assert.equal(answerFromState('q_1a2b3c4d', ENTRY, spec).contract, 2);
  const { contract, ...old } = ENTRY;
  assert.throws(() => answerFromState('q_1a2b3c4d', old, spec), { message: 'q_1a2b3c4d was kept with contract none, this page reads contract 2: ask for the result again.' });
  assert.throws(() => answerFromState('q_1a2b3c4d', { ...ENTRY, contract: 1 }, spec), { message: 'q_1a2b3c4d was kept with contract 1, this page reads contract 2: ask for the result again.' });
  assert.equal(contract, 2);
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
  const engine = { query: async (spec) => { asked.push(spec); return { contract: 2, columns: columnsFor(spec), rows: [], meta: {} }; } };
  const previous = globalThis.document;
  t.after(() => { globalThis.document = previous; });
  globalThis.document = fakeDocument({ q_1a2b3c4d: JSON.stringify(ENTRY) });
  const dashboard = createDashboard(engine).dashboard;
  const answer = await dashboard.query({ table: 'q_1a2b3c4d', measures: ['tickets'], dimensions: ['region'] });
  assert.deepEqual(answer.rows.map((row) => row.tickets), [5790, 7640, 6290]);
  await assert.rejects(dashboard.query({ table: 'q_ffffffff', measures: ['revenue'], dimensions: [] }), /Chiffres non conservés : le résultat q_ffffffff n'est pas dans cette page/);
  assert.deepEqual(asked, [], 'no query reaches the engine');
  // Any other table, and the named measures, go to the engine as before
  await dashboard.query({ table: 'sales', measures: ['sum(revenue)'], dimensions: [] });
  await dashboard.query({ measures: ['revenue'], dimensions: [] });
  assert.deepEqual(asked.map((spec) => spec.mode), ['table', 'semantic']);
});

// A result asked with a comparison (query_data compare=...), as the server keeps it: the columns of the engine of
// role previous and variation, whose variation is like-for-like (-0.9 %), not the gap of the two totals (-10 %)
const COMPARED = {
  contract: 2,
  columns: [
    { name: 'brand', type: 'text', label: 'Brand' },
    { name: 'revenue', type: 'number', label: 'Revenue', format: 'eur' },
    { name: 'revenue_prev', type: 'number', role: 'previous', of: 'revenue' },
    { name: 'revenue_variation', type: 'number', role: 'variation', of: 'revenue' },
  ],
  rows: [{ brand: 'North', revenue: 900, revenue_prev: 1000, revenue_variation: -0.009 }],
  meta: { computed_at: '2026-12-09T10:00:00Z', row_count: 1 },
};

test('answerFromState: a measure brings the comparison of the engine, with its roles, as it is', () => {
  const answer = answerFromState('q_1a2b3c4d', COMPARED, { measures: ['revenue as CA'], dimensions: ['brand'] });
  assert.deepEqual(answer.columns, [
    { name: 'brand', label: 'Brand' },
    { name: 'revenue as CA', label: 'CA', format: 'eur' },
    { name: 'revenue_prev', role: 'previous', of: 'revenue as CA' },
    { name: 'revenue_variation', role: 'variation', of: 'revenue as CA' },
  ]);
  assert.deepEqual(answer.rows, [{ brand: 'North', 'revenue as CA': 900, revenue_prev: 1000, revenue_variation: -0.009 }]);
  // The tag names the variation itself, next to its measure: one column, which keeps its role
  const named = answerFromState('q_1a2b3c4d', COMPARED, { measures: ['revenue', 'revenue_variation'], dimensions: ['brand'] });
  assert.deepEqual(named.columns.slice(1), [
    { name: 'revenue', label: 'Revenue', format: 'eur' },
    { name: 'revenue_variation', role: 'variation', of: 'revenue' },
    { name: 'revenue_prev', role: 'previous', of: 'revenue' },
  ]);
  // Alone, a plain number, in the format of a ratio
  const alone = answerFromState('q_1a2b3c4d', COMPARED, { measures: ['revenue_variation'], dimensions: ['brand'] });
  assert.deepEqual(alone.columns.slice(1), [{ name: 'revenue_variation', format: 'pct' }]);
  // A measure without a comparison brings nothing
  assert.deepEqual(answerFromState('q_1a2b3c4d', ENTRY, { measures: ['revenue'], dimensions: ['region'] }).columns.length, 2);
});
