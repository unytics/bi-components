// <active-filters labels="country:Country, channel:Channel"></active-filters>
//
// The declaration of a definition (src/registry.js) at the level html, with no query of its own: its drawing is
// src/components/active_filters.js. An excluded dimension asks its values, to say which ones are left out. Pure module.
import { excludedDimensions } from '../selection.js';
import { MAX_VALUES } from '../components/explorer_model.js';

export default {
  tag: 'active-filters',
  level: 'html',
  manifest: {
    kind: 'filter',
    summary: 'The filters of the page as pills: a click on a pill turns its values into an exclusion and back, its cross removes it, Clear filters removes them all.',
    example: '<active-filters labels="country:Country, channel:Sales channel"></active-filters>',
    attributes: {
      labels: { type: 'text', description: 'The names of the dimensions: labels="country:Country, channel:Sales channel". Without, from their names.' },
      exclude: { type: 'boolean', description: 'A click on a pill turns its values into an exclusion and back (on by default; exclude="false" for none).' },
    },
  },

  query: {
    none: true,
    // The values of each excluded dimension, to say which ones the filter leaves out
    extras(_, attrs, state) {
      const view = state.view || {};
      return Object.fromEntries(excludedDimensions(view).filter((name) => state.filters?.[name] !== undefined).map((name) => [name, {
        ...(attrs.table ? { table: attrs.table, mode: 'table' } : {}),
        measures: [], dimensions: [name], filters: {}, date_range: null, sort_by: name, sort_ascending: true, limit: MAX_VALUES + 1,
      }]));
    },
  },

  outputs: {
    verdicts: { '*': { refused: 'is a control of the live page: the outputs say the filters in their own header' } },
  },
};
