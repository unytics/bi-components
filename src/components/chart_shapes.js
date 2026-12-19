// What <scatter-chart>, <histogram-chart>, <heatmap-chart>, <funnel-chart> and <waterfall-chart> draw, from the rows
// of an answer: points, bins, cells, steps. Pure functions, no DOM and no ECharts: this file runs in the browser and in Node (tests).
//
// Each tag also has its checks here (`checkChartAttributes`): what it cannot draw, said to the author of the
// dashboard before any query. The component and the validator (src/validate.js) call the same function.

import { displayName, isCondition, splitAlias, splitList } from '../query_spec.js';
import { labelKey } from '../answer.js';
import { checkDefined, specOf } from '../registry.js';


// An error of the author, with the code the validator reports it under
export function refuse(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

const present = (value) => value !== undefined && value !== null;
const isNumber = (value) => typeof value === 'number' ? Number.isFinite(value) : typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value));


// The checks of a tag (its query.check, src/registry.js) and what it asks beyond buildQuerySpec (its query.spec): those
// of src/definitions/, for the tests and the validator
export const checkChartAttributes = (tag, attrs = {}) => checkDefined(tag, attrs);
export const chartQuery = (tag, spec, attrs = {}) => specOf(tag, spec, attrs);

export const SCATTER_LIMIT = 2000;
// The bins a histogram asks for at most, and how many it asks for when bins="..." is not given
export const HISTOGRAM_LIMIT = 1000;
export const HISTOGRAM_BINS = 20;

// The name of each measure, as the steps of a funnel without by
export const namesOf = (names, ctx) => Object.fromEntries(names.map((name) => [name, ctx.label(name)]));

// The columns on each axis of a heatmap: two dimensions, or time (the column of a time series) then one dimension
export function heatmapAxes(attrs, spec) {
  const [first, second] = splitList(attrs.by);
  return second ? { x: first, y: second, first: 'x' } : { x: labelKey(spec), y: first, first: 'y' };
}


// ---------------------------------------------------------------------------
// <scatter-chart>
// ---------------------------------------------------------------------------

// rows -> { groups: [{ name, points }], labelValues, maxSize }
// - a point: { label, x, y, size, color }, one per row whose x and y are numbers
// - groups: one per value of `color` (in the order of the rows), or one, named null, without it
// - labelValues: the raw value of `by` for each label (a click filters on it)
export function scatterPoints(rows, { by, x, y, size, color }) {
  const groups = new Map();
  const labelValues = new Map();
  let maxSize = 0;
  for (const row of rows) {
    if (!isNumber(row[x]) || !isNumber(row[y])) {
      continue;
    }
    const label = String(row[by]);
    labelValues.set(label, row[by]);
    const group = color ? String(row[color] ?? '') : null;
    if (!groups.has(group)) {
      groups.set(group, []);
    }
    const point = { label, x: Number(row[x]), y: Number(row[y]), size: size && isNumber(row[size]) ? Number(row[size]) : null, color: group };
    maxSize = Math.max(maxSize, Math.abs(point.size ?? 0));
    groups.get(group).push(point);
  }
  return { groups: Array.from(groups).map(([name, points]) => ({ name, points })), labelValues, maxSize };
}

// The diameter of a point whose size is `value`, in pixels: its area follows the value. The biggest gets
// `largest`; a point never gets smaller than `smallest`, nor bigger than `largest`.
export function pointSize(value, max, { smallest = 6, largest = 32 } = {}) {
  if (!(max > 0) || !present(value)) {
    return smallest;
  }
  return Math.min(largest, Math.max(smallest, largest * Math.sqrt(Math.abs(value) / max)));
}

// The name of a measure for people: its label from the server, else its alias
export const measureName = (measure, labels = {}) => labels[measure] || displayName(measure);


// ---------------------------------------------------------------------------
// <histogram-chart>
// ---------------------------------------------------------------------------

// A round width for about `count` bins between `min` and `max`: 1, 2 or 5 times a power of ten.
//   binWidth(0, 1000, 20) -> 50, binWidth(3.2, 9.7, 10) -> 1, binWidth(7, 7) -> 1
export function binWidth(min, max, count = HISTOGRAM_BINS) {
  const span = Number(max) - Number(min);
  const wanted = span > 0 && count > 0 ? span / count : 0;
  if (!(wanted > 0) || !Number.isFinite(wanted)) {
    // One value (or none): one bin, of the order of magnitude of the value
    const size = Math.abs(Number(max)) || Math.abs(Number(min));
    return size > 0 && Number.isFinite(size) ? 10 ** Math.floor(Math.log10(size)) : 1;
  }
  const power = 10 ** Math.floor(Math.log10(wanted));
  const step = [1, 2, 5, 10].find((multiple) => multiple * power >= wanted * (1 - 1e-9));
  return Number((step * power).toPrecision(12));
}

// The query that reads the bounds of the dimension of a histogram, with the filters of the chart: min and max of
// its expression. The one place a component wraps an expression of the author in an aggregate; it is checked as
// any other expression.
export function boundsQuery(spec) {
  const expression = splitAlias(spec.dimensions[0]).expression;
  const { bins: _bins, ...rest } = spec;
  return { ...rest, measures: [`min(${expression}) as min`, `max(${expression}) as max`], dimensions: [], attributes: [], sort_by: null, sort_ascending: false, limit: null };
}

// The answer of boundsQuery -> { min, max }, null when the dimension has no value
export function readBounds(rows = []) {
  const row = rows[0] || {};
  const read = (key) => Object.entries(row).find(([name]) => name.endsWith(` as ${key}`))?.[1];
  const min = read('min');
  const max = read('max');
  return isNumber(min) && isNumber(max) ? { min: Number(min), max: Number(max) } : null;
}

// rows -> one bar per bin: { start, end, value }, in the order of `start`. A row whose dimension is not a number
// (no value) is in no bin.
export function histogramBars(rows, { by, measure, width }) {
  return rows
    .filter((row) => isNumber(row[by]))
    .map((row) => {
      const start = Number(row[by]);
      return { start, end: Number((start + width).toPrecision(12)), value: isNumber(row[measure]) ? Number(row[measure]) : null };
    })
    .sort((a, b) => a.start - b.start);
}

// The bar a filter selects: the one whose bin is exactly the `between` of the filter, else -1
export function selectedBin(bars, filter) {
  if (!isCondition(filter) || !('between' in filter)) {
    return -1;
  }
  const [from, to] = filter.between;
  return bars.findIndex((bar) => bar.start === from && bar.end === to);
}

// The filter a click on a bar sets on `by`: its bin, { between: [start, end] }, both ends included as for every
// `between`; null (no filter) when that bin is already the filter
export function binFilter(bar, current) {
  return selectedBin([bar], current) === 0 ? null : { between: [bar.start, bar.end] };
}


// ---------------------------------------------------------------------------
// <heatmap-chart>
// ---------------------------------------------------------------------------

// Labels A to Z, numbers in their order: "9" before "10"
const byLabel = (a, b) => a.localeCompare(b, undefined, { numeric: true });

// rows -> { xLabels, yLabels, cells, values, min, max }
// - x, y: the columns on each axis; measure: the column of the shade
// - sorted: the labels of each axis A to Z; otherwise in the order of the rows (sort-by)
// - a cell: [x label, y label, value], one per row with a value
// - values: { x: Map, y: Map }, the raw value of each label (a click filters on it)
export function heatmapCells(rows, { x, y, measure, sorted = true }) {
  const values = { x: new Map(), y: new Map() };
  const cells = [];
  let min = Infinity;
  let max = -Infinity;
  for (const row of rows) {
    const xLabel = String(row[x]);
    const yLabel = String(row[y]);
    values.x.set(xLabel, row[x]);
    values.y.set(yLabel, row[y]);
    if (isNumber(row[measure])) {
      const value = Number(row[measure]);
      cells.push([xLabel, yLabel, value]);
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  }
  const labels = (map) => (sorted ? Array.from(map.keys()).sort(byLabel) : Array.from(map.keys()));
  return { xLabels: labels(values.x), yLabels: labels(values.y), cells, values, min: cells.length ? min : 0, max: cells.length ? max : 0 };
}


// ---------------------------------------------------------------------------
// <funnel-chart>
// ---------------------------------------------------------------------------

// rows -> the steps of a funnel: { name, raw, value, share, previous }, in order
// - with `by`: one step per row, named by its value of `by` (`raw`: what a click filters on), its measure the first
// - without: each measure of the first row is a step, in the order written, named by its label or its alias
// - share: the value divided by the one of the first step; previous: by the one of the step before. null when
//   that one is zero or has no value.
export function funnelSteps(rows, { measures, by, labels = {} }) {
  const read = (value) => (isNumber(value) ? Number(value) : null);
  const steps = by
    ? rows.map((row) => ({ name: String(row[by]), raw: row[by], value: read(row[measures[0]]) }))
    : measures.map((measure) => ({ name: measureName(measure, labels), raw: undefined, value: read(rows[0]?.[measure]) }));
  const ratio = (value, base) => (value !== null && base ? value / base : null);
  return steps.map((step, index) => ({
    ...step,
    share: ratio(step.value, steps[0].value),
    previous: index ? ratio(step.value, steps[index - 1].value) : null,
  }));
}


// ---------------------------------------------------------------------------
// <waterfall-chart>
// ---------------------------------------------------------------------------

// values -> the bars of a waterfall: { value, low, high, kind }, then the total when asked
// - start: the first value is where the bridge starts (kind 'start'), not a change
// - a change goes up or down from where the bars before have left the sum (kind 'up' or 'down')
// - total: a last bar from zero to the sum (kind 'total')
// A bar is drawn from `low` to `high`, so a change that crosses zero is drawn whole. A value that is not a number
// changes nothing.
export function waterfallSteps(values, { start = false, total = false } = {}) {
  const steps = [];
  let sum = 0;
  values.forEach((raw, index) => {
    const value = isNumber(raw) ? Number(raw) : 0;
    if (start && index === 0) {
      sum = value;
      steps.push({ value, low: Math.min(0, value), high: Math.max(0, value), kind: 'start' });
      return;
    }
    const end = sum + value;
    steps.push({ value, low: Math.min(sum, end), high: Math.max(sum, end), kind: value < 0 ? 'down' : 'up' });
    sum = end;
  });
  if (total) {
    steps.push({ value: sum, low: Math.min(0, sum), high: Math.max(0, sum), kind: 'total' });
  }
  return steps.map((step) => ({ ...step, low: round(step.low), high: round(step.high) }));
}

// 0.1 + 0.2 -> 0.3: the ends of a bar are sums, written as people would
const round = (value) => Number(value.toPrecision(12));
