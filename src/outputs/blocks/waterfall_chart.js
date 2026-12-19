// <waterfall-chart> in the static outputs: the block of its shape (src/outputs/content.js), from its answer. Its declaration is
// src/definitions/waterfall_chart.js; the outputs only load this part. Pure module.
import declaration from '../../definitions/waterfall_chart.js';
import { drawOutputs } from '../../registry.js';
import { answerLabels } from '../../export.js';
import { measureName, waterfallSteps } from '../../components/chart_shapes.js';

const on = (value) => value !== null && value !== undefined && value !== 'false';

function block(answer, ctx) {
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
}

drawOutputs(declaration, { tag: 'waterfall-chart', block });
