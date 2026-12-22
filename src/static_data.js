// Rows written in the page: <static-data name="gaps">[{"country": "France", "gap": 1200}]</static-data>, by hand or by
// the dashboard script, read by any component with table="gaps". No query: `by` and `measure` name columns of the rows,
// which are shown as they are, never aggregated again. No filter, no period, no click that filters.
//
// Pure: the page (src/dashboard.js), the outputs (src/outputs/plan.js, content.js) and the validator read the rows with
// this module. python/src/bi_components/_static_data.py has the same checks, with the same messages.
import { CONTRACT } from './capabilities.js';
import { answerFromState, columnOf } from './state_results.js';

export const STATIC_TAG = 'static-data';
export const MAX_ROWS = 1000;
export const STATIC_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,99}$/;

const tagOf = (name) => `<${STATIC_TAG} name="${name}">`;
const isRow = (row) => row !== null && typeof row === 'object' && !Array.isArray(row);
const listed = (names) => names.join(', ');

// The element of a page that holds the rows of a table, or null
export function staticElement(doc, table) {
  const name = typeof table === 'string' ? table.trim() : '';
  return name ? Array.from(doc?.querySelectorAll?.(STATIC_TAG) || []).find((element) => (element.getAttribute('name') || '').trim() === name) ?? null : null;
}

// The rows of a text: { columns: [name], rows }. An empty text has no rows yet (the script of the page writes them)
export function readRows(name, text) {
  if (!String(text ?? '').trim()) {
    return { columns: [], rows: [] };
  }
  let rows = null;
  try {
    rows = JSON.parse(text);
  }
  catch {
    rows = null;
  }
  if (!Array.isArray(rows) || !rows.every(isRow)) {
    throw new Error(`${tagOf(name)} holds a list of rows in JSON: [{"country": "France", "gap": 1200}]. In HTML, write < as &lt; and & as &amp;`);
  }
  if (rows.length > MAX_ROWS) {
    throw new Error(`${tagOf(name)} has ${rows.length} rows, ${MAX_ROWS} at most: ask the figures with a query, or keep the first rows`);
  }
  const columns = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  const nested = columns.find((column) => rows.some((row) => row[column] !== null && typeof row[column] === 'object'));
  if (nested !== undefined) {
    throw new Error(`${tagOf(name)}: the column ${nested} holds a list or an object. A value is a text, a number, true, false or null`);
  }
  return { columns, rows };
}

// What a component cannot ask of rows written in the page: the reason, or null
const REFUSED = {
  compare: 'they have no period. Write the change in a column of its own',
  totals: 'they are never added up. Write the total in a <score-card>',
  subtotals: 'they are never added up. Write the subtotals as rows',
  sparkline: 'they have no period. Draw a <line-chart> beside it',
};
export function attributeProblem(tag, attrs) {
  const table = (attrs.table || '').trim();
  const attribute = Object.keys(REFUSED).find((name) => attrs[name] !== undefined && attrs[name] !== null && attrs[name] !== 'false');
  return attribute ? { attribute, message: `${attribute} on <${tag} table="${table}">: the rows of ${tagOf(table)} are shown as they are, ${REFUSED[attribute]}` } : null;
}

// Throws what a query gets wrong about the rows
export function checkQuery(name, { columns, rows }, spec) {
  const where = tagOf(name);
  if (spec.date_granularity) {
    throw new Error(`time cannot regroup the rows of ${where}: write by="..." with their column of dates`);
  }
  for (const [field, attribute] of [['where', 'where'], ['date_column', 'date-column'], ['normalized', 'normalized'], ['params', 'param-*']]) {
    if (spec[field]) {
      throw new Error(`${attribute} does nothing on the rows of ${where}, shown as they are: remove it, and write the rows you want`);
    }
  }
  if (!rows.length) {
    return;
  }
  const keys = [...(spec.dimensions || []), ...(spec.breakdown ? [spec.breakdown] : []), ...(spec.attributes || [])];
  const measures = spec.measures || [];
  const known = Object.fromEntries(columns.map((column) => [column, true]));
  const unknown = [...keys, ...measures].filter((column) => columnOf(known, column) === null);
  if (unknown.length) {
    throw new Error(`${where} has no column ${listed(unknown)}: write the name of a column, not an expression. Its columns: ${listed(columns)}`);
  }
  if (measures.length) {
    const read = keys.map((key) => columnOf(known, key));
    if (new Set(rows.map((row) => JSON.stringify(read.map((column) => row[column] ?? null)))).size < rows.length) {
      throw new Error(`${where} has several rows for the same ${read.length ? listed(read) : 'figure (no by)'}, and they are never aggregated: name in by the columns that tell them apart, or write one row for each`);
    }
  }
}

// The answer of a query on the rows of a text, as an engine gives it
export function staticAnswer(name, text, spec) {
  const table = readRows(name, text);
  checkQuery(name, table, spec);
  const asked = [...(spec.dimensions || []), ...(spec.breakdown ? [spec.breakdown] : []), ...(spec.attributes || []), ...(spec.measures || [])];
  // Without rows, no column is known: those of the query
  const columns = (table.rows.length ? table.columns : asked).map((column) => ({ name: column }));
  return answerFromState(name, { contract: CONTRACT, columns, rows: table.rows, meta: {} }, spec);
}
