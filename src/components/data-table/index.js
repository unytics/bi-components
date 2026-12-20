// <data-table>: its declaration (declaration.js) and its drawing, of type element: the table of
// datatable.js (sorting, search, pages, pivots, totals, sparklines, cells of their own), a class of the library that keeps its state from one answer to the next.
import declaration from './declaration.js';
import { drawBuiltin } from '../../registry.js';
import { DataTable } from '../datatable.js';

drawBuiltin(declaration, { tag: 'data-table', element: DataTable });
