// From the rows of an answer to the series of a chart: one per measure, or one per value of `breakdown-by`.
// Pure functions, no DOM and no ECharts: this file runs in the browser and in Node (tests).
// `src/components/echarts.js` turns the result into ECharts series.

import { displayName, splitAlias, splitList } from '../query_spec.js';
import { isDateColumn } from '../format.js';


// A measure is named in `format` by its whole text, by its alias, or by the expression its alias names:
// "margin" finds "sum(margin) / sum(revenue) as margin", "ca_2025" and "CA 2025" find "ca_2025 as CA 2025".
export const namesMeasure = (name, measure) => name === measure || name === displayName(measure) || name === splitAlias(measure).expression;

const listed = (names, measure) => names.some((name) => namesMeasure(name, measure));


// reference="80000:Minimum, 100000:Target" -> [{ value: 80000, label: "Minimum" }, { value: 100000, label: "Target" }].
// A range draws a band: "80000..100000:Target zone" -> { value: 80000, to: 100000, label: "Target zone" }.
// The label is optional; a value that is not a number is NaN, which checkSeriesOptions refuses.
export function parseReferences(raw) {
  const number = (text) => (text.trim() ? Number(text) : NaN);
  return splitList(raw).map((part) => {
    const colon = part.indexOf(':');
    const value = (colon === -1 ? part : part.slice(0, colon)).trim();
    const label = colon === -1 ? '' : part.slice(colon + 1).trim();
    const ends = value.split('..');
    return ends.length === 2
      ? { value: number(ends[0]), to: number(ends[1]), label: label || null }
      : { value: number(value), label: label || null };
  });
}


// Refuses, with a message for the author of the dashboard, what a chart cannot draw.
// - measures: the measures of the chart
// - breakdown: its `breakdown-by`; repeat: its `repeat-by`
// - named: the measures named in `format`; references: the values of `reference`
// - single: the tag takes one measure only (pies), `tag` names it in the message
// - type: bar, line or pie (a doughnut is a pie); labels: parseLabels(labels); stacked: the attribute is there
// - axis: parseAxis(axis); percent: stacked="percent"
// - tooltip: the measures of `tooltip`, shown in the tooltip and not drawn (format may name them)
export function checkSeriesOptions({ measures = [], breakdown, repeat, named = [], references = [], single = false, tag = 'chart', type = 'bar', labels = null, stacked = false, axis = [], percent = false, tooltip = [] }) {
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
  if (tooltip.length && breakdown) {
    throw new Error(`tooltip="${tooltip.join(', ')}" and breakdown-by="${breakdown}" cannot be used together: the query of a breakdown carries one measure.`);
  }
  const unknown = named.find((name) => ![...measures, ...tooltip].some((measure) => namesMeasure(name, measure)));
  if (unknown !== undefined) {
    // An SQL expression may hold a ":" (a cast, x::int), which format reads as a separator: a name is safer
    const hint = /[(:\s]/.test(unknown) ? ' Name the measure with as: measure="sum(revenue) as revenue" format="revenue:eur".' : '';
    throw new Error(`format: "${unknown}" is not one of the measures of this chart (${[...measures, ...tooltip].map(displayName).join(', ')}).${hint}`);
  }
  if (references.some((reference) => !Number.isFinite(reference.value) || (reference.to !== undefined && !(reference.to > reference.value)))) {
    throw new Error('reference takes numbers, or ranges from low to high, each with an optional label: reference="100000", reference="80000:Minimum, 100000:Target", or reference="80000..100000:Target zone".');
  }
  if (percent && axis.some((bounds) => bounds?.log)) {
    throw new Error('axis="log" cannot draw shares: remove log, or stacked="percent".');
  }
  if (labels === 'last' && type !== 'line') {
    throw new Error(`labels="last" writes the name of each line at its end: it is for <line-chart> and <area-chart>, not <${tag}>. Write labels alone for the values.`);
  }
  if (labels === 'total' && (type === 'pie' || !stacked)) {
    throw new Error(`labels="total" writes the total of each stack: it needs stacked${type === 'pie' ? ', which a pie does not have' : ''}. Write labels alone for the values.`);
  }
}


// labels: the values on the marks. labels alone -> "value" (each value), "last" (the name and the last value
// at the end of each line), "total" (the total of each stack). No attribute -> null.
export const LABELS = ['last', 'total'];

export function parseLabels(raw) {
  if (raw === null || raw === undefined) {
    return null;
  }
  const word = raw.trim();
  if (word === '') {
    return 'value';
  }
  if (!LABELS.includes(word)) {
    throw new Error(`labels="${raw}": write labels alone (each value), labels="last" (the name of each line at its end) or labels="total" (the total of each stack).`);
  }
  return word;
}


// Long rows -> { labels, labelValues, series }.
// - measures: the measures of the query; with `breakdown`, only the first is drawn
// - breakdown: the column whose values make the series, when there is one
// - labelKey: the column of the labels (the dimension, or `date` for a time series: labelKey of answer.js)
// - labels: { measure: displayed name }, from the `label` of the columns of the answer (answerLabels of export.js)
// - comparison: { column, name }, the comparison period of the first measure, drawn as one more series.
//   Ignored with a breakdown or several measures: the legend would be unreadable.
// - lines: measures drawn as lines whatever the chart (format="m:line"); rightAxis: measures on the second
//   value axis (format="m:right")
// - stacked: the series are added up (never the lines over bars, never the comparison period)
//
// A series: { name, measure, kind, axis, stack, values }
// - kind: 'main' (drawn as the chart is), 'line' (a measure drawn as a line) or 'comparison'
// - axis: 0, or 1 for the second value axis
// - stack: the name of its stack, or null. Each axis has its own: values of two scales are not added up.
// - values: one per label, null where the rows have none
// `labelValues` gives back the raw value of a label (a click filters on it).
export function buildSeries(rows, { measures, breakdown, labelKey, labels = {}, comparison, lines = [], rightAxis = [], stacked = false }) {
  const several = measures.length > 1;
  const drawn = breakdown ? measures.slice(0, 1) : measures;
  const compared = !breakdown && !several && comparison?.column ? comparison : undefined;
  const labelValues = new Map();
  const collected = new Map();  // name -> { series, values: label -> value }, in the order the rows give them
  const add = (name, label, value, description) => {
    if (!collected.has(name)) {
      collected.set(name, { ...description, name, values: new Map() });
    }
    collected.get(name).values.set(label, value);
  };
  const describe = (measure) => {
    const axis = listed(rightAxis, measure) ? 1 : 0;
    const kind = listed(lines, measure) ? 'line' : 'main';
    return { measure, kind, axis, stack: stacked && kind === 'main' ? (axis ? 'right' : 'total') : null };
  };
  const descriptions = new Map(drawn.map((measure) => [measure, describe(measure)]));

  for (const row of rows) {
    const label = String(row[labelKey]);
    labelValues.set(label, row[labelKey]);
    for (const measure of drawn) {
      add(breakdown ? String(row[breakdown]) : (labels[measure] || displayName(measure)), label, row[measure], descriptions.get(measure));
    }
    if (compared && row[compared.column] !== undefined) {
      add(compared.name, label, row[compared.column], { measure: drawn[0], kind: 'comparison', axis: descriptions.get(drawn[0]).axis, stack: null });
    }
  }
  const allLabels = Array.from(labelValues.keys());
  const series = Array.from(collected.values()).map((item) => ({ ...item, values: allLabels.map((label) => item.values.get(label) ?? null) }));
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


// axis: the bounds and the scale of the value axes. One group for the first axis, and one that starts with
// "right" for the second: "0..150000, right 0..1". A group has a range, "log", or both: "log 1..1000000".
// A bound may be left out: "..1" sets a maximum only.
//   -> [{ min, max, log }, { min, max, log }], null for a bound not written. No attribute: no bound, no log.
export function parseAxis(raw) {
  const axes = [{ min: null, max: null, log: false }, { min: null, max: null, log: false }];
  if (raw === null || raw === undefined) {
    return axes;
  }
  const refuse = (why) => {
    throw new Error(`axis="${raw}": ${why} Write for instance axis="0..120000", axis="..1", axis="log", or for a second axis axis="0..150000, right 0..1".`);
  };
  const seen = new Set();
  splitList(raw).forEach((group, position) => {
    const words = group.split(/\s+/).filter(Boolean);
    const index = words[0] === 'right' ? 1 : 0;
    if (index === 1) {
      words.shift();
    }
    if (seen.has(index) || (position > 0 && index === 0)) {
      refuse('one group for the first axis, then one that starts with "right" for the second.');
    }
    seen.add(index);
    const axis = axes[index];
    for (const word of words) {
      if (word === 'log') {
        axis.log = true;
        continue;
      }
      const ends = word.split('..');
      if (ends.length !== 2) {
        refuse(`"${word}" is neither a range (min..max) nor log.`);
      }
      const [min, max] = ends.map((end) => {
        if (end === '') {
          return null;
        }
        const number = Number(end);
        if (!Number.isFinite(number)) {
          refuse(`"${end}" is not a number.`);
        }
        return number;
      });
      axis.min = min;
      axis.max = max;
    }
    if (axis.min !== null && axis.max !== null && axis.min >= axis.max) {
      refuse(`${axis.min} is not below ${axis.max}.`);
    }
    if (axis.log && ((axis.min !== null && axis.min <= 0) || (axis.max !== null && axis.max <= 0))) {
      refuse('a logarithmic axis starts above zero.');
    }
  });
  return axes;
}


// colors: a color per series, by name, or the palette of the chart in order.
//   "revenue:#2563eb, Web:#f59e0b" -> { named: [["revenue", "#2563eb"], ["Web", "#f59e0b"]], palette: [] }
//   "#2563eb, #f59e0b"             -> { named: [], palette: ["#2563eb", "#f59e0b"] }
// A name is a measure (its name or its alias), a value of breakdown-by, or on a pie a value of by; one with a
// comma goes between quotes. A color is #rgb, #rrggbb, a CSS color name or var(--name): nothing else, since
// anything else would be a CSS value of the author's choosing.
const COLOR = /^(?:#(?:[0-9a-f]{3}|[0-9a-f]{6})|[a-z]+|var\(--[\w-]+\))$/i;

const unquote = (text) => text.trim().replace(/^(['"])(.*)\1$/s, '$2');

export function parseColors(raw) {
  const colors = { named: [], palette: [] };
  for (const part of splitList(raw)) {
    const colon = part.lastIndexOf(':');
    const color = part.slice(colon + 1).trim();
    if (!COLOR.test(color)) {
      throw new Error(`colors="${raw}": "${color}" is not a color. Write #rgb, #rrggbb, a CSS color name or var(--name), after a series name or alone: colors="Web:#2563eb, Store:#f59e0b", or colors="#2563eb, #f59e0b".`);
    }
    if (colon === -1) {
      colors.palette.push(color);
    }
    else {
      colors.named.push([unquote(part.slice(0, colon)), color]);
    }
  }
  return colors;
}

// The color colors="..." gives a series: by its name (a value of breakdown-by, a label of the pie, the name
// shown for a measure) or by its measure. undefined when it names none.
export function namedColor(colors, name, measure) {
  const found = colors.named.find(([key]) => key === name || (measure !== undefined && namesMeasure(key, measure)));
  return found?.[1];
}


// annotations: places of the label axis, each with a text. A point draws a line, a range a band.
//   "2026-03-01..2026-03-15:Spring sale, 2026-06-12:Launch" ->
//     [{ from: "2026-03-01", to: "2026-03-15", text: "Spring sale" }, { from: "2026-06-12", to: null, text: "Launch" }]
// A place is a date on a time axis, a label on a category axis. A text or a place with a comma goes between
// quotes: 2026-06-12:'Launch, v2'.
export function parseAnnotations(raw) {
  return splitList(raw).map((part) => {
    const quoted = /^(['"])(.*?)\1\s*(?::|$)/s.exec(part);
    const colon = quoted ? quoted[0].length - 1 : part.indexOf(':');
    const place = quoted ? quoted[2] : (colon === -1 ? part : part.slice(0, colon)).trim();
    const text = colon === -1 || colon >= part.length - 1 ? '' : unquote(part.slice(colon + 1));
    const ends = quoted ? [place] : place.split('..').map((end) => end.trim());
    if (!ends[0] || ends.length > 2 || ends[1] === '') {
      throw new Error(`annotations="${raw}": "${part}" is not place:text. Write for instance annotations="2026-03-01..2026-03-15:Spring sale, 2026-06-12:Launch", or on a category axis annotations="Paris:Flagship".`);
    }
    return { from: ends[0], to: ends[1] ?? null, text };
  });
}

// The annotations that fall on the label axis, ready to draw. On a time axis a place is any date between the
// first and the last label, and a range is cut to them; on a category axis a place is a label. The others
// are left out (the filters of the page may have removed them).
export function placeAnnotations(annotations, labels, isTime) {
  if (!labels.length) {
    return [];
  }
  if (!isTime) {
    return annotations.filter(({ from, to }) => labels.includes(from) && (to === null || labels.includes(to)));
  }
  // Dates without a time zone are read as UTC, as the labels are
  const time = (text) => Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(text) || /(Z|[+-]\d{2}:?\d{2})$/.test(text) ? text : `${text}Z`);
  const first = time(labels[0]);
  const last = time(labels[labels.length - 1]);
  const placed = [];
  for (const annotation of annotations) {
    const from = time(annotation.from);
    const to = annotation.to === null ? from : time(annotation.to);
    if (Number.isNaN(from) || Number.isNaN(to) || to < first || from > last) {
      continue;
    }
    placed.push(annotation.to === null ? annotation : {
      ...annotation,
      from: from < first ? labels[0] : annotation.from,
      to: to > last ? labels[labels.length - 1] : annotation.to,
    });
  }
  return placed;
}


// tooltip="orders, avg_basket": the values of these measures for each label, to write in the tooltip.
//   -> Map { label (as text, as buildSeries gives it) -> { measure: value } }
export function tooltipRows(rows, labelKey, measures) {
  const values = new Map();
  for (const row of rows) {
    values.set(String(row[labelKey]), Object.fromEntries(measures.map((measure) => [measure, row[measure] ?? null])));
  }
  return values;
}


// `labels="total"`: the total of each stack, written above its last series. Gives one list per series, with the
// total at the labels where that series is the last of its stack to have a value, and null elsewhere. The values
// added are the raw ones (`raw`, kept by toPercent): a stack in percent shows its amount.
export function stackTotals(series) {
  const totals = series.map((item) => item.values.map(() => null));
  const stacks = Array.from(new Set(series.filter((item) => item.stack).map((item) => item.stack)));
  for (const stack of stacks) {
    const members = series.map((item, index) => [item, index]).filter(([item]) => item.stack === stack);
    members[0][0].values.forEach((_, label) => {
      let sum = 0;
      let top = -1;
      for (const [item, index] of members) {
        const value = (item.raw || item.values)[label];
        if (value !== null && value !== undefined) {
          sum += Number(value) || 0;
          top = index;
        }
      }
      if (top !== -1) {
        totals[top][label] = sum;
      }
    });
  }
  return totals;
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
// - labelKey: the column of the labels; measures: the columns of the values drawn (measure, comparison)
// - max: the number of panels kept. The engine keeps the biggest values with table; without, the panels
//   with the largest total of the first column of `measures` are kept here.
// Returns { panels: [{ value, rows }], labels, extent, cut }:
// - panels, in ascending order of their value. The rows of a panel have every label of `labels`, in the same
//   order (null values where the panel has no row), and no `repeat` column.
// - labels: the union of the labels of all panels, in the order of the rows (of time, for dates), as text
// - extent: { min, max } of the values of all panels kept
// - cut: { shown, total } when panels were left out, else null
export function splitPanels(rows, { repeat, labelKey, measures, max = 12 }) {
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
  const total = (group) => Array.from(group.cells.values()).reduce((sum, row) => sum + (Number.isFinite(number(row[measures[0]])) ? number(row[measures[0]]) : 0), 0);
  let kept = Array.from(groups.values());
  if (kept.length > max) {
    kept = kept.map((group) => ({ group, total: total(group) })).sort((a, b) => b.total - a.total).slice(0, max).map(({ group }) => group);
  }
  const ascending = (a, b) => (typeof a.value === 'number' && typeof b.value === 'number'
    ? a.value - b.value
    : String(a.value).localeCompare(String(b.value), undefined, { numeric: true }));
  kept.sort(ascending);

  // Dates are put in order: a panel may have a period that the first rows do not have. A null label does not stop
  // it ("null" comes after the days).
  const labels = Array.from(labelValues.keys());
  if (isDateColumn(Array.from(labelValues.values()))) {
    labels.sort();
  }
  const values = [];
  const panels = kept.map(({ value, cells }) => ({
    value,
    rows: labels.map((label) => {
      const row = cells.get(label);
      const { [repeat]: _, ...rest } = row || { [labelKey]: labelValues.get(label), ...Object.fromEntries(measures.map((measure) => [measure, null])) };
      measures.forEach((measure) => values.push(number(rest[measure])));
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


// The names of the months and days on a time axis, in the locale of the chart: ECharts ships English and Chinese
// only (and picks Chinese for a browser in Chinese). Made from Intl, registered once per locale.
const LOCALES = new Map();
export function echartsLocale(locale, library) {
  const lang = String(locale || 'en').trim() || 'en';
  if (/^en(-|$)/i.test(lang) || typeof library?.registerLocale !== 'function') {
    return 'EN';
  }
  if (!LOCALES.has(lang)) {
    let key = 'EN';
    try {
      const names = (options, count, date) => Array.from({ length: count }, (_, index) => new Intl.DateTimeFormat(lang, { timeZone: 'UTC', ...options }).format(date(index)));
      const month = (index) => new Date(Date.UTC(2021, index, 1));
      const day = (index) => new Date(Date.UTC(2021, 0, 3 + index));  // 3 January 2021 was a Sunday
      key = `BIC-${lang.toUpperCase()}`;
      library.registerLocale(key, { time: {
        month: names({ month: 'long' }, 12, month), monthAbbr: names({ month: 'short' }, 12, month),
        dayOfWeek: names({ weekday: 'long' }, 7, day), dayOfWeekAbbr: names({ weekday: 'short' }, 7, day),
      } });
    }
    catch {
      key = 'EN';  // a language Intl does not know
    }
    LOCALES.set(lang, key);
  }
  return LOCALES.get(lang);
}

// The title of an axis: the label the engine gives, else the alias (count(*) as Orders), else the column;
// none for an expression without alias (count(*), sum(amount)): SQL is no title for a viewer
export function axisTitle(name, labels) {
  const label = labels?.[name] || splitAlias(name).alias;
  return label || (/^[\p{L}_][\p{L}\p{N}_]*$/u.test(String(name ?? '')) ? name : undefined);
}
