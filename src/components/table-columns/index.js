// <table-columns table="stocks">: the columns and types of a table. Its declaration (declaration.js)
// and its drawing, at the level element: a table of datatable.js of what the engine says of the table.
import tableColumns from './declaration.js';
import { drawBuiltin } from '../../registry.js';
import { DataTable } from '../datatable.js';

class TableColumns extends DataTable {

  build_spec() {
    return { mode: 'describe', table: this.getAttribute('table') };
  }

}

drawBuiltin(tableColumns, { tag: 'table-columns', element: TableColumns });
