// src/answer.js: what the columns of an answer say, read in one place, and the refusals of an answer that does not
// describe its rows (contract 2)
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DATE, VARIATIONS, answerColumn, binWidth, checkAnswer, checkDateName, columnsFor, comparisonNote, formatOf, isVariation,
  labelKey, labelOf, previousColumn, variationColumn, variationError, variationFormat,
} from '../src/answer.js';
import { formatVariation, readVariation } from '../src/format.js';

// The example of the contract: a time series by country, with a comparison, of a rate read in points
const ANSWER = {
  contract: 2,
  columns: [
    { name: 'date' },
    { name: 'country', label: 'Country' },
    { name: 'placement_rate', label: 'Placement rate', format: 'pct', variation: 'absolute' },
    { name: 'placement_rate_prev', role: 'previous', of: 'placement_rate' },
    { name: 'placement_rate_variation', role: 'variation', of: 'placement_rate' },
    { name: 'orders', format: 'int' },
    { name: 'orders_ly', role: 'previous', of: 'orders' },
    { name: 'orders_change', role: 'variation', of: 'orders' },
    { name: 'price', bin_width: 10 },
  ],
  rows: [{ date: '2026-10-01', country: 'France', placement_rate: 0.32, placement_rate_prev: 0.30, placement_rate_variation: 0.02, orders: 12, orders_ly: 10, orders_change: 0.25 }],
  meta: { sql: 'select ...', computed_at: '2026-12-16T09:00:00Z' },
};

const SPEC = {
  contract: 2, mode: 'semantic', measures: ['placement_rate', 'orders'], dimensions: ['country', 'price'], date_granularity: 'month',
  period_comparison_method: 'previous_period',
};

test('answerColumn and labelOf: the entry of a column, its label, else its name', () => {
  assert.deepEqual(answerColumn(ANSWER, 'country'), { name: 'country', label: 'Country' });
  assert.equal(answerColumn(ANSWER, 'nothing'), null);
  assert.equal(answerColumn({}, 'country'), null);
  assert.equal(answerColumn(null, 'country'), null);
  assert.equal(labelOf(ANSWER, 'country'), 'Country');
  assert.equal(labelOf(ANSWER, 'date'), 'date');
  assert.equal(labelOf(ANSWER, 'nothing'), 'nothing');
});

test('formatOf: the attribute of the tag, then the column; previous and variation follow their measure', () => {
  assert.equal(formatOf(ANSWER, 'placement_rate'), 'pct');
  assert.equal(formatOf(ANSWER, 'placement_rate', 'dec'), 'dec');
  assert.equal(formatOf(ANSWER, 'country'), null);
  assert.equal(formatOf(ANSWER, 'nothing'), null);
  assert.equal(formatOf(ANSWER, 'placement_rate_prev'), 'pct');
  // An absolute variation is in the format of its measure; a ratio in pct
  assert.equal(formatOf(ANSWER, 'placement_rate_variation'), 'pct');
  assert.equal(formatOf(ANSWER, 'orders_ly'), 'int');
  assert.equal(formatOf(ANSWER, 'orders_change'), 'pct');
  assert.equal(formatOf({ columns: [{ name: 'n', format: 'int', variation: 'absolute' }, { name: 'd', role: 'variation', of: 'n' }] }, 'd'), 'int');
});

test('previousColumn and variationColumn: by their role and of, whatever their name', () => {
  assert.equal(previousColumn(ANSWER, 'placement_rate'), 'placement_rate_prev');
  assert.equal(previousColumn(ANSWER, 'orders'), 'orders_ly');
  assert.equal(variationColumn(ANSWER, 'orders'), 'orders_change');
  assert.equal(previousColumn(ANSWER, 'country'), null);
  // A column named <m>_prev without its role is not the previous value
  assert.equal(previousColumn({ columns: [{ name: 'revenue' }, { name: 'revenue_prev' }] }, 'revenue'), null);
  assert.equal(variationColumn({ columns: [{ name: 'revenue' }, { name: 'revenue_variation' }] }, 'revenue'), null);
});

test('variationFormat: the attribute of the tag first, then the column, ratio by default; another value throws', () => {
  assert.deepEqual(VARIATIONS, ['ratio', 'absolute']);
  assert.equal(variationFormat(ANSWER, 'placement_rate'), 'absolute');
  assert.equal(variationFormat(ANSWER, 'orders'), 'ratio');
  assert.equal(variationFormat(ANSWER, 'orders', 'absolute'), 'absolute');
  assert.equal(variationFormat(ANSWER, 'placement_rate', 'ratio'), 'ratio');
  assert.equal(variationFormat(ANSWER, 'placement_rate', ''), 'absolute');
  assert.throws(() => variationFormat(ANSWER, 'orders', 'points'), { message: 'variation is ratio or absolute, not "points"' });
  assert.equal(variationError('points'), 'variation is ratio or absolute, not "points"');
  assert.equal(isVariation('absolute'), true);
  assert.equal(isVariation('points'), false);
});

test('binWidth: the width a dimension was cut into, null when the server did not cut it', () => {
  assert.equal(binWidth(ANSWER, 'price'), 10);
  assert.equal(binWidth(ANSWER, 'country'), null);
  assert.equal(binWidth({ columns: [{ name: 'price', bin_width: 0 }] }, 'price'), null);
  assert.equal(binWidth({ columns: [{ name: 'price', bin_width: '10' }] }, 'price'), null);
});

test('labelKey: by, else date for a time series, else none', () => {
  assert.equal(DATE, 'date');
  assert.equal(labelKey({ date_granularity: 'month' }, 'country'), 'country');
  assert.equal(labelKey({ date_granularity: 'month' }), 'date');
  assert.equal(labelKey({ measures: ['revenue'] }), null);
  assert.equal(labelKey(null), null);
});

test('checkDateName: date is the column of the periods of a time series', () => {
  const message = 'date is the column of the periods of a time series: with date_granularity, no dimension, attribute or measure alias may be named date.';
  assert.throws(() => checkDateName({ date_granularity: 'month', dimensions: ['date'] }), { message });
  assert.throws(() => checkDateName({ date_granularity: 'month', attributes: ['date'] }), { message });
  assert.throws(() => checkDateName({ date_granularity: 'month', measures: ['max(day) as date'] }), { message });
  assert.doesNotThrow(() => checkDateName({ dimensions: ['date'] }));
  assert.doesNotThrow(() => checkDateName({ date_granularity: 'week', dimensions: ['day'] }));
});

test('columnsFor: the columns of the answer, from the query alone', () => {
  assert.deepEqual(columnsFor({ measures: ['revenue'], dimensions: ['country'], attributes: ['city'] }), [
    { name: 'country' }, { name: 'city' }, { name: 'revenue' },
  ]);
  // The periods first; an alias is a label; labels, formats and variations given by measure
  assert.deepEqual(columnsFor({ date_granularity: 'month', measures: ['sum(ca) as CA', 'rate'] }, {
    labels: { rate: 'Rate' }, formats: { rate: 'pct' }, variations: { rate: 'absolute' },
  }), [
    { name: 'date' }, { name: 'sum(ca) as CA', label: 'CA' }, { name: 'rate', label: 'Rate', format: 'pct', variation: 'absolute' },
  ]);
  // normalized: the measures are shares; bins: the width on the dimension
  assert.deepEqual(columnsFor({ measures: ['n'], dimensions: ['price'], bins: { price: 5 }, normalized: true }), [
    { name: 'price', bin_width: 5 }, { name: 'n', format: 'pct' },
  ]);
  // A comparison: the column of the previous period of each measure, and of its variation with variationColumns
  assert.deepEqual(columnsFor({ measures: ['revenue'], period_comparison_method: 'year' }), [
    { name: 'revenue' },
    { name: 'revenue_prev', role: 'previous', of: 'revenue' },
  ]);
  assert.deepEqual(columnsFor({ measures: ['revenue', 'orders'], period_comparison_method: 'year' }, { variationColumns: true }), [
    { name: 'revenue' },
    { name: 'orders' },
    { name: 'revenue_prev', role: 'previous', of: 'revenue' },
    { name: 'revenue_variation', role: 'variation', of: 'revenue' },
    { name: 'orders_prev', role: 'previous', of: 'orders' },
    { name: 'orders_variation', role: 'variation', of: 'orders' },
  ]);
  assert.deepEqual(columnsFor({ measures: ['revenue'] }, { variationColumns: true }), [{ name: 'revenue' }]);
  // A time series in breakdown: the periods in place of the dimensions
  assert.deepEqual(columnsFor({ date_granularity: 'month', dimensions: ['country'], breakdown: 'channel', measures: ['revenue'] }).map((column) => column.name), ['date', 'channel', 'revenue']);
  assert.throws(() => columnsFor({ measures: ['rate'] }, { variations: { rate: 'points' } }), { message: 'rate: variation is ratio or absolute, not "points"' });
  assert.throws(() => columnsFor({ date_granularity: 'day', dimensions: ['date'] }), /date is the column of the periods/);
  assert.throws(() => columnsFor(null), { message: 'columnsFor reads a query' });
});

test('checkAnswer: an answer that describes its rows passes, an error answer passes as it is', () => {
  assert.equal(checkAnswer(SPEC, ANSWER), ANSWER);
  const error = { contract: 2, error: 'refused' };
  assert.equal(checkAnswer(SPEC, error), error);
  assert.doesNotThrow(() => checkAnswer({ measures: ['revenue'] }, { contract: 2, columns: [{ name: 'revenue' }], rows: [] }));
  // A query of mode named answers any columns, with their roles
  assert.doesNotThrow(() => checkAnswer({ mode: 'named', name: 'q' }, {
    contract: 2,
    columns: [{ name: 'store', role: 'dimension' }, { name: 'sales', role: 'measure' }, { name: 'sales_ly', role: 'previous', of: 'sales' }],
    rows: [{ store: 'A', sales: 1, sales_ly: 2 }],
  }));
});

test('comparisonNote: the note of the column of variation, else of the previous value; null when none', () => {
  const noted = (notes) => ({ columns: [
    { name: 'revenue' },
    { name: 'revenue_prev', role: 'previous', of: 'revenue', ...(notes.previous !== undefined ? { note: notes.previous } : {}) },
    { name: 'revenue_variation', role: 'variation', of: 'revenue', ...(notes.variation !== undefined ? { note: notes.variation } : {}) },
  ] });
  assert.equal(comparisonNote(noted({ previous: 'Date to date', variation: 'Comparable days' }), 'revenue'), 'Comparable days');
  assert.equal(comparisonNote(noted({ previous: ' Date to date ' }), 'revenue'), 'Date to date');
  assert.equal(comparisonNote(noted({}), 'revenue'), null);
  assert.equal(comparisonNote(ANSWER, 'orders'), null);
  // a note on the measure itself is not the note of its comparison
  assert.equal(comparisonNote({ columns: [{ name: 'revenue', note: 'x' }] }, 'revenue'), null);
});

test('checkAnswer: a note is a text, on any column', () => {
  const with_ = (columns) => ({ contract: 2, columns: [...ANSWER.columns, ...columns], rows: [] });
  const noted = { ...ANSWER, columns: ANSWER.columns.map((column) => (column.role ? { ...column, note: 'Comparable days, constant scope' } : column)) };
  assert.equal(checkAnswer(SPEC, noted), noted);
  assert.doesNotThrow(() => checkAnswer(SPEC, with_([{ name: 'x', note: 'Any column' }])));
  assert.throws(() => checkAnswer(SPEC, with_([{ name: 'x', note: '' }])), { message: 'The column x has note "": a note is a text that says how the comparison was made ("date to date"), or no note at all.' });
  assert.throws(() => checkAnswer(SPEC, with_([{ name: 'x', note: '  ' }])), /The column x has note "  ": a note is a text/);
  assert.throws(() => checkAnswer(SPEC, with_([{ name: 'x', note: 3 }])), /The column x has note 3: a note is a text/);
  assert.throws(() => checkAnswer(SPEC, with_([{ name: 'x', note: null }])), /The column x has note null: a note is a text/);
});

test('checkAnswer: no columns', () => {
  assert.throws(() => checkAnswer(SPEC, { contract: 2, rows: [] }), {
    message: 'The answer has no columns: contract 2 describes each column of the rows in "columns" (https://unytics.io/bi-components/reference/query-contract/#the-answer).',
  });
});

test('checkAnswer: the meta keys of contract 1, each with what to write instead', () => {
  const answer = (meta) => ({ contract: 2, columns: ANSWER.columns, rows: [], meta });
  assert.throws(() => checkAnswer(SPEC, answer({ formats: { revenue: 'eur' } })), { message: 'meta.formats is contract 1: write it as "format" on the column revenue (contract 2).' });
  assert.throws(() => checkAnswer(SPEC, answer({ labels: { revenue: 'Revenue' } })), { message: 'meta.labels is contract 1: write it as "label" on the column revenue (contract 2).' });
  assert.throws(() => checkAnswer(SPEC, answer({ comparisons: { revenue: 'revenue_prev' } })), { message: 'meta.comparisons is contract 1: write it as a column with role: "previous" and of: "revenue" (contract 2).' });
  assert.throws(() => checkAnswer(SPEC, answer({ bins: { price: 10 } })), { message: 'meta.bins is contract 1: write it as "bin_width" on the column price (contract 2).' });
  assert.throws(() => checkAnswer(SPEC, answer({ time_col: 'month' })), { message: 'meta.time_col is contract 1: write the periods in the column "date" (contract 2).' });
});

test('checkAnswer: a column that is not one, a wrong variation or role', () => {
  const with_ = (columns) => ({ contract: 2, columns: [...ANSWER.columns, ...columns], rows: [] });
  assert.throws(() => checkAnswer(SPEC, with_(['revenue'])), /Each entry of "columns" is an object with a name/);
  assert.throws(() => checkAnswer(SPEC, with_([{ label: 'Revenue' }])), /Each entry of "columns" is an object with a name/);
  assert.throws(() => checkAnswer(SPEC, with_([{ name: 'x', variation: 'points' }])), { message: 'The column x: variation is ratio or absolute, not "points".' });
  assert.throws(() => checkAnswer(SPEC, with_([{ name: 'x', role: 'current' }])), /The column x has role "current": a role is previous or variation/);
  assert.throws(() => checkAnswer(SPEC, with_([{ name: 'x', role: 'measure' }])), /The column x has role "measure": only the answer to a query of mode named says it/);
});

test('checkAnswer: a role without of, or of that names no measure of the query', () => {
  const with_ = (column) => ({ contract: 2, columns: [...ANSWER.columns.slice(0, 3), column], rows: [] });
  assert.throws(() => checkAnswer(SPEC, with_({ name: 'revenue_prev', role: 'previous' })), { message: 'The column revenue_prev has role "previous" but of names no measure of the query.' });
  assert.throws(() => checkAnswer(SPEC, with_({ name: 'revenue_prev', role: 'previous', of: 'revenue' })), { message: 'The column revenue_prev has role "previous" but of names no measure of the query.' });
  assert.throws(() => checkAnswer(SPEC, with_({ name: 'v', role: 'variation', of: 'country' })), { message: 'The column v has role "variation" but of names no measure of the query.' });
});

test('checkAnswer: a time series without date, a name of the query with no column', () => {
  const without = (name) => ({ contract: 2, columns: ANSWER.columns.filter((column) => column.name !== name), rows: [] });
  assert.throws(() => checkAnswer(SPEC, without('date')), { message: 'A query with date_granularity is answered with its periods in the column "date"; this answer has none.' });
  assert.throws(() => checkAnswer({ measures: ['revenue'], dimensions: ['country'] }, { contract: 2, columns: [], rows: [] }), {
    message: 'The answer does not describe country, revenue in "columns": each name of the query has a column.',
  });
  // A time series in breakdown: the periods in place of the dimensions
  assert.doesNotThrow(() => checkAnswer(
    { date_granularity: 'month', dimensions: ['country'], breakdown: 'channel', measures: ['revenue'] },
    { contract: 2, columns: [{ name: 'date' }, { name: 'channel' }, { name: 'revenue' }], rows: [] },
  ));
});

test('checkAnswer: a key of the rows that columns does not describe', () => {
  const answer = { contract: 2, columns: [{ name: 'revenue' }], rows: [{ revenue: 1, revenue_prev: 2 }] };
  assert.throws(() => checkAnswer({ measures: ['revenue'] }, answer), { message: 'The rows hold revenue_prev, which "columns" does not describe: each key of the rows has a column.' });
});

test('checkAnswer: a variation column that no row holds', () => {
  const spec = { contract: 2, mode: 'semantic', measures: ['revenue'], period_comparison_method: 'year' };
  const columns = columnsFor(spec, { variationColumns: true });
  const message = 'The column revenue_variation has role "variation" but no row holds it: write its values, or leave it out and the components compute the variation from the previous value.';
  assert.throws(() => checkAnswer(spec, { contract: 2, columns, rows: [{ revenue: 110, revenue_prev: 100 }] }), { message });
  // Held by one row, null or not, it passes; with no rows there is nothing to check
  assert.doesNotThrow(() => checkAnswer(spec, { contract: 2, columns, rows: [{ revenue: 1, revenue_prev: null }, { revenue: 110, revenue_prev: 100, revenue_variation: null }] }));
  assert.doesNotThrow(() => checkAnswer(spec, { contract: 2, columns, rows: [] }));
  // A previous column no row holds is not refused
  assert.doesNotThrow(() => checkAnswer(spec, { contract: 2, columns: columnsFor(spec), rows: [{ revenue: 110 }] }));
});

test('columnsFor for a comparison with previous values only: the readers compute the variation from them', () => {
  const spec = { contract: 2, mode: 'semantic', measures: ['revenue'], dimensions: ['country'], period_comparison_method: 'year' };
  const answer = checkAnswer(spec, { contract: 2, columns: columnsFor(spec, { formats: { revenue: 'eur' } }), rows: [{ country: 'France', revenue: 110, revenue_prev: 100 }] });
  assert.equal(variationColumn(answer, 'revenue'), null);
  const variation = readVariation(answer.rows[0], answer, 'revenue');
  assert.ok(Math.abs(variation.value - 0.1) < 1e-12);
  assert.equal(formatVariation(variation, 'eur', { locale: 'en' }), '+10%');
});
