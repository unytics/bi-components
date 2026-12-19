// <data-table>: its declaration (declaration.js) and its drawing, at the level element: the table of
// datatable.js (sorting, search, pages, pivots, totals, sparklines, cells of their own), which no other level holds.
import declaration from './declaration.js';
import { drawBuiltin } from '../../registry.js';
import { DataTable } from '../datatable.js';

drawBuiltin(declaration, { tag: 'data-table', element: DataTable });
