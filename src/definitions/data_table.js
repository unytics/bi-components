// <data-table by="store" measure="revenue, growth" format="revenue:eur:bar, growth:pct:delta" sort-by="revenue desc">
//
// The declaration of a definition (src/registry.js) at the level element: its drawing is the class of
// src/components/data_table.js (datatable.js), which keeps its sort, its pages, its search and its pivot from one
// answer to the next, and asks its total row and its sparklines beside its rows. Pure module.
import { BY_MISTAKES, GRANULARITIES, TABLE_QUERY, maxHeight, measures, tableFormat, variation } from '../attributes.js';
import { totalsSpec } from '../components/table_helpers.js';

const on = (value) => value !== null && value !== undefined && value !== 'false';
const flat = { if: 'breakdown-by', reason: 'is flattened: breakdown-by becomes a column, subtotals are left out' };
const flatSubtotals = { if: 'subtotals', reason: flat.reason };

export default {
  tag: 'data-table',
  level: 'element',
  manifest: {
    kind: 'table',
    summary: 'A table: dimensions, attributes, then measures. A click on a header sorts, a click on a row filters.',
    example: '<data-table by="store" measure="revenue, growth" format="revenue:eur:bar, growth:pct:delta" sort-by="revenue desc" limit="20"></data-table>',
    requires: [['measure', 'by', 'attributes']],
    attributes: {
      ...TABLE_QUERY,
      by: { type: 'dimensions', mistakes: BY_MISTAKES, description: 'One or several dimensions: by="country, channel". A click on a row filters on the first.' },
      measure: measures,
      attributes: { type: 'dimensions', description: 'Columns that describe a dimension: attributes="city, manager".' },
      format: tableFormat,
      'max-height': maxHeight,
      variation,
      totals: { type: 'boolean', description: 'A total row, computed by the engine on everything the table covers, not on the rows loaded. With breakdown-by, a Total column too.' },
      'breakdown-by': { type: 'dimension', description: 'A dimension in columns: a group of columns per value, a column per measure in each.' },
      'breakdown-limit': { type: 'integer', description: 'With breakdown-by: how many values to show in columns, the biggest first with table (12).' },
      subtotals: { type: 'boolean', description: 'With two dimensions or more in by: a subtotal row, computed by the engine, before each group, which opens and closes. With totals, the total row too.' },
      search: { type: 'boolean', description: 'A search box above the table. It filters the rows loaded, on the text of their cells.' },
      'page-size': { type: 'integer', description: 'The rows loaded are shown by pages of this size, with previous and next buttons.' },
      sparkline: { type: 'enum', values: GRANULARITIES, description: 'The grain of the sparkline columns of format, as time (without a value: the date_granularity option, else month).' },
      link: { type: 'text', description: 'A link per row: link="https://shop.example.com/stores/{store}". Each {column} is the value of the row; the first column named shows it. http, https or relative only. In a sandboxed dashboard, only if the Host allows the address.' },
    },
  },
  query: {
    multi: true,
    // A year of months
    breakdownLimit: 12,
  },
  outputs: {
    verdicts: {
      email: { simplified: [flat, flatSubtotals] },
      teams: { simplified: [flat, flatSubtotals] },
      slack: { simplified: [flat, flatSubtotals] },
      google_chat: { simplified: 'is written as a grid of 10 rows and 3 columns at most in Google Chat' },
      xlsx: { simplified: [{ if: 'subtotals', reason: 'is written without its subtotals' }] },
      png: { refused: 'is not a chart: <output-png> draws charts only' },
    },
    // Its columns, its changes and its total row
    block: 'table',
    // totals: the total row, computed by the engine
    queries: (spec, attrs) => {
      const totals = on(attrs.totals) ? totalsSpec(spec) : null;
      return totals ? { totals } : {};
    },
  },
};
