// <bi-value measure="revenue" compare="year" compare-label="vs last year">: one figure in a sentence, of <bi-markdown> or
// of any text of the page.
//
// The declaration of a definition (src/registry.js) at the level element: its drawing is the class of
// src/components/bi_value.js, inline text with states of its own (a value has no overlay, no title, no skeleton).
// Pure module.
import { MEASURE_REQUIRED, SENTENCE_QUERY, compareLabel, good, valueCompare, valueFormat, variation } from '../attributes.js';
import { previousQuery } from './figures.js';

export default {
  tag: 'bi-value',
  level: 'element',
  manifest: {
    kind: 'value',
    summary: 'A figure in a sentence: in <bi-markdown>, a <p>, a <li>, a heading or a cell. The value, its change, or both.',
    example: '<bi-value measure="revenue" format="eur" compare="year" compare-label="vs last year"></bi-value>',
    requires: MEASURE_REQUIRED,
    attributes: {
      ...SENTENCE_QUERY,
      format: valueFormat,
      compare: valueCompare,
      show: { type: 'enum', values: ['value', 'change', 'both', 'previous'], description: 'What it writes: the value (default), the change (+4.2% then compare-label), both (default with compare: "€851,204 (+4.2% vs last year)"), or the value of the period compared.' },
      'compare-label': compareLabel,
      variation,
      good,
    },
  },
  outputs: {
    verdicts: { '*': 'pass', png: { refused: 'is not a chart: <output-png> draws charts only' } },
    // A figure in the text of a message, and in the key figures of the file
    block: 'value',
    queries: previousQuery,
  },
};
