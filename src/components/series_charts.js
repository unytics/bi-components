// <line-chart>, <area-chart>, <pie-chart> and <doughnut-chart>: the charts of series, one declaration each from one
// factory (src/registry.js, type echarts), and the pieces <bar-chart> writes in its own definition (PROTOTYPE,
// src/components/bar-chart/index.js). Their drawing is one option too, src/components/series_option.js, and their
// block in the outputs src/components/series_block.js. Pure module.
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
const SPARKLINE = { simplified: 'is drawn as a sparkline of text in Google Chat, with its first and last values' };
const SHARES = { simplified: 'is drawn as text bars of shares in Google Chat' };

// The attributes of a chart of series (the attributes of the library, src/attributes.js): one measure, or several
const chart = (measure) => ({
  table: {}, ...measure, by: {}, 'sort-by': {}, limit: {}, format: {}, title: {}, where: {}, 'date-column': {}, time: {}, compare: {}, download: {},
  height: {}, select_tool: selectTool, normalized,
});
export const SERIES = {
  ...chart({ measures: { required: true } }), format: { draws: SERIES_STYLES }, 'breakdown-by': {}, 'breakdown-limit': {}, stacked: {}, reference: {},
  'repeat-by': {}, labels: {}, axis: {}, colors: {}, annotations: {}, tooltip: {},
};
const PIE = { ...chart({ measure: { required: true } }), labels: {}, colors: {}, tooltip: {} };

const TYPES = {
  line: {
    name: { en: 'Line chart', fr: 'Graphique en courbes' },
    shape: 'lines',
    summary: 'A trend over time.',
    example: '<line-chart measure="revenue" time="month" compare="year" reference="100000:Target"></line-chart>',
    attributes: SERIES,
    verdicts: { ...FILES, teams: { simplified: [DROPS] }, slack: { simplified: [DROPS] }, google_chat: SPARKLINE },
  },
  area: {
    name: { en: 'Area chart', fr: 'Graphique en aires' },
    shape: 'areas',
    summary: 'A line chart whose series are filled: volumes over time, and with stacked their sum or their shares.',
    example: '<area-chart measure="revenue" time="month" breakdown-by="channel" stacked="percent"></area-chart>',
    attributes: SERIES,
    verdicts: { ...FILES, teams: { simplified: ['is drawn as a line in Teams (no filled areas)', DROPS] }, slack: { simplified: [DROPS] }, google_chat: SPARKLINE },
  },
  pie: {
    name: { en: 'Pie chart', fr: 'Graphique en secteurs' },
    total: true,
    shape: 'pie',
    summary: 'The share of each value of a dimension.',
    example: '<pie-chart measure="revenue" by="channel"></pie-chart>',
    attributes: PIE,
    // The biggest slices first
    sort: (attrs) => ({ sort_by: attrs.measure, sort_ascending: false }),
    verdicts: { ...FILES, teams: 'pass', slack: 'pass', google_chat: SHARES },
  },
  doughnut: {
    name: { en: 'Doughnut chart', fr: 'Graphique en anneau' },
    total: true,
    shape: 'doughnut',
    summary: 'A pie chart with a hole.',
    example: '<doughnut-chart measure="revenue" by="channel"></doughnut-chart>',
    attributes: PIE,
    verdicts: { ...FILES, teams: 'pass', slack: { simplified: 'is drawn as a pie in Slack' }, google_chat: SHARES },
  },
};

// Without a sort: the order of the dimension (time, categories A -> Z)
const byOrder = (attrs) => ({ sort_by: attrs.by || null, sort_ascending: true });

// The measures a screen reader hears of a chart of `type` (describe.measures)
export const drawnMeasures = (type) => (spec, attrs) => spec.measures.slice(0, drawnCount(type, attrs));

// tooltip="orders": more measures in the same query, shown in the tooltip and not drawn (query.spec)
export function withTooltip(spec, attrs) {
  const tooltip = splitList(attrs.tooltip);
  return { ...spec, measures: [...spec.measures, ...tooltip.filter((measure, k) => !spec.measures.includes(measure) && tooltip.indexOf(measure) === k)] };
}

export function seriesChart(type) {
  const { name, total = false, shape, summary, example, attributes, sort = byOrder, verdicts } = TYPES[type];
  return {
    tag: `${type}-chart`,
    type: 'echarts',
    summary,
    example,
    attributes,
    describe: { name, total, measures: drawnMeasures(type) },
    query: { sort, spec: withTooltip },
    outputs: { verdicts, shape },
  };
}
