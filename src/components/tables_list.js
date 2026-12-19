// <tables-list>: every table known by the connector. Its declaration (src/definitions/tables_list.js) and its drawing,
// at the level element: a table of datatable.js of what the engine says of its tables, drawn again when the sources of
// the page are ready.
import { tablesList } from '../definitions/tables_list.js';
import { drawBuiltin } from '../registry.js';
import { DataTable } from './datatable.js';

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

drawBuiltin(tablesList, { tag: 'tables-list', element: TablesList });
