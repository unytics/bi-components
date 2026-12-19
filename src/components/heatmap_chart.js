// <heatmap-chart>: its declaration (src/definitions/heatmap_chart.js) and its drawing, an ECharts option (level option,
// echarts.js).
import declaration from '../definitions/heatmap_chart.js';
import { heatmapAxes, heatmapCells } from './chart_shapes.js';
import { drawBuiltin } from '../registry.js';
import './echarts.js';

const drawing = {
  tag: 'heatmap-chart',
  option(answer, ctx) {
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

};

drawBuiltin(declaration, drawing);
