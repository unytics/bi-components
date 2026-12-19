// <tables-list> and <table-columns table="orders">: the tables of the page, and the columns of one, for a static page
// that queries its files in the browser.
//
// The declarations of two definitions (src/registry.js) at the level element: their drawing is the class of
// src/components/tables-list/index.js and src/components/table-columns/index.js, a <data-table> (datatable.js) of what the engine says of its
// tables. Pure module.
import { maxHeight, table, tableFormat, title } from '../../attributes.js';

const page = { '*': { refused: 'describes the tables of the page: a static output cannot draw it' } };

export default {
  tag: 'tables-list',
  level: 'element',
  manifest: {
    kind: 'explore',
    summary: 'Static page: the tables of the page.',
    only: 'table',
    example: '<tables-list></tables-list>',
    attributes: { title, format: tableFormat, 'max-height': maxHeight },
  },
  outputs: { verdicts: page },
};
