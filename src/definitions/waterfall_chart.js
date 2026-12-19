// <waterfall-chart measure="revenue_2025, price_effect, volume_effect" total="Revenue 2026">: a bridge, the first measure
// the start, the others changes. <waterfall-chart by="month" measure="net_new_customers">: one change per value, in the
// order of by; a click filters on it. total adds a last bar with the sum.
//
// The declaration of a definition (src/registry.js) at the level of ECharts: its drawing is
// src/components/waterfall_chart.js. Pure module.
import { MEASURE_REQUIRED, SHAPE_CHART, measures } from '../attributes.js';
import { splitList } from '../query_spec.js';
import { refuse } from '../components/chart_shapes.js';

export default {
  tag: 'waterfall-chart',
  level: 'option',
  describe: { name: { en: 'Waterfall chart', fr: 'Graphique en cascade' } },
  manifest: {
    kind: 'chart',
    summary: 'A bridge: a start, then changes up and down, and their total. Or one change per value of by, in its order.',
    example: '<waterfall-chart measure="revenue_2025, price_effect, volume_effect" total="Revenue 2026"></waterfall-chart>',
    requires: MEASURE_REQUIRED,
    attributes: {
      ...SHAPE_CHART,
      measure: measures,
      total: { type: 'text', description: 'A last bar with the sum: total alone, or total="Revenue 2026" to name it.' },
    },
  },

  query: {
    multi: true,
    sort: (attrs) => ({ sort_by: splitList(attrs.by)[0] || null, sort_ascending: true }),
    check({ measure, by }) {
      const count = splitList(measure).length;
      if (count && splitList(by).length && count > 1) {
        throw refuse('several-measures', '<waterfall-chart> with by takes one measure, one change per value: by="month" measure="net_new_customers". Without by, the measures are a start then changes: measure="revenue_2025, price_effect, volume_effect".');
      }
      if (count === 1 && !splitList(by).length) {
        throw refuse('several-measures', '<waterfall-chart> without by takes a start then changes: measure="revenue_2025, price_effect, volume_effect". With one measure, add by="month".');
      }
    },
    // With by, one measure; without, one row holding every step
    spec: (spec, attrs) => (splitList(attrs.by).length ? { ...spec, measures: spec.measures.slice(0, 1) } : spec),
  },

  outputs: {
    verdicts: {
      email: 'pass', xlsx: 'pass', png: 'pass',
      teams: { simplified: 'is written as a table of its steps in Teams' },
      slack: { simplified: 'is written as a table of its steps in Slack' },
      google_chat: { simplified: 'is written as a grid of its steps in Google Chat' },
    },
    shape: 'steps',
  },
};
