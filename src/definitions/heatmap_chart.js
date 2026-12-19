// <heatmap-chart by="weekday, hour" measure="orders">: the first dimension on X, the second on Y.
// <heatmap-chart by="store" time="month" measure="revenue">: time on X, the values of by on Y.
// A click filters on the first dimension, as on every chart.
//
// The declaration of a definition (src/registry.js) at the level of ECharts: its drawing is
// src/components/heatmap_chart.js. Pure module.
import { BY_MISTAKES, GRANULARITIES, SHAPE_CHART } from '../attributes.js';
import { splitList } from '../query_spec.js';
import { refuse } from '../components/chart_shapes.js';

const cannot = { refused: 'cannot be drawn in {channel}: take it out of include, or use a data-table' };

export default {
  tag: 'heatmap-chart',
  level: 'option',
  describe: { name: { en: 'Heatmap', fr: 'Carte de chaleur' } },
  manifest: {
    kind: 'chart',
    summary: 'A measure for each pair of values of two dimensions, as shades of a color.',
    example: '<heatmap-chart by="weekday, hour" measure="orders"></heatmap-chart>',
    requires: [['by'], ['measure']],
    attributes: {
      ...SHAPE_CHART,
      by: { type: 'dimensions', mistakes: BY_MISTAKES, description: 'Two dimensions, X then Y: by="weekday, hour". Or one, with time: by="store" time="month". A click filters on the first.' },
      time: { type: 'enum', values: GRANULARITIES, description: 'With one dimension in by: time on X, the values of by on Y.' },
    },
  },

  query: {
    sort: (attrs) => ({ sort_by: splitList(attrs.by)[0] || null, sort_ascending: true }),
    check({ by, time }) {
      const dimensions = splitList(by).length;
      if (dimensions && (dimensions > 2 || (dimensions === 2) === (time !== undefined && time !== null))) {
        throw refuse('invalid-value', '<heatmap-chart> takes two dimensions, by="weekday, hour", or one dimension and time: by="store" time="month".');
      }
    },
    spec: (spec) => ({ ...spec, measures: spec.measures.slice(0, 1) }),
  },

  outputs: {
    verdicts: { email: 'pass', xlsx: 'pass', png: 'pass', teams: cannot, slack: cannot, google_chat: cannot },
    // Cells: the images draw them, no channel of messages does
    shape: 'heatmap',
  },
};
