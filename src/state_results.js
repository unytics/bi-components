// Results kept in the document: a component whose `table` names a result of the tool query_data (`q_` and eight
// hexadecimal digits) reads the rows the server wrote in the page, in an entry of state:
//
//   <script type="application/json" data-bi-state="q_1a2b3c4d">{"contract": 2, "columns": [...], "rows": [...], "meta": {...}}</script>
//
// The server writes these entries in the result of show_dashboard, one per result the dashboard cites, and the
// client keeps that result with the conversation: reopened, the dashboard shows the same figures, without a query.
// The rows are already aggregated: `by` and `measure` name columns of the result (`ca_2025 as CA 2025` shows a column
// under a label of its own), never re-aggregated. A result asked with a comparison (query_data compare=...) holds the
// columns of the engine of role previous and variation of each measure: a tag that cites the measure gets them too,
// with their role, so it shows the comparison of the engine as it is, never recomputed. A tag that
// cites a result the page does not hold says so; it never asks the engine instead. Every other tag queries as usual.
//
// Pure: `answerFromState(id, entry, spec)` takes the entry, and `readState(doc, id)` reads it from a document.

import { splitAlias } from './query_spec.js';
import { CONTRACT, showContract } from './capabilities.js';

// The name of a result of query_data, as `table="..."` cites it
export const STATE_RESULT = /^q_[0-9a-f]{8}$/;

export const isStateResult = (table) => typeof table === 'string' && STATE_RESULT.test(table.trim());

// The entry of state of a result in a document, parsed: null when the document has none (or not one it can read)
export function readState(doc, id) {
  if (!doc?.querySelectorAll || !isStateResult(id)) {
    return null;
  }
  for (const element of doc.querySelectorAll('script[type="application/json"][data-bi-state]')) {
    if (element.getAttribute('data-bi-state') !== id) {
      continue;
    }
    try {
      const entry = JSON.parse(element.textContent);
      return entry && Array.isArray(entry.columns) && Array.isArray(entry.rows) ? entry : null;
    }
    catch {
      return null;
    }
  }
  return null;
}

const compare = (a, b) => (a === b ? 0 : a === null || a === undefined ? 1 : b === null || b === undefined ? -1 : a < b ? -1 : 1);
// The grain of a result: its columns of text and dates, one row per combination of their values
const isGrain = (column) => column.type === 'text' || column.type === 'date';

// The column of the result a name of a tag reads: the column itself, or "column as Label" (splitAlias), whose label
// is shown. null when it names none.
export function columnOf(columns, name) {
  if (Object.hasOwn(columns, name)) {
    return name;
  }
  const { expression, alias } = splitAlias(name);
  return alias && Object.hasOwn(columns, expression.trim()) ? expression.trim() : null;
}

// The answer of a table-mode query from the rows of an entry: the columns it names, sorted, cut to `limit`, each
// described in `columns` with the label and the format of the result. No re-aggregation: `by` must cover the grain of the result.
// `measure="ca_2025 as CA 2025"` reads the column ca_2025 and shows "CA 2025"; the rows keep the names the tag wrote.
// Each measure named brings the columns of role previous and variation of the result whose `of` is its column, with
// `of` the name the tag wrote, and its `note` (and the measure keeps `variation`, ratio or absolute): src/answer.js
// reads them.
export function answerFromState(id, entry, spec) {
  // Kept with the conversation, and read again later, maybe by another version of the library: its contract says
  // whether this one reads it
  if (entry.contract !== CONTRACT) {
    throw new Error(`${id} was kept with contract ${showContract(entry.contract)}, this page reads contract ${CONTRACT}: ask for the result again.`);
  }
  const columns = Object.fromEntries(entry.columns.filter((column) => column && typeof column.name === 'string').map((column) => [column.name, column]));
  const keys = [...(spec.dimensions || []), ...(spec.breakdown ? [spec.breakdown] : []), ...(spec.attributes || [])];
  const measures = spec.measures || [];
  const asked = [...keys, ...measures];
  const read = Object.fromEntries(asked.map((name) => [name, columnOf(columns, name)]));
  const unknown = asked.filter((name) => read[name] === null);
  if (unknown.length) {
    throw new Error(`${id} has no column ${unknown.join(', ')}. Its columns: ${Object.keys(columns).join(', ')}`);
  }
  if (spec.date_granularity) {
    throw new Error(`${id} is a result: "time" cannot regroup it. Ask query_data for a result by period.`);
  }
  const grain = Object.values(columns).filter(isGrain).map((column) => column.name);
  const missing = grain.filter((name) => !keys.some((key) => read[key] === name));
  if (missing.length && measures.length) {
    throw new Error(`${id} has one row per ${grain.join(', ')}: "by" must name ${missing.join(', ')} too (a result is never re-aggregated)`);
  }
  // sort-by names a column of the tag ("CA 2026" became "ca_2026 as CA 2026" in buildQuerySpec), or of the result
  const sorted = spec.sort_by ? (Object.hasOwn(read, spec.sort_by) ? read[spec.sort_by] : columnOf(columns, spec.sort_by)) : null;
  let rows = [...entry.rows];
  if (sorted) {
    const direction = spec.sort_ascending ? 1 : -1;
    rows.sort((a, b) => direction * compare(a?.[sorted], b?.[sorted]));
  }
  if (spec.limit) {
    rows = rows.slice(0, spec.limit);
  }
  // The comparison of the engine of each measure named: its columns of role previous and variation, under their
  // name in the result, unless the tag names a column so itself
  const compared = [];
  for (const name of measures) {
    for (const column of Object.values(columns)) {
      const taken = asked.includes(column.name) || compared.some((extra) => extra.column.name === column.name);
      if ((column.role === 'previous' || column.role === 'variation') && column.of === read[name] && !taken) {
        compared.push({ of: name, column });
      }
    }
  }
  rows = rows.map((row) => Object.fromEntries([
    ...asked.map((name) => [name, row?.[read[name]] ?? null]),
    ...compared.map(({ column }) => [column.name, row?.[column.name] ?? null]),
  ]));
  // The columns of the answer: the names the tag wrote; "ca_2025 as CA 2025" is labelled "CA 2025", else the
  // label of the result. (The entry's own `type` is its grain, not part of an answer.)
  // A column of role previous or variation the tag names itself keeps its role when the tag names its measure too;
  // otherwise it is a plain number, in the format its role gives it (that of its measure; "pct" for a ratio)
  const described = asked.map((name) => {
    const { label, format, variation, role, of, note } = columns[read[name]];
    const shown = name !== read[name] ? splitAlias(name).alias : label;
    const measure = measures.includes(name);
    const comparison = measure && (role === 'previous' || role === 'variation') && Object.hasOwn(columns, of ?? '');
    const owner = comparison ? measures.find((other) => other !== name && read[other] === of) : undefined;
    const implied = comparison && !owner && !format
      ? (role === 'variation' && columns[of].variation !== 'absolute' ? 'pct' : columns[of].format)
      : null;
    return {
      name,
      ...(owner ? { role, of: owner, ...(note ? { note } : {}) } : {}),
      ...(shown ? { label: shown } : {}),
      ...(format || implied ? { format: format || implied } : {}),
      ...(measure && variation && !comparison ? { variation } : {}),
    };
  });
  for (const { of, column } of compared) {
    const { name, role, label, format, note } = column;
    described.push({ name, role, of, ...(label ? { label } : {}), ...(format ? { format } : {}), ...(note ? { note } : {}) });
  }
  const meta = entry.meta && typeof entry.meta === 'object' ? entry.meta : {};
  return {
    contract: CONTRACT,
    columns: described,
    rows,
    meta: {
      ...(typeof meta.computed_at === 'string' ? { computed_at: meta.computed_at } : {}),
      row_count: entry.rows.length,
    },
  };
}
