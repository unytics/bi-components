// <bar-chart-grid table="orders" measure="count(*)" by="channel, country" time="month" horizontal limit="8">: one bar chart
// per dimension (and one line chart per grain of time), all cross-filtering each other.
//
// The declaration of a definition (src/registry.js) at the level element: its drawing is the class of
// src/components/bar_chart_grid.js, which asks the text columns of its table when by is absent and draws its charts
// in its shadow root. The outputs draw its parts, a <bar-chart> per dimension of by. Pure module.
import { BY_MISTAKES, GRANULARITIES, compare, dateColumn, format, horizontal, limit, measure, sortBy, table, title, where } from '../attributes.js';
import { splitList } from '../query_spec.js';

const on = (value) => value !== null && value !== undefined && value !== 'false';
const present = (attrs, name) => Object.hasOwn(attrs, name) && attrs[name] !== null;
// The attributes every chart of the grid takes as written
export const FORWARDED = ['table', 'measure', 'where', 'date-column', 'compare', 'format'];
const forwarded = (name) => FORWARDED.includes(name) || name.startsWith('param-');
const cannot = { refused: 'cannot be drawn in {channel}: take it out of include, or use a bar-chart per dimension' };

export default {
  tag: 'bar-chart-grid',
  level: 'element',
  // The tags it draws: the page defines them (src/components/index.js)
  requires: ['bar-chart', 'line-chart'],
  manifest: {
    kind: 'explore',
    summary: 'One bar chart per dimension, to explore a table.',
    example: '<bar-chart-grid table="orders" measure="count(*)" by="channel, country" horizontal limit="8"></bar-chart-grid>',
    semanticExample: '<bar-chart-grid measure="orders" by="channel, country" horizontal limit="8"></bar-chart-grid>',
    requires: [['measure']],
    attributes: {
      table,
      measure,
      by: { type: 'dimensions', mistakes: BY_MISTAKES, description: 'The dimensions, one chart each. With table and without by: every text column.' },
      time: { type: 'enum', list: true, values: GRANULARITIES, description: 'One line chart per grain: time="month", or time="week, month". With table, on the date column.' },
      'sort-by': sortBy,
      limit,
      horizontal,
      format,
      title,
      where,
      'date-column': dateColumn,
      compare,
    },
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
};
