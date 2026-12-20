// <histogram-chart table="orders" by="amount" bins="20">, <histogram-chart by="basket_amount" measure="orders" bin-width="50">:
// how the values of a number spread, one bar per bin. The engine computes the bins (`bins` of the query): the browser
// never has the rows.
//
// One definition (src/registry.js) of type echarts: its answer reads the bounds of by before its bins (bins="20" with
// table: query.answer), a bar per bin, and a click on a bar filters by on its range.
import { defineBuiltin } from '../../registry.js';
import { binWidth as binWidthOf } from '../../answer.js';
import { answerLabels } from '../../export.js';
import { displayName } from '../../query_spec.js';
import { axisTitle } from '../series.js';
import { HISTOGRAM_BINS, HISTOGRAM_LIMIT, binFilter, binWidth, boundsQuery, histogramBars, measureName, readBounds, selectedBin } from '../chart_shapes.js';

const present = (value) => value !== undefined && value !== null;

export default defineBuiltin({
  tag: 'histogram-chart',
  type: 'echarts',
  summary: 'How the values of a number spread: one bar per bin, its rows counted (or a measure). The engine computes the bins.',
  example: '<histogram-chart table="orders" by="revenue" bins="20"></histogram-chart>',
  semanticExample: '<histogram-chart measure="orders" by="order_amount" bin-width="50"></histogram-chart>',
  attributes: {
    table: {},
    measure: { description: 'What each bar shows: count(*) by default with table; without table, required: a measure that counts, such as orders.' },
    by: { required: true, description: 'The number to cut into bins: an amount, a duration.' },
    bins: { type: 'integer', only: 'table', description: 'About how many bins (20): the width is a round number read from the bounds of by.' },
    'bin-width': { type: 'text', description: 'The width of each bin: bin-width="50". Required without table.' },
    // (the bins come in their order, a thousand at most)
    'sort-by': false,
    limit: false,
  },
  describe: { name: { en: 'Histogram', fr: 'Histogramme' } },

  check: [
    { if: { 'bin-width': ['written', 'not number>0'] }, code: 'invalid-value', message: 'bin-width takes a number above 0: bin-width="50".' },
    { if: [{ bins: ['written', 'not integer'] }, { bins: 'number<1' }, { bins: `number>${HISTOGRAM_LIMIT}` }], code: 'invalid-value', message: `bins takes a whole number of bins, from 1 to ${HISTOGRAM_LIMIT}: bins="20".` },
    { if: { table: 'count=0', 'bin-width': 'absent' }, code: 'missing-attribute', message: '<histogram-chart> without table needs bin-width="...": the width cannot be read from the bounds of a named dimension.' },
    { if: { table: 'count=0', measure: 'count=0' }, code: 'missing-attribute', message: '<histogram-chart> without table needs a measure: measure="orders".' },
  ],
  query: {
    // bins="20" with table: the width is read from the bounds of by first, with the filters of the chart
    async answer(spec, attrs, query) {
      const attr = (name) => attrs[name] ?? null;
      if (spec.bins || spec.mode !== 'table' || attr('bin-width') !== null) {
        return query(spec);
      }
      const bounds = readBounds((await query(boundsQuery(spec))).rows);
      if (!bounds) {
        return { columns: [], rows: [] };
      }
      return query({ ...spec, bins: { [spec.dimensions[0]]: binWidth(bounds.min, bounds.max, parseInt(attr('bins'), 10) || HISTOGRAM_BINS) } });
    },
    sort: (attrs) => ({ sort_by: attrs.by || null, sort_ascending: true }),
    // One dimension, cut into bins by the engine (`bins` of the query), and one measure: count(*) with table.
    // Without bin-width the width comes from the bounds of the dimension (boundsQuery): the page adds it later.
    spec(spec, attrs) {
      const by = spec.dimensions[0];
      const width = present(attrs['bin-width']) ? Number(attrs['bin-width']) : null;
      return {
        ...spec,
        measures: spec.measures.length ? spec.measures.slice(0, 1) : spec.mode === 'table' ? ['count(*)'] : [],
        dimensions: by ? [by] : spec.dimensions,
        ...(by && width > 0 ? { bins: { [by]: width } } : {}),
        sort_by: by || null,
        sort_ascending: true,
        limit: HISTOGRAM_LIMIT,
      };
    },
  },

  outputs: {
    verdicts: {
      email: 'pass', xlsx: 'pass', png: 'pass',
      teams: { simplified: 'is drawn as vertical bars in Teams, its bins as categories' },
      slack: { simplified: 'is drawn as bars in Slack, its bins as categories (20 at most)' },
      google_chat: { simplified: 'is drawn as text bars in Google Chat, 10 at most' },
    },
    // A static output asks its bins once: with table, it cannot read the bounds of by first
    problems: [{ needs: 'bin-width', if: 'table', reason: 'needs bin-width in {channel}: a static output asks its bins once, without reading the bounds first' }],
    shape: 'bins',
    // The block of its shape (src/outputs/content.js), from its answer: in the outputs only
    block(answer, ctx) {
      const measure = ctx.spec.measures[0];
      const width = Number(ctx.attr('bin-width')) || binWidthOf(answer, ctx.by) || 1;
      const bars = histogramBars(answer.rows || [], { by: ctx.by, measure, width });
      return {
        categories: bars.map((bar) => `${ctx.format(bar.start, undefined)}–${ctx.format(bar.end, undefined)}`),
        series: [{ name: ctx.label(measure), kind: 'main', values: bars.map((bar) => bar.value), format: ctx.formatOf(measure) }],
      };
    },
  },

  // What draws it, in the page only
  render({ rows, answer, by, measure }, ctx) {
    // A server that does not compute bins (it ignores the field, or a Host drops it) answers one row per value:
    // drawn as bins, they would be wrong. The chart says so instead.
    const width = binWidthOf(answer, by);
    if (width === null) {
      throw new Error(ctx.msg('error.no_bins'));
    }
    const bars = histogramBars(rows, { by, measure, width });
    // The filter on by is left out of the query: every bin is drawn, the selected one highlighted
    const selected = selectedBin(bars, ctx.filters[by]);
    const labels = answerLabels(answer);
    const name = labels[by] || displayName(by);
    const bound = (value, more) => ctx.format(value, { column: null, ...more });
    const { escape, colors } = ctx;
    return {
      animationDuration: 250,
      tooltip: {
        trigger: 'item',
        formatter: ({ value: [start, end, value] }) => `${escape(name)}: ${escape(bound(start))} – ${escape(bound(end))}<br>${escape(measureName(measure, labels))}: <b>${escape(ctx.format(value))}</b>`,
      },
      grid: { containLabel: true, left: 12, right: 24, top: 30, bottom: 34 },
      xAxis: {
        type: 'value', min: bars[0]?.start, max: bars.at(-1)?.end, name, nameLocation: 'middle', nameGap: 28,
        axisLabel: { formatter: (value) => bound(value, { compact: true, axis: true }) },
        splitLine: { show: false },
      },
      yAxis: {
        type: 'value', name: axisTitle(measure, labels), nameTextStyle: { align: 'left' },
        axisLabel: { formatter: (value) => ctx.format(value, { compact: true, axis: true }) },
      },
      series: [{
        type: 'custom',
        name: measureName(measure, labels),
        // A bar from the start of its bin to its end, with no gap: a thin line of the background between two
        renderItem: (params, api) => {
          const [x0, y0] = api.coord([api.value(0), api.value(2)]);
          const [x1, y1] = api.coord([api.value(1), 0]);
          const faded = selected !== -1 && params.dataIndex !== selected;
          return {
            type: 'rect',
            shape: { x: x0, y: Math.min(y0, y1), width: x1 - x0, height: Math.abs(y1 - y0) },
            style: { fill: colors.palette[0], stroke: colors.background, lineWidth: 1, opacity: faded ? 0.3 : 1 },
          };
        },
        encode: { x: [0, 1], y: 2, tooltip: 2 },
        data: bars.map((bar) => [bar.start, bar.end, bar.value]),
      }],
    };
  },

  // A click on a bar filters by on its bin, { between: [start, end] }; a click on the selected bar clears it
  click({ value: [start, end] }, ctx) {
    ctx.filter(ctx.by, binFilter({ start, end }, ctx.filters[ctx.by]));
  },
});
