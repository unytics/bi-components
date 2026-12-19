// <funnel-chart measure="visits, carts, orders">: each measure a step, in the order written.
// <funnel-chart by="step" measure="users">: one step per value, biggest first or in the order of sort-by; a click
// filters on it.
//
// The declaration of a definition (src/registry.js) at the level of ECharts: its drawing is
// src/components/funnel_chart.js. Pure module.
import { MEASURE_REQUIRED, SHAPE_CHART, measures } from '../attributes.js';
import { splitList } from '../query_spec.js';
import { refuse } from '../components/chart_shapes.js';

export default {
  tag: 'funnel-chart',
  level: 'option',
  describe: { name: { en: 'Funnel chart', fr: 'Entonnoir' } },
  manifest: {
    kind: 'chart',
    summary: 'The steps of a process, each with its share of the first: one measure per step, or one measure by a dimension (biggest first, or in the order of sort-by).',
    example: '<funnel-chart measure="visits, carts, orders"></funnel-chart>',
    requires: MEASURE_REQUIRED,
    attributes: { ...SHAPE_CHART, measure: measures },
  },

  query: {
    multi: true,
    sort: (attrs) => ({ sort_by: splitList(attrs.measure)[0] || null, sort_ascending: false }),
    check({ measure, by }) {
      const count = splitList(measure).length;
      if (count && splitList(by).length && count > 1) {
        throw refuse('several-measures', '<funnel-chart> with by takes one measure: by="step" measure="users". Without by, each measure is a step: measure="visits, carts, orders".');
      }
      if (count === 1 && !splitList(by).length) {
        throw refuse('several-measures', '<funnel-chart> without by takes a measure per step: measure="visits, carts, orders". With one measure, add by="step".');
      }
    },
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
