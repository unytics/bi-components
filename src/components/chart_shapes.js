// What the chart types of src/components/chart_types.js draw, from the rows of an answer: points, bins, cells
// and steps. Pure functions, no DOM and no ECharts: this file runs in the browser and in Node (tests).
//
// Each tag also has its checks here (`checkChartAttributes`): what it cannot draw, said to the author of the
// dashboard before any query. The component and the validator (src/validate.js) call the same function.

import { displayName, splitList } from '../query_spec.js';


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
};

// Throws an Error (with a `code`) for what the tag cannot draw. Tags without checks pass.
export function checkChartAttributes(tag, attrs = {}) {
  CHECKS[tag]?.(attrs);
}


// ---------------------------------------------------------------------------
// The query of a tag: what it asks beyond buildQuerySpec (src/query_spec.js)
// ---------------------------------------------------------------------------

export const SCATTER_LIMIT = 2000;

// - spec: what buildQuerySpec gives for the attributes; attrs: the attributes as written
export function chartQuery(tag, spec, attrs = {}) {
  if (tag === 'scatter-chart') {
    // X, Y, then the size; the color describes `by`, as the attributes of a <data-table>
    const size = (attrs.size || '').trim();
    const color = (attrs.color || '').trim();
    const attributes = [...(spec.attributes || []), ...(color ? [color] : [])];
    return {
      ...spec,
      metrics: [...spec.metrics, ...(size ? [size] : [])],
      attributes: spec.mode === 'semantic' && !attributes.length ? null : attributes,
      limit: spec.limit ?? SCATTER_LIMIT,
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
  return { groups: [...groups].map(([name, points]) => ({ name, points })), labelValues, maxSize };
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
export const measureName = (metric, labels = {}) => labels[metric] || displayName(metric);
