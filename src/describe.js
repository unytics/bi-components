// The text alternative of a chart, read by screen readers: what it shows, made from its answer. Pure function
// (browser + Node), in the language of the chart (i18n.js).
//
//   describeChart({ tag: 'bar-chart', measures: [{ key: 'revenue', label: 'Revenue', format: 'eur' }],
//     dimensions: ['country'], dimensionLabel: 'Country', rows, lang: 'en' })
//   -> "Bar chart, Revenue by Country. 5 points. Revenue: lowest €1,234 (Spain), highest €4,567 (France), total €12,345."
//
// A time series (time: true) gives its first and last values, the others their extremes; bars and slices also
// give their total, unless the measure is a ratio (pct).
import { formatValue } from './format.js';
import { MESSAGES, msg } from './i18n.js';

// The charts whose values add up: their total means something
const ADDITIVE = ['bar-chart', 'pie-chart', 'doughnut-chart'];
// At most this many measures are described: a chart with more says how many points it has, and the first ones
const MAX_MEASURES = 3;

// A value of a dimension as it is read: a date without its midnight
function labelText(value, locale) {
  if (value === null || value === undefined || value === '') {
    return '—';
  }
  if (typeof value === 'number' || typeof value === 'bigint') {
    return String(value);  // a year, a code: 2026, not 2,026
  }
  return formatValue(value, undefined, { locale }).replace(/T00:00:00(\.000)?Z?$/, '');
}

// options: { tag, title, measures: [{ key, label, format }], dimensions: [column], dimensionLabel, rows,
//            time, lang, locale }
export function describeChart({ tag, title, measures = [], dimensions = [], dimensionLabel, rows = [], time = false, lang = 'en', locale = lang } = {}) {
  const say = (key, params) => msg(key, params, lang);
  const type = Object.hasOwn(MESSAGES.en, `describe.${tag}`) ? say(`describe.${tag}`) : say('describe.chart');
  const names = measures.map((measure) => measure.label).join(', ');
  const head = [title ? say('describe.titled', { type, title }) : type];
  if (names && dimensionLabel) {
    head.push(say('describe.by', { measures: names, dimension: dimensionLabel }));
  }
  else if (names) {
    head.push(names);
  }
  const sentences = [head.join(', ')];
  sentences.push(rows.length === 1 ? say('describe.one_point') : say('describe.points', { n: formatValue(rows.length, undefined, { locale }) }));
  const label = (row) => dimensions.map((dimension) => labelText(row[dimension], locale)).join(' · ');
  for (const measure of measures.slice(0, MAX_MEASURES)) {
    const points = rows.filter((row) => typeof row[measure.key] === 'number' && Number.isFinite(row[measure.key]));
    if (!points.length) {
      continue;
    }
    const value = (row) => formatValue(row[measure.key], measure.format, { locale });
    const part = (key, row) => say(key, { value: value(row), label: label(row) });
    const facts = [];
    if (time) {
      facts.push(part('describe.first', points[0]), part('describe.last', points.at(-1)));
    }
    const lowest = points.reduce((low, row) => (row[measure.key] < low[measure.key] ? row : low));
    const highest = points.reduce((high, row) => (row[measure.key] > high[measure.key] ? row : high));
    facts.push(part('describe.lowest', lowest), part('describe.highest', highest));
    if (!time && ADDITIVE.includes(tag) && measure.format !== 'pct') {
      const total = points.reduce((sum, row) => sum + row[measure.key], 0);
      facts.push(say('describe.total', { value: formatValue(total, measure.format, { locale }) }));
    }
    sentences.push(say('describe.measure', { measure: measure.label, facts: facts.join(', ') }));
  }
  return `${sentences.join('. ')}.`;
}
