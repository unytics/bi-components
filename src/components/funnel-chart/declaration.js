// <funnel-chart measure="visits, carts, orders">: each measure a step, in the order written.
// <funnel-chart by="step" measure="users">: one step per value, biggest first or in the order of sort-by; a click
// filters on it.
//
// The declaration of a definition (src/registry.js) of type echarts: its drawing is
// index.js. Pure module.
import { splitList } from '../../query_spec.js';

export default {
  tag: 'funnel-chart',
  type: 'echarts',
  summary: 'The steps of a process, each with its share of the first: one measure per step, or one measure by a dimension (biggest first, or in the order of sort-by).',
  example: '<funnel-chart measure="visits, carts, orders"></funnel-chart>',
  attributes: { table: {}, measures: { required: true }, by: {} },
  describe: { name: { en: 'Funnel chart', fr: 'Entonnoir' } },

  check: [
    { if: { measure: 'count>1', by: 'count>0' }, code: 'several-measures', message: '<funnel-chart> with by takes one measure: by="step" measure="users". Without by, each measure is a step: measure="visits, carts, orders".' },
    { if: { measure: 'count=1', by: 'count=0' }, code: 'several-measures', message: '<funnel-chart> without by takes a measure per step: measure="visits, carts, orders". With one measure, add by="step".' },
  ],
  query: {
    sort: (attrs) => ({ sort_by: splitList(attrs.measure)[0] || null, sort_ascending: false }),
    // With by, one measure; without, one row holding every step
    spec: (spec, attrs) => (splitList(attrs.by).length ? { ...spec, measures: spec.measures.slice(0, 1) } : spec),
  },

  outputs: {
    verdicts: {
      email: 'pass', xlsx: 'pass', png: 'pass',
      teams: { simplified: 'is drawn as horizontal bars of its steps in Teams' },
      slack: { simplified: 'is drawn as bars of its steps in Slack' },
      google_chat: { simplified: 'is drawn as text bars with shares in Google Chat' },
    },
    // Horizontal bars, with the share of the first step: Teams and the images draw them, Slack as vertical bars
    shape: 'horizontal-bars',
  },
};
