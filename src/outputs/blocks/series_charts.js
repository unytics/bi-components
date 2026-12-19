// <bar-chart>, <line-chart>, <area-chart>, <pie-chart> and <doughnut-chart> in the static outputs: the block of their
// shape (src/outputs/content.js), its labels and its series as the page builds them. Their declarations are
// src/definitions/series_charts.js; the outputs only load this part. Pure module.
import { areaChart, barChart, doughnutChart, lineChart, pieChart } from '../../definitions/series_charts.js';
import { labelKey, previousColumn } from '../../answer.js';
import { answerLabels } from '../../export.js';
import { splitList } from '../../query_spec.js';
import { buildSeries } from '../../components/series.js';
import { drawOutputs } from '../../registry.js';

const ISO_DAY = /^(\d{4}-\d{2}-\d{2})(T00:00:00(\.000)?Z?)?$/;
const SINGLE = ['pie', 'doughnut'];

function seriesBlock(type) {
  return (answer, ctx) => {
    const { spec, by } = ctx;
    const rows = answer.rows || [];
    const pie = SINGLE.includes(type);
    const drawn = pie ? 1 : splitList(ctx.attr('measure')).length || 1;
    const measures = spec.measures.slice(0, Math.max(1, drawn));
    const breakdown = (ctx.attr('breakdown-by') || ctx.attr('repeat-by') || '').trim() || null;
    const key = labelKey(spec, by);
    const stacked = ctx.attr('stacked');
    const built = buildSeries(rows, {
      measures: pie ? measures.slice(0, 1) : measures,
      breakdown: pie ? null : breakdown,
      labelKey: key,
      labels: answerLabels(answer),
      comparison: { column: previousColumn(answer, measures[0]), name: ctx.msg('chart.comparison') },
      stacked: stacked !== null && stacked !== 'false',
    });
    const dimensions = spec.dimensions?.length ? [...spec.dimensions] : key ? [key] : [];
    return {
      categories: built.labels.map((label) => ctx.labelText(label)),
      // The days of a time series, as ISO dates: a channel that draws a time axis takes them (Teams)
      days: built.labels.length && built.labels.every((label) => ISO_DAY.test(String(label))) ? built.labels.map((label) => ISO_DAY.exec(String(label))[1]) : null,
      series: built.series.map((item) => ({ name: item.name, kind: item.kind, values: item.values.map((value) => (typeof value === 'number' ? value : value === null || value === undefined ? null : Number(value))), format: ctx.formatOf(item.measure) })),
      // What the text alternative speaks of: the periods of a time series name its points
      described: { dimensions, time: !by && Boolean(key) },
    };
  };
}

for (const [declaration, type] of [[barChart, 'bar'], [lineChart, 'line'], [areaChart, 'area'], [pieChart, 'pie'], [doughnutChart, 'doughnut']]) {
  drawOutputs(declaration, { tag: declaration.tag, block: seriesBlock(type) });
}
