// <funnel-chart>: its declaration (src/definitions/funnel_chart.js) and its drawing, an ECharts option (level option,
// echarts.js).
import declaration from '../definitions/funnel_chart.js';
import { funnelSteps, namesOf } from './chart_shapes.js';
import { drawBuiltin } from '../registry.js';
import './echarts.js';

const drawing = {
  tag: 'funnel-chart',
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

};

drawBuiltin(declaration, drawing);
