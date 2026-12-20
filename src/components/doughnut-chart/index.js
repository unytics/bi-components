// <doughnut-chart measure="revenue" by="channel"></doughnut-chart>
//
// A chart of series, one definition (src/registry.js) of type echarts: a pie chart with a hole. The attributes, the query and
// the verdicts it shares with the other charts of series (series_charts.js), its option and the checks of the page
// (series_option.js), its block in the outputs (series_block.js).
import { defineBuiltin } from '../../registry.js';
import { FILES, PIE, SHARES, byOrder, drawnMeasures, withTooltip } from '../series_charts.js';
import { checkDrawing, seriesOption } from '../series_option.js';
import { seriesBlock } from '../series_block.js';

export default defineBuiltin({
  tag: 'doughnut-chart',
  type: 'echarts',
  summary: 'A pie chart with a hole.',
  example: '<doughnut-chart measure="revenue" by="channel"></doughnut-chart>',
  attributes: PIE,
  describe: { name: { en: 'Doughnut chart', fr: 'Graphique en anneau' }, total: true, measures: drawnMeasures('doughnut') },
  query: {
    sort: byOrder,
    spec: withTooltip,
  },

  outputs: {
    verdicts: { ...FILES, teams: 'pass', slack: { simplified: 'is drawn as a pie in Slack' }, google_chat: SHARES },
    shape: 'doughnut',
    // The block of its shape (src/outputs/content.js): in the outputs only
    block: seriesBlock('doughnut'),
  },

  // What draws it, in the page only: the option of a chart of series, and what it cannot draw, checked before the query
  render: (data, ctx) => seriesOption('doughnut', data.answer, ctx),
  pageCheck: (spec, attrs) => checkDrawing('doughnut', spec, attrs),
});
