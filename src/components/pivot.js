// A pivot table: what <data-table> asks and draws with `breakdown-by` (the values of a dimension in columns)
// and `subtotals` (a row before each group of the first dimensions).
// Every number is computed by the engine: a total or a subtotal is a query, never a sum of rows. This module
// only builds the queries and places the numbers of their answers in a grid.
// Pure functions, no DOM: this file runs in the browser and in Node (tests).

import { isAggregate } from '../query_spec.js';
import { pageOf, totalsSpec } from './table_helpers.js';


// The dimensions of the rows. Without `table`, the breakdown is the last dimension of the query.
export function rowDimensions(spec, breakdown) {
  const dimensions = spec?.dimensions || [];
  return spec?.mode === 'semantic' && breakdown ? dimensions.slice(0, -1) : dimensions;
}

// The queries of a pivot table, by the suffix of their key ('' is the query of the cells, sent with the key of
// the component; the others with `${uid}:${suffix}`):
// - rows: the "Total" column, the rows without the breakdown
// - columns: the total row under the values of the breakdown, the breakdown alone
// - totals: the corner, everything (totalsSpec)
// - sub1, sub2...: the subtotals of the first 1, 2... dimensions; sub1:rows... their "Total" column
// `breakdown` is the `breakdown-by` attribute; `subtotals` and `totals` the flags of the table.
export function pivotSpecs(query, { breakdown = null, subtotals = false, totals = false } = {}) {
  if (!query || (query.mode !== 'table' && query.mode !== 'semantic') || !query.measures?.length) {
    return { '': query };
  }
  const semantic = query.mode === 'semantic';
  const by = rowDimensions(query, breakdown);
  // Without an order, the rows go by their first dimension, A to Z
  const spec = query.sort_by || !by.length ? query : { ...query, sort_by: by[0], sort_ascending: true };
  const specs = { '': spec };
  const total = totals ? totalsSpec(spec) : null;
  // The same query on other dimensions, with or without the breakdown
  const level = (base, dimensions, withBreakdown) => {
    if (semantic) {
      const all = [...dimensions, ...(withBreakdown && breakdown ? [breakdown] : [])];
      return { ...base, dimensions: all.length ? all : null };
    }
    const next = { ...base, dimensions, breakdown: withBreakdown ? base.breakdown : null };
    if (!withBreakdown) {
      delete next.breakdown_limit;
    }
    return next;
  };
  if (breakdown && total) {
    // Every row, whatever `limit`: the table looks up the rows it shows
    specs.rows = { ...level(spec, by, false), limit: null };
    specs.columns = { ...total, dimensions: [semantic ? breakdown : spec.breakdown] };
  }
  if (total) {
    specs.totals = total;
  }
  // A subtotal of measures that are not aggregates means nothing: the rows are the rows of the table
  if (subtotals && by.length >= 2 && (semantic || spec.measures.every(isAggregate))) {
    for (let k = 1; k < by.length; k += 1) {
      const dimensions = by.slice(0, k);
      // The order of the groups: the order of the table when the level has it (a measure, or one of its
      // dimensions), else its first dimension, A to Z
      const sorted = spec.sort_by && (spec.measures.includes(spec.sort_by) || (!semantic && isAggregate(spec.sort_by)) || dimensions.includes(spec.sort_by));
      // `limit` cuts the rows, not the subtotals: a subtotal counts every row of its group
      const sub = {
        ...level(spec, dimensions, true),
        attributes: semantic ? null : [],
        limit: null,
        ...(sorted ? {} : { sort_by: dimensions[0], sort_ascending: true }),
      };
      specs[`sub${k}`] = sub;
      if (breakdown && total) {
        specs[`sub${k}:rows`] = level(sub, dimensions, false);
      }
    }
  }
  return specs;
}


const keyOf = (row, names) => JSON.stringify(names.map((name) => row?.[name] ?? null));

// Values of the breakdown in ascending order: numbers as numbers, texts and dates as texts, nothing last
function compareValues(a, b) {
  if (a === null || b === null) {
    return (a === null) - (b === null);
  }
  if (typeof a === 'number' && typeof b === 'number') {
    return a - b;
  }
  return String(a).localeCompare(String(b), undefined, { numeric: true });
}

// The grid of a pivot table, from the answers of the queries of `pivotSpecs` (by the same suffixes; an answer
// that is missing, a query that failed, leaves its cells out).
// - dimensions: the dimensions of the rows; attributes: the columns that describe them
// - breakdown: the column whose values become columns (null: no breakdown, only subtotals)
// - measures: the measures
// - columnLimit: how many values of the breakdown to keep, the first ones of the answer
// Returns:
// - columns: { name, kind: 'dimension' | 'attribute' | 'measure', measure, value, total }. The name of a
//   measure column is the key of its cells in `data`; with a breakdown it is made of the measure and the value.
// - headers: one or two rows of { column, value, total, span, rowspan }
// - rows: { kind: 'row' | 'subtotal', level, key, data, parents }. `parents` are the subtotal rows above it.
// - total: { kind: 'total', data } or null
// - values: the values of the breakdown shown; cut: { shown, total } when the answer had more
export function pivotGrid(answers, { dimensions = [], attributes = [], breakdown = null, measures = [], columnLimit = Infinity } = {}) {
  const cells = answers['']?.rows || [];
  const valueKey = (value) => JSON.stringify(value ?? null);
  const columnName = (measure, key) => JSON.stringify([measure, key]);
  const totalName = (measure) => JSON.stringify([measure]);

  // The values of the breakdown: the first ones of the answer, then in ascending order
  let values = [];
  let cut = null;
  if (breakdown) {
    const seen = new Map();
    for (const row of cells) {
      if (!seen.has(valueKey(row[breakdown]))) {
        seen.set(valueKey(row[breakdown]), row[breakdown] ?? null);
      }
    }
    values = Array.from(seen.values());
    if (values.length > columnLimit) {
      cut = { shown: columnLimit, total: values.length };
      values = values.slice(0, columnLimit);
    }
    values.sort(compareValues);
  }
  const allowed = new Set(values.map(valueKey));

  // The cells of an answer, by the key of their row: one row per key, a cell per (measure, value)
  const spread = (rows, names) => {
    const entries = new Map();
    for (const row of rows || []) {
      const key = keyOf(row, names);
      if (!entries.has(key)) {
        entries.set(key, { key, row, data: Object.fromEntries([...names, ...attributes].map((name) => [name, row[name]])) });
      }
      const { data } = entries.get(key);
      if (!breakdown) {
        measures.forEach((measure) => { data[measure] = row[measure]; });
      }
      else if (allowed.has(valueKey(row[breakdown]))) {
        measures.forEach((measure) => { data[columnName(measure, valueKey(row[breakdown]))] = row[measure]; });
      }
    }
    return entries;
  };
  // The "Total" column: the answer without the breakdown
  const addTotals = (entries, answer, names) => {
    for (const row of answer?.rows || []) {
      const entry = entries.get(keyOf(row, names));
      if (entry) {
        measures.forEach((measure) => { entry.data[totalName(measure)] = row[measure]; });
      }
    }
  };
  const withTotals = Boolean(breakdown && answers.rows);

  const columns = [
    ...dimensions.map((name) => ({ name, kind: 'dimension' })),
    ...attributes.map((name) => ({ name, kind: 'attribute' })),
    ...(breakdown
      ? values.flatMap((value) => measures.map((measure) => ({ name: columnName(measure, valueKey(value)), kind: 'measure', measure, value })))
      : measures.map((measure) => ({ name: measure, kind: 'measure', measure }))),
    ...(withTotals ? measures.map((measure) => ({ name: totalName(measure), kind: 'measure', measure, total: true })) : []),
  ];

  const keys = columns.filter((column) => column.kind !== 'measure');
  let headers;
  if (!breakdown) {
    headers = [columns.map((column) => ({ column }))];
  }
  else if (measures.length === 1) {
    headers = [columns.map((column) => ({ column, value: column.value, total: column.total }))];
  }
  else {
    const groups = [...values.map((value) => ({ value })), ...(withTotals ? [{ total: true }] : [])];
    headers = [
      [...keys.map((column) => ({ column, rowspan: 2 })), ...groups.map((group) => ({ ...group, span: measures.length }))],
      columns.filter((column) => column.kind === 'measure').map((column) => ({ column })),
    ];
  }

  // The rows: one per key of the dimensions, in the order of the answer
  const main = spread(cells, dimensions);
  if (withTotals) {
    addTotals(main, answers.rows, dimensions);
  }
  // The levels of subtotals: sub1, sub2... while their answers are there
  const levels = [];
  while (answers[`sub${levels.length + 1}`] && levels.length + 1 < Math.max(dimensions.length, 1)) {
    const k = levels.length + 1;
    const names = dimensions.slice(0, k);
    const entries = spread(answers[`sub${k}`].rows, names);
    if (withTotals) {
      addTotals(entries, answers[`sub${k}:rows`], names);
    }
    levels.push({ names, entries, rank: new Map(Array.from(entries.keys()).map((key, index) => [key, index])) });
  }
  const nest = (entries, level, parents) => {
    if (level > levels.length) {
      return entries.map((entry) => ({ kind: 'row', level: parents.length, key: entry.key, data: entry.data, parents }));
    }
    const { names, entries: found, rank } = levels[level - 1];
    const groups = new Map();
    for (const entry of entries) {
      const key = keyOf(entry.row, names);
      groups.set(key, [...(groups.get(key) || []), entry]);
    }
    // Groups in the order of their query; a group it does not have goes last
    const order = (key) => rank.get(key) ?? Number.MAX_SAFE_INTEGER;
    const sorted = Array.from(groups.keys()).sort((a, b) => order(a) - order(b));
    return sorted.flatMap((key) => {
      const first = groups.get(key)[0].row;
      const data = { ...Object.fromEntries(names.map((name) => [name, first[name]])), ...(found.get(key)?.data || {}) };
      for (const name of attributes) {
        delete data[name];  // an attribute describes a row, not a group
      }
      const subtotal = { kind: 'subtotal', level, key, data, parents };
      return [subtotal, ...nest(groups.get(key), level + 1, [...parents, subtotal])];
    });
  };
  const rows = nest(Array.from(main.values()), 1, []);

  // The total row: the corner (totals) and, under the values, the breakdown alone (columns)
  let total = null;
  const corner = answers.totals?.rows?.[0];
  if (corner || (breakdown && answers.columns)) {
    const data = {};
    if (corner) {
      measures.forEach((measure) => { data[breakdown ? totalName(measure) : measure] = corner[measure]; });
    }
    if (breakdown) {
      for (const row of answers.columns?.rows || []) {
        if (allowed.has(valueKey(row[breakdown]))) {
          measures.forEach((measure) => { data[columnName(measure, valueKey(row[breakdown]))] = row[measure]; });
        }
      }
    }
    total = { kind: 'total', data };
  }
  return { columns, headers, rows, total, values, cut };
}


// The rows of the cells of a measure, every value of the breakdown together (not the "Total" column): what its
// bars and colors are measured against. `[{ value }]`, for columnScale(..., 'value').
export function measureCells(grid, measure) {
  const names = grid.columns.filter((column) => column.kind === 'measure' && column.measure === measure && !column.total).map((column) => column.name);
  return grid.rows.filter((row) => row.kind === 'row').flatMap((row) => names.map((name) => ({ value: row.data[name] })));
}

// The rows a search keeps: the rows `matches` keeps, and the subtotal rows of their groups
export function searchGrid(rows, matches) {
  const kept = new Set();
  for (const row of rows) {
    if (row.kind === 'row' && matches(row)) {
      kept.add(row);
      row.parents.forEach((parent) => kept.add(parent));
    }
  }
  return rows.filter((row) => kept.has(row));
}

// The rows of a page. `closed`: the keys of the groups closed. A closed group shows its subtotal row only.
// A page counts the rows, not the subtotal rows (a closed group counts as one row); a group cut by a page
// repeats its subtotal row at the top of the next page. Returns what pageOf returns.
export function pageGrid(rows, page, size, closed = new Set()) {
  const visible = rows.filter((row) => !row.parents.some((parent) => closed.has(parent.key)));
  const units = visible.filter((row) => row.kind === 'row' || closed.has(row.key));
  const sliced = pageOf(units, page, size);
  if (!(size > 0)) {
    return { ...sliced, rows: visible };
  }
  const shown = [];
  const placed = new Set();
  for (const unit of sliced.rows) {
    for (const parent of unit.parents) {
      if (!placed.has(parent)) {
        placed.add(parent);
        shown.push(parent);
      }
    }
    shown.push(unit);
  }
  return { ...sliced, rows: shown };
}

// The CSV of a pivot table: the grid as shown, every group open, a column per (value, measure) named
// "Web · Revenue". A first column says which rows are subtotals and which is the total.
// - label(name): the name of a dimension, an attribute or a measure, as shown
// - valueText(value): a value of the breakdown, as shown
// - words: { kind, subtotal, total }
// Returns { columns, labels, rows } for toCsv.
export function pivotCsv(grid, { label = (name) => name, valueText = (value) => String(value), words = { kind: 'Row', subtotal: 'Subtotal', total: 'Total' } } = {}) {
  const kind = '\u0000kind';
  const labels = { [kind]: words.kind };
  for (const column of grid.columns) {
    labels[column.name] = (
      column.kind !== 'measure' ? label(column.name) :
      column.total ? `${words.total} · ${label(column.measure)}` :
      column.value !== undefined ? `${valueText(column.value)} · ${label(column.measure)}` :
      label(column.measure)
    );
  }
  const line = (row) => ({ ...row.data, [kind]: row.kind === 'row' ? '' : words[row.kind] });
  return {
    columns: [kind, ...grid.columns.map((column) => column.name)],
    labels,
    rows: [...grid.rows.map(line), ...(grid.total ? [line(grid.total)] : [])],
  };
}
