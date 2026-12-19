// <scatter-chart> in the static outputs: the block of its shape (src/outputs/content.js), from its answer. Its declaration is
// src/definitions/scatter_chart.js; the outputs only load this part. Pure module.
import declaration from '../../definitions/scatter_chart.js';
import { drawOutputs } from '../../registry.js';
import { scatterPoints } from '../../components/chart_shapes.js';

function block(answer, ctx) {
  const [x, y, size] = ctx.spec.measures;
  const color = (ctx.attr('color') || '').trim() || null;
  const { groups } = scatterPoints(answer.rows || [], { by: ctx.by, x, y, size: size || null, color });
  return {
    points: groups.flatMap((group) => group.points),
    axes: { x: { name: ctx.label(x), format: ctx.formatOf(x) }, y: { name: ctx.label(y), format: ctx.formatOf(y) } },
    series: [],
  };
}

drawOutputs(declaration, { tag: 'scatter-chart', block });
