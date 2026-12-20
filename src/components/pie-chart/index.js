// <pie-chart measure="revenue" by="channel"></pie-chart>
//
// A chart of series, one definition (src/registry.js) of type echarts: the share of each value of a dimension. The attributes, the query and
// the verdicts it shares with the other charts of series (series_charts.js), its option and the checks of the page
// (series_option.js), its block in the outputs (series_block.js).
import { defineBuiltin } from '../../registry.js';
import { FILES, PIE, SHARES, drawnMeasures, withTooltip } from '../series_charts.js';
import { checkDrawing, seriesOption } from '../series_option.js';
import { seriesBlock } from '../series_block.js';

export default defineBuiltin({
  tag: 'pie-chart',
  type: 'echarts',
  summary: 'The share of each value of a dimension.',
  example: '<pie-chart measure="revenue" by="channel"></pie-chart>',
  attributes: PIE,
  describe: { name: { en: 'Pie chart', fr: 'Graphique en secteurs' }, total: true, measures: drawnMeasures('pie') },
  query: {
    // The biggest slices first
    sort: (attrs) => ({ sort_by: attrs.measure, sort_ascending: false }),
    spec: withTooltip,
  },

  outputs: {
    verdicts: { ...FILES, teams: 'pass', slack: 'pass', google_chat: SHARES },
    shape: 'pie',
    // The block of its shape (src/outputs/content.js): in the outputs only
    block: seriesBlock('pie'),
  },

  // What draws it, in the page only: the option of a chart of series, and what it cannot draw, checked before the query
  render: (data, ctx) => seriesOption('pie', data.answer, ctx),
  pageCheck: (spec, attrs) => checkDrawing('pie', spec, attrs),
});
