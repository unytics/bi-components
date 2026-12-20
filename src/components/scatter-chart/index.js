// <scatter-chart by="store" measure="revenue, margin_rate" size="orders" color="region">: its declaration
// (declaration.js) and its drawing, an ECharts option (type echarts, echarts.js). The points come
// from the pure functions of chart_shapes.js.
import declaration from './declaration.js';
import { displayName } from '../../query_spec.js';
import { answerLabels } from '../../export.js';
import { measureName, pointSize, scatterPoints } from '../chart_shapes.js';
import { drawBuiltin } from '../../registry.js';
import '../echarts.js';

function option(answer, ctx) {
  const { rows } = answer;
  const { spec, escape } = ctx;
  const [x, y] = spec.measures;
  const size = (ctx.attr('size') || '').trim() ? spec.measures[2] : null;
  const color = (ctx.attr('color') || '').trim() || null;
  const { groups, labelValues, maxSize } = scatterPoints(rows, { by: ctx.by, x, y, size, color });
  // A click on a point filters by on its label: a point is [x, y, size, label]
  ctx.selectable(labelValues, { index: 3 });
  const { selection } = ctx;
  const palette = ctx.colors.palette;
  const count = groups.reduce((total, group) => total + group.points.length, 0);
  const labels = answerLabels(answer);
  const line = (name, value, format) => `${escape(measureName(name, labels))}: <b>${escape(ctx.format(value, format))}</b>`;
  const tooltip = (params) => {
    const [px, py, psize, label] = params.value;
    return [
      `<b>${escape(label)}</b>`,
      line(x, px, ctx.formatOf(x)),
      line(y, py, ctx.formatOf(y)),
      ...(size ? [line(size, psize, ctx.formatOf(size))] : []),
      ...(color ? [`${escape(labels[color] || displayName(color))}: ${escape(params.seriesName)}`] : []),
    ].join('<br>');
  };
  const axis = (name) => ({
    type: 'value',
    scale: true,
    name: measureName(name, labels),
    nameLocation: 'middle',
    nameGap: 34,
    axisLabel: { formatter: (value) => ctx.format(value, ctx.formatOf(name), { compact: true, axis: true }) },
  });
  const truncated = spec.limit && rows.length >= spec.limit;
  const muted = ctx.fade(ctx.colors.text, 0.65);
  return {
    animationDuration: 250,
    tooltip: { trigger: 'item', formatter: tooltip },
    legend: color ? { type: 'scroll', top: 0 } : { show: false },
    grid: { containLabel: true, left: 24, right: 24, top: color ? 40 : 30, bottom: truncated ? 48 : 30 },
    xAxis: axis(x),
    yAxis: { ...axis(y), nameLocation: 'end', nameGap: 12, nameTextStyle: { align: 'left' } },
    series: groups.map((group, k) => {
      const base = palette[k % palette.length];
      return {
        type: 'scatter',
        name: group.name ?? measureName(y, labels),
        large: count > 1000,
        largeThreshold: 1000,
        symbolSize: size ? (value) => pointSize(value[2], maxSize) : 9,
        itemStyle: {
          color: selection.length ? (params) => (selection.includes(String(params.value[3])) ? base : ctx.fade(base, 0.2)) : base,
          opacity: 0.8,
        },
        data: group.points.map((point) => [point.x, point.y, point.size, point.label]),
      };
    }),
    // The rows reached `limit`: there may be more points than drawn
    graphic: truncated ? [{
      type: 'text',
      left: 'center',
      bottom: 4,
      silent: true,
      style: {
        text: ctx.msg('chart.first_points', { n: ctx.format(spec.limit, 'int'), column: displayName(spec.sort_by || '') }),
        fill: muted,
        fontSize: 11,
      },
    }] : [],
  };
}

drawBuiltin(declaration, { tag: 'scatter-chart', render: ({ answer }, ctx) => option(answer, ctx) });
