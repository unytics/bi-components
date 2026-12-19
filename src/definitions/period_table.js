// <period-table measure="revenue" time="month" compare="previous" by="country">
//
// The declaration of a definition (src/registry.js) at the level html: a measure by period, a column per period, its
// drawing src/components/period_table.js. Pure module.
import { valueCompare as compareAttribute, dateColumn, format, limit, measure, table, time, title, where } from '../attributes.js';
import { comparisonMethod, splitList } from '../query_spec.js';
import { LEADERBOARD_ROWS, previousSpec } from '../components/explorer_model.js';

// The rows of a value by period asked at most: values x periods
const SERIES_ROWS = 5000;

function methodOf(attrs, state) {
  try {
    return comparisonMethod(attrs.compare ?? null, state.options?.period_comparison_method);
  }
  catch {
    return null;
  }
}

const sizeOf = (attrs) => parseInt(attrs.limit, 10) || LEADERBOARD_ROWS;
const none = (spec) => (spec.mode === 'table' ? [] : null);
const omit = (object, key) => Object.fromEntries(Object.entries(object || {}).filter(([name]) => name !== key));

export default {
  tag: 'period-table',
  level: 'html',
  manifest: {
    kind: 'table',
    summary: 'A measure by period, a column per period: the total and its change, then the period before and the change, or a row per value of a dimension (a click filters the page).',
    example: '<period-table measure="revenue" time="month" compare="previous" by="country"></period-table>',
    requires: [['measure']],
    attributes: {
      table,
      measure,
      time: { ...time, description: 'The period of a column: day, week, month (by default), quarter or year.' },
      by: { type: 'dimension', description: 'A row per value of this dimension, its first values by the measure, then the selected ones. A click on a row filters the page.' },
      limit: { ...limit, description: 'The values of by shown (7).' },
      compare: compareAttribute,
      format,
      title,
      where,
      'date-column': dateColumn,
    },
  },

  query: {
    check(attrs) {
      if (splitList(attrs.measure).length > 1) {
        throw Object.assign(new Error(`<period-table> shows one measure: measure="${splitList(attrs.measure)[0]}".`), { code: 'several-measures' });
      }
    },
    // The total by period
    spec(spec) {
      return { ...spec, dimensions: none(spec), sort_by: null, limit: null };
    },
    // The total of the whole period; with by, its first values and their periods (without its own filter: every
    // value stays, the selected ones marked); with table, the same queries on the period compared
    extras(spec, attrs, state) {
      const [by] = splitList(attrs.by);
      const method = spec.mode === 'table' ? methodOf(attrs, state) : null;
      const total = { ...spec, date_granularity: null };
      const top = by ? { ...total, dimensions: [by], filters: omit(spec.filters, by), sort_by: spec.measures[0], sort_ascending: false, limit: sizeOf(attrs) } : null;
      const series = by ? { ...spec, dimensions: [by], filters: omit(spec.filters, by), period_comparison_method: null, limit: SERIES_ROWS } : null;
      return {
        total,
        top,
        series,
        previous: previousSpec(spec, method),
        total_previous: previousSpec(total, method),
        top_previous: top ? previousSpec(top, method) : null,
      };
    },
  },

  outputs: {
    verdicts: { '*': { refused: 'is a table of the page only, for now' } },
  },
};

