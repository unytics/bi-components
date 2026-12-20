// <score-card measure="revenue" compare="year" compare-label="vs last year" sparkline="month" target="1200000:Budget">
//
// The declaration of a definition (src/registry.js) of type element, a key figure: its drawing is
// index.js. Pure module.
import { previousQuery } from '../previous_query.js';

export default {
  tag: 'score-card',
  type: 'element',
  kind: 'value',
  summary: 'A key figure with its title and, on demand, its variation, its trend and its progress to a target.',
  example: '<score-card measure="revenue" compare="year" compare-label="vs last year" sparkline="month" target="1200000:Budget"></score-card>',
  attributes: {
    table: {},
    measure: { required: true },
    by: {},
    title: {},
    compare: {},
    'compare-label': {},
    variation: {},
    good: {},
    sparkline: {},
    target: { type: 'text', description: 'A number to reach, and its name after a colon: target="1200000:Budget". A progress bar and "82% of Budget" under the value.' },
    compact: {},
    'sparkline-compare': {},
    delta: {},
    sets: { type: 'text', description: 'A view value a click writes with the measure of the card: sets="measure", read elsewhere as measure="$measure". The card is tinted while it is the one chosen.' },
    selected: { type: 'boolean', description: 'With sets: the card is the one chosen, whatever the view says (a template writes it on its default).' },
  },

  outputs: {
    verdicts: {
      '*': { simplified: [{ if: 'sparkline', reason: 'loses its sparkline in {channel}' }] },
      xlsx: 'pass',
      png: { refused: 'is not a chart: <output-png> draws charts only' },
    },
    // With table and compare, the same query on the period compared
    queries: previousQuery,
  },
};
