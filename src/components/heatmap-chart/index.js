// <heatmap-chart by="weekday, hour" measure="orders">: the first dimension on X, the second on Y.
// <heatmap-chart by="store" time="month" measure="revenue">: time on X, the values of by on Y.
// A click filters on the first dimension, as on every chart.
//
// One definition (src/registry.js) of type echarts: its option, and its cells in the outputs.
import { defineBuiltin } from '../../registry.js';
import { BY_MISTAKES, GRANULARITIES } from '../../attributes.js';
import { splitList } from '../../query_spec.js';
import { heatmapAxes, heatmapCells } from '../chart_shapes.js';

const cannot = { refused: 'cannot be drawn in {channel}: take it out of include, or use a data-table' };

export default defineBuiltin({
  tag: 'heatmap-chart',
  type: 'echarts',
  summary: 'A measure for each pair of values of two dimensions, as shades of a color.',
  example: '<heatmap-chart by="weekday, hour" measure="orders"></heatmap-chart>',
  attributes: {
    table: {},
    measure: { required: true },
    by: { type: 'dimensions', mistakes: BY_MISTAKES, required: true, description: 'Two dimensions, X then Y: by="weekday, hour". Or one, with time: by="store" time="month". A click filters on the first.' },
    time: { type: 'enum', values: GRANULARITIES, description: 'With one dimension in by: time on X, the values of by on Y.' },
  },
  describe: { name: { en: 'Heatmap', fr: 'Carte de chaleur' } },

  check: [
    { if: [{ by: 'count>2' }, { by: 'count=2', time: 'written' }, { by: 'count=1', time: 'absent' }], code: 'invalid-value', message: '<heatmap-chart> takes two dimensions, by="weekday, hour", or one dimension and time: by="store" time="month".' },
  ],
  query: {
    sort: (attrs) => ({ sort_by: splitList(attrs.by)[0] || null, sort_ascending: true }),
    spec: (spec) => ({ ...spec, measures: spec.measures.slice(0, 1) }),
  },

  outputs: {
    verdicts: { email: 'pass', xlsx: 'pass', png: 'pass', teams: cannot, slack: cannot, google_chat: cannot },
    // Cells: the images draw them, no channel of messages does
    shape: 'heatmap',
    // The block of its shape (src/outputs/content.js): in the outputs only
    block(answer, ctx) {
      const { x, y } = heatmapAxes({ by: ctx.attr('by') }, ctx.spec);
      const { values: _values, ...cells } = heatmapCells(answer.rows, { x, y, measure: ctx.spec.measures[0], sorted: !ctx.attr('sort-by') });
      return { cells, format: ctx.formatOf(ctx.spec.measures[0]), series: [] };
    },
  },

  // What draws it, in the page only
  render({ answer }, ctx) {
    const { spec, escape } = ctx;
    const measure = spec.measures[0];
    const { x, y, first } = heatmapAxes({ by: ctx.attr('by') }, spec);
    const { xLabels, yLabels, cells, values, min, max } = heatmapCells(answer.rows, { x, y, measure, sorted: !ctx.attr('sort-by') });
    // The first dimension: on X with two dimensions, on Y with time
    const index = first === 'x' ? 0 : 1;
    ctx.selectable(values[first], { index });
    const format = ctx.formatOf(measure);
    const { primary, background, text } = ctx.colors;
    const axis = (data, column) => ({ type: 'category', data, name: ctx.label(column), nameLocation: 'middle', nameGap: 28, splitArea: { show: false } });
    return {
      animationDuration: 250,
      tooltip: {
        trigger: 'item',
        formatter: (params) => {
          const [xLabel, yLabel, value] = params.value;
          return `${escape(xLabel)} · ${escape(yLabel)}<br>${escape(ctx.label(measure))}: <b>${escape(ctx.format(value, format))}</b>`;
        },
      },
      grid: { containLabel: true, left: 12, right: 84, top: 30, bottom: 34 },
      xAxis: axis(xLabels, x),
      // The first label at the top, as in a table
      yAxis: { ...axis(yLabels, y), inverse: true, nameLocation: 'start', nameGap: 12, nameTextStyle: { align: 'left' } },
      // From the background to the primary color, the ends in the format of the measure
      visualMap: {
        type: 'continuous',
        min,
        max: max > min ? max : min + 1,
        text: [ctx.format(max, format, { compact: true }), ctx.format(min, format, { compact: true })],
        calculable: false,
        orient: 'vertical',
        right: 0,
        top: 'middle',
        itemHeight: 140,
        inRange: { color: [ctx.mix(0.06, background, primary), primary] },
        formatter: (value) => ctx.format(value, format, { compact: true }),
        textStyle: { color: text },
      },
      series: [{
        type: 'heatmap',
        name: ctx.label(measure),
        // A value in each cell when they are few enough to be read
        label: { show: cells.length < 200, formatter: (params) => ctx.format(params.value[2], format, { compact: true }), fontSize: 11 },
        itemStyle: { borderColor: background, borderWidth: 1 },
        emphasis: { itemStyle: { borderColor: text } },
        data: cells.map((cell) => ({
          value: cell,
          itemStyle: ctx.selection.length && !ctx.selection.includes(cell[index]) ? { opacity: 0.25 } : undefined,
        })),
      }],
    };
  },
});
