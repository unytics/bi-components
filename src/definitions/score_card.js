// <score-card measure="revenue" compare="year" compare-label="vs last year" sparkline="month" target="1200000:Budget">
//
// The declaration of a definition (src/registry.js) at the level of a key figure: its drawing is
// src/components/score_card.js. Pure module.
import { GRANULARITIES, MEASURE_REQUIRED, VALUE_QUERY, compareLabel, good, title, valueCompare, valueFormat, variation } from '../attributes.js';
import { previousQuery } from './figures.js';

export default {
  tag: 'score-card',
  level: 'figure',
  manifest: {
    kind: 'value',
    summary: 'A key figure with its title and, on demand, its variation, its trend and its progress to a target.',
    example: '<score-card measure="revenue" compare="year" compare-label="vs last year" sparkline="month" target="1200000:Budget"></score-card>',
    requires: MEASURE_REQUIRED,
    attributes: {
      ...VALUE_QUERY,
      title,
      format: valueFormat,
      compare: valueCompare,
      'compare-label': compareLabel,
      variation,
      good,
      sparkline: { type: 'enum', values: GRANULARITIES, description: 'A small line under the value, per grain as time (without a value: the date_granularity option, else month).' },
      target: { type: 'text', description: 'A number to reach, and its name after a colon: target="1200000:Budget". A progress bar and "82% of Budget" under the value.' },
      compact: { type: 'boolean', description: 'A big value shortened, €190.5K for €190,466 (from 10,000), with a named format.' },
      'sparkline-compare': { type: 'boolean', description: 'With sparkline, compare and named measures: the period compared too, dashed behind the line.' },
      delta: { type: 'boolean', description: 'With compare: the change in the unit of the measure before its ratio, +€5,951 +3.2%.' },
      sets: { type: 'text', description: 'A view value a click writes with the measure of the card: sets="measure", read elsewhere as measure="$measure". The card is tinted while it is the one chosen.' },
      selected: { type: 'boolean', description: 'With sets: the card is the one chosen, whatever the view says (a template writes it on its default).' },
    },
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
