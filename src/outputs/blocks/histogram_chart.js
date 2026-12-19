// <histogram-chart> in the static outputs: the block of its shape (src/outputs/content.js), from its answer. Its declaration is
// src/definitions/histogram_chart.js; the outputs only load this part. Pure module.
import declaration from '../../definitions/histogram_chart.js';
import { drawOutputs } from '../../registry.js';
import { binWidth } from '../../answer.js';
import { histogramBars } from '../../components/chart_shapes.js';

function block(answer, ctx) {
  const measureName = ctx.spec.measures[0];
  const width = Number(ctx.attr('bin-width')) || binWidth(answer, ctx.by) || 1;
  const bars = histogramBars(answer.rows || [], { by: ctx.by, measure: measureName, width });
  return {
    categories: bars.map((bar) => `${ctx.format(bar.start, undefined)}–${ctx.format(bar.end, undefined)}`),
    series: [{ name: ctx.label(measureName), kind: 'main', values: bars.map((bar) => bar.value), format: ctx.formatOf(measureName) }],
  };
}

drawOutputs(declaration, { tag: 'histogram-chart', block });
