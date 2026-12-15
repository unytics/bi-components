import test from 'node:test';
import assert from 'node:assert/strict';

import { buildQuerySpec } from '../src/query_spec.js';
import { totalsSpec } from '../src/components/table_helpers.js';
import { measureCells, pageGrid, pivotCsv, pivotGrid, pivotSpecs, searchGrid } from '../src/components/pivot.js';


const TABLE = { table: 'orders', by: 'country', 'breakdown-by': 'channel', measure: 'sum(revenue) as Revenue, sum(margin) / sum(revenue) as Margin_rate' };
const table = (attrs = {}) => buildQuerySpec({ ...TABLE, ...attrs }, {}, { multi: true, defaultBreakdownLimit: 12 });
const semantic = (attrs = {}) => buildQuerySpec({ by: 'country', 'breakdown-by': 'channel', measure: 'revenue, margin_rate', ...attrs }, {}, { multi: true, defaultBreakdownLimit: 12 });

test('pivotSpecs: without totals nor subtotals, the query of the cells only', () => {
  const spec = table({ 'sort-by': 'Revenue desc' });
  assert.deepEqual(pivotSpecs(spec, { breakdown: 'channel' }), { '': spec });
  assert.equal(spec.breakdown_limit, 12);
});

test('pivotSpecs: without an order, the rows go by their first dimension', () => {
  const specs = pivotSpecs(table(), { breakdown: 'channel' });
  assert.equal(specs[''].sort_by, 'country');
  assert.equal(specs[''].sort_ascending, true);
});

test('pivotSpecs, table mode: the Total column, the total row and the corner', () => {
  const spec = table({ 'sort-by': 'Revenue desc', limit: '10' });
  const specs = pivotSpecs(spec, { breakdown: 'channel', totals: true });
  assert.deepEqual(Object.keys(specs), ['', 'rows', 'columns', 'totals']);
  // rows: the same query without the breakdown, every row
  assert.equal(specs.rows.breakdown, null);
  assert.equal('breakdown_limit' in specs.rows, false);
  assert.deepEqual(specs.rows.dimensions, ['country']);
  assert.equal(specs.rows.limit, null);
  assert.equal(specs.rows.sort_by, 'sum(revenue) as Revenue');
  // columns: the breakdown alone, no order, no limit
  assert.deepEqual(specs.columns.dimensions, ['channel']);
  assert.deepEqual([specs.columns.breakdown, specs.columns.sort_by, specs.columns.limit], [null, null, null]);
  assert.deepEqual(specs.columns.measures, spec.measures);
  // the corner: totalsSpec
  assert.deepEqual(specs.totals, totalsSpec(spec));
});

test('pivotSpecs, semantic mode: the breakdown is the last dimension', () => {
  const spec = semantic({ 'sort-by': 'revenue' });
  assert.deepEqual(spec.dimensions, ['country', 'channel']);
  const specs = pivotSpecs(spec, { breakdown: 'channel', totals: true });
  assert.deepEqual(specs.rows.dimensions, ['country']);
  assert.deepEqual(specs.columns.dimensions, ['channel']);
  assert.deepEqual(specs.totals.dimensions, null);
  // No new field in the query
  for (const query of Object.values(specs)) {
    assert.deepEqual(Object.keys(query).filter((key) => !(key in spec)), []);
  }
});

test('pivotSpecs: one query per level of subtotals, with the breakdown, without attributes nor limit', () => {
  const spec = table({ by: 'country, category, product', attributes: 'brand', 'sort-by': 'Revenue desc', limit: '50' });
  const specs = pivotSpecs(spec, { breakdown: 'channel', subtotals: true, totals: true });
  assert.deepEqual(Object.keys(specs), ['', 'rows', 'columns', 'totals', 'sub1', 'sub1:rows', 'sub2', 'sub2:rows']);
  assert.deepEqual(specs.sub1.dimensions, ['country']);
  assert.deepEqual(specs.sub2.dimensions, ['country', 'category']);
  assert.deepEqual([specs.sub1.attributes, specs.sub1.limit, specs.sub1.breakdown, specs.sub1.breakdown_limit], [[], null, 'channel', 12]);
  // Sorted by a measure: the groups keep that order
  assert.equal(specs.sub2.sort_by, 'sum(revenue) as Revenue');
  assert.deepEqual([specs['sub1:rows'].dimensions, specs['sub1:rows'].breakdown], [['country'], null]);
});

test('pivotSpecs: subtotals sorted by a dimension the level does not have go by its first dimension', () => {
  const spec = semantic({ by: 'country, category', 'breakdown-by': undefined, 'sort-by': 'category' });
  const specs = pivotSpecs(spec, { subtotals: true });
  assert.deepEqual(Object.keys(specs), ['', 'sub1']);
  assert.deepEqual([specs.sub1.dimensions, specs.sub1.sort_by, specs.sub1.sort_ascending, specs.sub1.attributes], [['country'], 'country', true, null]);
});

test('pivotSpecs: no subtotal with one dimension, nor for measures that are not aggregates', () => {
  assert.deepEqual(Object.keys(pivotSpecs(table({ 'breakdown-by': undefined }), { subtotals: true })), ['']);
  const plain = buildQuerySpec({ table: 't', by: 'a, b', measure: 'price' }, {}, { multi: true });
  assert.deepEqual(Object.keys(pivotSpecs(plain, { subtotals: true })), ['']);
});


// Answers as an engine gives them: long rows, one per (dimensions, value)
const cells = {
  rows: [
    { country: 'France', category: 'Glasses', channel: 'Web', revenue: 10, rate: 0.1 },
    { country: 'France', category: 'Glasses', channel: 'Store', revenue: 20, rate: 0.2 },
    { country: 'France', category: 'Lenses', channel: 'Web', revenue: 30, rate: 0.3 },
    { country: 'Spain', category: 'Glasses', channel: 'Store', revenue: 40, rate: 0.4 },
  ],
  meta: {},
};
const answers = {
  '': cells,
  rows: { rows: [{ country: 'France', category: 'Glasses', revenue: 30, rate: 0.15 }, { country: 'France', category: 'Lenses', revenue: 30, rate: 0.3 }, { country: 'Spain', category: 'Glasses', revenue: 40, rate: 0.4 }] },
  columns: { rows: [{ channel: 'Web', revenue: 40, rate: 0.25 }, { channel: 'Store', revenue: 60, rate: 0.33 }] },
  totals: { rows: [{ revenue: 100, rate: 0.29 }] },
  // Spain first: the subtotals are sorted by revenue
  sub1: { rows: [{ country: 'Spain', channel: 'Store', revenue: 40, rate: 0.4 }, { country: 'France', channel: 'Web', revenue: 40, rate: 0.2 }, { country: 'France', channel: 'Store', revenue: 20, rate: 0.2 }] },
  'sub1:rows': { rows: [{ country: 'France', revenue: 60, rate: 0.21 }, { country: 'Spain', revenue: 40, rate: 0.4 }] },
};
const options = { dimensions: ['country', 'category'], breakdown: 'channel', measures: ['revenue', 'rate'] };
const cellOf = (grid, row, measure, value) => row.data[grid.columns.find((column) => column.measure === measure && (value === undefined ? column.total : column.value === value)).name];

test('pivotGrid: values in ascending order, a column per (value, measure), then the Total column', () => {
  const grid = pivotGrid(answers, options);
  assert.deepEqual(grid.values, ['Store', 'Web']);
  assert.deepEqual(grid.columns.map((column) => [column.kind, column.measure ?? column.name, column.value ?? (column.total ? 'Total' : '')]), [
    ['dimension', 'country', ''], ['dimension', 'category', ''],
    ['measure', 'revenue', 'Store'], ['measure', 'rate', 'Store'],
    ['measure', 'revenue', 'Web'], ['measure', 'rate', 'Web'],
    ['measure', 'revenue', 'Total'], ['measure', 'rate', 'Total'],
  ]);
  // Two header rows: the values over their measures
  assert.deepEqual(grid.headers[0].map((cell) => [cell.column?.name ?? cell.value ?? 'Total', cell.span ?? cell.rowspan]), [['country', 2], ['category', 2], ['Store', 2], ['Web', 2], ['Total', 2]]);
  assert.equal(grid.headers[1].length, 6);
  assert.equal(grid.cut, null);
});

test('pivotGrid: every number comes from an answer, none is computed', () => {
  const { sub1: _, ...withoutSubtotals } = answers;
  const grid = pivotGrid(withoutSubtotals, options);
  const rows = grid.rows.filter((row) => row.kind === 'row');
  assert.deepEqual(rows.map((row) => [row.data.country, row.data.category]), [['France', 'Glasses'], ['France', 'Lenses'], ['Spain', 'Glasses']]);
  assert.equal(cellOf(grid, rows[0], 'rate', 'Store'), 0.2);
  assert.equal(cellOf(grid, rows[0], 'rate'), 0.15);  // the rate of the row, not a sum
  assert.equal(cellOf(grid, rows[1], 'revenue', 'Store'), undefined);  // nothing sold: an empty cell
  assert.equal(cellOf(grid, grid.total, 'rate', 'Web'), 0.25);
  assert.equal(cellOf(grid, grid.total, 'rate'), 0.29);
});

test('pivotGrid: a subtotal row before each group, in the order of its query', () => {
  const grid = pivotGrid(answers, options);
  assert.deepEqual(grid.rows.map((row) => [row.kind, row.data.country, row.data.category]), [
    ['subtotal', 'Spain', undefined], ['row', 'Spain', 'Glasses'],
    ['subtotal', 'France', undefined], ['row', 'France', 'Glasses'], ['row', 'France', 'Lenses'],
  ]);
  const france = grid.rows[2];
  assert.equal(cellOf(grid, france, 'revenue', 'Web'), 40);
  assert.equal(cellOf(grid, france, 'rate'), 0.21);
  assert.deepEqual(grid.rows[3].parents, [france]);
});

test('pivotGrid: without the answers of the totals, no Total column and no total row', () => {
  const grid = pivotGrid({ '': cells }, options);
  assert.equal(grid.columns.some((column) => column.total), false);
  assert.equal(grid.total, null);
  assert.equal(grid.rows.length, 3);
});

test('pivotGrid: one measure, one header row; columnLimit keeps the first values of the answer', () => {
  const grid = pivotGrid({ '': cells }, { ...options, measures: ['revenue'], columnLimit: 1 });
  assert.deepEqual(grid.values, ['Web']);
  assert.deepEqual(grid.cut, { shown: 1, total: 2 });
  assert.equal(grid.headers.length, 1);
  assert.deepEqual(grid.headers[0].map((cell) => cell.column.value ?? cell.column.name), ['country', 'category', 'Web']);
});

test('pivotGrid: subtotals without breakdown, the measures in their own columns', () => {
  const grid = pivotGrid({
    '': { rows: [{ a: 1, b: 'x', m: 5 }, { a: 2, b: 'y', m: 6 }, { a: 1, b: 'z', m: 7 }] },
    sub1: { rows: [{ a: 1, m: 12 }, { a: 2, m: 6 }] },
    totals: { rows: [{ m: 18 }] },
  }, { dimensions: ['a', 'b'], measures: ['m'] });
  assert.deepEqual(grid.columns.map((column) => column.name), ['a', 'b', 'm']);
  assert.deepEqual(grid.rows.map((row) => [row.kind, row.data.a, row.data.b, row.data.m]), [
    ['subtotal', 1, undefined, 12], ['row', 1, 'x', 5], ['row', 1, 'z', 7], ['subtotal', 2, undefined, 6], ['row', 2, 'y', 6],
  ]);
  assert.deepEqual(grid.total.data, { m: 18 });
});

test('pivotGrid: two levels of subtotals', () => {
  const rows = [{ a: 1, b: 1, c: 1, m: 1 }, { a: 1, b: 1, c: 2, m: 2 }, { a: 1, b: 2, c: 1, m: 3 }];
  const grid = pivotGrid({ '': { rows }, sub1: { rows: [{ a: 1, m: 6 }] }, sub2: { rows: [{ a: 1, b: 1, m: 3 }, { a: 1, b: 2, m: 3 }] } }, { dimensions: ['a', 'b', 'c'], measures: ['m'] });
  assert.deepEqual(grid.rows.map((row) => `${row.kind}${row.level}`), ['subtotal1', 'subtotal2', 'row2', 'row2', 'subtotal2', 'row2']);
});

test('measureCells: every cell of a measure, all values together, never the Total column', () => {
  const grid = pivotGrid(answers, options);
  assert.deepEqual(measureCells(grid, 'revenue').map((cell) => cell.value).filter((value) => value !== undefined).sort(), [10, 20, 30, 40]);
});

test('searchGrid and pageGrid: a group kept by one of its rows, pages that count the rows', () => {
  const grid = pivotGrid(answers, options);
  const lenses = searchGrid(grid.rows, (row) => row.data.category === 'Lenses');
  assert.deepEqual(lenses.map((row) => [row.kind, row.data.country]), [['subtotal', 'France'], ['row', 'France']]);
  // Pages of one row: the subtotal of France is repeated at the top of page 3
  const pages = [0, 1, 2].map((page) => pageGrid(grid.rows, page, 1));
  assert.deepEqual(pages.map((page) => page.rows.map((row) => `${row.kind}:${row.data.category ?? row.data.country}`)), [
    ['subtotal:Spain', 'row:Glasses'], ['subtotal:France', 'row:Glasses'], ['subtotal:France', 'row:Lenses'],
  ]);
  assert.deepEqual([pages[0].pages, pages[0].total], [3, 3]);
  // A closed group: its subtotal row only, counted as one row
  const closed = new Set([grid.rows[2].key]);
  const all = pageGrid(grid.rows, 0, 0, closed);
  assert.deepEqual(all.rows.map((row) => `${row.kind}:${row.data.country}`), ['subtotal:Spain', 'row:Spain', 'subtotal:France']);
  assert.equal(all.total, 2);
});

test('pivotCsv: the grid as shown, a column per (value, measure), subtotal and total rows marked', () => {
  const grid = pivotGrid(answers, options);
  const csv = pivotCsv(grid, { label: (name) => name.toUpperCase() });
  assert.deepEqual(csv.columns.map((column) => csv.labels[column]), ['Row', 'COUNTRY', 'CATEGORY', 'Store · REVENUE', 'Store · RATE', 'Web · REVENUE', 'Web · RATE', 'Total · REVENUE', 'Total · RATE']);
  assert.deepEqual(csv.rows.map((row) => row[csv.columns[0]]), ['Subtotal', '', 'Subtotal', '', '', 'Total']);
  assert.equal(csv.rows.at(-1)[csv.columns.at(-1)], 0.29);
});
