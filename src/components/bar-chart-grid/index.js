// <bar-chart-grid table="release_notes" measure="count(*)" by="release_note_type, product_name" time="month" limit="15" horizontal>
// One small bar chart per dimension (and one line chart per grain of `time`), all cross-filtering each other.
// Without `by` (table mode only), every text column of the table gets its chart.
//
// Its declaration (declaration.js) and its drawing, of type element without a query of its own: it asks the text
// columns of its table (ctx.query) when by is absent, and writes <bar-chart> and <line-chart> (uses of its
// declaration: the page defines them).
import declaration from './declaration.js';
import { drawBuiltin } from '../../registry.js';
import { splitList } from '../../query_spec.js';
import '../element.js';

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

drawBuiltin(declaration, {
  tag: 'bar-chart-grid',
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
