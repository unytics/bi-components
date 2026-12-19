// <tables-list> and <table-columns table="orders">: the tables of the page, and the columns of one, for a static page
// that queries its files in the browser.
//
// The declarations of two definitions (src/registry.js) at the level element: their drawing is the class of
// src/components/tables_list.js and table_columns.js, a <data-table> (datatable.js) of what the engine says of its
// tables. Pure module.
import { maxHeight, table, tableFormat, title } from '../attributes.js';

const page = { '*': { refused: 'describes the tables of the page: a static output cannot draw it' } };

export const tablesList = {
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

export const tableColumns = {
  tag: 'table-columns',
  level: 'element',
  manifest: {
    kind: 'explore',
    summary: 'Static page: the columns of a table and their types.',
    only: 'table',
    example: '<table-columns table="orders"></table-columns>',
    requires: [['table']],
    attributes: { table, title, format: tableFormat, 'max-height': maxHeight },
  },
  outputs: { verdicts: page },
};
