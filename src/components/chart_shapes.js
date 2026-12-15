// What the chart types of src/components/chart_types.js draw, from the rows of an answer: points, bins, cells
// and steps. Pure functions, no DOM and no ECharts: this file runs in the browser and in Node (tests).
//
// Each tag also has its checks here (`checkChartAttributes`): what it cannot draw, said to the author of the
// dashboard before any query. The component and the validator (src/validate.js) call the same function.

import { displayName, isCondition, splitAlias, splitList } from '../query_spec.js';


// An error of the author, with the code the validator reports it under
function refuse(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

const present = (value) => value !== undefined && value !== null;
const isNumber = (value) => typeof value === 'number' ? Number.isFinite(value) : typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value));


// ---------------------------------------------------------------------------
// Checks, from the attributes as written: { measure, by, table, ... } (strings, undefined when absent)
// ---------------------------------------------------------------------------

const CHECKS = {
  'scatter-chart'({ measure }) {
    const measures = splitList(measure);
    if (measures.length && measures.length !== 2) {
      throw refuse('several-measures', `<scatter-chart> takes two measures, X then Y: measure="revenue, margin_rate". A third one goes in size="...", the area of the points.`);
    }
  },
  'histogram-chart'({ table, measure, bins, 'bin-width': width }) {
    const hasTable = Boolean((table || '').trim());
    if (present(width) && !(isNumber(width) && Number(width) > 0)) {
      throw refuse('invalid-value', 'bin-width takes a number above 0: bin-width="50".');
    }
    if (present(bins) && !(Number.isInteger(Number(bins)) && Number(bins) >= 1 && Number(bins) <= HISTOGRAM_LIMIT)) {
      throw refuse('invalid-value', `bins takes a whole number of bins, from 1 to ${HISTOGRAM_LIMIT}: bins="20".`);
    }
    if (!hasTable && !present(width)) {
      throw refuse('missing-attribute', '<histogram-chart> without table needs bin-width="...": the width cannot be read from the bounds of a named dimension.');
    }
    if (!hasTable && !splitList(measure).length) {
      throw refuse('missing-attribute', '<histogram-chart> without table needs a measure: measure="orders".');
    }
  },
  'heatmap-chart'({ by, time }) {
    const dimensions = splitList(by).length;
    if (dimensions && (dimensions > 2 || (dimensions === 2) === present(time))) {
      throw refuse('invalid-value', '<heatmap-chart> takes two dimensions, by="weekday, hour", or one dimension and time: by="store" time="month".');
    }
  },
  'funnel-chart'({ measure, by }) {
    const measures = splitList(measure).length;
    if (measures && splitList(by).length && measures > 1) {
      throw refuse('several-measures', '<funnel-chart> with by takes one measure: by="step" measure="users". Without by, each measure is a step: measure="visits, carts, orders".');
    }
    if (measures === 1 && !splitList(by).length) {
      throw refuse('several-measures', '<funnel-chart> without by takes a measure per step: measure="visits, carts, orders". With one measure, add by="step".');
    }
  },
  'waterfall-chart'({ measure, by }) {
    const measures = splitList(measure).length;
    if (measures && splitList(by).length && measures > 1) {
      throw refuse('several-measures', '<waterfall-chart> with by takes one measure, one change per value: by="month" measure="net_new_customers". Without by, the measures are a start then changes: measure="revenue_2025, price_effect, volume_effect".');
    }
    if (measures === 1 && !splitList(by).length) {
      throw refuse('several-measures', '<waterfall-chart> without by takes a start then changes: measure="revenue_2025, price_effect, volume_effect". With one measure, add by="month".');
    }
  },
};

// Throws an Error (with a `code`) for what the tag cannot draw. Tags without checks pass.
export function checkChartAttributes(tag, attrs = {}) {
  CHECKS[tag]?.(attrs);
}


// ---------------------------------------------------------------------------
// The query of a tag: what it asks beyond buildQuerySpec (src/query_spec.js)
// ---------------------------------------------------------------------------

export const SCATTER_LIMIT = 2000;
// The bins a histogram asks for at most, and how many it asks for when bins="..." is not given
export const HISTOGRAM_LIMIT = 1000;
export const HISTOGRAM_BINS = 20;

// - spec: what buildQuerySpec gives for the attributes; attrs: the attributes as written
export function chartQuery(tag, spec, attrs = {}) {
  if (tag === 'scatter-chart') {
    // X, Y, then the size; the color describes `by`, as the attributes of a <data-table>
    const size = (attrs.size || '').trim();
    const color = (attrs.color || '').trim();
    const attributes = [...(spec.attributes || []), ...(color ? [color] : [])];
    return {
      ...spec,
      measures: [...spec.measures, ...(size ? [size] : [])],
      attributes: spec.mode === 'semantic' && !attributes.length ? null : attributes,
      limit: spec.limit ?? SCATTER_LIMIT,
    };
  }
  if (tag === 'funnel-chart' || tag === 'waterfall-chart') {
    // With by, one measure; without, one row holding every step
    return splitList(attrs.by).length ? { ...spec, measures: spec.measures.slice(0, 1) } : spec;
  }
  if (tag === 'heatmap-chart') {
    return { ...spec, measures: spec.measures.slice(0, 1) };
  }
  if (tag === 'histogram-chart') {
    // One dimension, cut into bins by the engine (`bins` of the query), and one measure: count(*) with table.
    // Without bin-width the width comes from the bounds of the dimension (`boundsQuery`): it is added later.
    const by = spec.dimensions[0];
    const width = present(attrs['bin-width']) ? Number(attrs['bin-width']) : null;
    return {
      ...spec,
      measures: spec.measures.length ? spec.measures.slice(0, 1) : spec.mode === 'table' ? ['count(*)'] : [],
      dimensions: by ? [by] : spec.dimensions,
      ...(by && width > 0 ? { bins: { [by]: width } } : {}),
      sort_by: by || null,
      sort_ascending: true,
      limit: HISTOGRAM_LIMIT,
    };
  }
  return spec;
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
