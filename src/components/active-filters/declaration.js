// <active-filters labels="country:Country, channel:Channel"></active-filters>
//
// The declaration of a definition (src/registry.js) of type element, with no query of its own: its drawing is
// index.js. An excluded dimension asks its values, to say which ones are left out. Pure module.

export default {
  tag: 'active-filters',
  type: 'element',
  kind: 'filter',
  // No query of its own: it draws the filters of the page (and asks the values of an excluded dimension, ctx.query)
  query: false,
  // The view it reads (v.exclude) is the page's
  scope: 'page',
  summary: 'The filters of the page as pills: a click on a pill turns its values into an exclusion and back, its cross removes it, Clear filters removes them all.',
  example: '<active-filters labels="country:Country, channel:Sales channel"></active-filters>',
  attributes: {
    labels: { type: 'text', description: 'The names of the dimensions: labels="country:Country, channel:Sales channel". Without, from their names.' },
    exclude: { type: 'boolean', description: 'A click on a pill turns its values into an exclusion and back (on by default; exclude="false" for none).' },
  },

  outputs: {
    verdicts: { '*': { refused: 'is a control of the live page: the outputs say the filters in their own header' } },
  },
};
