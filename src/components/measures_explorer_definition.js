// The definition of <measures-explorer> (src/registry.js), at the level of an element of its own: its entry of the
// manifest and its verdicts in the outputs, pure, for Node and the build. Its element (src/components/
// measures_explorer.js) is a small application of the page (its view, its exclusions, its cache of answers, its
// keyboard, its address): it is given in the browser only, with attachElement.
import { BY_MISTAKES, COMPARISONS, dateColumn, format, limit, measures, table, time, title, where } from '../attributes.js';

export default {
  tag: 'measures-explorer',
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
  element: 'later',
  outputs: {
    verdicts: (attrs, { refused }) => Object.fromEntries(['email', 'teams', 'slack', 'google_chat', 'xlsx', 'png'].map((kind) => [kind, refused('is an exploration of the live page: a static output cannot draw it')])),
  },
};
