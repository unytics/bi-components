// <bar-chart>, <line-chart>, <area-chart>, <pie-chart> and <doughnut-chart>: the charts of series, one definition each
// (src/components/<tag>/index.js, type echarts), which share the pieces of this module: their attributes, their query
// and their verdicts. Their drawing is one option too, src/components/series_option.js, and their block in the outputs
// src/components/series_block.js. Pure module.
import { normalized, selectTool } from '../attributes.js';
import { SERIES_STYLES } from '../format.js';
import { splitList } from '../query_spec.js';

const SINGLE = ['pie', 'doughnut'];

// The measures a chart draws: those of measure (the query adds those of tooltip after them)
export function drawnCount(type, attrs) {
  const raw = attrs.measure ?? '';
  return SINGLE.includes(type) ? [raw.trim()].filter(Boolean).length : splitList(raw).length;
}

// Verdicts as data (src/verdicts.js)
export const FILES = { email: 'pass', xlsx: 'pass', png: 'pass' };
export const DROPS = { drops: ['reference', 'annotations'] };
export const SPARKLINE = { simplified: 'is drawn as a sparkline of text in Google Chat, with its first and last values' };
export const SHARES = { simplified: 'is drawn as text bars of shares in Google Chat' };

// The attributes of a chart of series (the attributes of the library, src/attributes.js): one measure, or several
const chart = (measure) => ({
  table: {}, ...measure, by: {}, 'sort-by': {}, limit: {}, format: {}, title: {}, where: {}, 'date-column': {}, time: {}, compare: {}, download: {},
  height: {}, select_tool: selectTool, normalized,
});
export const SERIES = {
  ...chart({ measures: { required: true } }), format: { draws: SERIES_STYLES }, 'breakdown-by': {}, 'breakdown-limit': {}, stacked: {}, reference: {},
  'repeat-by': {}, labels: {}, axis: {}, colors: {}, annotations: {}, tooltip: {},
};
export const PIE = { ...chart({ measure: { required: true } }), labels: {}, colors: {}, tooltip: {} };

// Without a sort: the order of the dimension (time, categories A -> Z)
export const byOrder = (attrs) => ({ sort_by: attrs.by || null, sort_ascending: true });

// The measures a screen reader hears of a chart of `type` (describe.measures)
export const drawnMeasures = (type) => (spec, attrs) => spec.measures.slice(0, drawnCount(type, attrs));

// tooltip="orders": more measures in the same query, shown in the tooltip and not drawn (query.spec)
export function withTooltip(spec, attrs) {
  const tooltip = splitList(attrs.tooltip);
  return { ...spec, measures: [...spec.measures, ...tooltip.filter((measure, k) => !spec.measures.includes(measure) && tooltip.indexOf(measure) === k)] };
}
