// <tables-list> and <table-columns table="orders">: the tables of the page, and the columns of one, for a static page
// that queries its files in the browser.
//
// One definition (src/registry.js) of type element, drawn by a class of the library (element): a <data-table>
// (datatable.js) of what the engine says of its tables, drawn again when the sources of the page are ready.
import { defineBuiltin } from '../../registry.js';
import { maxHeight } from '../../attributes.js';
import { CELL_FORMATS } from '../../format.js';
import { DataTable } from '../datatable.js';

const page = { '*': { refused: 'describes the tables of the page: a static output cannot draw it' } };

class TablesList extends DataTable {

  build_spec() {
    return { mode: 'tables' };
  }

  on_change(change) {
    if (change.type === 'sourcesReady') {
      this.render({ force: true });
    }
  }

}

export default defineBuiltin({
  tag: 'tables-list',
  type: 'element',
  // (its drawing asks the engine what it says of the tables)
  query: false,
  summary: 'Static page: the tables of the page.',
  example: '<tables-list></tables-list>',
  only: 'table',
  attributes: {
    title: {},
    format: { draws: CELL_FORMATS },
    'max-height': maxHeight,
  },
  outputs: { verdicts: page },

  // What draws it, in the page only
  element: TablesList,
});
