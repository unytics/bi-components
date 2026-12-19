// <histogram-chart table="orders" by="amount" bins="20">, <histogram-chart by="basket_amount" measure="orders" bin-width="50">:
// how the values of a number spread, one bar per bin. The engine computes the bins (`bins` of the query): the browser
// never has the rows.
//
// The declaration of a definition (src/registry.js) at the level element: its drawing is the class of
// src/components/histogram_chart.js, which asks the bounds of by before its bins (bins="20" with table) and filters a
// range on a click. Pure module.
import { BY_MISTAKES, HISTOGRAM_ATTRIBUTES, measure } from '../attributes.js';
import { splitList } from '../query_spec.js';
import { HISTOGRAM_LIMIT } from '../components/chart_shapes.js';

const present = (value) => value !== undefined && value !== null;

export default {
  tag: 'histogram-chart',
  level: 'element',
  describe: { name: { en: 'Histogram', fr: 'Histogramme' } },
  manifest: {
    kind: 'chart',
    summary: 'How the values of a number spread: one bar per bin, its rows counted (or a measure). The engine computes the bins.',
    example: '<histogram-chart table="orders" by="revenue" bins="20"></histogram-chart>',
    semanticExample: '<histogram-chart measure="orders" by="order_amount" bin-width="50"></histogram-chart>',
    requires: [['by']],
    attributes: {
      ...HISTOGRAM_ATTRIBUTES,
      by: { type: 'dimension', mistakes: BY_MISTAKES, description: 'The number to cut into bins: an amount, a duration.' },
      measure: { ...measure, description: 'What each bar shows: count(*) by default with table; without table, required: a measure that counts, such as orders.' },
      bins: { type: 'integer', only: 'table', description: 'About how many bins (20): the width is a round number read from the bounds of by.' },
      'bin-width': { type: 'text', description: 'The width of each bin: bin-width="50". Required without table.' },
    },
  },

  query: {
    sort: (attrs) => ({ sort_by: attrs.by || null, sort_ascending: true }),
    check: [
      { if: { 'bin-width': ['written', 'not number>0'] }, code: 'invalid-value', message: 'bin-width takes a number above 0: bin-width="50".' },
      { if: [{ bins: ['written', 'not integer'] }, { bins: 'number<1' }, { bins: `number>${HISTOGRAM_LIMIT}` }], code: 'invalid-value', message: `bins takes a whole number of bins, from 1 to ${HISTOGRAM_LIMIT}: bins="20".` },
      { if: { table: 'count=0', 'bin-width': 'absent' }, code: 'missing-attribute', message: '<histogram-chart> without table needs bin-width="...": the width cannot be read from the bounds of a named dimension.' },
      { if: { table: 'count=0', measure: 'count=0' }, code: 'missing-attribute', message: '<histogram-chart> without table needs a measure: measure="orders".' },
    ],
    // One dimension, cut into bins by the engine (`bins` of the query), and one measure: count(*) with table.
    // Without bin-width the width comes from the bounds of the dimension (boundsQuery): the page adds it later.
    spec(spec, attrs) {
      const by = spec.dimensions[0];
      const width = present(attrs['bin-width']) ? Number(attrs['bin-width']) : null;
      return {
        ...spec,
        measures: spec.measures.length ? spec.measures.slice(0, 1) : spec.mode === 'table' ? ['count(*)'] : [],
        dimensions: by ? [by] : spec.dimensions,
        ...(by && width > 0 ? { bins: { [by]: width } } : {}),
        sort_by: by || null,
        sort_ascending: true,
        limit: HISTOGRAM_LIMIT,
      };
    },
  },

  outputs: {
    verdicts: {
      email: 'pass', xlsx: 'pass', png: 'pass',
      teams: { simplified: 'is drawn as vertical bars in Teams, its bins as categories' },
      slack: { simplified: 'is drawn as bars in Slack, its bins as categories (20 at most)' },
      google_chat: { simplified: 'is drawn as text bars in Google Chat, 10 at most' },
    },
    // A static output asks its bins once: with table, it cannot read the bounds of by first
    problems: [{ needs: 'bin-width', if: 'table', reason: 'needs bin-width in {channel}: a static output asks its bins once, without reading the bounds first' }],
    shape: 'bins',
  },
};
