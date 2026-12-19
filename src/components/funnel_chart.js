// <funnel-chart measure="visits, carts, orders">: each measure a step, in the order written.
// <funnel-chart by="step" measure="users">: one step per value, biggest first or in the order of sort-by; a click
// filters on it.
//
// A definition (src/registry.js) at the level of ECharts: the library draws, the definition says what. Pure module.
import { MEASURE_REQUIRED, SHAPE_CHART, measures } from '../attributes.js';
import { splitList } from '../query_spec.js';
import { funnelSteps, refuse } from './chart_shapes.js';

// The name of each measure, as the steps of a funnel without by
const namesOf = (names, ctx) => Object.fromEntries(names.map((name) => [name, ctx.label(name)]));

export default {
  tag: 'funnel-chart',
  manifest: {
    kind: 'chart',
    summary: 'The steps of a process, each with its share of the first: one measure per step, or one measure by a dimension (biggest first, or in the order of sort-by).',
    example: '<funnel-chart measure="visits, carts, orders"></funnel-chart>',
    requires: MEASURE_REQUIRED,
    attributes: { ...SHAPE_CHART, measure: measures },
  },

  query: {
    multi: true,
    sort: (attrs) => ({ sort_by: splitList(attrs.measure)[0] || null, sort_ascending: false }),
    check({ measure, by }) {
      const count = splitList(measure).length;
      if (count && splitList(by).length && count > 1) {
        throw refuse('several-measures', '<funnel-chart> with by takes one measure: by="step" measure="users". Without by, each measure is a step: measure="visits, carts, orders".');
      }
      if (count === 1 && !splitList(by).length) {
        throw refuse('several-measures', '<funnel-chart> without by takes a measure per step: measure="visits, carts, orders". With one measure, add by="step".');
      }
    },
    // With by, one measure; without, one row holding every step
    spec: (spec, attrs) => (splitList(attrs.by).length ? { ...spec, measures: spec.measures.slice(0, 1) } : spec),
  },

  option(answer, ctx) {
    const { spec, by } = ctx;
    const steps = funnelSteps(answer.rows, { measures: spec.measures, by, labels: namesOf(spec.measures, ctx) });
    const format = (index) => ctx.formatOf(by ? spec.measures[0] : spec.measures[index]);
    ctx.selectable(new Map(by ? steps.map((step) => [step.name, step.raw]) : []));
    const percent = (ratio) => (ratio === null ? '' : ctx.format(ratio, 'pct'));
    const { escape } = ctx;
    return {
      animationDuration: 250,
      tooltip: {
        trigger: 'item',
        formatter: (params) => {
          const step = steps[params.dataIndex];
          return [
            `<b>${escape(step.name)}</b>: ${escape(ctx.format(step.value, format(params.dataIndex)))}`,
            ...(params.dataIndex ? [
              `${escape(percent(step.share))} ${escape(ctx.msg('chart.of_first_step'))}`,
              `${escape(percent(step.previous))} ${escape(ctx.msg('chart.of_previous_step'))}`,
            ] : []),
          ].join('<br>');
        },
      },
      series: [{
        type: 'funnel',
        name: by ? ctx.label(spec.measures[0]) : '',
        // The steps in the order of the query, never sorted again
        sort: 'none',
        left: '4%',
        top: 12,
        bottom: 12,
        width: '62%',
        min: 0,
        max: Math.max(0, ...steps.map((step) => step.value ?? 0)) || 1,
        minSize: '2%',
        gap: 2,
        label: {
          position: 'right',
          color: ctx.colors.text,
          formatter: (params) => {
            const step = steps[params.dataIndex];
            const value = ctx.format(step.value, format(params.dataIndex), { compact: true });
            return params.dataIndex ? `${step.name}  ${value} · ${percent(step.share)}` : `${step.name}  ${value}`;
          },
        },
        labelLine: { show: true },
        data: steps.map((step, index) => ({
          name: step.name,
          value: step.value,
          itemStyle: {
            color: ctx.colors.palette[index % ctx.colors.palette.length],
            opacity: ctx.selection.length && !ctx.selection.includes(step.name) ? 0.3 : 1,
          },
        })),
      }],
    };
  },

  outputs: {
    verdicts: (attrs, { pass, simplified }) => ({
      email: pass, xlsx: pass, png: pass,
      teams: simplified('is drawn as horizontal bars of its steps in Teams'),
      slack: simplified('is drawn as bars of its steps in Slack'),
      google_chat: simplified('is drawn as text bars with shares in Google Chat'),
    }),
    // Horizontal bars, with the share of the first step: Teams and the images draw them, Slack as vertical bars
    shape: 'horizontal-bars',
    block(answer, ctx) {
      const { spec, by } = ctx;
      const steps = funnelSteps(answer.rows, { measures: spec.measures, by, labels: namesOf(spec.measures, ctx) });
      return {
        categories: steps.map((step) => ctx.labelText(step.name)),
        series: [{ name: ctx.label(spec.measures[0]), kind: 'main', values: steps.map((step) => step.value), format: ctx.formatOf(spec.measures[0]) }],
        shares: steps.map((step) => step.share),
      };
    },
  },
};
