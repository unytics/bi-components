// The attributes the data components share, as the manifest describes them (src/manifest.js): one object per attribute,
// used by every tag that has it, so that componentsReference() describes it once. A definition of a component
// (BIComponents.define, src/definition_shape.js) names those it takes, by their name in LIBRARY:
//
//   attributes: { measure: { required: true }, by: {}, compare: { only: null } }
//
// Pure module (no DOM): the browser, Node and the build read it.

import { CELL_FORMATS, NAMED_FORMATS, SERIES_STYLES } from './format.js';
import { COMPARISONS as COMPARISON_WORDS } from './query_spec.js';
import { VARIATIONS } from './answer.js';

const GRANULARITIES = ['day', 'week', 'month', 'quarter', 'year'];
const COMPARISONS = Object.keys(COMPARISON_WORDS);
const MEASURE_MISTAKES = ['metric', 'metrics', 'y'];
const BY_MISTAKES = ['group-by', 'group_by', 'groupby', 'dimension', 'dimensions', 'x'];

// The same object is used by every tag that has the attribute: componentsReference() describes once the
// attributes shared by several tags. Two definitions with the same description are shown once too: `measure`
// is one measure on a pie, a list on a bar chart, and one line in the reference.
const table = { type: 'table', description: 'The table to query: measure and by are then SQL, computed by the database.' };
const MEASURE = 'What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate".';
const measure = { type: 'measure', mistakes: MEASURE_MISTAKES, description: MEASURE };
const measures = { type: 'measures', mistakes: MEASURE_MISTAKES, description: MEASURE };
const by = { type: 'dimension', mistakes: BY_MISTAKES, description: 'The dimension to split by. Clicking one of its values filters the other components.' };
const breakdownBy = { type: 'dimension', description: 'A second dimension: one series per value. With one measure only.' };
const sortBy = { type: 'text', description: 'A measure or a dimension, with an optional direction: sort-by="revenue desc".' };
const limit = { type: 'integer', description: 'The number of rows.' };
// One description for the formats of charts, tables and key figures: one line in the reference. Each tag
// accepts its own words (`values`, `draws`); key figures take one format, which may be a spreadsheet pattern.
const FORMAT = 'eur, pct, int, dec or a currency (usd, gbp: any ISO 4217 code) for every measure, or one per measure or column, then how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts: line (over bars), right (a second axis). Tables: bar, heatmap, delta (cells), sparkline (a line over time in the next column), a width (store:14em). Tables and key figures take rules; the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures take one format, or a spreadsheet pattern such as #,##0.';
const format = { type: 'formats', values: NAMED_FORMATS, draws: [], description: FORMAT };
const seriesFormat = { type: 'formats', values: NAMED_FORMATS, draws: SERIES_STYLES, description: FORMAT };
const tableFormat = { type: 'formats', values: NAMED_FORMATS, draws: CELL_FORMATS, description: FORMAT };
const valueFormat = { type: 'format', description: FORMAT };
const title = { type: 'text', description: 'A title above the component.' };
const where = { type: 'sql', only: 'table', sandbox: 'refused', description: 'An SQL condition for this component only. Refused in a sandboxed dashboard.' };
const dateColumn = { type: 'sql', only: 'table', description: 'The column the period of the page and time apply to, when it is not the one of the table.' };
const repeatBy = { type: 'dimension', description: 'Small multiples: one small chart per value (12 at most), with the same axes; height is then the height of one (200px). With one measure, without breakdown-by.' };
const breakdownLimit = { type: 'integer', only: 'table', description: 'With breakdown-by: how many series to keep, the biggest first (6).' };
const normalized = { type: 'boolean', only: 'table', internal: true, description: 'Each value as a share of the total.' };
const time = { type: 'enum', values: GRANULARITIES, description: 'A time series, with no by. With table, on the date column. Without a value, follows the date_granularity option of the page.' };
const compare = { type: 'enum', values: COMPARISONS, open: true, only: 'semantic', description: 'A comparison with the period a year before, a month before, or just before, or a comparison the engine declares (yoy_364): a second series on a chart (with by too), a column in a table. Without a value, follows the period_comparison_method option of the page.' };
const height = { type: 'css-length', description: 'The height of the chart (400px).' };
const stacked = { type: 'enum', values: ['percent'], description: 'With breakdown-by or several measures: the series add up. Without a value, their values; "percent": their shares of 100 %.' };
const reference = { type: 'text', description: 'Dashed lines across the chart at values, with labels, or a band: reference="80000:Minimum, 100000:Target", reference="80000..100000:Target zone".' };
const annotations = { type: 'text', description: 'Texts on the label axis: a line at a date or a label, a band over a range: annotations="2026-03-01..2026-03-15:Spring sale, 2026-06-12:Launch".' };
const labels = { type: 'enum', values: ['last', 'total'], description: 'Values on the marks: labels alone writes each value (on a pie, with its share), "last" the name and last value at the end of each line instead of a legend, "total" the total above each stack.' };
const axis = { type: 'text', description: 'Bounds and scale of the value axis: axis="0..120000", axis="..1" (a maximum only), axis="log"; a second group for the right axis: axis="0..150000, right 0..1".' };
const colors = { type: 'text', description: 'A color per series, by measure, value of breakdown-by or slice: colors="Web:#2563eb, Store:#f59e0b"; or the palette of the chart: colors="#2563eb, #f59e0b". #rgb, #rrggbb, a CSS color name or var(--name).' };
const tooltip = { type: 'measures', description: 'Measures shown in the tooltip, not drawn: tooltip="orders, avg_basket". Not with breakdown-by.' };
const download = { type: 'text', description: 'A download button: download alone offers every format of the component (csv, xlsx, png for a chart), download="csv" that one only.' };
const selectTool = { type: 'text', internal: true, description: 'Set by <bar-chart-grid> on its charts.' };


const horizontal = { type: 'boolean', description: 'Horizontal bars: a ranking, the biggest values first.' };

const maxHeight = { type: 'css-length', description: 'The height from which the table scrolls, under a fixed header.' };

// Shared by <score-card> and <bi-value>
const valueCompare = { type: 'enum', values: COMPARISONS, open: true, description: 'The change against a period, as compare above, without a value too; with table, it needs a selected period and a date column.' };
const compareLabel = { type: 'text', description: 'A short text after the change: compare-label="vs last year".' };
// Shared by <score-card>, <bi-value> and <data-table>: how the change of their measures reads
const variation = { type: 'enum', values: VARIATIONS, description: 'How the change reads: ratio (+6.7%, default), or absolute, in the unit of the measure: +2.0 pts for a pct, +3 for a count.' };
const good = { type: 'enum', values: ['up', 'down', 'none'], description: 'Which change is good news, in green: up (default), down for a cost or a churn rate, none for no colour.' };
// What a key figure reads beside its value (an element of one measure: src/components/element.js)
const sparkline = { type: 'enum', values: GRANULARITIES, description: 'A small line under the value, per grain as time (without a value: the date_granularity option, else month).' };
const sparklineCompare = { type: 'boolean', description: 'With sparkline, compare and named measures: the period compared too, dashed behind the line.' };
const delta = { type: 'boolean', description: 'With compare: the change in the unit of the measure before its ratio, +€5,951 +3.2%.' };
const compact = { type: 'boolean', description: 'A big value shortened, €190.5K for €190,466 (from 10,000), with a named format.' };

// The attributes of the library by their name: a definition names one (attributes: { measure: { required: true } })
// and takes its type, its description and its mistakes (src/definition_shape.js). `measures` is the attribute measure
// with several values. A key figure (an element of kind value) takes compare and format as key figures read them.
const LIBRARY = {
  table, measure, measures, by, 'breakdown-by': breakdownBy, 'breakdown-limit': breakdownLimit, 'sort-by': sortBy, limit,
  format, title, where, 'date-column': dateColumn, time, compare, height, download, colors, labels, stacked, reference,
  axis, tooltip, annotations, 'repeat-by': repeatBy, 'compare-label': compareLabel, variation, good, sparkline,
  'sparkline-compare': sparklineCompare, delta, compact,
};
const VALUE_LIBRARY = { ...LIBRARY, compare: valueCompare, format: valueFormat };

export {
  GRANULARITIES,
  MEASURE_MISTAKES,
  BY_MISTAKES,
  valueFormat,
  normalized,
  selectTool,
  horizontal,
  maxHeight,
  valueCompare,
  LIBRARY,
  VALUE_LIBRARY,
};
