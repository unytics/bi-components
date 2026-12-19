// <heatmap-chart by="weekday, hour" measure="orders">: the first dimension on X, the second on Y.
// <heatmap-chart by="store" time="month" measure="revenue">: time on X, the values of by on Y.
// A click filters on the first dimension, as on every chart.
//
// A definition (src/registry.js) at the level of ECharts. Pure module.
import { BY_MISTAKES, GRANULARITIES, SHAPE_CHART } from '../attributes.js';
import { labelKey } from '../answer.js';
import { splitList } from '../query_spec.js';
import { heatmapCells, refuse } from './chart_shapes.js';

// The columns on each axis: two dimensions, or time (the column of a time series) then one dimension
function axesOf(attrs, spec) {
  const [first, second] = splitList(attrs.by);
  return second ? { x: first, y: second, first: 'x' } : { x: labelKey(spec), y: first, first: 'y' };
}

const cannot = (channel) => `cannot be drawn in ${channel}: take it out of include, or use a data-table`;

export default {
  tag: 'heatmap-chart',
  manifest: {
    kind: 'chart',
    summary: 'A measure for each pair of values of two dimensions, as shades of a color.',
    example: '<heatmap-chart by="weekday, hour" measure="orders"></heatmap-chart>',
    requires: [['by'], ['measure']],
    attributes: {
      ...SHAPE_CHART,
      by: { type: 'dimensions', mistakes: BY_MISTAKES, description: 'Two dimensions, X then Y: by="weekday, hour". Or one, with time: by="store" time="month". A click filters on the first.' },
      time: { type: 'enum', values: GRANULARITIES, description: 'With one dimension in by: time on X, the values of by on Y.' },
    },
  },

  query: {
    sort: (attrs) => ({ sort_by: splitList(attrs.by)[0] || null, sort_ascending: true }),
    check({ by, time }) {
      const dimensions = splitList(by).length;
      if (dimensions && (dimensions > 2 || (dimensions === 2) === (time !== undefined && time !== null))) {
        throw refuse('invalid-value', '<heatmap-chart> takes two dimensions, by="weekday, hour", or one dimension and time: by="store" time="month".');
      }
    },
    spec: (spec) => ({ ...spec, measures: spec.measures.slice(0, 1) }),
  },

  option(answer, ctx) {
    const { spec, escape } = ctx;
    const measure = spec.measures[0];
    const { x, y, first } = axesOf({ by: ctx.attr('by') }, spec);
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

  outputs: {
    verdicts: (attrs, { pass, refused }) => ({
      email: pass, xlsx: pass, png: pass,
      teams: refused(cannot('Teams')), slack: refused(cannot('Slack')), google_chat: refused(cannot('Google Chat')),
    }),
    // Cells: the images draw them, no channel of messages does
    shape: 'heatmap',
    block(answer, ctx) {
      const { x, y } = axesOf({ by: ctx.attr('by') }, ctx.spec);
      const { values: _values, ...cells } = heatmapCells(answer.rows, { x, y, measure: ctx.spec.measures[0], sorted: !ctx.attr('sort-by') });
      return { cells, format: ctx.formatOf(ctx.spec.measures[0]), series: [] };
    },
  },
};
