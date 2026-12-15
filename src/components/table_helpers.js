// What <data-table> computes before it draws: the query of its total row, and the rows it shows.
// Pure functions, no DOM: this file runs in the browser and in Node (tests).

import { displayName, isAggregate, splitAlias, splitList } from '../query_spec.js';


// The query of the total row: the same one without dimensions, attributes, order and limit. It returns one
// row, computed by the engine: the sum of a column of rates would be wrong, and the table may hold only the
// first rows of the result. Filters, period and comparison are kept, so the total is the total of what the
// table shows.
// Returns null when there is no total to ask for: another kind of query (describe, tables), no measure, no
// column to group by (the table is already one row), or measures that are not aggregates (the rows of the
// table, as they are).
export function totalsSpec(spec) {
  if (!spec || (spec.mode !== 'table' && spec.mode !== 'semantic') || !spec.measures?.length) {
    return null;
  }
  if (!spec.dimensions?.length && !spec.attributes?.length) {
    return null;
  }
  if (spec.mode === 'table' && !spec.measures.every(isAggregate)) {
    return null;
  }
  // Each mode keeps its own way of saying "none": [] in table mode, null in semantic mode
  const none = () => (spec.mode === 'table' ? [] : null);
  const totals = {
    ...spec,
    dimensions: none(),
    attributes: none(),
    sort_by: null,
    sort_ascending: false,
    limit: null,
  };
  // One row for the whole table: no series, no period per row
  for (const field of ['breakdown', 'date_granularity']) {
    if (field in totals) {
      totals[field] = null;
    }
  }
  delete totals.breakdown_limit;
  return totals;
}


// A text as it is compared in a search: no case, no accent ("Orléans" is found by "orleans")
export const foldText = (text) => String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// The rows that hold every word of `text`, in any of their cells. `format(row, column)` gives the text of a
// cell as the table displays it: a person searches what they read ("€1,200"), not the value behind it.
// `cache` (a Map, optional) keeps the text of each row from one search to the next: formatting every cell
// again at each key pressed is what makes a search slow on thousands of rows. Give a new one when the rows,
// the columns or their formats change.
export function searchRows(rows, columns, text, format, cache) {
  const words = foldText(text).split(/\s+/).filter(Boolean);
  if (!words.length) {
    return rows;
  }
  // (cells are joined by a line break, which no word holds: a word cannot be found across two cells)
  const read = (row) => columns.map((column) => foldText(format(row, column))).join('\n');
  const textOf = (row) => {
    if (!cache) {
      return read(row);
    }
    if (!cache.has(row)) {
      cache.set(row, read(row));
    }
    return cache.get(row);
  };
  return rows.filter((row) => {
    const cells = textOf(row);
    return words.every((word) => cells.includes(word));
  });
}


// The rows of a page of `size` rows (pages are counted from 0), and what the pager says: "21–40 of 143" is
// { from: 21, to: 40, total: 143 }. A page that no longer exists (the rows changed) becomes the nearest one.
// Without a size, one page holds every row.
export function pageOf(rows, page, size) {
  const total = rows.length;
  if (!(size > 0)) {
    return { rows, page: 0, pages: 1, from: Math.min(1, total), to: total, total };
  }
  const pages = Math.max(1, Math.ceil(total / size));
  const current = Math.min(Math.max(0, Math.trunc(page) || 0), pages - 1);
  const start = current * size;
  const end = Math.min(start + size, total);
  return { rows: rows.slice(start, end), page: current, pages, from: Math.min(start + 1, total), to: end, total };
}


const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);

// The columns named in a list ("Revenue, margin_rate", or an array): each by its full name, or by its alias
// ("sum(revenue) as Revenue" is Revenue), whatever the case.
export function pickColumns(raw, columns) {
  const wanted = (Array.isArray(raw) ? raw : splitList(raw)).map((name) => String(name).toLowerCase());
  return columns.filter((column) => [column, displayName(column), splitAlias(column).expression].some((name) => wanted.includes(name.toLowerCase())));
}

// The smallest and the largest number of a column, and the largest absolute value: what the bars and the
// colors of its cells are measured against. null when the column holds no number.
export function columnScale(rows, column) {
  // (a loop, not Math.min(...values): a call cannot take hundreds of thousands of arguments)
  let min = Infinity;
  let max = -Infinity;
  for (const row of rows) {
    const value = row[column];
    if (isNumber(value)) {
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  }
  if (min > max) {
    return null;
  }
  return { min, max, maxAbs: Math.max(Math.abs(min), Math.abs(max)) };
}

// Where the bar of a value starts and ends, in percent of the width of its cell. Its length is the value
// over the largest absolute value of the column. When the column has negative values, the bars start from
// a line in the center (`centered`) and those of negative values go left.
export function barOf(value, scale) {
  const centered = scale.min < 0;
  const origin = centered ? 50 : 0;
  if (!isNumber(value) || !scale.maxAbs) {
    return { from: origin, to: origin, centered };
  }
  const length = Math.round(Math.abs(value) / scale.maxAbs * (centered ? 5000 : 10000)) / 100;
  return value < 0 ? { from: origin - length, to: origin, centered } : { from: origin, to: origin + length, centered };
}

// Where a value stands between the smallest (0) and the largest (1) of its column
export function shareOf(value, scale) {
  if (!isNumber(value) || scale.max === scale.min) {
    return 0;
  }
  return (value - scale.min) / (scale.max - scale.min);
}


// ---- link="https://shop.example.com/stores/{store}": a link per row ----

// The names between braces, in the order written: "/s/{store}?c={city}" -> ["store", "city"]
export const linkNames = (template) => Array.from(String(template ?? '').matchAll(/\{([^{}]+)\}/g)).map((match) => match[1].trim());

// An address a link may open: http, https, or relative to the page. Not javascript:, data:, nor "//host"
// (another site, written as if it were a path). Tabs and line breaks, which a browser drops from an address,
// cannot hide a scheme.
export function isSafeLink(url) {
  const text = String(url ?? '').replace(/[\u0000- \u007f]/g, '');
  if (!text || /^[/\\]{2}/.test(text)) {
    return false;
  }
  const scheme = text.match(/^([a-z][a-z0-9+.-]*):/i);
  return !scheme || ['http', 'https'].includes(scheme[1].toLowerCase());
}

// The address of a row: each {column} replaced by its value in the row, encoded (a value cannot add a path,
// a parameter or a scheme). `columns`: the columns of the table; a name is one of them, or its alias.
// null when a name is not a column, or when the address is not one a link may open.
export function linkOf(template, row, columns) {
  if (!template) {
    return null;
  }
  let missing = false;
  const url = String(template).replace(/\{([^{}]+)\}/g, (_, name) => {
    const [column] = pickColumns([name.trim()], columns);
    if (column === undefined) {
      missing = true;
      return '';
    }
    const value = row[column];
    return encodeURIComponent(value === null || value === undefined ? '' : String(value));
  });
  return missing || !isSafeLink(url) ? null : url;
}


// ---- format="revenue:eur:sparkline": the measure over time, in a column after it ----

// The most values of the first dimension a sparkline query filters on: rows beyond get no line
export const SPARKLINE_ROWS = 500;

// The query of the sparklines of a table: its own query, per period, for the measures that have one, on
// the rows loaded (a filter on the values of its first dimension). One query for every row. null when there
// is nothing to ask: no dimension, no measure with a sparkline, no row.
export function sparklineSpec(spec, measures, rows, grain) {
  const by = spec?.dimensions?.[0];
  if (!by || !measures.length || !rows.length || !grain) {
    return null;
  }
  const values = Array.from(new Set(rows.map((row) => row[by]).filter((value) => value !== null && value !== undefined))).slice(0, SPARKLINE_ROWS);
  if (!values.length) {
    return null;
  }
  const filters = { ...(spec.filters || {}), [by]: values.map((value) => (typeof value === 'bigint' ? Number(value) : value)) };
  const common = { ...spec, measures, filters, date_granularity: grain, sort_by: null, sort_ascending: true, limit: null };
  if (spec.mode === 'table') {
    return { ...common, attributes: [] };
  }
  return { ...common, attributes: null, period_comparison_method: null };
}

const keyOf = (row, keys) => JSON.stringify(keys.map((key) => {
  const value = row[key];
  return value instanceof Date ? value.toISOString() : typeof value === 'bigint' ? Number(value) : value;
}));

// The lines of the rows, every line on the same periods (those of the answer, in order); a period missing
// for a row is a break in its line. Returns { lines: Map(key -> { [measure]: [value per period] }), key(row) }:
// `key` gives the key of a row of the table, from its dimensions (`keys`).
// The period is in `meta.time_col` of the answer, else in the column that is neither a key nor a measure.
export function sparklineSeries(result, keys, measures) {
  const rows = result?.rows || [];
  const time = result?.meta?.time_col || Object.keys(rows[0] || {}).find((name) => !keys.includes(name) && !measures.includes(name));
  const lines = new Map();
  const key = (row) => keyOf(row, keys);
  if (!rows.length || !time) {
    return { lines, key };
  }
  const stamp = (value) => (value instanceof Date ? value.toISOString() : String(value));
  const periods = Array.from(new Set(rows.map((row) => stamp(row[time])))).sort();
  const place = new Map(periods.map((period, index) => [period, index]));
  for (const row of rows) {
    const id = key(row);
    if (!lines.has(id)) {
      lines.set(id, Object.fromEntries(measures.map((measure) => [measure, Array(periods.length).fill(null)])));
    }
    for (const measure of measures) {
      const value = typeof row[measure] === 'bigint' ? Number(row[measure]) : row[measure];
      lines.get(id)[measure][place.get(stamp(row[time]))] = value;
    }
  }
  return { lines, key };
}
