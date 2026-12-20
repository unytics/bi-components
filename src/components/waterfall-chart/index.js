// <waterfall-chart measure="revenue_2025, price_effect, volume_effect" total="Revenue 2026">: a bridge, the first measure
// the start, the others changes. <waterfall-chart by="month" measure="net_new_customers">: one change per value, in the
// order of by; a click filters on it. total adds a last bar with the sum.
//
// One definition (src/registry.js) of type echarts: its option, and its block in the outputs.
import { defineBuiltin } from '../../registry.js';
import { displayName, splitList } from '../../query_spec.js';
import { answerLabels } from '../../export.js';
import { measureName, waterfallSteps } from '../chart_shapes.js';

function option(answer, ctx) {
  const { rows } = answer;
  const { spec, by, escape } = ctx;
  const labels = answerLabels(answer);
  const measures = spec.measures;
  const named = by ? rows.map((row) => String(row[by])) : measures.map((measure) => measureName(measure, labels));
  const values = by ? rows.map((row) => row[measures[0]]) : measures.map((measure) => rows[0]?.[measure]);
  const total = ctx.attr('total');
  const totalName = total !== null ? (total.trim() || ctx.msg('chart.total')) : null;
  const steps = waterfallSteps(values, { start: !by, total: Boolean(totalName) });
  const names = [...named, ...(totalName ? [totalName] : [])];
  // A click on a bar filters by on its value: a bar is [name, low, high]
  ctx.selectable(new Map(by ? rows.map((row) => [String(row[by]), row[by]]) : []), { index: 0 });
  const { selection } = ctx;
  const format_of = (index) => ctx.formatOf(by ? measures[0] : measures[Math.min(index, measures.length - 1)]) ?? ctx.formatOf(measures[0]);
  const colors = { up: ctx.colors.success, down: ctx.colors.error, start: ctx.colors.primary, total: ctx.colors.primary };
  const muted = ctx.fade(ctx.colors.text, 0.8);
  const signed = (step, index) => {
    const text = ctx.format(step.value, format_of(index), { compact: true });
    return ['up', 'down'].includes(step.kind) && step.value > 0 ? `+${text}` : text;
  };
  return {
    animationDuration: 250,
    tooltip: {
      trigger: 'item',
      formatter: (params) => {
        const step = steps[params.dataIndex];
        const value = ctx.format(step.value, format_of(params.dataIndex));
        return `<b>${escape(names[params.dataIndex])}</b>: ${escape(['up', 'down'].includes(step.kind) && step.value > 0 ? `+${value}` : value)}`;
      },
    },
    grid: { containLabel: true, left: 12, right: 24, top: 30, bottom: 34 },
    xAxis: { type: 'category', data: names, name: by ? labels[by] || displayName(by) : undefined, nameLocation: 'middle', nameGap: 28 },
    yAxis: {
      type: 'value',
      name: by ? measureName(measures[0], labels) : undefined,
      nameTextStyle: { align: 'left' },
      axisLabel: { formatter: (value) => ctx.format(value, format_of(0), { compact: true, axis: true }) },
    },
    series: [{
      type: 'custom',
      name: by ? measureName(measures[0], labels) : '',
      // A bar from the low end to the high end of its step, its value written above it
      renderItem: (params, api) => {
        const step = steps[params.dataIndex];
        const [x, top] = api.coord([api.value(0), api.value(2)]);
        const [, bottom] = api.coord([api.value(0), api.value(1)]);
        const width = api.size([1, 0])[0] * 0.6;
        const faded = selection.length && !selection.includes(names[params.dataIndex]) && step.kind !== 'total';
        return {
          type: 'group',
          children: [
            { type: 'rect', shape: { x: x - width / 2, y: top, width, height: Math.max(bottom - top, 1) }, style: { fill: colors[step.kind], opacity: faded ? 0.3 : 1 } },
            { type: 'text', x, y: top - 4, style: { text: signed(step, params.dataIndex), fill: muted, fontSize: 11, align: 'center', verticalAlign: 'bottom' }, silent: true },
          ],
        };
      },
      encode: { x: 0, y: [1, 2] },
      data: steps.map((step, index) => [names[index], step.low, step.high]),
    }],
  };
}

const on = (value) => value !== null && value !== undefined && value !== 'false';

export default defineBuiltin({
  tag: 'waterfall-chart',
  type: 'echarts',
  summary: 'A bridge: a start, then changes up and down, and their total. Or one change per value of by, in its order.',
  example: '<waterfall-chart measure="revenue_2025, price_effect, volume_effect" total="Revenue 2026"></waterfall-chart>',
  attributes: {
    table: {},
    measures: { required: true },
    by: {},
    total: { type: 'text', description: 'A last bar with the sum: total alone, or total="Revenue 2026" to name it.' },
  },
  describe: { name: { en: 'Waterfall chart', fr: 'Graphique en cascade' } },

  check: [
    { if: { measure: 'count>1', by: 'count>0' }, code: 'several-measures', message: '<waterfall-chart> with by takes one measure, one change per value: by="month" measure="net_new_customers". Without by, the measures are a start then changes: measure="revenue_2025, price_effect, volume_effect".' },
    { if: { measure: 'count=1', by: 'count=0' }, code: 'several-measures', message: '<waterfall-chart> without by takes a start then changes: measure="revenue_2025, price_effect, volume_effect". With one measure, add by="month".' },
  ],
  query: {
    sort: (attrs) => ({ sort_by: splitList(attrs.by)[0] || null, sort_ascending: true }),
    // With by, one measure; without, one row holding every step
    spec: (spec, attrs) => (splitList(attrs.by).length ? { ...spec, measures: spec.measures.slice(0, 1) } : spec),
  },

  outputs: {
    verdicts: {
      email: 'pass', xlsx: 'pass', png: 'pass',
      teams: { simplified: 'is written as a table of its steps in Teams' },
      slack: { simplified: 'is written as a table of its steps in Slack' },
      google_chat: { simplified: 'is written as a grid of its steps in Google Chat' },
    },
    shape: 'steps',
    // The block of its shape (src/outputs/content.js): in the outputs only
    block(answer, ctx) {
      const { spec, by } = ctx;
      const rows = answer.rows || [];
      const labels = answerLabels(answer);
      const values = by ? rows.map((row) => row[spec.measures[0]]) : spec.measures.map((name) => rows[0]?.[name]);
      const names = by ? rows.map((row) => ctx.labelText(row[by])) : spec.measures.map((name) => measureName(name, labels));
      const total = on(ctx.attr('total'));
      const steps = waterfallSteps(values, { start: !by, total });
      return {
        categories: [...names, ...(total ? [ctx.attr('total').trim() || ctx.msg('output.total')] : [])],
        steps,
        series: [{ name: ctx.label(spec.measures[0]), kind: 'main', values: steps.map((step) => step.value), format: ctx.formatOf(spec.measures[0]) }],
      };
    },
  },

  // What draws it, in the page only
  render: ({ answer }, ctx) => option(answer, ctx),
});
