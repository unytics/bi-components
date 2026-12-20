// <tables-list> and <table-columns table="orders">: the tables of the page, and the columns of one, for a static page
// that queries its files in the browser.
//
// The declarations of two definitions (src/registry.js) of type element: their drawing is a class of the library,
// src/components/tables-list/index.js and src/components/table-columns/index.js, a <data-table> (datatable.js) of what the engine says of its
// tables. Pure module.
import { maxHeight } from '../../attributes.js';
import { CELL_FORMATS } from '../../format.js';

const page = { '*': { refused: 'describes the tables of the page: a static output cannot draw it' } };

export default {
  tag: 'table-columns',
  type: 'element',
  // (its drawing asks the engine what it says of the tables)
  query: false,
  summary: 'Static page: the columns of a table and their types.',
  example: '<table-columns table="orders"></table-columns>',
  only: 'table',
  attributes: {
    table: { required: true },
    title: {},
    format: { draws: CELL_FORMATS },
    'max-height': maxHeight,
  },
  outputs: { verdicts: page },
};
