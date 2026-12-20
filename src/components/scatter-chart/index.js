// <scatter-chart by="store" measure="revenue, margin_rate" size="orders" color="region">: one point per value of by,
// placed by two measures, X then Y; size, a third measure, its area; color, a column that describes by, its colour.
//
// One definition (src/registry.js) of type echarts: its option, from the pure functions of chart_shapes.js, and its
// points in the outputs.
import { defineBuiltin } from '../../registry.js';
import { displayName, splitList } from '../../query_spec.js';
import { measureName, pointSize, SCATTER_LIMIT, scatterPoints } from '../chart_shapes.js';
import { answerLabels } from '../../export.js';

const cannot = { refused: 'cannot be drawn in {channel}: take it out of include, or use a data-table' };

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

export default defineBuiltin({
  tag: 'scatter-chart',
  type: 'echarts',
  summary: 'One point per value of by, placed by two measures, X then Y. 2000 points at most, unless limit says otherwise.',
  example: '<scatter-chart measure="revenue, margin_rate" by="store" size="orders" color="region"></scatter-chart>',
  attributes: {
    table: {},
    measures: { required: true },
    by: { required: true },
    size: { type: 'measure', description: 'A third measure: the area of each point.' },
    color: { type: 'dimension', description: 'A column that describes by (the region of a store): one color per value, with a legend.' },
  },
  describe: { name: { en: 'Scatter chart', fr: 'Nuage de points' } },
  check: [
    { if: { measure: ['count>0', 'count!=2'] }, code: 'several-measures', message: '<scatter-chart> takes two measures, X then Y: measure="revenue, margin_rate". A third one goes in size="...", the area of the points.' },
  ],
  query: {
    // The points kept under limit are the biggest on X
    sort: (attrs) => ({ sort_by: splitList(attrs.measure)[0] || null, sort_ascending: false }),
    // X, Y, then the size; the color describes by, as the attributes of a <data-table>
    spec(spec, attrs) {
      const size = (attrs.size || '').trim();
      const color = (attrs.color || '').trim();
      const attributes = [...(spec.attributes || []), ...(color ? [color] : [])];
      return {
        ...spec,
        measures: [...spec.measures, ...(size ? [size] : [])],
        attributes: spec.mode === 'semantic' && !attributes.length ? null : attributes,
        limit: spec.limit ?? SCATTER_LIMIT,
      };
    },
  },

  outputs: {
    verdicts: { email: 'pass', xlsx: 'pass', png: 'pass', teams: cannot, slack: cannot, google_chat: cannot },
    shape: 'points',
    // The block of its shape (src/outputs/content.js): in the outputs only
    block(answer, ctx) {
      const [x, y, size] = ctx.spec.measures;
      const color = (ctx.attr('color') || '').trim() || null;
      const { groups } = scatterPoints(answer.rows || [], { by: ctx.by, x, y, size: size || null, color });
      return {
        points: groups.flatMap((group) => group.points),
        axes: { x: { name: ctx.label(x), format: ctx.formatOf(x) }, y: { name: ctx.label(y), format: ctx.formatOf(y) } },
        series: [],
      };
    },
  },

  // What draws it, in the page only
  render: ({ answer }, ctx) => option(answer, ctx),
});
