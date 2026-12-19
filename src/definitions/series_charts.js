// <bar-chart>, <line-chart>, <area-chart>, <pie-chart> and <doughnut-chart>: the charts of series, one declaration
// each from one factory (src/registry.js, level option). Their drawing is one option too, src/components/series_option.js,
// and their block in the outputs src/outputs/blocks/series_charts.js. Pure module.
import { MEASURE_REQUIRED, PIE_CHART, SERIES_CHART, horizontal } from '../attributes.js';
import { splitList } from '../query_spec.js';

const SINGLE = ['pie', 'doughnut'];

// The measures a chart draws: those of measure (the query adds those of tooltip after them)
export function drawnCount(type, attrs) {
  const raw = attrs.measure ?? '';
  return SINGLE.includes(type) ? [raw.trim()].filter(Boolean).length : splitList(raw).length;
}

// Verdicts as data (src/verdicts.js)
const FILES = { email: 'pass', xlsx: 'pass', png: 'pass' };
const DROPS = { drops: ['reference', 'annotations'] };
const SPARKLINE = { simplified: 'is drawn as a sparkline of text in Google Chat, with its first and last values' };
const SHARES = { simplified: 'is drawn as text bars of shares in Google Chat' };

const TYPES = {
  bar: {
    name: { en: 'Bar chart', fr: 'Graphique en barres' },
    total: true,
    shape: 'bars',
    manifest: {
      kind: 'chart',
      summary: 'Compares a measure across the values of a dimension.',
      example: '<bar-chart measure="revenue, margin_rate" by="region" format="revenue:eur, margin_rate:pct:line:right" sort-by="revenue desc" limit="10"></bar-chart>',
      requires: MEASURE_REQUIRED,
      attributes: { ...SERIES_CHART, horizontal },
    },
    // Horizontal bars are rankings: biggest values first (with several measures, of the first one); otherwise the
    // order of the dimension (time, categories A -> Z)
    sort: (attrs) => (attrs.horizontal !== undefined && attrs.horizontal !== null && attrs.horizontal !== 'false'
      ? { sort_by: splitList(attrs.measure)[0], sort_ascending: false }
      : { sort_by: attrs.by || null, sort_ascending: true }),
    verdicts: {
      ...FILES,
      teams: { simplified: [
        { if: ['horizontal', 'breakdown-by', '!stacked'], reason: 'is drawn with stacked bars in Teams (no horizontal grouped bars)' },
        { if: 'compare', reason: 'draws its comparison as a second series in Teams' },
        DROPS,
      ] },
      slack: { simplified: [{ if: 'horizontal', reason: 'is drawn with vertical bars in Slack (its charts have no orientation)' }, DROPS] },
      google_chat: { simplified: 'is drawn as text bars in Google Chat, 10 at most' },
    },
  },
  line: {
    name: { en: 'Line chart', fr: 'Graphique en courbes' },
    shape: 'lines',
    manifest: {
      kind: 'chart',
      summary: 'A trend over time.',
      example: '<line-chart measure="revenue" time="month" compare="year" reference="100000:Target"></line-chart>',
      requires: MEASURE_REQUIRED,
      attributes: { ...SERIES_CHART },
    },
    verdicts: { ...FILES, teams: { simplified: [DROPS] }, slack: { simplified: [DROPS] }, google_chat: SPARKLINE },
  },
  area: {
    name: { en: 'Area chart', fr: 'Graphique en aires' },
    shape: 'areas',
    manifest: {
      kind: 'chart',
      summary: 'A line chart whose series are filled: volumes over time, and with stacked their sum or their shares.',
      example: '<area-chart measure="revenue" time="month" breakdown-by="channel" stacked="percent"></area-chart>',
      requires: MEASURE_REQUIRED,
      attributes: { ...SERIES_CHART },
    },
    verdicts: { ...FILES, teams: { simplified: ['is drawn as a line in Teams (no filled areas)', DROPS] }, slack: { simplified: [DROPS] }, google_chat: SPARKLINE },
  },
  pie: {
    name: { en: 'Pie chart', fr: 'Graphique en secteurs' },
    total: true,
    shape: 'pie',
    manifest: {
      kind: 'chart',
      summary: 'The share of each value of a dimension.',
      example: '<pie-chart measure="revenue" by="channel"></pie-chart>',
      requires: MEASURE_REQUIRED,
      attributes: { ...PIE_CHART },
    },
    // The biggest slices first
    sort: (attrs) => ({ sort_by: attrs.measure, sort_ascending: false }),
    verdicts: { ...FILES, teams: 'pass', slack: 'pass', google_chat: SHARES },
  },
  doughnut: {
    name: { en: 'Doughnut chart', fr: 'Graphique en anneau' },
    total: true,
    shape: 'doughnut',
    manifest: {
      kind: 'chart',
      summary: 'A pie chart with a hole.',
      example: '<doughnut-chart measure="revenue" by="channel"></doughnut-chart>',
      requires: MEASURE_REQUIRED,
      attributes: { ...PIE_CHART },
    },
    verdicts: { ...FILES, teams: 'pass', slack: { simplified: 'is drawn as a pie in Slack' }, google_chat: SHARES },
  },
};

// Without a sort: the order of the dimension (time, categories A -> Z)
const byOrder = (attrs) => ({ sort_by: attrs.by || null, sort_ascending: true });

function seriesChart(type) {
  const { name, total = false, shape, manifest, sort = byOrder, verdicts } = TYPES[type];
  return {
    tag: `${type}-chart`,
    level: 'option',
    describe: { name, total, measures: (spec, attrs) => spec.measures.slice(0, drawnCount(type, attrs)) },
    manifest,
    query: {
      multi: !SINGLE.includes(type),
      sort,
      // tooltip="orders": more measures in the same query, shown in the tooltip and not drawn
      spec(spec, attrs) {
        const tooltip = splitList(attrs.tooltip);
        return { ...spec, measures: [...spec.measures, ...tooltip.filter((measure, k) => !spec.measures.includes(measure) && tooltip.indexOf(measure) === k)] };
      },
    },
    outputs: { verdicts, shape },
  };
}

export const barChart = seriesChart('bar');
export const lineChart = seriesChart('line');
export const areaChart = seriesChart('area');
export const pieChart = seriesChart('pie');
export const doughnutChart = seriesChart('doughnut');
