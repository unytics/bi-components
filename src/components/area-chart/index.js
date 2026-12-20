// <area-chart measure="revenue" time="month" breakdown-by="channel" stacked="percent"></area-chart>
//
// A chart of series, one definition (src/registry.js) of type echarts: volumes over time, filled. The attributes, the query and
// the verdicts it shares with the other charts of series (series_charts.js), its option and the checks of the page
// (series_option.js), its block in the outputs (series_block.js).
import { defineBuiltin } from '../../registry.js';
import { DROPS, FILES, SERIES, SPARKLINE, byOrder, drawnMeasures, withTooltip } from '../series_charts.js';
import { checkDrawing, seriesOption } from '../series_option.js';
import { seriesBlock } from '../series_block.js';

export default defineBuiltin({
  tag: 'area-chart',
  type: 'echarts',
  summary: 'A line chart whose series are filled: volumes over time, and with stacked their sum or their shares.',
  example: '<area-chart measure="revenue" time="month" breakdown-by="channel" stacked="percent"></area-chart>',
  attributes: SERIES,
  describe: { name: { en: 'Area chart', fr: 'Graphique en aires' }, measures: drawnMeasures('area') },
  query: {
    sort: byOrder,
    spec: withTooltip,
  },

  outputs: {
    verdicts: { ...FILES, teams: { simplified: ['is drawn as a line in Teams (no filled areas)', DROPS] }, slack: { simplified: [DROPS] }, google_chat: SPARKLINE },
    shape: 'areas',
    // The block of its shape (src/outputs/content.js): in the outputs only
    block: seriesBlock('area'),
  },

  // What draws it, in the page only: the option of a chart of series, and what it cannot draw, checked before the query
  render: (data, ctx) => seriesOption('area', data.answer, ctx),
  pageCheck: (spec, attrs) => checkDrawing('area', spec, attrs),
});
