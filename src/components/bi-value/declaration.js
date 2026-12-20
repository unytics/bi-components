// <bi-value measure="revenue" compare="year" compare-label="vs last year">: one figure in a sentence, of <bi-markdown> or
// of any text of the page.
//
// The declaration of a definition (src/registry.js) of type element: its drawing is a class of the library,
// index.js, inline text with states of its own (a value has no overlay, no title, no skeleton).
// Pure module.
import { previousQuery } from '../previous_query.js';

export default {
  tag: 'bi-value',
  type: 'element',
  summary: 'A figure in a sentence: in <bi-markdown>, a <p>, a <li>, a heading or a cell. The value, its change, or both.',
  example: '<bi-value measure="revenue" format="eur" compare="year" compare-label="vs last year"></bi-value>',
  attributes: {
    table: {},
    measure: { required: true },
    format: {},
    where: {},
    'date-column': {},
    compare: {},
    show: { type: 'enum', values: ['value', 'change', 'both', 'previous'], description: 'What it writes: the value (default), the change (+4.2% then compare-label), both (default with compare: "€851,204 (+4.2% vs last year)"), or the value of the period compared.' },
    'compare-label': {},
    variation: {},
    good: {},
    // (a value in a sentence: no title, no download)
    title: false,
    download: false,
  },
  outputs: {
    verdicts: { '*': 'pass', png: { refused: 'is not a chart: <output-png> draws charts only' } },
    // A figure in the text of a message, and in the key figures of the file
    block: 'value',
    queries: previousQuery,
  },
};
