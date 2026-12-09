// Answers a table-mode query of a component from the rows of one result: the columns it names, sorted, cut to
// `limit`, with the labels, formats and time of the result in `meta`. No re-aggregation: `by` must cover the grain
// of the result (its text columns), else the component says so.
//
// A classic script, not a module, so that two places load the same file: the frame of the conversation (the instant
// engine, on the state of the document) and the simulated server of the Host page (the replay of an artifact).
// It defines one global, answerFromRows(id, entry, spec, { filters }).
(() => {
  const compare = (a, b) => (a === b ? 0 : a === null || a === undefined ? 1 : b === null || b === undefined ? -1 : a < b ? -1 : 1);

  function answerFromRows(id, entry, spec, { filters = false } = {}) {
    const columns = Object.fromEntries(entry.columns.map((column) => [column.name, column]));
    const keys = [...(spec.dimensions || []), ...(spec.breakdown ? [spec.breakdown] : []), ...(spec.attributes || [])];
    const asked = [...keys, ...(spec.metrics || [])];
    const unknown = asked.filter((name) => !columns[name]);
    if (unknown.length) {
      throw new Error(`${id} has no column ${unknown.join(', ')}. Its columns: ${Object.keys(columns).join(', ')}`);
    }
    if (spec.date_granularity) {
      throw new Error(`${id} is a result: "time" cannot regroup it. Ask the engine for a result by period.`);
    }
    const grain = entry.columns.filter((column) => column.type === 'text' || column.type === 'date').map((column) => column.name);
    const missing = grain.filter((name) => !keys.includes(name));
    if (missing.length && (spec.metrics || []).length) {
      throw new Error(`${id} has one row per ${grain.join(', ')}: "by" must name ${missing.join(', ')} too (a result is never re-aggregated)`);
    }
    let rows = entry.rows;
    // The thread has no filter (a click on a chart only highlights); an artifact filters on the columns of its view
    if (filters && spec.filters) {
      for (const [name, value] of Object.entries(spec.filters)) {
        if (columns[name] && value !== null && value !== undefined) {
          const allowed = [].concat(value).map(String);
          rows = rows.filter((row) => allowed.includes(String(row[name])));
        }
      }
    }
    rows = rows.map((row) => Object.fromEntries(asked.map((name) => [name, row[name] ?? null])));
    if (spec.sort_by && columns[spec.sort_by]) {
      const direction = spec.sort_ascending ? 1 : -1;
      rows.sort((a, b) => direction * compare(a[spec.sort_by], b[spec.sort_by]));
    }
    if (spec.limit) {
      rows = rows.slice(0, spec.limit);
    }
    const pick = (key) => Object.fromEntries(asked.filter((name) => columns[name][key]).map((name) => [name, columns[name][key]]));
    return {
      rows,
      meta: { labels: pick('label'), formats: pick('format'), computed_at: entry.computed_at, certified: false, row_count: entry.rows.length },
    };
  }

  globalThis.answerFromRows = answerFromRows;
})();
