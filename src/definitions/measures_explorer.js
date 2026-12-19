// <measures-explorer measure="revenue, orders, avg_order_value" by="country, channel, category" compare="previous">
//
// The declaration of a definition (src/registry.js) at the level compose, its drawing
// src/components/measures_explorer.js: a template of the components of the library. Every measure
// and every dimension at once: a <score-card> per measure (a click chooses the measure), the <line-chart> of the
// chosen one, a <leaderboard-table> of it per dimension (a click filters the page; its title opens the table of the
// dimension), and the filters of the page as pills (<active-filters>). The comparison and the grain are two
// <option-filter> of the view. Inspired by the Explore dashboards of Rill (https://www.rilldata.com), re-implemented
// here: no code of Rill is copied.
//
// What the viewer chooses is in the view of the page (src/view.js), its own (v.<scope>.measure: its id, else
// measures-explorer, src/components/compose_element.js), in the address with <url-state>:
//   measure  the chosen measure                     dimension  the dimension opened (its table)
//   detail   "measure": the measure over time       rows       its rows by a dimension
//   compare  the comparison, "none" for none        grain      the grain of the time series
//   sort, search  the order and the search of the table of a dimension
// (v.measures-explorer.measure=orders); v.exclude, the dimensions in exclude mode, is the page's (src/selection.js).
//
// - measure, by: without them, every one the engine declares (its capabilities); with table, count(*) by every text
//   column.
// - time: the grain at start; without a value, the date_granularity option; absent, from the period.
// - compare: the comparison at start (without a value, the period_comparison_method option).
// - limit: the values of each leaderboard (7).
import { BY_MISTAKES, COMPARISONS, dateColumn, format, limit, measures, table, time, title, where } from '../attributes.js';

export default {
  tag: 'measures-explorer',
  level: 'compose',
  // The tags of its template: the page loads each of them (src/components/index.js)
  requires: ['score-card', 'line-chart', 'leaderboard-table', 'period-table', 'active-filters', 'option-filter'],
  manifest: {
    kind: 'explore',
    summary: 'Explores every measure by every dimension: key figures and their trend, a leaderboard per dimension with changes and shares, the table of a dimension, a measure over time. A click filters the page.',
    example: '<measures-explorer measure="revenue, orders, avg_order_value" by="country, channel, category" compare="previous"></measures-explorer>',
    attributes: {
      table,
      measure: { ...measures, description: 'Several measures; without it, every one the engine declares (count(*) with table).' },
      by: { type: 'dimensions', mistakes: BY_MISTAKES, description: 'A leaderboard per dimension; without it, every one the engine declares (the text columns with table).' },
      time: { ...time, description: 'The grain of the time series (without a value: the date_granularity option; absent: from the period).' },
      compare: { type: 'enum', values: COMPARISONS, open: true, description: 'The comparison shown at start, as compare above; the toolbar switches it.' },
      limit: { ...limit, description: 'The values of each leaderboard (7).' },
      format,
      title,
      where,
      'date-column': dateColumn,
    },
  },

  // Escape closes the table of a dimension and the detail of a measure
  escape: (attrs, view) => (view.dimension || view.detail ? { dimension: null, detail: null, sort: null, search: null } : {}),

  // A static output cannot explore: the explorer is refused, its parts (<score-card>, <leaderboard-table>) are not
  outputs: {
    verdicts: { '*': { refused: 'is an exploration of the live page: a static output cannot draw it' } },
  },
};
