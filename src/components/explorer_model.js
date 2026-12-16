// What <measures-explorer> computes without the DOM: its queries, the rows of its leaderboards, the scale of its
// charts, its state in the address. Pure functions: this file runs in the browser and in Node (tests).
//
// The explorer is inspired by the Explore dashboards of Rill (https://www.rilldata.com): re-implemented here, no code
// of Rill is copied.

import { previousRange } from '../periods.js';
import { isDateText } from '../format.js';
import { DATE, answerColumn, previousColumn } from '../answer.js';

export const GRAINS = ['day', 'week', 'month', 'quarter', 'year'];
export const VIEWS = ['overview', 'measure', 'dimension'];
// The comparisons this library computes for a table (periods.js); an engine of named measures may declare others
export const METHODS = ['prev_period', 'yoy', 'mom', 'yoy_364'];
// How many values a leaderboard shows (as Rill: 7), and a dimension table loads
export const LEADERBOARD_ROWS = 7;
export const TABLE_ROWS = 250;
// An exclusion is written as the values kept: at most this many values (the limit of a filter in the address)
export const MAX_VALUES = 1000;

const DAY_MS = 86400000;
const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);

// The grain of the time series when nothing chooses one: from about 10 to 100 points, as Rill picks one from the range.
// `range`: [start, end] days, or null (the whole data: `bounds`, its first and last days, when known).
export function autoGrain(range, bounds = null) {
  const [start, end] = range || bounds || [];
  if (!start || !end) {
    return 'month';
  }
  const days = Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / DAY_MS) + 1;
  if (!(days > 0)) {
    return 'day';
  }
  return days <= 62 ? 'day' : days <= 2 * 366 ? 'week' : days <= 8 * 366 ? 'month' : 'quarter';
}

// A day, from what an engine answers: "2026-03-01", "2026-03-01T00:00:00Z", a Date, a number of milliseconds. A text
// that only starts like a day ("2026-01-01 promo") stays a text.
export function dayOf(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }
  if (typeof value === 'number' && Number.isFinite(value) && value > 1e10) {
    return new Date(value).toISOString().slice(0, 10);
  }
  if (isDateText(value)) {
    return value.slice(0, 10);
  }
  return value === null || value === undefined ? null : String(value);
}

// The column of the periods of an answer: `date`, the column of every time series; null when it has none
export function timeColumn(answer) {
  return answerColumn(answer, DATE) ? DATE : null;
}

// ---- Comparison ----

// The value of the period compared with, for a measure of a row: in the column of role previous of the measure, which
// an engine of named measures writes, or mergePrevious for a table. null when the answer has none.
export function previousOf(row, answer, measure) {
  const column = previousColumn(answer, measure);
  const value = column ? row?.[column] : null;
  return isNumber(value) ? value : null;
}

// { value, previous, delta, ratio }: the change of a value against its previous one. ratio is null when the previous
// value is 0 or missing.
export function change(value, previous) {
  if (!isNumber(value) || !isNumber(previous)) {
    return { value: isNumber(value) ? value : null, previous: isNumber(previous) ? previous : null, delta: null, ratio: null };
  }
  return { value, previous, delta: value - previous, ratio: previous === 0 ? null : (value - previous) / Math.abs(previous) };
}

// With `table`, the explorer computes the comparison itself, as <score-card> does: the same query on the period
// before (periods.js). Returns that query, or null when there is nothing to compare with (no period, an unknown
// method: an engine's own methods only exist with named measures).
export function previousSpec(spec, method) {
  if (spec.mode !== 'table' || !method || !spec.date_range) {
    return null;
  }
  const range = previousRange(spec.date_range, method);
  return range ? { ...spec, date_range: range, limit: null } : null;
}

// Adds to the answer of a table query a column of role previous per measure, `<measure>_prev`, from the rows of the
// same query on the period before. Rows are matched on their dimensions; with `time`, the periods of a time series
// by their rank (the first week of the period with the first week of the period before, as Rill draws the comparison
// over the current one). Returns the answer, its `columns` saying what the new ones are.
export function mergePrevious(answer, previousRows, { measures, dimensions = [], time = false }) {
  const columns = [...(answer.columns || []), ...measures.map((measure) => ({ name: `${measure}_prev`, role: 'previous', of: measure }))];
  return { ...answer, columns, rows: mergeRows(answer.rows || [], previousRows, { measures, dimensions, time }) };
}

function mergeRows(rows, previousRows, { measures, dimensions, time }) {
  const key = (row) => JSON.stringify(dimensions.map((dimension) => row[dimension] ?? null));
  if (time) {
    const groups = new Map();
    for (const row of previousRows) {
      const group = groups.get(key(row)) || groups.set(key(row), []).get(key(row));
      group.push(row);
    }
    const ranks = new Map();
    return rows.map((row) => {
      const group = groups.get(key(row)) || [];
      const rank = ranks.get(key(row)) || 0;
      ranks.set(key(row), rank + 1);
      const previous = group[rank];
      return { ...row, ...Object.fromEntries(measures.map((measure) => [`${measure}_prev`, previous ? (previous[measure] ?? null) : null])) };
    });
  }
  const byKey = new Map(previousRows.map((row) => [key(row), row]));
  return rows.map((row) => {
    const previous = byKey.get(key(row));
    return { ...row, ...Object.fromEntries(measures.map((measure) => [`${measure}_prev`, previous ? (previous[measure] ?? null) : null])) };
  });
}

// ---- Leaderboards ----

// The rows of a leaderboard: the first `size` values in the order of the answer, then the selected values the answer
// did not have among them (Rill shows them under a rule, from a query of their own: `extra`).
// Each row: { value, measure, previous, delta, ratio, share, selected, below }
export function leaderboardRows({ rows = [], extra = [], answer, dimension, measure, total = null, size = LEADERBOARD_ROWS, selected = [], additive = true }) {
  const chosen = new Set(selected.map(String));
  const make = (row, below) => {
    const { value, previous, delta, ratio } = change(row[measure], previousOf(row, answer, measure));
    return {
      value: row[dimension],
      measure: value,
      previous,
      delta,
      ratio,
      share: additive && isNumber(value) && isNumber(total) && total !== 0 ? value / total : null,
      selected: chosen.has(String(row[dimension])),
      below,
    };
  };
  const top = rows.slice(0, size).map((row) => make(row, false));
  const shown = new Set(top.map((row) => String(row.value)));
  const under = extra.filter((row) => chosen.has(String(row[dimension])) && !shown.has(String(row[dimension]))).map((row) => make(row, true));
  return { rows: [...top, ...under], more: rows.length > size };
}

// The selected values of a dimension that a leaderboard did not show: they need a query of their own
export function missingSelected(rows, dimension, selected, size = LEADERBOARD_ROWS) {
  const shown = new Set(rows.slice(0, size).map((row) => String(row[dimension])));
  return selected.filter((value) => !shown.has(String(value)));
}

// Is a measure a sum, whose values add up to the total (a share of total means something)? Seen from the answers:
// in every leaderboard, no value is negative and the values add up to no more than the total of their query. An
// average or a rate fails as soon as a leaderboard has two values; a count of distinct customers too (a customer
// is counted in several countries). `boards`: [{ values: [numbers], total }].
export function looksAdditive(boards) {
  let seen = false;
  for (const { values, total } of boards) {
    const numbers = values.filter(isNumber);
    if (!isNumber(total) || numbers.length === 0) {
      continue;
    }
    const sum = numbers.reduce((a, b) => a + b, 0);
    if (numbers.some((value) => value < 0) || sum > Math.abs(total) * (1 + 1e-9) + 1e-9) {
      return false;
    }
    seen ||= numbers.length >= 2;
  }
  return seen;
}

// The bar behind a row: its value against the biggest of the list, from 0 to 1
export function barWidths(values) {
  const max = Math.max(0, ...values.filter(isNumber).map(Math.abs));
  return values.map((value) => (isNumber(value) && max > 0 ? Math.abs(value) / max : 0));
}

// Sorts rows on a key of theirs (measure, share, delta, ratio, value), numbers then missing values
export function sortRows(rows, key, ascending = false) {
  const direction = ascending ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = a[key];
    const y = b[key];
    const missingX = x === null || x === undefined;
    const missingY = y === null || y === undefined;
    if (missingX || missingY) {
      return missingX === missingY ? 0 : missingX ? 1 : -1;
    }
    if (typeof x === 'number' && typeof y === 'number') {
      return (x - y) * direction;
    }
    return String(x).localeCompare(String(y)) * direction;
  });
}

// ---- Filters ----

// The selection on a dimension, as the explorer shows it. A filter is a value or a list; an exclusion is written
// as the values kept, which the explorer remembers as such: `excluded` is the list of values it took out, and
// `values` all the values the dimension had then.
//   { mode: 'include' | 'exclude', values: [...] }   (values: the ones checked, or the ones excluded)
export function selectionOf(filter, exclusion) {
  const kept = filter === null || filter === undefined || (typeof filter === 'object' && !Array.isArray(filter)) ? [] : [].concat(filter).map(String);
  if (exclusion && kept.length && kept.length === exclusion.values.length - exclusion.excluded.length) {
    const keptSet = new Set(kept);
    if (exclusion.values.every((value) => keptSet.has(String(value)) !== exclusion.excluded.map(String).includes(String(value)))) {
      return { mode: 'exclude', values: exclusion.excluded.map(String) };
    }
  }
  return { mode: 'include', values: kept };
}

// The filter that excludes `excluded` among `values` (every value of the dimension): the values kept, or null
// (nothing excluded: no filter). Throws when there are too many values to write.
export function excludeFilter(values, excluded) {
  if (!excluded.length) {
    return null;
  }
  const out = new Set(excluded.map(String));
  const kept = values.filter((value) => !out.has(String(value)));
  if (kept.length > MAX_VALUES) {
    throw new RangeError(`more than ${MAX_VALUES} values`);
  }
  return kept;
}

// A click on a value (Rill): adds it to the selection or takes it out; with Ctrl / Cmd, only this value
export function toggled(values, value, { only = false } = {}) {
  const text = String(value);
  const has = values.some((one) => String(one) === text);
  if (only) {
    return has && values.length === 1 ? [] : [value];
  }
  return has ? values.filter((one) => String(one) !== text) : [...values, value];
}

// ---- Charts ----

// Round steps for an axis: about `count` ticks from min to max, the first at or below min
export function niceTicks(min, max, count = 4) {
  if (!isNumber(min) || !isNumber(max)) {
    return [0, 1];
  }
  if (min === max) {
    const pad = Math.abs(min) || 1;
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * power).find((candidate) => candidate >= raw) || 10 * power;
  const first = Math.floor(min / step) * step;
  const ticks = [];
  for (let tick = first; tick < max + step * 0.999; tick += step) {
    ticks.push(Math.round(tick / step) * step);
  }
  return ticks;
}

// The scale of a chart of `values` (and the values compared with): from 0 when every value is positive (a sum
// reads from 0, as Rill draws it), else from the lowest tick
export function chartScale(series) {
  const numbers = series.flat().filter(isNumber);
  if (!numbers.length) {
    return { ticks: [0, 1], min: 0, max: 1 };
  }
  const low = Math.min(0, ...numbers);
  const high = Math.max(...numbers);
  const ticks = niceTicks(low, high, 4);
  return { ticks, min: ticks[0], max: ticks[ticks.length - 1] };
}

const round = (number) => Math.round(number * 100) / 100;

// The line of a series in a box of width x height (viewBox units), as SVG paths: the line and the area under it.
// A missing value breaks the line.
export function linePaths(values, { width, height, min, max }) {
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  const y = (value) => round(height - ((value - min) / (max - min || 1)) * height);
  const runs = [];
  let run = [];
  values.forEach((value, index) => {
    if (isNumber(value)) {
      run.push([round(values.length > 1 ? index * step : width / 2), y(value)]);
    }
    else if (run.length) {
      runs.push(run);
      run = [];
    }
  });
  if (run.length) {
    runs.push(run);
  }
  const base = y(Math.max(min, Math.min(0, max)));
  return {
    line: runs.map((points) => (points.length === 1 ? `M${points[0][0] - 1},${points[0][1]}h2` : `M${points.map(([px, py]) => `${px},${py}`).join('L')}`)).join(''),
    area: runs.filter((points) => points.length > 1).map((points) => `M${points[0][0]},${base}L${points.map(([px, py]) => `${px},${py}`).join('L')}L${points[points.length - 1][0]},${base}Z`).join(''),
  };
}

// The labels of a time axis: at most `count`, evenly spread, the first and last periods included
export function axisLabels(periods, count = 5) {
  if (periods.length <= count) {
    return periods.map((period, index) => ({ index, period }));
  }
  const step = (periods.length - 1) / (count - 1);
  return Array.from({ length: count }, (_, i) => Math.round(i * step)).map((index) => ({ index, period: periods[index] }));
}

// ---- State in the address ----

// The view of the explorer in the address of the page, next to the selection <url-state> writes:
//   ?x.view=dimension&x.measure=revenue&x.dimension=country&x.compare=yoy&x.grain=week&x.exclude=channel
// `prefix` is the one of <url-state> (several dashboards in one page). Unknown or malformed values are dropped:
// the address is written by anyone, and gives only what a click would.
const NAME = /^[\w .()*,'"%+-]{1,200}$/;
const KEYS = ['view', 'measure', 'dimension', 'rows', 'sort', 'compare', 'grain', 'exclude'];

export function viewKeys(prefix = '') {
  const start = `${prefix ? `${prefix}.` : ''}x.`;
  return Object.fromEntries(KEYS.map((key) => [key, start + key]));
}

export function decodeView(searchParams, { prefix = '' } = {}) {
  const params = typeof searchParams === 'string' ? new URLSearchParams(searchParams) : searchParams;
  const keys = viewKeys(prefix);
  const view = {};
  const read = (key) => {
    const value = params.get(keys[key]);
    return typeof value === 'string' && NAME.test(value) ? value : undefined;
  };
  if (VIEWS.includes(read('view'))) {
    view.view = read('view');
  }
  for (const key of ['measure', 'dimension', 'rows']) {
    if (read(key) !== undefined) {
      view[key] = read(key);
    }
  }
  // "measure:asc", "ratio:desc": the column a table is sorted on
  const sort = params.get(keys.sort);
  if (sort && /^(measure|share|delta|ratio|value):(asc|desc)$/.test(sort)) {
    view.sort = sort;
  }
  const compare = read('compare');
  if (compare && /^\w{1,100}$/.test(compare)) {
    view.compare = compare;
  }
  if (GRAINS.includes(read('grain'))) {
    view.grain = read('grain');
  }
  const exclude = params.getAll(keys.exclude).filter((value) => NAME.test(value)).slice(0, 100);
  if (exclude.length) {
    view.exclude = exclude;
  }
  return view;
}

// A query string with the view in place of the one it had; the other parameters are kept as they are written
export function mergeView(query, view, { prefix = '' } = {}) {
  const keys = viewKeys(prefix);
  const own = new Set(Object.values(keys));
  const others = String(query || '').split('&').filter((piece) => {
    if (!piece) {
      return false;
    }
    const [name = ''] = Array.from(new URLSearchParams(`&${piece.split('=', 1)[0]}`).keys());
    return !own.has(name);
  });
  const params = new URLSearchParams();
  for (const key of KEYS) {
    const value = view[key];
    for (const one of [].concat(value ?? [])) {
      if (one !== '' && one !== null && one !== undefined) {
        params.append(keys[key], String(one));
      }
    }
  }
  const mine = params.toString();
  return [...others, ...(mine ? [mine] : [])].join('&');
}
