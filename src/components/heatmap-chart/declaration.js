// <heatmap-chart by="weekday, hour" measure="orders">: the first dimension on X, the second on Y.
// <heatmap-chart by="store" time="month" measure="revenue">: time on X, the values of by on Y.
// A click filters on the first dimension, as on every chart.
//
// The declaration of a definition (src/registry.js) of type echarts: its drawing is
// index.js. Pure module.
import { BY_MISTAKES, GRANULARITIES } from '../../attributes.js';
import { splitList } from '../../query_spec.js';

const cannot = { refused: 'cannot be drawn in {channel}: take it out of include, or use a data-table' };

export default {
  tag: 'heatmap-chart',
  type: 'echarts',
  summary: 'A measure for each pair of values of two dimensions, as shades of a color.',
  example: '<heatmap-chart by="weekday, hour" measure="orders"></heatmap-chart>',
  attributes: {
    table: {},
    measure: { required: true },
    by: { type: 'dimensions', mistakes: BY_MISTAKES, required: true, description: 'Two dimensions, X then Y: by="weekday, hour". Or one, with time: by="store" time="month". A click filters on the first.' },
    time: { type: 'enum', values: GRANULARITIES, description: 'With one dimension in by: time on X, the values of by on Y.' },
  },
  describe: { name: { en: 'Heatmap', fr: 'Carte de chaleur' } },

  check: [
    { if: [{ by: 'count>2' }, { by: 'count=2', time: 'written' }, { by: 'count=1', time: 'absent' }], code: 'invalid-value', message: '<heatmap-chart> takes two dimensions, by="weekday, hour", or one dimension and time: by="store" time="month".' },
  ],
  query: {
    sort: (attrs) => ({ sort_by: splitList(attrs.by)[0] || null, sort_ascending: true }),
    spec: (spec) => ({ ...spec, measures: spec.measures.slice(0, 1) }),
  },

  outputs: {
    verdicts: { email: 'pass', xlsx: 'pass', png: 'pass', teams: cannot, slack: cannot, google_chat: cannot },
    // Cells: the images draw them, no channel of messages does
    shape: 'heatmap',
  },
};
