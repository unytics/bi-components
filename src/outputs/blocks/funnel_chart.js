// <funnel-chart> in the static outputs: the block of its shape (src/outputs/content.js), from its answer. Its declaration is
// src/definitions/funnel_chart.js; the outputs only load this part. Pure module.
import declaration from '../../definitions/funnel_chart.js';
import { drawOutputs } from '../../registry.js';
import { funnelSteps, namesOf } from '../../components/chart_shapes.js';

function block(answer, ctx) {
  const { spec, by } = ctx;
  const steps = funnelSteps(answer.rows, { measures: spec.measures, by, labels: namesOf(spec.measures, ctx) });
  return {
    categories: steps.map((step) => ctx.labelText(step.name)),
    series: [{ name: ctx.label(spec.measures[0]), kind: 'main', values: steps.map((step) => step.value), format: ctx.formatOf(spec.measures[0]) }],
    shares: steps.map((step) => step.share),
  };
}

drawOutputs(declaration, { tag: 'funnel-chart', block });
