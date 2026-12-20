// <line-chart measure="revenue" time="month" compare="year" reference="100000:Target"></line-chart>
//
// A chart of series, one definition (src/registry.js) of type echarts: a trend over time. The attributes, the query and
// the verdicts it shares with the other charts of series (series_charts.js), its option and the checks of the page
// (series_option.js), its block in the outputs (series_block.js).
import { defineBuiltin } from '../../registry.js';
import { DROPS, FILES, SERIES, SPARKLINE, byOrder, drawnMeasures, withTooltip } from '../series_charts.js';
import { checkDrawing, seriesOption } from '../series_option.js';
import { seriesBlock } from '../series_block.js';

export default defineBuiltin({
  tag: 'line-chart',
  type: 'echarts',
  summary: 'A trend over time.',
  example: '<line-chart measure="revenue" time="month" compare="year" reference="100000:Target"></line-chart>',
  attributes: SERIES,
  describe: { name: { en: 'Line chart', fr: 'Graphique en courbes' }, measures: drawnMeasures('line') },
  query: {
    sort: byOrder,
    spec: withTooltip,
  },

  outputs: {
    verdicts: { ...FILES, teams: { simplified: [DROPS] }, slack: { simplified: [DROPS] }, google_chat: SPARKLINE },
    shape: 'lines',
    // The block of its shape (src/outputs/content.js): in the outputs only
    block: seriesBlock('line'),
  },

  // What draws it, in the page only: the option of a chart of series, and what it cannot draw, checked before the query
  render: (data, ctx) => seriesOption('line', data.answer, ctx),
  pageCheck: (spec, attrs) => checkDrawing('line', spec, attrs),
});
