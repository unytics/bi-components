// <waterfall-chart measure="revenue_2025, price_effect, volume_effect" total="Revenue 2026">: a bridge, the first measure
// the start, the others changes. <waterfall-chart by="month" measure="net_new_customers">: one change per value, in the
// order of by; a click filters on it. total adds a last bar with the sum.
//
// The declaration of a definition (src/registry.js) of type echarts: its drawing is
// index.js. Pure module.
import { splitList } from '../../query_spec.js';

export default {
  tag: 'waterfall-chart',
  type: 'echarts',
  summary: 'A bridge: a start, then changes up and down, and their total. Or one change per value of by, in its order.',
  example: '<waterfall-chart measure="revenue_2025, price_effect, volume_effect" total="Revenue 2026"></waterfall-chart>',
  attributes: {
    table: {},
    measures: { required: true },
    by: {},
    total: { type: 'text', description: 'A last bar with the sum: total alone, or total="Revenue 2026" to name it.' },
  },
  describe: { name: { en: 'Waterfall chart', fr: 'Graphique en cascade' } },

  check: [
    { if: { measure: 'count>1', by: 'count>0' }, code: 'several-measures', message: '<waterfall-chart> with by takes one measure, one change per value: by="month" measure="net_new_customers". Without by, the measures are a start then changes: measure="revenue_2025, price_effect, volume_effect".' },
    { if: { measure: 'count=1', by: 'count=0' }, code: 'several-measures', message: '<waterfall-chart> without by takes a start then changes: measure="revenue_2025, price_effect, volume_effect". With one measure, add by="month".' },
  ],
  query: {
    sort: (attrs) => ({ sort_by: splitList(attrs.by)[0] || null, sort_ascending: true }),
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
