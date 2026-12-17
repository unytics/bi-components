// What the download of a component writes: its columns in the order it shows them, the period column of a time series
// first, labelled as on the chart, and the columns of a comparison after their measure. The download methods of
// ChartElement (every chart, score card and table) are called in Node on an answer (a few globals stand for a page).
import test from 'node:test';
import assert from 'node:assert/strict';
import { exportColumns, exportLabels, toCsv } from '../src/export.js';
import { buildQuerySpec } from '../src/query_spec.js';
import { xlsxFiles } from '../src/xlsx.js';

const defined = {};
globalThis.HTMLElement ??= class {};
globalThis.customElements ??= { define: (name, element) => { defined[name] = element; }, get: (name) => defined[name], whenDefined: async () => {} };
globalThis.window ??= globalThis;
globalThis.document ??= { createElement: () => ({ setAttribute() {} }), querySelector: () => null, querySelectorAll: () => [], documentElement: { lang: 'en' }, addEventListener() {}, baseURI: 'http://localhost/' };
const { ChartElement } = await import('../src/components/base_chart.js');

const BOM = '﻿';

// A component whose last answer is `result`, for the query `spec`, in `lang`
function component(spec, result, { attributes = {}, lang = 'en' } = {}) {
  const made = Object.create(ChartElement.prototype);
  made.getAttribute = (name) => attributes[name] ?? null;
  made.hasAttribute = (name) => Object.hasOwn(attributes, name);
  made.build_spec = () => spec;
  made.last_result = result;
  Object.defineProperty(made, 'language', { value: lang });
  return made;
}

// The cells of the sheet of an Excel download: [ref, value, style]
function sheetCells(table) {
  const sheet = xlsxFiles(JSON.parse(table))['xl/worksheets/sheet1.xml'];
  return [...sheet.matchAll(/<c r="([A-Z]+\d+)"([^>]*)>(?:<v>([^<]*)<\/v>|<is><t[^>]*>([^<]*)<\/t><\/is>)<\/c>/g)]
    .map(([, ref, attributes, number, text]) => [ref, text ?? Number(number), /s="(\d+)"/.exec(attributes)?.[1] ?? '']);
}

// <line-chart measure="revenue" time="day">: its periods are in the column date (contract 2)
const LINE_SPEC = buildQuerySpec({ measure: 'revenue', time: 'day' });
const LINE = {
  contract: 2,
  columns: [{ name: 'date' }, { name: 'revenue', label: 'Revenue', format: 'eur' }],
  rows: [{ date: '2026-12-01', revenue: 120 }, { date: '2026-12-02', revenue: 80.5 }],
  meta: {},
};

test('download of a line chart over time: the period column first, labelled as on the chart', () => {
  assert.deepEqual(exportColumns(LINE, LINE_SPEC), ['date', 'revenue']);
  assert.equal(component(LINE_SPEC, LINE).export_csv(), `${BOM}Day,Revenue\r\n2026-12-01,120\r\n2026-12-02,80.5\r\n`);
  // In the language of the component, as the axis of the chart
  assert.equal(component(LINE_SPEC, LINE, { lang: 'fr' }).export_csv().split('\r\n')[0], `${BOM}Jour,Revenue`);
  // A label the server gives wins
  const labelled = { ...LINE, columns: [{ name: 'date', label: 'Order day' }, LINE.columns[1]] };
  assert.equal(component(LINE_SPEC, labelled).export_csv().split('\r\n')[0], `${BOM}Order day,Revenue`);
});

test('Excel download of a line chart over time: the periods as dates, first, labelled', () => {
  const table = component(LINE_SPEC, LINE).export_xlsx();
  assert.deepEqual(JSON.parse(table).columns, [{ key: 'date', label: 'Day' }, { key: 'revenue', label: 'Revenue', format: 'eur' }]);
  const cells = sheetCells(table);
  assert.deepEqual(cells.slice(0, 2).map((cell) => cell[1]), ['Day', 'Revenue']);
  // 2026-12-01 as an Excel date (days since 1899-12-30), with a date format
  const [ref, value, style] = cells[2];
  assert.equal(ref, 'A2');
  assert.equal(value, 46357);
  assert.notEqual(style, '');
});

test('download of a time series with a breakdown, and of a heatmap over time: the period column too', () => {
  // <line-chart measure="revenue" time="week" breakdown-by="country">
  const spec = buildQuerySpec({ measure: 'revenue', time: 'week', 'breakdown-by': 'country' });
  const answer = { contract: 2, columns: [{ name: 'date' }, { name: 'country' }, { name: 'revenue' }], rows: [{ date: '2026-11-30', country: 'France', revenue: 3 }], meta: {} };
  assert.equal(component(spec, answer).export_csv(), `${BOM}Week,country,revenue\r\n2026-11-30,France,3\r\n`);
  // <heatmap-chart by="store" measure="revenue" time="month">: the periods on X, the stores on Y
  const heatmap = buildQuerySpec({ measure: 'revenue', by: 'store', time: 'month' });
  const cells = { contract: 2, columns: [{ name: 'date' }, { name: 'store' }, { name: 'revenue' }], rows: [{ date: '2026-11-01', store: 'Lyon', revenue: 3 }], meta: {} };
  assert.deepEqual(exportColumns(cells, heatmap), ['date', 'store', 'revenue']);
  assert.equal(exportLabels(cells, heatmap).date, 'Month');
});

test('download of a bar chart without time: unchanged, no period column', () => {
  const spec = buildQuerySpec({ table: 'stores', measure: 'sum(revenue) as Revenue', by: 'region' });
  const answer = { contract: 2, columns: [{ name: 'region' }, { name: 'sum(revenue) as Revenue', label: 'Revenue' }], rows: [{ region: 'Bretagne', 'sum(revenue) as Revenue': 788 }], meta: {} };
  assert.deepEqual(exportColumns(answer, spec), ['region', 'sum(revenue) as Revenue']);
  assert.equal(component(spec, answer).export_csv(), `${BOM}region,Revenue\r\nBretagne,788\r\n`);
  // A row holding a date column it does not show (a server that writes more) adds nothing
  const more = { ...answer, columns: [{ name: 'date' }, ...answer.columns], rows: [{ date: '2026-12-01', ...answer.rows[0] }] };
  assert.deepEqual(exportColumns(more, spec), ['region', 'sum(revenue) as Revenue']);
});

test('download of a comparison: the period compared with and the variation, after their measure', () => {
  // <line-chart measure="revenue, orders" time="month" compare="year">: the answer lists the comparisons last
  const spec = buildQuerySpec({ measure: 'revenue, orders', time: 'month', compare: 'year' }, {}, { multi: true });
  const answer = {
    contract: 2,
    columns: [
      { name: 'date' }, { name: 'revenue', label: 'Revenue', format: 'eur' }, { name: 'orders' },
      { name: 'revenue_prev', role: 'previous', of: 'revenue' },
      { name: 'revenue_variation', role: 'variation', of: 'revenue' },
      { name: 'orders_prev', role: 'previous', of: 'orders', label: 'Orders last year' },
    ],
    rows: [{ date: '2026-11-01', revenue: 110, orders: 4, revenue_prev: 100, revenue_variation: 0.1, orders_prev: 5 }],
    meta: {},
  };
  assert.deepEqual(exportColumns(answer, spec), ['date', 'revenue', 'revenue_prev', 'revenue_variation', 'orders', 'orders_prev']);
  assert.equal(component(spec, answer).export_csv(), [
    `${BOM}Month,Revenue,Revenue (Previous period),Revenue (Change),orders,Orders last year`,
    '2026-11-01,110,100,0.1,4,5',
    '',
  ].join('\r\n'));
  // In Excel: the period compared with in the format of its measure, the variation in pct
  const table = JSON.parse(component(spec, answer, { attributes: { format: 'orders:int' } }).export_xlsx());
  assert.deepEqual(table.columns.map((column) => [column.key, column.format ?? null]), [
    ['date', null], ['revenue', 'eur'], ['revenue_prev', 'eur'], ['revenue_variation', 'pct'], ['orders', 'int'], ['orders_prev', 'int'],
  ]);
  // A comparison column that no row holds is left out
  const without = { ...answer, rows: answer.rows.map(({ orders_prev: _, ...row }) => row) };
  assert.deepEqual(exportColumns(without, spec), ['date', 'revenue', 'revenue_prev', 'revenue_variation', 'orders']);
});

test('download of a named query: the columns of its answer, each comparison after its measure', () => {
  const answer = {
    contract: 2,
    columns: [{ name: 'store', role: 'dimension' }, { name: 'revenue', role: 'measure' }, { name: 'units', role: 'measure' }, { name: 'revenue_prev', role: 'previous', of: 'revenue' }],
    rows: [{ store: 'Lyon', revenue: 2, units: 1, revenue_prev: 1 }],
    meta: {},
  };
  assert.deepEqual(exportColumns(answer, { mode: 'named', query: 'stores' }), ['store', 'revenue', 'revenue_prev', 'units']);
  assert.equal(toCsv(answer.rows, exportColumns(answer, {}), { labels: exportLabels(answer, {}) }).split('\r\n')[0], `${BOM}store,revenue,revenue (Previous period),units`);
});
