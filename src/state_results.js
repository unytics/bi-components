// Results kept in the document: a component whose `table` names a result of the tool query_data (`q_` and eight
// hexadecimal digits) reads the rows the server wrote in the page, in an entry of state:
//
//   <script type="application/json" data-bi-state="q_1a2b3c4d">{"columns": [...], "rows": [...], "meta": {...}}</script>
//
// The server writes these entries in the result of show_dashboard, one per result the dashboard cites, and the
// client keeps that result with the conversation: reopened, the dashboard shows the same figures, without a query.
// The rows are already aggregated: `by` and `measure` name columns of the result, never re-aggregated. A tag that
// cites a result the page does not hold says so; it never asks the engine instead. Every other tag queries as usual.
//
// Pure: `answerFromState(id, entry, spec)` takes the entry, and `readState(doc, id)` reads it from a document.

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

// The answer of a table-mode query from the rows of an entry: the columns it names, sorted, cut to `limit`, with the
// labels, formats and time of the result in `meta`. No re-aggregation: `by` must cover the grain of the result.
export function answerFromState(id, entry, spec) {
  const columns = Object.fromEntries(entry.columns.filter((column) => column && typeof column.name === 'string').map((column) => [column.name, column]));
  const keys = [...(spec.dimensions || []), ...(spec.breakdown ? [spec.breakdown] : []), ...(spec.attributes || [])];
  const metrics = spec.metrics || [];
  const asked = [...keys, ...metrics];
  const unknown = asked.filter((name) => !Object.hasOwn(columns, name));
  if (unknown.length) {
    throw new Error(`${id} has no column ${unknown.join(', ')}. Its columns: ${Object.keys(columns).join(', ')}`);
  }
  if (spec.date_granularity) {
    throw new Error(`${id} is a result: "time" cannot regroup it. Ask query_data for a result by period.`);
  }
  const grain = Object.values(columns).filter(isGrain).map((column) => column.name);
  const missing = grain.filter((name) => !keys.includes(name));
  if (missing.length && metrics.length) {
    throw new Error(`${id} has one row per ${grain.join(', ')}: "by" must name ${missing.join(', ')} too (a result is never re-aggregated)`);
  }
  let rows = entry.rows.map((row) => Object.fromEntries(asked.map((name) => [name, row?.[name] ?? null])));
  if (spec.sort_by && Object.hasOwn(columns, spec.sort_by)) {
    const direction = spec.sort_ascending ? 1 : -1;
    rows.sort((a, b) => direction * compare(a[spec.sort_by], b[spec.sort_by]));
  }
  if (spec.limit) {
    rows = rows.slice(0, spec.limit);
  }
  const pick = (key) => Object.fromEntries(asked.filter((name) => columns[name][key]).map((name) => [name, columns[name][key]]));
  const meta = entry.meta && typeof entry.meta === 'object' ? entry.meta : {};
  return {
    rows,
    meta: {
      labels: pick('label'),
      formats: pick('format'),
      ...(typeof meta.computed_at === 'string' ? { computed_at: meta.computed_at } : {}),
      row_count: entry.rows.length,
    },
  };
}
