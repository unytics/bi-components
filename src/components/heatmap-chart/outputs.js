// <heatmap-chart> in the static outputs: the block of its shape (src/outputs/content.js), from its answer. Its declaration is
// declaration.js; the outputs only load this part. Pure module.
import declaration from './declaration.js';
import { drawOutputs } from '../../registry.js';
import { heatmapAxes, heatmapCells } from '../chart_shapes.js';

function block(answer, ctx) {
  const { x, y } = heatmapAxes({ by: ctx.attr('by') }, ctx.spec);
  const { values: _values, ...cells } = heatmapCells(answer.rows, { x, y, measure: ctx.spec.measures[0], sorted: !ctx.attr('sort-by') });
  return { cells, format: ctx.formatOf(ctx.spec.measures[0]), series: [] };
}

drawOutputs(declaration, { tag: 'heatmap-chart', block });
