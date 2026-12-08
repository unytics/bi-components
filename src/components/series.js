// From the rows of an answer to the series of a chart: one per measure, or one per value of `breakdown-by`.
// Pure functions, no DOM and no ECharts: this file runs in the browser and in Node (tests).
// `src/components/echarts.js` turns the result into ECharts series.

import { displayName, splitList } from '../query_spec.js';


// A measure is named in `format` by its whole text or by its alias:
// "margin" finds "sum(margin) / sum(revenue) as margin".
export const namesMeasure = (name, metric) => name === metric || name === displayName(metric);

const listed = (names, metric) => names.some((name) => namesMeasure(name, metric));


// reference="80000:Minimum, 100000:Target" -> [{ value: 80000, label: "Minimum" }, { value: 100000, label: "Target" }].
// The label is optional; a value that is not a number is NaN, which checkSeriesOptions refuses.
export function parseReferences(raw) {
  return splitList(raw).map((part) => {
    const colon = part.indexOf(':');
    const value = (colon === -1 ? part : part.slice(0, colon)).trim();
    const label = colon === -1 ? '' : part.slice(colon + 1).trim();
    return { value: value ? Number(value) : NaN, label: label || null };
  });
}


// Refuses, with a message for the author of the dashboard, what a chart cannot draw.
// - measures: the measures of the chart
// - breakdown: its `breakdown-by`; repeat: its `repeat-by`
// - named: the measures named in `format`; references: the values of `reference`
// - single: the tag takes one measure only (pies), `tag` names it in the message
export function checkSeriesOptions({ measures = [], breakdown, repeat, named = [], references = [], single = false, tag = 'chart' }) {
  if (single && measures.length > 1) {
    throw new Error(`<${tag}> shows one measure: write measure="${measures[0]}" instead of measure="${measures.join(', ')}".`);
  }
  if (repeat && single) {
    throw new Error(`<${tag}> does not take repeat-by: small multiples are bar, line and area charts.`);
  }
  if (repeat && breakdown) {
    throw new Error(`breakdown-by="${breakdown}" and repeat-by="${repeat}" cannot be used together: a chart takes one second dimension.`);
  }
  if (repeat && measures.length > 1) {
    throw new Error(`repeat-by takes one measure: write measure="${measures[0]}" instead of measure="${measures.join(', ')}".`);
  }
  if (measures.length > 1 && breakdown) {
    throw new Error(`measure="${measures.join(', ')}" and breakdown-by="${breakdown}" cannot be used together: keep one of the two (several measures, or one measure and breakdown-by).`);
  }
  const unknown = named.find((name) => !measures.some((metric) => namesMeasure(name, metric)));
  if (unknown !== undefined) {
    // An SQL expression may hold a ":" (a cast, x::int), which format reads as a separator: a name is safer
    const hint = /[(:\s]/.test(unknown) ? ' Name the measure with as: measure="sum(revenue) as revenue" format="revenue:eur".' : '';
    throw new Error(`format: "${unknown}" is not one of the measures of this chart (${measures.map(displayName).join(', ')}).${hint}`);
  }
  if (references.some((reference) => !Number.isFinite(reference.value))) {
    throw new Error('reference takes numbers, each with an optional label: reference="100000", or reference="80000:Minimum, 100000:Target".');
  }
}


// Long rows -> { labels, labelValues, series }.
// - metrics: the measures of the query; with `breakdown`, only the first is drawn
// - breakdown: the column whose values make the series, when there is one
// - labelKey: the column of the labels (the dimension, or the time column)
// - labels: { measure: displayed name } (`meta.labels`)
// - comparison: { column, name }, the comparison period of the first measure, drawn as one more series.
//   Ignored with a breakdown or several measures: the legend would be unreadable.
// - lines: measures drawn as lines whatever the chart (format="m:line"); rightAxis: measures on the second
//   value axis (format="m:right")
// - stacked: the series are added up (never the lines over bars, never the comparison period)
//
// A series: { name, metric, kind, axis, stack, values }
// - kind: 'main' (drawn as the chart is), 'line' (a measure drawn as a line) or 'comparison'
// - axis: 0, or 1 for the second value axis
// - stack: the name of its stack, or null. Each axis has its own: values of two scales are not added up.
// - values: one per label, null where the rows have none
// `labelValues` gives back the raw value of a label (a click filters on it).
export function buildSeries(rows, { metrics, breakdown, labelKey, labels = {}, comparison, lines = [], rightAxis = [], stacked = false }) {
  const several = metrics.length > 1;
  const drawn = breakdown ? metrics.slice(0, 1) : metrics;
  const compared = !breakdown && !several && comparison?.column ? comparison : undefined;
  const labelValues = new Map();
  const collected = new Map();  // name -> { series, values: label -> value }, in the order the rows give them
  const add = (name, label, value, description) => {
    if (!collected.has(name)) {
      collected.set(name, { ...description, name, values: new Map() });
    }
    collected.get(name).values.set(label, value);
  };
  const describe = (metric) => {
    const axis = listed(rightAxis, metric) ? 1 : 0;
    const kind = listed(lines, metric) ? 'line' : 'main';
    return { metric, kind, axis, stack: stacked && kind === 'main' ? (axis ? 'right' : 'total') : null };
  };
  const descriptions = new Map(drawn.map((metric) => [metric, describe(metric)]));

  for (const row of rows) {
    const label = String(row[labelKey]);
    labelValues.set(label, row[labelKey]);
    for (const metric of drawn) {
      add(breakdown ? String(row[breakdown]) : (labels[metric] || displayName(metric)), label, row[metric], descriptions.get(metric));
    }
    if (compared && row[compared.column] !== undefined) {
      add(compared.name, label, row[compared.column], { metric: drawn[0], kind: 'comparison', axis: descriptions.get(drawn[0]).axis, stack: null });
    }
  }
  const allLabels = [...labelValues.keys()];
  const series = [...collected.values()].map((item) => ({ ...item, values: allLabels.map((label) => item.values.get(label) ?? null) }));
  return { labels: allLabels, labelValues, series };
}


// `stacked="percent"`: in each stack, the values of a label become their share of the sum of that label.
// The series outside a stack (lines over bars, comparison period) are left as they are.
// A stacked series keeps its values in `raw`, for the tooltip. No value stays no value; a label whose
// sum is zero gets zeros.
export function toPercent(series) {
  const sums = new Map();  // stack -> one sum per label
  for (const item of series.filter((one) => one.stack)) {
    const sum = sums.get(item.stack) || item.values.map(() => 0);
    item.values.forEach((value, index) => { sum[index] += Number(value) || 0; });
    sums.set(item.stack, sum);
  }
  return series.map((item) => (!item.stack ? item : {
    ...item,
    raw: item.values,
    values: item.values.map((value, index) => (value === null || value === undefined ? null : sums.get(item.stack)[index] ? Number(value) / sums.get(item.stack)[index] : 0)),
  }));
}


// The end of a value axis that must show `value` (a reference line above the bars): a round number a
// little beyond it. 100000 -> 120000, 450 -> 460, -30 -> -32.
export function roundBeyond(value) {
  if (!value) {
    return 0;
  }
  const size = Math.abs(value);
  const step = 10 ** Math.floor(Math.log10(size)) / 5;
  const rounded = Math.ceil((size * 1.02) / step) * step;
  return Math.sign(value) * Number(rounded.toPrecision(12));
}


// The ends of a value axis that must show reference lines: { min, max }, each null when the axis
// already goes that far. `extent` is { min, max } of the values drawn. A value axis always shows zero,
// so only a line beyond both the values and zero moves an end: a target of 2000 under bars of 8000 and
// more changes nothing (the axis starts at zero, below the line).
export function axisBounds(references, extent) {
  const lowest = Math.min(...references);
  const highest = Math.max(...references);
  return {
    min: lowest < Math.min(extent.min, 0) ? roundBeyond(lowest) : null,
    max: highest > Math.max(extent.max, 0) ? roundBeyond(highest) : null,
  };
}


// repeat-by (small multiples): the long rows of a breakdown -> one panel per value of `repeat`.
// - labelKey: the column of the labels; metrics: the columns of the values drawn (measure, comparison)
// - max: the number of panels kept. The engine keeps the biggest values with table; without, the panels
//   with the largest total of the first column of `metrics` are kept here.
// Returns { panels: [{ value, rows }], labels, extent, cut }:
// - panels, in ascending order of their value. The rows of a panel have every label of `labels`, in the same
//   order (null values where the panel has no row), and no `repeat` column.
// - labels: the union of the labels of all panels, in the order of the rows (of time, for dates), as text
// - extent: { min, max } of the values of all panels kept
// - cut: { shown, total } when panels were left out, else null
export function splitPanels(rows, { repeat, labelKey, metrics, max = 12 }) {
  const labelValues = new Map();
  const groups = new Map();  // text of the value -> { value, cells: label -> row }
  for (const row of rows) {
    const label = String(row[labelKey]);
    if (!labelValues.has(label)) {
      labelValues.set(label, row[labelKey]);
    }
    const key = String(row[repeat]);
    if (!groups.has(key)) {
      groups.set(key, { value: row[repeat], cells: new Map() });
    }
    groups.get(key).cells.set(label, row);
  }
  const number = (value) => (value === null || value === undefined || value === '' ? NaN : Number(value));
  const total = (group) => [...group.cells.values()].reduce((sum, row) => sum + (Number.isFinite(number(row[metrics[0]])) ? number(row[metrics[0]]) : 0), 0);
  let kept = [...groups.values()];
  if (kept.length > max) {
    kept = kept.map((group) => ({ group, total: total(group) })).sort((a, b) => b.total - a.total).slice(0, max).map(({ group }) => group);
  }
  const ascending = (a, b) => (typeof a.value === 'number' && typeof b.value === 'number'
    ? a.value - b.value
    : String(a.value).localeCompare(String(b.value), undefined, { numeric: true }));
  kept.sort(ascending);

  // Dates are put in order: a panel may have a period that the first rows do not have
  const labels = [...labelValues.keys()];
  if (labels.every((label) => /^\d{4}-\d{2}-\d{2}/.test(label))) {
    labels.sort();
  }
  const values = [];
  const panels = kept.map(({ value, cells }) => ({
    value,
    rows: labels.map((label) => {
      const row = cells.get(label);
      const { [repeat]: _, ...rest } = row || { [labelKey]: labelValues.get(label), ...Object.fromEntries(metrics.map((metric) => [metric, null])) };
      metrics.forEach((metric) => values.push(number(rest[metric])));
      return rest;
    }),
  }));
  const finite = values.filter(Number.isFinite);
  return {
    panels,
    labels,
    extent: finite.length ? { min: Math.min(...finite), max: Math.max(...finite) } : { min: 0, max: 0 },
    cut: groups.size > kept.length ? { shown: kept.length, total: groups.size } : null,
  };
}


// The value axis shared by the panels of repeat-by: from zero (a value axis shows it) to round ends around
// `extent` and the reference lines, on steps of 1, 2, 2.5 or 5 times a power of ten. [0, 9873] -> [0, 10000].
export function sharedBounds(extent, references = []) {
  const low = Math.min(extent.min, 0, ...references);
  const high = Math.max(extent.max, 0, ...references);
  if (low === high) {
    return { min: 0, max: 1 };
  }
  const rough = (high - low) / 5;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * power).find((candidate) => candidate >= rough * (1 - 1e-9));
  const round = (value) => Number(value.toPrecision(12));
  return { min: round(Math.floor(low / step + 1e-9) * step), max: round(Math.ceil(high / step - 1e-9) * step) };
}
