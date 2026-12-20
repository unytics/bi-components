// <histogram-chart table="orders" by="amount" bins="20">, <histogram-chart by="basket_amount" measure="orders" bin-width="50">:
// its declaration (declaration.js) and its drawing, of type echarts: its answer reads the bounds of by before its bins,
// a bar per bin, and a click on a bar filters by on its range. The engine computes the bins (`bins` of the query): the
// browser never has the rows.
import declaration from './declaration.js';
import { binWidth as binWidthOf } from '../../answer.js';
import { answerLabels } from '../../export.js';
import { displayName } from '../../query_spec.js';
import { axisTitle } from '../series.js';
import { HISTOGRAM_BINS, binFilter, binWidth, boundsQuery, histogramBars, measureName, readBounds, selectedBin } from '../chart_shapes.js';
import { drawBuiltin } from '../../registry.js';

drawBuiltin(declaration, {
  tag: 'histogram-chart',

  query: {
    // bins="20" with table: the width is read from the bounds of by first, with the filters of the chart
    async answer(spec, attrs, query) {
      const attr = (name) => attrs[name] ?? null;
      if (spec.bins || spec.mode !== 'table' || attr('bin-width') !== null) {
        return query(spec);
      }
      const bounds = readBounds((await query(boundsQuery(spec))).rows);
      if (!bounds) {
        return { columns: [], rows: [] };
      }
      return query({ ...spec, bins: { [spec.dimensions[0]]: binWidth(bounds.min, bounds.max, parseInt(attr('bins'), 10) || HISTOGRAM_BINS) } });
    },
  },

  render({ rows, answer, by, measure }, ctx) {
    // A server that does not compute bins (it ignores the field, or a Host drops it) answers one row per value:
    // drawn as bins, they would be wrong. The chart says so instead.
    const width = binWidthOf(answer, by);
    if (width === null) {
      throw new Error(ctx.msg('error.no_bins'));
    }
    const bars = histogramBars(rows, { by, measure, width });
    // The filter on by is left out of the query: every bin is drawn, the selected one highlighted
    const selected = selectedBin(bars, ctx.filters[by]);
    const labels = answerLabels(answer);
    const name = labels[by] || displayName(by);
    const bound = (value, more) => ctx.format(value, { column: null, ...more });
    const { escape, colors } = ctx;
    return {
      animationDuration: 250,
      tooltip: {
        trigger: 'item',
        formatter: ({ value: [start, end, value] }) => `${escape(name)}: ${escape(bound(start))} – ${escape(bound(end))}<br>${escape(measureName(measure, labels))}: <b>${escape(ctx.format(value))}</b>`,
      },
      grid: { containLabel: true, left: 12, right: 24, top: 30, bottom: 34 },
      xAxis: {
        type: 'value', min: bars[0]?.start, max: bars.at(-1)?.end, name, nameLocation: 'middle', nameGap: 28,
        axisLabel: { formatter: (value) => bound(value, { compact: true, axis: true }) },
        splitLine: { show: false },
      },
      yAxis: {
        type: 'value', name: axisTitle(measure, labels), nameTextStyle: { align: 'left' },
        axisLabel: { formatter: (value) => ctx.format(value, { compact: true, axis: true }) },
      },
      series: [{
        type: 'custom',
        name: measureName(measure, labels),
        // A bar from the start of its bin to its end, with no gap: a thin line of the background between two
        renderItem: (params, api) => {
          const [x0, y0] = api.coord([api.value(0), api.value(2)]);
          const [x1, y1] = api.coord([api.value(1), 0]);
          const faded = selected !== -1 && params.dataIndex !== selected;
          return {
            type: 'rect',
            shape: { x: x0, y: Math.min(y0, y1), width: x1 - x0, height: Math.abs(y1 - y0) },
            style: { fill: colors.palette[0], stroke: colors.background, lineWidth: 1, opacity: faded ? 0.3 : 1 },
          };
        },
        encode: { x: [0, 1], y: 2, tooltip: 2 },
        data: bars.map((bar) => [bar.start, bar.end, bar.value]),
      }],
    };
  },

  // A click on a bar filters by on its bin, { between: [start, end] }; a click on the selected bar clears it
  click({ value: [start, end] }, ctx) {
    ctx.filter(ctx.by, binFilter({ start, end }, ctx.filters[ctx.by]));
  },
});
