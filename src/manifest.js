// Every tag and attribute of BI Components, as data: what a model, a validator or an editor needs to know
// without reading the components. Pure module (no DOM, no network): it runs in the browser and in Node.
//
//   import { MANIFEST, componentsReference } from 'bi-components/manifest';
//
// `npm run build` writes it as dist/bi-components.manifest.json, and as dist/components-reference.md, a short
// text to paste in the system prompt of a model.
//
// tests/manifest.test.mjs keeps it true: a tag defined or an attribute read by a component and missing here
// (or the reverse) fails the tests. So does a tag or an attribute that docs/reference/components.md does not mention.
//
// An attribute:
// - type: measure | measures | dimension | dimensions | table | sql | enum | boolean | integer | css-length |
//         format | formats | text | json | url
//   (measures: one measure or several, separated by commas; formats: one format for every measure, or one per
//   measure or column, with how it is drawn)
// - values: the choices of an `enum`; for `formats`, the number formats a column may take
// - list: an `enum` that takes several values, separated by commas
// - open: an `enum` that also takes the names an engine declares (compare: the comparisons of its capabilities)
// - draws: for `formats`, the words that say how a measure or a column is drawn (format="revenue:eur:bar")
// - only: 'table' (works with `table="..."`: SQL expressions) or 'semantic' (works without: named measures)
// - types: the values of the `type` attribute of the tag this attribute works with (min with type="range");
//   the validator reports it with another type. Never shown in the generated texts.
// - internal: read by the components, not meant to be written in a dashboard. Never shown either.
// - mistakes: names a model often writes instead, which no component reads. The validator (src/validate.js)
//   suggests the attribute. Never shown either.
//
// A tag:
// - kind: chart | value | table | filter | layout | source | explore | output
// - requires: groups of attributes; one attribute of each group must be present
// - content: what goes between the opening and the closing tag, when it means something: 'sql' (a text),
//   'sections' (HTML: <section>s, each named by its first heading), 'markdown' (Markdown text, with <bi-value> the only
//   element inside: src/markdown.js reads it)
// - semanticExample: the example for an engine that takes named measures only, when `example` has table
// - sandbox (a tag or an attribute): 'refused' when a sandboxed dashboard refuses it (the validator reports an error),
//   'ignored' when it does nothing there (a warning). Neither is in the reference of a sandboxed dashboard.
//   'engine': refused, unless the engine says it takes it (<source-view>: `views` in its capabilities). Then it is
//   in the reference, with `sandboxSummary`.
// - css: a tag of layout.css, with no attribute and no JavaScript: no component defines it (<bi-row>)
// - internal (a tag): for a page of your own, not for a dashboard; never shown in the generated texts
// - only: 'table', as for an attribute: the tag asks the engine for its tables, which only an engine that takes SQL
//   expressions answers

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


const QUERY = { table, measure, by, 'sort-by': sortBy, limit, format, title, where, 'date-column': dateColumn, time, compare };
QUERY.download = download;
const CHART = { ...QUERY, height, select_tool: selectTool, normalized };
const SERIES_CHART = {
  ...CHART, measure: measures, format: seriesFormat, 'breakdown-by': breakdownBy, 'breakdown-limit': breakdownLimit, stacked, reference,
  'repeat-by': repeatBy,
  labels, axis, colors, annotations, tooltip,
};
const PIE_CHART = { ...CHART, labels, colors, tooltip };
const horizontal = { type: 'boolean', description: 'Horizontal bars: a ranking, the biggest values first.' };
const MEASURE_REQUIRED = [['measure']];

// The chart types of src/components/chart_types.js: the attributes of a query, without time series, comparison or
// stacking (a heatmap takes time back, with its own meaning)
const { time: _shapeTime, compare: _shapeCompare, ...SHAPE_QUERY } = QUERY;
const SHAPE_CHART = { ...SHAPE_QUERY, height };
// The bins come in their order, a thousand at most
const { 'sort-by': _histogramSort, 'sort-asc': _histogramSortAsc, limit: _histogramLimit, ...HISTOGRAM_ATTRIBUTES } = SHAPE_CHART;

const maxHeight = { type: 'css-length', description: 'The height from which the table scrolls, under a fixed header.' };

// A table draws the columns it declares: a time series has none
const { time: _time, ...TABLE_QUERY } = QUERY;
// A key figure has no time series; its title, its comparison and its format are its own
const { title: _title, compare: _compare, time: _valueTime, ...VALUE_QUERY } = QUERY;
// A value in a sentence: one row, no download
const { by: _valueBy, 'sort-by': _valueSort, limit: _valueLimit, download: _valueDownload, ...SENTENCE_QUERY } = VALUE_QUERY;
// Shared by <score-card> and <bi-value>
const valueCompare = { type: 'enum', values: COMPARISONS, open: true, description: 'The change against a period, as compare above, without a value too; with table, it needs a selected period and a date column.' };
const compareLabel = { type: 'text', description: 'A short text after the change: compare-label="vs last year".' };
// Shared by <score-card>, <bi-value> and <data-table>: how the change of their measures reads
const variation = { type: 'enum', values: VARIATIONS, description: 'How the change reads: ratio (+6.7%, default), or absolute, in the unit of the measure: +2.0 pts for a pct, +3 for a count.' };
const good = { type: 'enum', values: ['up', 'down', 'none'], description: 'Which change is good news, in green: up (default), down for a cost or a churn rate, none for no colour.' };

const DATA_TABLE = {
  ...TABLE_QUERY,
  by: { type: 'dimensions', mistakes: BY_MISTAKES, description: 'One or several dimensions: by="country, channel". A click on a row filters on the first.' },
  measure: measures,
  attributes: { type: 'dimensions', description: 'Columns that describe a dimension: attributes="city, manager".' },
  format: tableFormat,
  'max-height': maxHeight,
  variation,
  totals: { type: 'boolean', description: 'A total row, computed by the engine on everything the table covers, not on the rows loaded. With breakdown-by, a Total column too.' },
  'breakdown-by': { type: 'dimension', description: 'A dimension in columns: a group of columns per value, a column per measure in each.' },
  'breakdown-limit': { type: 'integer', description: 'With breakdown-by: how many values to show in columns, the biggest first with table (12).' },
  subtotals: { type: 'boolean', description: 'With two dimensions or more in by: a subtotal row, computed by the engine, before each group, which opens and closes. With totals, the total row too.' },
  search: { type: 'boolean', description: 'A search box above the table. It filters the rows loaded, on the text of their cells.' },
  'page-size': { type: 'integer', description: 'The rows loaded are shown by pages of this size, with previous and next buttons.' },
  sparkline: { type: 'enum', values: GRANULARITIES, description: 'The grain of the sparkline columns of format, as time (without a value: the date_granularity option, else month).' },
  link: { type: 'text', description: 'A link per row: link="https://shop.example.com/stores/{store}". Each {column} is the value of the row; the first column named shows it. http, https or relative only. In a sandboxed dashboard, only if the Host allows the address.' },
};

const PERIOD_FILTER = {
  presets: { type: 'text', description: 'Among all, today, yesterday, <N>d, <N>m (the last N days or months), wtd, mtd, qtd, ytd (to date), last_week, last_month, last_quarter, last_year; a label after a colon: presets="last_month:Previous month, ytd". Without a label, it is written in the language of the page.' },
  max: { type: 'text', description: 'The last day of the presets, when it is not today: YYYY-MM-DD.' },
  default: { type: 'text', description: 'The period at start: a preset, or two dates separated by a comma.' },
  required: { type: 'boolean', description: 'The components wait for a period: a message asks for one.' },
};

// The types of <value-filter> that offer values (not a range or a text)
const LIST_TYPES = ['select', 'segmented', 'toggle'];

// The attributes <value-filter> and <option-filter> share
const filterType = { type: 'enum', values: ['select', 'segmented', 'toggle'], description: 'A list (default), buttons or a checkbox.' };
const filterLabel = { type: 'text', description: 'The text before the control. label="" for none.' };


// The outputs (src/outputs/): tags at the end of the page that draw nothing, and say what to send where. Their
// attributes are shared: one line each in the reference, under "Outputs".
const include = { type: 'text', description: 'What the output takes: selectors separated by commas (a tag, #id, .class, [attr], and descendants: "#detail bar-chart"), in the order of the page. Without it, the whole page.' };
const outputTitle = { type: 'text', description: 'The heading of the card or mail, the name of the file: the first <h1> by default.' };
const outputLink = { type: 'url', description: 'The https address of "Open the dashboard". No button without it (the render may give it).' };
const maxRows = { type: 'integer', description: 'The rows of each <data-table> (email 25, Teams 10, Slack 20, Google Chat 10 by default).' };
const outputLang = { type: 'text', description: 'The language of its texts and formats (en, fr): the lang of the page by default.' };
const timezone = { type: 'text', description: 'The IANA time zone of today, of the period and of "Data at" (UTC by default).' };
const fileName = { type: 'text', description: 'The name of the file, without extension: the title by default.' };
const OUTPUT = { include, title: outputTitle, link: outputLink, 'max-rows': maxRows, lang: outputLang, timezone };


export const MANIFEST = {
  // Attributes every tag accepts, whatever its list says
  patterns: {
    'param-*': 'Anything else the server understands: param-scope="like_for_like" travels as params.scope in the query.',
  },
  tags: {
    'bar-chart': {
      kind: 'chart',
      summary: 'Compares a measure across the values of a dimension.',
      example: '<bar-chart measure="revenue, margin_rate" by="region" format="revenue:eur, margin_rate:pct:line:right" sort-by="revenue desc" limit="10"></bar-chart>',
      requires: MEASURE_REQUIRED,
      attributes: { ...SERIES_CHART, horizontal },
    },
    'line-chart': {
      kind: 'chart',
      summary: 'A trend over time.',
      example: '<line-chart measure="revenue" time="month" compare="year" reference="100000:Target"></line-chart>',
      requires: MEASURE_REQUIRED,
      attributes: { ...SERIES_CHART },
    },
    'area-chart': {
      kind: 'chart',
      summary: 'A line chart whose series are filled: volumes over time, and with stacked their sum or their shares.',
      example: '<area-chart measure="revenue" time="month" breakdown-by="channel" stacked="percent"></area-chart>',
      requires: MEASURE_REQUIRED,
      attributes: { ...SERIES_CHART },
    },
    'pie-chart': {
      kind: 'chart',
      summary: 'The share of each value of a dimension.',
      example: '<pie-chart measure="revenue" by="channel"></pie-chart>',
      requires: MEASURE_REQUIRED,
      attributes: { ...PIE_CHART },
    },
    'doughnut-chart': {
      kind: 'chart',
      summary: 'A pie chart with a hole.',
      example: '<doughnut-chart measure="revenue" by="channel"></doughnut-chart>',
      requires: MEASURE_REQUIRED,
      attributes: { ...PIE_CHART },
    },
    'scatter-chart': {
      kind: 'chart',
      summary: 'One point per value of by, placed by two measures, X then Y. 2000 points at most, unless limit says otherwise.',
      example: '<scatter-chart measure="revenue, margin_rate" by="store" size="orders" color="region"></scatter-chart>',
      requires: [['by'], ['measure']],
      attributes: {
        ...SHAPE_CHART,
        measure: measures,
        size: { type: 'measure', description: 'A third measure: the area of each point.' },
        color: { type: 'dimension', description: 'A column that describes by (the region of a store): one color per value, with a legend.' },
      },
    },
    'histogram-chart': {
      kind: 'chart',
      summary: 'How the values of a number spread: one bar per bin, its rows counted (or a measure). The engine computes the bins.',
      example: '<histogram-chart table="orders" by="revenue" bins="20"></histogram-chart>',
      semanticExample: '<histogram-chart measure="orders" by="order_amount" bin-width="50"></histogram-chart>',
      requires: [['by']],
      attributes: {
        ...HISTOGRAM_ATTRIBUTES,
        by: { type: 'dimension', mistakes: BY_MISTAKES, description: 'The number to cut into bins: an amount, a duration.' },
        measure: { ...measure, description: 'What each bar shows: count(*) by default with table; without table, required: a measure that counts, such as orders.' },
        bins: { type: 'integer', only: 'table', description: 'About how many bins (20): the width is a round number read from the bounds of by.' },
        'bin-width': { type: 'text', description: 'The width of each bin: bin-width="50". Required without table.' },
      },
    },
    'heatmap-chart': {
      kind: 'chart',
      summary: 'A measure for each pair of values of two dimensions, as shades of a color.',
      example: '<heatmap-chart by="weekday, hour" measure="orders"></heatmap-chart>',
      requires: [['by'], ['measure']],
      attributes: {
        ...SHAPE_CHART,
        by: { type: 'dimensions', mistakes: BY_MISTAKES, description: 'Two dimensions, X then Y: by="weekday, hour". Or one, with time: by="store" time="month". A click filters on the first.' },
        time: { type: 'enum', values: GRANULARITIES, description: 'With one dimension in by: time on X, the values of by on Y.' },
      },
    },
    'funnel-chart': {
      kind: 'chart',
      summary: 'The steps of a process, each with its share of the first: one measure per step, or one measure by a dimension (biggest first, or in the order of sort-by).',
      example: '<funnel-chart measure="visits, carts, orders"></funnel-chart>',
      requires: MEASURE_REQUIRED,
      attributes: { ...SHAPE_CHART, measure: measures },
    },
    'waterfall-chart': {
      kind: 'chart',
      summary: 'A bridge: a start, then changes up and down, and their total. Or one change per value of by, in its order.',
      example: '<waterfall-chart measure="revenue_2025, price_effect, volume_effect" total="Revenue 2026"></waterfall-chart>',
      requires: MEASURE_REQUIRED,
      attributes: {
        ...SHAPE_CHART,
        measure: measures,
        total: { type: 'text', description: 'A last bar with the sum: total alone, or total="Revenue 2026" to name it.' },
      },
    },
    'score-card': {
      kind: 'value',
      summary: 'A key figure with its title and, on demand, its variation, its trend and its progress to a target.',
      example: '<score-card measure="revenue" compare="year" compare-label="vs last year" sparkline="month" target="1200000:Budget"></score-card>',
      requires: MEASURE_REQUIRED,
      attributes: {
        ...VALUE_QUERY,
        title,
        format: valueFormat,
        compare: valueCompare,
        'compare-label': compareLabel,
        variation,
        good,
        sparkline: { type: 'enum', values: GRANULARITIES, description: 'A small line under the value, per grain as time (without a value: the date_granularity option, else month).' },
        target: { type: 'text', description: 'A number to reach, and its name after a colon: target="1200000:Budget". A progress bar and "82% of Budget" under the value.' },
      },
    },
    'bi-value': {
      kind: 'value',
      summary: 'A figure in a sentence: in <bi-markdown>, a <p>, a <li>, a heading or a cell. The value, its change, or both.',
      example: '<bi-value measure="revenue" format="eur" compare="year" compare-label="vs last year"></bi-value>',
      requires: MEASURE_REQUIRED,
      attributes: {
        ...SENTENCE_QUERY,
        format: valueFormat,
        compare: valueCompare,
        show: { type: 'enum', values: ['value', 'change', 'both', 'previous'], description: 'What it writes: the value (default), the change (+4.2% then compare-label), both (default with compare: "€851,204 (+4.2% vs last year)"), or the value of the period compared.' },
        'compare-label': compareLabel,
        variation,
        good,
      },
    },
    'data-table': {
      kind: 'table',
      summary: 'A table: dimensions, attributes, then measures. A click on a header sorts, a click on a row filters.',
      example: '<data-table by="store" measure="revenue, growth" format="revenue:eur:bar, growth:pct:delta" sort-by="revenue desc" limit="20"></data-table>',
      requires: [['measure', 'by', 'attributes']],
      attributes: { ...DATA_TABLE },
    },
    'period-filter': {
      kind: 'filter',
      summary: 'The period of the page: presets and two dates.',
      example: '<period-filter presets="all,30d,90d,365d,ytd" default="90d"></period-filter>',
      attributes: { ...PERIOD_FILTER },
    },
    'value-filter': {
      kind: 'filter',
      summary: 'A filter on the values of a dimension.',
      example: '<value-filter dimension="region" type="select" label="Region"></value-filter>',
      requires: [['dimension']],
      attributes: {
        dimension: { type: 'dimension', description: 'The dimension to filter on.' },
        type: { type: 'enum', values: ['select', 'segmented', 'toggle', 'range', 'text'], description: 'A list (default), buttons, a checkbox, from and to over a slider (numbers), or a text the values contain.' },
        choices: { type: 'text', types: LIST_TYPES, description: 'The values to offer: choices="Web, Store", or with labels choices="web:Online, store:In store". Without it, the values are read from the data.' },
        table: { type: 'table', description: 'Where to read the values (or the bounds of a range), with SQL expressions.' },
        measure: { type: 'measure', internal: true, description: 'A measure for servers that cannot list the values of a dimension without one.' },
        label: filterLabel,
        multiple: { type: 'boolean', types: LIST_TYPES, description: 'A list that takes several values.' },
        searchable: { type: 'boolean', types: LIST_TYPES, description: 'A list with a search field, for many values: type, then arrows and Enter.' },
        'depends-on': { type: 'dimensions', types: LIST_TYPES, description: 'The values offered follow the filters on these dimensions: depends-on="country". "*": every other filter and the period.' },
        value: { type: 'text', types: LIST_TYPES, description: 'For a toggle: the value it filters on.' },
        min: { type: 'text', types: ['range'], description: 'type="range": the lowest value. Without table, min and max are needed.' },
        max: { type: 'text', types: ['range'], description: 'type="range": the highest value.' },
        step: { type: 'text', types: ['range'], description: 'type="range": the step.' },
        format: { ...valueFormat, types: ['range'] },
        required: { type: 'boolean', description: 'The components wait for a value: a message asks for one. Not an access rule.' },
        default: { type: 'text', description: 'The selection at start: default="Web", default="Web, Store"; a range default="10, 100", a text default="dup".' },
      },
    },
    'option-filter': {
      kind: 'filter',
      summary: 'A switch for an option of the page: the time of the charts, the comparison, or a business option the server reads.',
      example: '<option-filter option="date_granularity" type="segmented" choices="week:Week, month:Month"></option-filter>',
      requires: [['option']],
      attributes: {
        option: { type: 'text', description: 'The option: date_granularity (what time and sparkline follow), period_comparison_method (what compare follows: year, month, previous), or a name the server reads.' },
        type: filterType,
        choices: { type: 'text', description: 'The values to offer: choices="week, month", or with labels choices="week:Week, month:Month". A toggle needs none: it gives true or false.' },
        label: filterLabel,
        default: { type: 'text', description: 'The value at start: default="month", default="true" for a toggle.' },
      },
    },
    'tab-group': {
      kind: 'layout',
      summary: 'Tabs: one <section> at a time, named by its first heading.',
      example: '<tab-group><section><h2>Sales</h2><bar-chart measure="revenue" by="region"></bar-chart></section><section><h2>Trend</h2>...</section></tab-group>',
      content: 'sections',
      attributes: {},
    },
    'bi-markdown': {
      kind: 'layout',
      summary: 'Commentary in Markdown, where a block goes: ## headings, paragraphs, **bold**, *italic*, [links](https://...), - and 1. lists, > quotes. Every figure is a <bi-value>, never typed. Write &lt; before a letter. No HTML, tables or images inside.',
      example: '<bi-markdown>\n## What happened\n\nRevenue reached **<bi-value measure="revenue" format="eur"></bi-value>**, <bi-value measure="revenue" compare="year" show="change" compare-label="vs last year"></bi-value>.\n\n- Orders: <bi-value measure="orders" compare="year"></bi-value>\n</bi-markdown>',
      content: 'markdown',
      attributes: {},
    },
    'bi-row': {
      kind: 'layout',
      css: true,
      summary: 'Side by side, stacked on a narrow screen. Elsewhere, the page lays the tags out in order: no CSS.',
      example: '<bi-row><line-chart measure="revenue"></line-chart><pie-chart measure="revenue" by="region"></pie-chart></bi-row>',
      attributes: {},
    },
    'bi-dashboard': {
      kind: 'layout',
      css: true,
      internal: true,
      summary: 'A page of your own: its children get the layout of a dashboard, as the <body> of a frame does.',
      example: '<bi-dashboard><h1>Sales</h1><score-card measure="revenue"></score-card></bi-dashboard>',
      attributes: {},
    },
    'url-state': {
      kind: 'filter',
      summary: 'A page of your own: keeps the filters, the period and the options in the address, so a view can be shared as a link. Renders nothing.',
      sandbox: 'ignored',
      example: '<url-state></url-state>',
      attributes: {
        prefix: { type: 'text', description: 'For several dashboards in one page: prefix="sales" gives ?sales.f.region=North.' },
        mode: { type: 'enum', values: ['query', 'hash'], description: 'query (default: ?f.region=North) or hash (#f.region=North), for a server that refuses parameters it does not know.' },
      },
    },
    'source-table': {
      kind: 'source',
      summary: 'Static page: a file queried in the browser, used as table="name"; with measures-file, its named measures too.',
      sandbox: 'refused',
      example: '<source-table name="orders" url="orders.parquet" date-column="date" measures-file="measures.json"></source-table>',
      requires: [['name']],
      attributes: {
        name: { type: 'text', description: 'The name components use in table="...".' },
        url: { type: 'url', description: 'A Parquet, CSV or JSON file, or an API that returns JSON.' },
        columns: { type: 'sql', description: 'The columns to keep or compute, as in an SQL select. * by default.' },
        'date-column': { type: 'sql', description: 'The column the period of the page applies to.' },
        format: { type: 'enum', values: ['parquet', 'csv', 'tsv', 'json'], description: 'Else guessed: extension, type, bytes.' },
        'measures-file': { type: 'url', description: 'A file of measures (JSON) for this table: components without table then ask for its measures and dimensions by name.' },
      },
    },
    'source-view': {
      kind: 'source',
      summary: 'Static page: an SQL query on the source tables, used as table="name".',
      sandboxSummary: 'A view: one SELECT on the tables of the database (joins, windows, CTEs), used as table="name". The server checks and runs it. Its numbers are not certified: use the measures when they answer the question.',
      sandbox: 'engine',
      example: '<source-view name="top_stores">select store, sum(revenue) as revenue from orders group by 1</source-view>',
      content: 'sql',
      requires: [['name']],
      attributes: {
        name: { type: 'text', description: 'The name components use in table="...".' },
        'date-column': { type: 'sql', description: 'The column the period of the page applies to.' },
      },
    },
    'source-api': {
      kind: 'source',
      summary: 'Your backend: the queries of the page go to this address, one POST per batch.',
      sandbox: 'refused',
      example: '<source-api url="/api/queries"></source-api>',
      requires: [['url']],
      attributes: {
        url: { type: 'url', description: 'Where the queries go, relative to the page.' },
        body: { type: 'json', description: 'A JSON object added to every request.' },
        credentials: { type: 'enum', values: ['same-origin', 'include', 'omit'], description: 'same-origin (default), or include for an API on another site.' },
      },
    },
    'source-cube': {
      kind: 'source',
      summary: 'Cube, called from the browser: the queries of the page go to its REST API, with a token for the viewer.',
      sandbox: 'refused',
      example: '<source-cube url="https://cube.example.com/cubejs-api/v1" token-url="/cube-token"></source-cube>',
      requires: [['url']],
      attributes: {
        url: { type: 'url', description: 'The REST API of Cube (.../cubejs-api/v1).' },
        'token-url': { type: 'url', description: 'An address of your backend that gives a token for the viewer, asked again before it expires.' },
        token: { type: 'text', description: 'A token written in the page: public data only.' },
        'time-dimension': { type: 'text', description: 'The Cube time dimension of time series, when Cube has several.' },
      },
    },
    'source-supabase': {
      kind: 'source',
      summary: 'Supabase, called from the browser with the session of the signed-in user: row-level security decides the rows.',
      sandbox: 'refused',
      example: '<source-supabase url="https://abcdefgh.supabase.co" anon-key="eyJ..."></source-supabase>',
      requires: [['url']],
      attributes: {
        url: { type: 'url', description: 'The project, https://<project>.supabase.co.' },
        'anon-key': { type: 'text', description: 'The anon (publishable) key of the project: public, sent as apikey.' },
        'token-url': { type: 'url', description: 'An address of your backend that gives the JWT of the user, without a supabase-js session.' },
        token: { type: 'text', description: 'A JWT written in the page: tests and demos only.' },
        'storage-key': { type: 'text', description: 'Where supabase-js keeps the session: sb-<project>-auth-token by default.' },
        'rest-path': { type: 'text', description: 'The path of the REST API: /rest/v1 by default, "" for a PostgREST served at the url itself.' },
      },
    },
    'bar-chart-grid': {
      kind: 'explore',
      summary: 'One bar chart per dimension, to explore a table.',
      example: '<bar-chart-grid table="orders" measure="count(*)" by="channel, country" horizontal limit="8"></bar-chart-grid>',
      semanticExample: '<bar-chart-grid measure="orders" by="channel, country" horizontal limit="8"></bar-chart-grid>',
      requires: [['measure']],
      attributes: {
        table,
        measure,
        by: { type: 'dimensions', mistakes: BY_MISTAKES, description: 'The dimensions, one chart each. With table and without by: every text column.' },
        time: { type: 'enum', list: true, values: GRANULARITIES, description: 'One line chart per grain: time="month", or time="week, month". With table, on the date column.' },
        'sort-by': sortBy,
        limit,
        horizontal,
        format,
        title,
        where,
        'date-column': dateColumn,
        compare,
      },
    },
    'measures-explorer': {
      kind: 'explore',
      summary: 'Explores every measure by every dimension: key figures and their trend, a leaderboard per dimension with changes and shares, the table of a dimension, a measure over time. A click filters the page.',
      example: '<measures-explorer measure="revenue, orders, avg_order_value" by="country, channel, category" compare="previous"></measures-explorer>',
      attributes: {
        table,
        measure: { ...measures, description: 'Several measures; without it, every one the engine declares (count(*) with table).' },
        by: { type: 'dimensions', mistakes: BY_MISTAKES, description: 'A leaderboard per dimension; without it, every one the engine declares (the text columns with table).' },
        time: { ...time, description: 'The grain of the time series (without a value: the date_granularity option; absent: from the period).' },
        compare: { type: 'enum', values: COMPARISONS, open: true, description: 'The comparison shown at start, as compare above; the toolbar switches it.' },
        limit: { ...limit, description: 'The values of each leaderboard (7).' },
        format,
        title,
        where,
        'date-column': dateColumn,
      },
    },
    'tables-list': {
      kind: 'explore',
      summary: 'Static page: the tables of the page.',
      only: 'table',
      example: '<tables-list></tables-list>',
      attributes: { title, format: tableFormat, 'max-height': maxHeight },
    },
    'table-columns': {
      kind: 'explore',
      summary: 'Static page: the columns of a table and their types.',
      only: 'table',
      example: '<table-columns table="orders"></table-columns>',
      requires: [['table']],
      attributes: { table, title, format: tableFormat, 'max-height': maxHeight },
    },
    'output-email': {
      kind: 'output',
      summary: 'An email: key figures and tables as text, charts as images, files of other outputs attached.',
      example: '<output-email include="#kpis, #trend" subject="Weekly sales · {period}" attach="#data"></output-email>',
      attributes: {
        ...OUTPUT,
        subject: { type: 'text', description: 'The subject: the title by default. {period}, {as_of} and {title} are replaced; never a figure.' },
        preheader: { type: 'text', description: 'The text a mailbox shows after the subject: the selection by default.' },
        attach: { type: 'text', description: 'The #ids of <output-xlsx> and <output-png> to attach: attach="#data, #chart".' },
      },
    },
    'output-teams': {
      kind: 'output',
      summary: 'A Microsoft Teams card (Adaptive Card 1.5), with the charts Teams draws.',
      example: '<output-teams include="#kpis, #countries"></output-teams>',
      attributes: { ...OUTPUT },
    },
    'output-slack': {
      kind: 'output',
      summary: 'A Slack message for a bot (Block Kit), with the charts and tables Slack draws.',
      example: '<output-slack include="#kpis, #countries"></output-slack>',
      attributes: { ...OUTPUT, text: { type: 'text', description: 'The notification text: the title and the first key figure by default.' } },
    },
    'output-google-chat': {
      kind: 'output',
      summary: 'A Google Chat card: key figures, charts as text bars, tables as grids.',
      example: '<output-google-chat include="#kpis, #countries"></output-google-chat>',
      attributes: { ...OUTPUT },
    },
    'output-xlsx': {
      kind: 'output',
      summary: 'An Excel file: a sheet per chart or table (every row), key figures, and an About sheet.',
      example: '<output-xlsx id="data" include="#countries, #detail" file-name="weekly-sales"></output-xlsx>',
      attributes: { ...OUTPUT, 'file-name': fileName },
    },
    'output-png': {
      kind: 'output',
      summary: 'A PNG image per chart.',
      example: '<output-png id="chart" include="#countries" width="1200"></output-png>',
      attributes: { ...OUTPUT, 'file-name': fileName, width: { type: 'integer', description: 'The width of the image in pixels, 300 to 2000 (1200).' } },
    },
  },
};


const KINDS = [
  ['chart', 'Charts'],
  ['value', 'Key figures'],
  ['table', 'Tables'],
  ['filter', 'Filters'],
  ['layout', 'Layout'],
  ['source', 'Data sources'],
  ['explore', 'Explore a table'],
  ['output', 'Outputs'],
];

// The words of the Outputs group, before its tags
const OUTPUTS_INTRO = 'One page, several outputs: the content first, ids on what an output takes, then one output tag per channel at the end of the page. They draw nothing in the dashboard. Filters are frozen at their default. for="xlsx" (or dashboard, email, teams, slack, google_chat, png, an output #id) on any element keeps it to those outputs. In subject, title, text and file-name, {period}, {as_of} and {title} are replaced: never write a figure there.';

const shown = (item) => !item.internal;

// What an engine takes, from its capabilities (src/capabilities.js): SQL expressions (table="..."), named measures,
// and sources of the page (an engine that answered its capabilities is connected already). Everything without
// capabilities: an engine that does not say.
// `views`: the engine takes <source-view> (src/capabilities.js): { dialect, tables } of its capabilities.
function accepted(capabilities, setup) {
  const modes = Array.isArray(capabilities?.modes) ? capabilities.modes : null;
  const views = capabilities?.views && typeof capabilities.views === 'object' ? capabilities.views : null;
  return { table: !modes || modes.includes('table'), semantic: !modes || modes.includes('semantic'), sources: !modes, sandbox: setup === 'sandbox', views };
}

// A tag the engine says it takes in a sandbox, or with its own sources: <source-view> with `views`
const viewsTaken = (item, engine) => item.sandbox === 'engine' && Boolean(engine.views);

// An attribute the engine takes: nothing that is SQL without the table mode, nothing only for named measures
// without the semantic mode, nothing a sandboxed frame refuses or ignores
function takes(attribute, engine) {
  if (engine.sandbox && attribute.sandbox && !viewsTaken(attribute, engine)) {
    return false;
  }
  if (!engine.table && (attribute.only === 'table' || attribute.type === 'table' || attribute.type === 'sql')) {
    return false;
  }
  return engine.semantic || attribute.only !== 'semantic';
}

function describe(name, attribute, engine = accepted(null)) {
  const values = attribute.type === 'enum' ? ` (${attribute.values.join(' | ')})` : '';
  // With one mode only, the other is never written: no need to say which one the attribute works with
  const both = engine.table && engine.semantic;
  const only = !both ? '' : attribute.only === 'table' ? ' Only with table.' : attribute.only === 'semantic' ? ' Only without table.' : '';
  return `- ${name}${values}: ${attribute.description}${only}`;
}

// The SQL of a view, as the engine says it: its dialect, and the tables a view may read (their names only: what
// they hold is for the application to tell the model)
function viewsText(views) {
  const tables = views.tables && typeof views.tables === 'object' ? Object.keys(views.tables) : [];
  const dialect = typeof views.dialect === 'string' && views.dialect ? ` Write it in ${views.dialect} SQL.` : '';
  return `${dialect}${tables.length ? ` It reads ${tables.join(', ')}.` : ''}`;
}

// What measure and by are, in the words of the modes the engine takes
function modesText(engine) {
  if (engine.semantic && !engine.table) {
    return 'measure and by are names the server knows.';
  }
  if (engine.table && !engine.semantic) {
    return 'measure and by are SQL expressions on the table named by table="...".';
  }
  return 'Without table, measure and by are names the server knows. With table="...", they are SQL expressions.';
}

// The manifest as a short text for the system prompt of a model: the attributes shared by several tags
// once, then one example per tag with the attributes of its own.
// - capabilities: what the engine answered to { mode: 'capabilities' }. A model is never told about what its engine
//   refuses: with named measures only, no table, where, date-column, bins, <tables-list> or <table-columns>. The
//   engine is connected, so no source either. Without (null), the whole grammar.
// - setup: 'sandbox' for a dashboard in a sandboxed frame (embedDashboard, a Host): no source, no where, and no
//   <url-state>, as the app keeps the selection in its address (readUrlState, writeUrlState)
// - version: written in the title
export function componentsReference(manifest = MANIFEST, { version, capabilities = null, setup, outputs = true } = {}) {
  const engine = accepted(capabilities, setup);
  const tags = Object.entries(manifest.tags)
    .filter(([, tag]) => shown(tag) && takes(tag, engine) && (engine.sources || tag.kind !== 'source' || viewsTaken(tag, engine)) && (outputs || tag.kind !== 'output'))
    .map(([name, tag]) => [name, { ...tag, attributes: Object.fromEntries(Object.entries(tag.attributes).filter(([, attribute]) => shown(attribute) && takes(attribute, engine))) }])
    // A tag whose required attributes are all refused (<table-columns> needs table) is refused too
    .filter(([, tag]) => (tag.requires || []).every((group) => group.some((attribute) => attribute in tag.attributes)));
  // An attribute is "shared" when three tags or more describe it the same way. Compared by the line it
  // prints, not by object: the manifest read from dist/bi-components.manifest.json gives the same text, and
  // what the reference does not show (mistakes) does not make two definitions differ.
  const keyOf = (name, attribute) => describe(name, attribute, engine);
  const uses = new Map();
  // (the attributes of the output tags are shared among them only: printed once, under Outputs)
  for (const [, tag] of tags.filter(([, one]) => one.kind !== 'output')) {
    for (const [name, attribute] of Object.entries(tag.attributes)) {
      if (shown(attribute)) {
        const key = keyOf(name, attribute);
        uses.set(key, { name, attribute, count: (uses.get(key)?.count || 0) + 1 });
      }
    }
  }
  const shared = Array.from(uses.values()).filter(({ count }) => count >= 3).map(({ name, attribute }) => [attribute, { name }]);
  const sharedKeys = new Set(shared.map(([attribute, { name }]) => keyOf(name, attribute)));

  const lines = [
    `# BI Components${version ? ` ${version}` : ''}: tags and attributes`,
    '',
    'A dashboard is HTML with these tags. Close every tag: <bar-chart ...></bar-chart>, never <bar-chart ... />.',
    `${modesText(engine)} Clicking a bar, a point, a slice or a table row filters the other components: nothing to code.`,
    '',
    '## Shared attributes',
    '',
    ...shared.map(([attribute, { name }]) => describe(name, attribute, engine)),
    ...Object.entries(manifest.patterns || {}).map(([name, description]) => `- ${name}: ${description}`),
  ];
  // A list of shared attributes already printed for another tag is named after that tag: "as <bar-chart>"
  const printed = new Map();
  // The line of each attribute printed, and the tag it was printed for
  const described = new Map();
  for (const [kind, heading] of KINDS) {
    const group = tags.filter(([, tag]) => tag.kind === kind);
    if (!group.length) {
      continue;
    }
    lines.push('', `## ${heading}`);
    if (kind === 'output') {
      // Every output tag takes the same attributes: once, then each tag with its own
      const common = Object.entries(group[0][1].attributes).filter(([attribute, definition]) => shown(definition) && group.every(([, tag]) => tag.attributes[attribute] && keyOf(attribute, tag.attributes[attribute]) === keyOf(attribute, definition)));
      lines.push('', OUTPUTS_INTRO, 'Every output tag takes:', ...common.map(([attribute, definition]) => describe(attribute, definition, engine)));
      for (const [name, tag] of group) {
        lines.push('', tag.example, `<${name}>: ${tag.summary}`, ...Object.entries(tag.attributes).filter(([attribute, definition]) => shown(definition) && !common.some(([other]) => other === attribute)).map(([attribute, definition]) => describe(attribute, definition, engine)));
      }
      continue;
    }
    for (const [name, tag] of group) {
      const isShared = ([attribute, definition]) => sharedKeys.has(keyOf(attribute, definition));
      const own = Object.entries(tag.attributes).filter((entry) => shown(entry[1]) && !isShared(entry));
      const common = Object.entries(tag.attributes).filter((entry) => shown(entry[1]) && isShared(entry)).map(([attribute]) => attribute);
      const summary = viewsTaken(tag, engine) && tag.sandboxSummary ? `${tag.sandboxSummary}${viewsText(engine.views)}` : tag.summary;
      lines.push('', !engine.table && tag.semanticExample ? tag.semanticExample : tag.example, `<${name}>: ${summary}`);
      if (common.length) {
        // The list, or what it lacks of the shared attributes when that is shorter: "all except max-height"
        const missing = shared.map(([, { name: attribute }]) => attribute).filter((attribute) => !common.includes(attribute));
        const list = missing.length && missing.join(', ').length + 'all except '.length < common.join(', ').length ? `all except ${missing.join(', ')}` : common.join(', ');
        lines.push(`Shared attributes: ${printed.has(list) ? `as <${printed.get(list)}>` : list}.`);
        if (!printed.has(list)) {
          printed.set(list, name);
        }
      }
      // An attribute described the same way on a tag printed before: named after that tag, not printed twice
      const same = new Map();
      for (const [attribute, definition] of own) {
        const line = describe(attribute, definition, engine);
        if (described.has(line)) {
          same.set(described.get(line), [...(same.get(described.get(line)) || []), attribute]);
        }
        else {
          described.set(line, name);
          lines.push(line);
        }
      }
      lines.push(...Array.from(same, ([other, attributes]) => `- ${attributes.join(', ')}: as <${other}>.`));
    }
  }
  return `${lines.join('\n')}\n`;
}
