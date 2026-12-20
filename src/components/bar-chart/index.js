// <bar-chart measure="revenue, margin_rate" by="region" format="revenue:eur, margin_rate:pct:line:right" sort-by="revenue desc" limit="10">
//
// One definition (src/registry.js) of type echarts, a chart of series: the attributes, the query and the verdicts it
// shares with the other charts of series (series_charts.js), its option and the checks of the page
// (series_option.js), its block in the outputs (series_block.js).
import { defineBuiltin } from '../../registry.js';
import { horizontal } from '../../attributes.js';
import { splitList } from '../../query_spec.js';
import { DROPS, FILES, SERIES, drawnMeasures, withTooltip } from '../series_charts.js';
import { checkDrawing, seriesOption } from '../series_option.js';
import { seriesBlock } from '../series_block.js';

export default defineBuiltin({
  tag: 'bar-chart',
  type: 'echarts',
  summary: 'Compares a measure across the values of a dimension.',
  example: '<bar-chart measure="revenue, margin_rate" by="region" format="revenue:eur, margin_rate:pct:line:right" sort-by="revenue desc" limit="10"></bar-chart>',
  attributes: { ...SERIES, horizontal },
  describe: { name: { en: 'Bar chart', fr: 'Graphique en barres' }, total: true, measures: drawnMeasures('bar') },
  query: {
    // Horizontal bars are rankings: biggest values first (with several measures, of the first one); otherwise the
    // order of the dimension (time, categories A -> Z)
    sort: (attrs) => (attrs.horizontal !== undefined && attrs.horizontal !== null && attrs.horizontal !== 'false'
      ? { sort_by: splitList(attrs.measure)[0], sort_ascending: false }
      : { sort_by: attrs.by || null, sort_ascending: true }),
    spec: withTooltip,
  },

  outputs: {
    verdicts: {
      ...FILES,
      teams: { simplified: [
        { if: ['horizontal', 'breakdown-by', '!stacked'], reason: 'is drawn with stacked bars in Teams (no horizontal grouped bars)' },
        { if: 'compare', reason: 'draws its comparison as a second series in Teams' },
        DROPS,
      ] },
      slack: { simplified: [{ if: 'horizontal', reason: 'is drawn with vertical bars in Slack (its charts have no orientation)' }, DROPS] },
      google_chat: { simplified: 'is drawn as text bars in Google Chat, 10 at most' },
    },
    shape: 'bars',
    // The block of its shape (src/outputs/content.js): in the outputs only
    block: seriesBlock('bar'),
  },

  // What draws it, in the page only: the option of a chart of series, and what it cannot draw, checked before the query
  render: (data, ctx) => seriesOption('bar', data.answer, ctx),
  pageCheck: (spec, attrs) => checkDrawing('bar', spec, attrs),
});
