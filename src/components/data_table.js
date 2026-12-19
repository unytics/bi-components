// <data-table>: its declaration (src/definitions/data_table.js) and its drawing, at the level element: the table of
// datatable.js (sorting, search, pages, pivots, totals, sparklines, cells of their own), which no other level holds.
import declaration from '../definitions/data_table.js';
import { drawBuiltin } from '../registry.js';
import { DataTable } from './datatable.js';

drawBuiltin(declaration, { tag: 'data-table', element: DataTable });
