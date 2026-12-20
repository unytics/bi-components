// <bar-chart-grid table="orders" measure="count(*)" by="channel, country" time="month" horizontal limit="8">: one bar chart
// per dimension (and one line chart per grain of time), all cross-filtering each other.
//
// One definition (src/registry.js) of type element without a query of its own: it asks the text columns of its table
// when by is absent and writes its charts. The outputs draw its parts, a <bar-chart> per dimension of by.
import { defineBuiltin } from '../../registry.js';
import { BY_MISTAKES, GRANULARITIES, horizontal } from '../../attributes.js';
import { splitList } from '../../query_spec.js';

const on = (value) => value !== null && value !== undefined && value !== 'false';
const present = (attrs, name) => Object.hasOwn(attrs, name) && attrs[name] !== null;
// The attributes every chart of the grid takes as written (ctx.forward in the page)
const forwarded = (name) => ['table', 'measure', 'where', 'date-column', 'compare', 'format'].includes(name) || name.startsWith('param-');
const cannot = { refused: 'cannot be drawn in {channel}: take it out of include, or use a bar-chart per dimension' };

const CSS = `
  .container {
    display: grid;
    grid-gap: var(--bic-gap, 1rem);
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
    margin: 1em 0;
  }
  line-chart, bar-chart {
    border: 1px solid var(--bic-border, color-mix(in srgb, currentColor 12%, transparent));
    border-radius: var(--bic-radius, .25rem);
    padding: .75rem;
    transition: border-color .15s;
    min-width: 0;
  }
  line-chart:hover, bar-chart:hover { border-color: color-mix(in srgb, var(--bic-fg, currentColor) 40%, transparent); }
  @media (prefers-reduced-motion: reduce) { line-chart, bar-chart { transition: none; } }
`;

// The dimension each chart is broken down by, chosen with the "Select" tool of a chart, per grid
const BREAKDOWN = new WeakMap();

export default defineBuiltin({
  tag: 'bar-chart-grid',
  type: 'element',
  kind: 'explore',
  query: false,
  // The tags it draws: the page defines them (src/components/index.js)
  uses: ['bar-chart', 'line-chart'],
  summary: 'One bar chart per dimension, to explore a table.',
  example: '<bar-chart-grid table="orders" measure="count(*)" by="channel, country" horizontal limit="8"></bar-chart-grid>',
  semanticExample: '<bar-chart-grid measure="orders" by="channel, country" horizontal limit="8"></bar-chart-grid>',
  attributes: {
    table: {},
    measure: { required: true },
    by: { type: 'dimensions', mistakes: BY_MISTAKES, description: 'The dimensions, one chart each. With table and without by: every text column.' },
    time: { type: 'enum', list: true, values: GRANULARITIES, description: 'One line chart per grain: time="month", or time="week, month". With table, on the date column.' },
    'sort-by': {},
    limit: {},
    horizontal,
    format: {},
    title: {},
    where: {},
    'date-column': {},
    compare: {},
  },
  outputs: {
    verdicts: { email: 'pass', xlsx: 'pass', png: 'pass', teams: cannot, slack: cannot, google_chat: cannot },
    // A static output cannot ask the columns of the table: by names the charts
    problems: [{ needs: 'by', reason: 'needs by in {channel}: the dimensions of its charts' }],
    // A <bar-chart> per dimension of by, as the grid draws it
    parts(attrs) {
      const shared = Object.fromEntries(Object.entries(attrs).filter(([name]) => forwarded(name)));
      return splitList(attrs.by).map((dimension) => {
        const chart = { ...shared, by: dimension, ...(present(attrs, 'sort-by') ? { 'sort-by': attrs['sort-by'] } : {}), ...(present(attrs, 'limit') ? { limit: attrs.limit } : {}) };
        if (on(attrs.horizontal)) {
          chart.horizontal = '';
        }
        if (present(attrs, 'table')) {
          chart.normalized = '';
        }
        return { role: `by:${dimension}`, tag: 'bar-chart', attrs: chart };
      });
    },
  },

  // What draws it, in the page only
  css: CSS,
  async render({ attrs }, ctx) {
    const e = (value) => ctx.escape(String(value));
    let dimensions = attrs.by;
    if (!dimensions.length && attrs.table) {
      const { rows } = await ctx.query({ mode: 'describe', table: attrs.table });
      dimensions = rows.filter((row) => row.column_type === 'VARCHAR').map((row) => row.column_name);
    }
    // The attributes every chart of the grid takes as written
    const shared = ctx.forward('measure', 'compare', 'format');
    const lines = splitList(ctx.attr('time')).map((grain) => `<line-chart ${shared} time="${e(grain)}"></line-chart>`).join('');
    const bars = dimensions.map((dimension) => `<bar-chart ${shared} by="${e(dimension)}"
      ${['sort-by', 'limit'].filter((name) => ctx.attr(name)).map((name) => `${name}="${e(ctx.attr(name))}"`).join(' ')}
      ${attrs.horizontal ? 'horizontal' : ''} ${attrs.table ? 'normalized' : ''} select_tool="${e(dimension)}"></bar-chart>`).join('');
    // (bic-print-grid: two charts a row in a page a Host prints)
    return `${lines ? `<div class="container bic-print-grid">${lines}</div>` : ''}${bars ? `<div class="container bic-print-grid">${bars}</div>` : ''}`;
  },
  actions: {
    // The "Select" tool of a chart: every other chart broken down by the dimension of that chart; again, none
    'custom-select': ({ data: dimension, event }) => {
      const root = event.target.getRootNode();
      const breakdown = BREAKDOWN.get(root) === dimension ? undefined : dimension;
      BREAKDOWN.set(root, breakdown);
      root.querySelectorAll('bar-chart, line-chart').forEach((chart) => {
        const by = chart.getAttribute('by') !== breakdown ? breakdown : undefined;
        chart.toggleAttribute('breakdown-by', Boolean(by));
        if (by) {
          chart.setAttribute('breakdown-by', by);
        }
        chart.toggleAttribute('stacked', Boolean(by) && chart.localName === 'bar-chart');
      });
    },
  },
});
