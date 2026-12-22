var __defProp = Object.defineProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

// src/manifest.js
import { LIBRARY, VALUE_LIBRARY, valueFormat } from "../../src/attributes.js";
import { definitionOf, definitions, onDefine, reservePrefixes } from "../../src/registry.js";
import "../../src/definition_check.js";
import { readBundle } from "../../src/bundle.js";

// src/components/bar-chart/index.js
import { defineBuiltin } from "../../src/registry.js";
import { horizontal } from "../../src/attributes.js";
import { splitList } from "../../src/query_spec.js";
import { DROPS, FILES, SERIES, drawnMeasures, withTooltip } from "../../src/components/series_charts.js";
var bar_chart_default = defineBuiltin({
  tag: "bar-chart",
  type: "echarts",
  summary: "Compares a measure across the values of a dimension.",
  example: '<bar-chart measure="revenue, margin_rate" by="region" format="revenue:eur, margin_rate:pct:line:right" sort-by="revenue desc" limit="10"></bar-chart>',
  attributes: { ...SERIES, horizontal },
  describe: { name: { en: "Bar chart", fr: "Graphique en barres" }, total: true, measures: drawnMeasures("bar") },
  query: {
    // Horizontal bars are rankings: biggest values first (with several measures, of the first one); otherwise the
    // order of the dimension (time, categories A -> Z)
    sort: (attrs) => attrs.horizontal !== void 0 && attrs.horizontal !== null && attrs.horizontal !== "false" ? { sort_by: splitList(attrs.measure)[0], sort_ascending: false } : { sort_by: attrs.by || null, sort_ascending: true },
    spec: withTooltip
  },
  outputs: {
    verdicts: {
      ...FILES,
      teams: { simplified: [
        { if: ["horizontal", "breakdown-by", "!stacked"], reason: "is drawn with stacked bars in Teams (no horizontal grouped bars)" },
        { if: "compare", reason: "draws its comparison as a second series in Teams" },
        DROPS
      ] },
      slack: { simplified: [{ if: "horizontal", reason: "is drawn with vertical bars in Slack (its charts have no orientation)" }, DROPS] },
      google_chat: { simplified: "is drawn as text bars in Google Chat, 10 at most" }
    },
    shape: "bars"
    // The block of its shape (src/outputs/content.js): in the outputs only
  }
  // What draws it, in the page only: the option of a chart of series, and what it cannot draw, checked before the query
});

// src/components/line-chart/index.js
import { defineBuiltin as defineBuiltin2 } from "../../src/registry.js";
import { DROPS as DROPS2, FILES as FILES2, SERIES as SERIES2, SPARKLINE, byOrder, drawnMeasures as drawnMeasures2, withTooltip as withTooltip2 } from "../../src/components/series_charts.js";
var line_chart_default = defineBuiltin2({
  tag: "line-chart",
  type: "echarts",
  summary: "A trend over time.",
  example: '<line-chart measure="revenue" time="month" compare="year" reference="100000:Target"></line-chart>',
  attributes: SERIES2,
  describe: { name: { en: "Line chart", fr: "Graphique en courbes" }, measures: drawnMeasures2("line") },
  query: {
    sort: byOrder,
    spec: withTooltip2
  },
  outputs: {
    verdicts: { ...FILES2, teams: { simplified: [DROPS2] }, slack: { simplified: [DROPS2] }, google_chat: SPARKLINE },
    shape: "lines"
    // The block of its shape (src/outputs/content.js): in the outputs only
  }
  // What draws it, in the page only: the option of a chart of series, and what it cannot draw, checked before the query
});

// src/components/area-chart/index.js
import { defineBuiltin as defineBuiltin3 } from "../../src/registry.js";
import { DROPS as DROPS3, FILES as FILES3, SERIES as SERIES3, SPARKLINE as SPARKLINE2, byOrder as byOrder2, drawnMeasures as drawnMeasures3, withTooltip as withTooltip3 } from "../../src/components/series_charts.js";
var area_chart_default = defineBuiltin3({
  tag: "area-chart",
  type: "echarts",
  summary: "A line chart whose series are filled: volumes over time, and with stacked their sum or their shares.",
  example: '<area-chart measure="revenue" time="month" breakdown-by="channel" stacked="percent"></area-chart>',
  attributes: SERIES3,
  describe: { name: { en: "Area chart", fr: "Graphique en aires" }, measures: drawnMeasures3("area") },
  query: {
    sort: byOrder2,
    spec: withTooltip3
  },
  outputs: {
    verdicts: { ...FILES3, teams: { simplified: ["is drawn as a line in Teams (no filled areas)", DROPS3] }, slack: { simplified: [DROPS3] }, google_chat: SPARKLINE2 },
    shape: "areas"
    // The block of its shape (src/outputs/content.js): in the outputs only
  }
  // What draws it, in the page only: the option of a chart of series, and what it cannot draw, checked before the query
});

// src/components/pie-chart/index.js
import { defineBuiltin as defineBuiltin4 } from "../../src/registry.js";
import { FILES as FILES4, PIE, SHARES, drawnMeasures as drawnMeasures4, withTooltip as withTooltip4 } from "../../src/components/series_charts.js";
var pie_chart_default = defineBuiltin4({
  tag: "pie-chart",
  type: "echarts",
  summary: "The share of each value of a dimension.",
  example: '<pie-chart measure="revenue" by="channel"></pie-chart>',
  attributes: PIE,
  describe: { name: { en: "Pie chart", fr: "Graphique en secteurs" }, total: true, measures: drawnMeasures4("pie") },
  query: {
    // The biggest slices first
    sort: (attrs) => ({ sort_by: attrs.measure, sort_ascending: false }),
    spec: withTooltip4
  },
  outputs: {
    verdicts: { ...FILES4, teams: "pass", slack: "pass", google_chat: SHARES },
    shape: "pie"
    // The block of its shape (src/outputs/content.js): in the outputs only
  }
  // What draws it, in the page only: the option of a chart of series, and what it cannot draw, checked before the query
});

// src/components/doughnut-chart/index.js
import { defineBuiltin as defineBuiltin5 } from "../../src/registry.js";
import { FILES as FILES5, PIE as PIE2, SHARES as SHARES2, byOrder as byOrder3, drawnMeasures as drawnMeasures5, withTooltip as withTooltip5 } from "../../src/components/series_charts.js";
var doughnut_chart_default = defineBuiltin5({
  tag: "doughnut-chart",
  type: "echarts",
  summary: "A pie chart with a hole.",
  example: '<doughnut-chart measure="revenue" by="channel"></doughnut-chart>',
  attributes: PIE2,
  describe: { name: { en: "Doughnut chart", fr: "Graphique en anneau" }, total: true, measures: drawnMeasures5("doughnut") },
  query: {
    sort: byOrder3,
    spec: withTooltip5
  },
  outputs: {
    verdicts: { ...FILES5, teams: "pass", slack: { simplified: "is drawn as a pie in Slack" }, google_chat: SHARES2 },
    shape: "doughnut"
    // The block of its shape (src/outputs/content.js): in the outputs only
  }
  // What draws it, in the page only: the option of a chart of series, and what it cannot draw, checked before the query
});

// src/components/scatter-chart/index.js
import { defineBuiltin as defineBuiltin6 } from "../../src/registry.js";
import { splitList as splitList2 } from "../../src/query_spec.js";
import { SCATTER_LIMIT } from "../../src/components/chart_shapes.js";
var cannot = { refused: "cannot be drawn in {channel}: take it out of include, or use a data-table" };
var scatter_chart_default = defineBuiltin6({
  tag: "scatter-chart",
  type: "echarts",
  summary: "One point per value of by, placed by two measures, X then Y. 2000 points at most, unless limit says otherwise.",
  example: '<scatter-chart measure="revenue, margin_rate" by="store" size="orders" color="region"></scatter-chart>',
  attributes: {
    table: {},
    measures: { required: true },
    by: { required: true },
    size: { type: "measure", description: "A third measure: the area of each point." },
    color: { type: "dimension", description: "A column that describes by (the region of a store): one color per value, with a legend." }
  },
  describe: { name: { en: "Scatter chart", fr: "Nuage de points" } },
  check: [
    { if: { measure: ["count>0", "count!=2"] }, code: "several-measures", message: '<scatter-chart> takes two measures, X then Y: measure="revenue, margin_rate". A third one goes in size="...", the area of the points.' }
  ],
  query: {
    // The points kept under limit are the biggest on X
    sort: (attrs) => ({ sort_by: splitList2(attrs.measure)[0] || null, sort_ascending: false }),
    // X, Y, then the size; the color describes by, as the attributes of a <data-table>
    spec(spec, attrs) {
      const size = (attrs.size || "").trim();
      const color = (attrs.color || "").trim();
      const attributes = [...spec.attributes || [], ...color ? [color] : []];
      return {
        ...spec,
        measures: [...spec.measures, ...size ? [size] : []],
        attributes: spec.mode === "semantic" && !attributes.length ? null : attributes,
        limit: spec.limit ?? SCATTER_LIMIT
      };
    }
  },
  outputs: {
    verdicts: { email: "pass", xlsx: "pass", png: "pass", teams: cannot, slack: cannot, google_chat: cannot },
    shape: "points"
    // The block of its shape (src/outputs/content.js): in the outputs only
  }
  // What draws it, in the page only
});

// src/components/histogram-chart/index.js
import { defineBuiltin as defineBuiltin7 } from "../../src/registry.js";
import { HISTOGRAM_LIMIT } from "../../src/components/chart_shapes.js";
var present = (value) => value !== void 0 && value !== null;
var histogram_chart_default = defineBuiltin7({
  tag: "histogram-chart",
  type: "echarts",
  summary: "How the values of a number spread: one bar per bin, its rows counted (or a measure). The engine computes the bins.",
  example: '<histogram-chart table="orders" by="revenue" bins="20"></histogram-chart>',
  semanticExample: '<histogram-chart measure="orders" by="order_amount" bin-width="50"></histogram-chart>',
  attributes: {
    table: {},
    measure: { description: "What each bar shows: count(*) by default with table; without table, required: a measure that counts, such as orders." },
    by: { required: true, description: "The number to cut into bins: an amount, a duration." },
    bins: { type: "integer", only: "table", description: "About how many bins (20): the width is a round number read from the bounds of by." },
    "bin-width": { type: "text", description: 'The width of each bin: bin-width="50". Required without table.' },
    // (the bins come in their order, a thousand at most)
    "sort-by": false,
    limit: false
  },
  describe: { name: { en: "Histogram", fr: "Histogramme" } },
  check: [
    { if: { "bin-width": ["written", "not number>0"] }, code: "invalid-value", message: 'bin-width takes a number above 0: bin-width="50".' },
    { if: [{ bins: ["written", "not integer"] }, { bins: "number<1" }, { bins: `number>${HISTOGRAM_LIMIT}` }], code: "invalid-value", message: `bins takes a whole number of bins, from 1 to ${HISTOGRAM_LIMIT}: bins="20".` },
    { if: { table: "count=0", "bin-width": "absent" }, code: "missing-attribute", message: '<histogram-chart> without table needs bin-width="...": the width cannot be read from the bounds of a named dimension.' },
    { if: { table: "count=0", measure: "count=0" }, code: "missing-attribute", message: '<histogram-chart> without table needs a measure: measure="orders".' }
  ],
  query: {
    // bins="20" with table: the width is read from the bounds of by first, with the filters of the chart
    sort: (attrs) => ({ sort_by: attrs.by || null, sort_ascending: true }),
    // One dimension, cut into bins by the engine (`bins` of the query), and one measure: count(*) with table.
    // Without bin-width the width comes from the bounds of the dimension (boundsQuery): the page adds it later.
    spec(spec, attrs) {
      const by = spec.dimensions[0];
      const width = present(attrs["bin-width"]) ? Number(attrs["bin-width"]) : null;
      return {
        ...spec,
        measures: spec.measures.length ? spec.measures.slice(0, 1) : spec.mode === "table" ? ["count(*)"] : [],
        dimensions: by ? [by] : spec.dimensions,
        ...by && width > 0 ? { bins: { [by]: width } } : {},
        sort_by: by || null,
        sort_ascending: true,
        limit: HISTOGRAM_LIMIT
      };
    }
  },
  outputs: {
    verdicts: {
      email: "pass",
      xlsx: "pass",
      png: "pass",
      teams: { simplified: "is drawn as vertical bars in Teams, its bins as categories" },
      slack: { simplified: "is drawn as bars in Slack, its bins as categories (20 at most)" },
      google_chat: { simplified: "is drawn as text bars in Google Chat, 10 at most" }
    },
    // A static output asks its bins once: with table, it cannot read the bounds of by first
    problems: [{ needs: "bin-width", if: "table", reason: "needs bin-width in {channel}: a static output asks its bins once, without reading the bounds first" }],
    shape: "bins"
    // The block of its shape (src/outputs/content.js), from its answer: in the outputs only
  }
  // What draws it, in the page only
  // A click on a bar filters by on its bin, { between: [start, end] }; a click on the selected bar clears it
});

// src/components/heatmap-chart/index.js
import { defineBuiltin as defineBuiltin8 } from "../../src/registry.js";
import { BY_MISTAKES, GRANULARITIES } from "../../src/attributes.js";
import { splitList as splitList3 } from "../../src/query_spec.js";
var cannot2 = { refused: "cannot be drawn in {channel}: take it out of include, or use a data-table" };
var heatmap_chart_default = defineBuiltin8({
  tag: "heatmap-chart",
  type: "echarts",
  summary: "A measure for each pair of values of two dimensions, as shades of a color.",
  example: '<heatmap-chart by="weekday, hour" measure="orders"></heatmap-chart>',
  attributes: {
    table: {},
    measure: { required: true },
    by: { type: "dimensions", mistakes: BY_MISTAKES, required: true, description: 'Two dimensions, X then Y: by="weekday, hour". Or one, with time: by="store" time="month". A click filters on the first.' },
    time: { type: "enum", values: GRANULARITIES, description: "With one dimension in by: time on X, the values of by on Y." }
  },
  describe: { name: { en: "Heatmap", fr: "Carte de chaleur" } },
  check: [
    { if: [{ by: "count>2" }, { by: "count=2", time: "written" }, { by: "count=1", time: "absent" }], code: "invalid-value", message: '<heatmap-chart> takes two dimensions, by="weekday, hour", or one dimension and time: by="store" time="month".' }
  ],
  query: {
    sort: (attrs) => ({ sort_by: splitList3(attrs.by)[0] || null, sort_ascending: true }),
    spec: (spec) => ({ ...spec, measures: spec.measures.slice(0, 1) })
  },
  outputs: {
    verdicts: { email: "pass", xlsx: "pass", png: "pass", teams: cannot2, slack: cannot2, google_chat: cannot2 },
    // Cells: the images draw them, no channel of messages does
    shape: "heatmap"
    // The block of its shape (src/outputs/content.js): in the outputs only
  }
  // What draws it, in the page only
});

// src/components/funnel-chart/index.js
import { defineBuiltin as defineBuiltin9 } from "../../src/registry.js";
import { splitList as splitList4 } from "../../src/query_spec.js";
var funnel_chart_default = defineBuiltin9({
  tag: "funnel-chart",
  type: "echarts",
  summary: "The steps of a process, each with its share of the first: one measure per step, or one measure by a dimension (biggest first, or in the order of sort-by).",
  example: '<funnel-chart measure="visits, carts, orders"></funnel-chart>',
  attributes: { table: {}, measures: { required: true }, by: {} },
  describe: { name: { en: "Funnel chart", fr: "Entonnoir" } },
  check: [
    { if: { measure: "count>1", by: "count>0" }, code: "several-measures", message: '<funnel-chart> with by takes one measure: by="step" measure="users". Without by, each measure is a step: measure="visits, carts, orders".' },
    { if: { measure: "count=1", by: "count=0" }, code: "several-measures", message: '<funnel-chart> without by takes a measure per step: measure="visits, carts, orders". With one measure, add by="step".' }
  ],
  query: {
    sort: (attrs) => ({ sort_by: splitList4(attrs.measure)[0] || null, sort_ascending: false }),
    // With by, one measure; without, one row holding every step
    spec: (spec, attrs) => splitList4(attrs.by).length ? { ...spec, measures: spec.measures.slice(0, 1) } : spec
  },
  outputs: {
    verdicts: {
      email: "pass",
      xlsx: "pass",
      png: "pass",
      teams: { simplified: "is drawn as horizontal bars of its steps in Teams" },
      slack: { simplified: "is drawn as bars of its steps in Slack" },
      google_chat: { simplified: "is drawn as text bars with shares in Google Chat" }
    },
    // Horizontal bars, with the share of the first step: Teams and the images draw them, Slack as vertical bars
    shape: "horizontal-bars"
    // The block of its shape (src/outputs/content.js): in the outputs only
  }
  // What draws it, in the page only
});

// src/components/waterfall-chart/index.js
import { defineBuiltin as defineBuiltin10 } from "../../src/registry.js";
import { splitList as splitList5 } from "../../src/query_spec.js";
var waterfall_chart_default = defineBuiltin10({
  tag: "waterfall-chart",
  type: "echarts",
  summary: "A bridge: a start, then changes up and down, and their total. Or one change per value of by, in its order.",
  example: '<waterfall-chart measure="revenue_2025, price_effect, volume_effect" total="Revenue 2026"></waterfall-chart>',
  attributes: {
    table: {},
    measures: { required: true },
    by: {},
    total: { type: "text", description: 'A last bar with the sum: total alone, or total="Revenue 2026" to name it.' }
  },
  describe: { name: { en: "Waterfall chart", fr: "Graphique en cascade" } },
  check: [
    { if: { measure: "count>1", by: "count>0" }, code: "several-measures", message: '<waterfall-chart> with by takes one measure, one change per value: by="month" measure="net_new_customers". Without by, the measures are a start then changes: measure="revenue_2025, price_effect, volume_effect".' },
    { if: { measure: "count=1", by: "count=0" }, code: "several-measures", message: '<waterfall-chart> without by takes a start then changes: measure="revenue_2025, price_effect, volume_effect". With one measure, add by="month".' }
  ],
  query: {
    sort: (attrs) => ({ sort_by: splitList5(attrs.by)[0] || null, sort_ascending: true }),
    // With by, one measure; without, one row holding every step
    spec: (spec, attrs) => splitList5(attrs.by).length ? { ...spec, measures: spec.measures.slice(0, 1) } : spec
  },
  outputs: {
    verdicts: {
      email: "pass",
      xlsx: "pass",
      png: "pass",
      teams: { simplified: "is written as a table of its steps in Teams" },
      slack: { simplified: "is written as a table of its steps in Slack" },
      google_chat: { simplified: "is written as a grid of its steps in Google Chat" }
    },
    shape: "steps"
    // The block of its shape (src/outputs/content.js): in the outputs only
  }
  // What draws it, in the page only
});

// src/components/score-card/index.js
import { defineBuiltin as defineBuiltin11 } from "../../src/registry.js";
import { previousQuery } from "../../src/components/previous_query.js";
var score_card_default = defineBuiltin11({
  tag: "score-card",
  type: "element",
  kind: "value",
  summary: "A key figure with its title and, on demand, its variation, its trend and its progress to a target.",
  example: '<score-card measure="revenue" compare="year" compare-label="vs last year" sparkline="month" target="1200000:Budget"></score-card>',
  attributes: {
    table: {},
    measure: { required: true },
    by: {},
    title: {},
    compare: {},
    "compare-label": {},
    variation: {},
    good: {},
    sparkline: {},
    target: { type: "text", description: 'A number to reach, and its name after a colon: target="1200000:Budget". A progress bar and "82% of Budget" under the value.' },
    compact: {},
    "sparkline-compare": {},
    delta: {},
    sets: { type: "text", description: 'A view value a click writes with the measure of the card: sets="measure", read elsewhere as measure="$measure". The card is tinted while it is the one chosen.' },
    selected: { type: "boolean", description: "With sets: the card is the one chosen, whatever the view says (a template writes it on its default)." }
  },
  outputs: {
    verdicts: {
      "*": { simplified: [{ if: "sparkline", reason: "loses its sparkline in {channel}" }] },
      xlsx: "pass",
      png: { refused: "is not a chart: <output-png> draws charts only" }
    },
    // With table and compare, the same query on the period compared
    queries: previousQuery
  }
  // What draws it, in the page only
});

// src/components/bi-value/index.js
import { defineBuiltin as defineBuiltin12 } from "../../src/registry.js";
import { previousQuery as previousQuery2 } from "../../src/components/previous_query.js";
var bi_value_default = defineBuiltin12({
  tag: "bi-value",
  type: "element",
  summary: "A figure in a sentence: in <bi-markdown>, a <p>, a <li>, a heading or a cell. The value, its change, or both.",
  example: '<bi-value measure="revenue" format="eur" compare="year" compare-label="vs last year"></bi-value>',
  attributes: {
    table: {},
    measure: { required: true },
    format: {},
    where: {},
    "date-column": {},
    compare: {},
    show: { type: "enum", values: ["value", "change", "both", "previous"], description: 'What it writes: the value (default), the change (+4.2% then compare-label), both (default with compare: "\u20AC851,204 (+4.2% vs last year)"), or the value of the period compared.' },
    "compare-label": {},
    variation: {},
    good: {},
    // (a value in a sentence: no title, no download)
    title: false,
    download: false
  },
  outputs: {
    verdicts: { "*": "pass", png: { refused: "is not a chart: <output-png> draws charts only" } },
    // A figure in the text of a message, and in the key figures of the file
    queries: previousQuery2
  }
  // What draws it, in the page only
});

// src/components/data-table/index.js
import { defineBuiltin as defineBuiltin13 } from "../../src/registry.js";
import { BY_MISTAKES as BY_MISTAKES2, GRANULARITIES as GRANULARITIES2, maxHeight } from "../../src/attributes.js";
import { CELL_FORMATS } from "../../src/format.js";
import { totalsSpec } from "../../src/components/table_helpers.js";
var on = (value) => value !== null && value !== void 0 && value !== "false";
var flat = { if: "breakdown-by", reason: "is flattened: breakdown-by becomes a column, subtotals are left out" };
var flatSubtotals = { if: "subtotals", reason: flat.reason };
var data_table_default = defineBuiltin13({
  tag: "data-table",
  type: "element",
  summary: "A table: dimensions, attributes, then measures. A click on a header sorts, a click on a row filters.",
  example: '<data-table by="store" measure="revenue, growth" format="revenue:eur:bar, growth:pct:delta" sort-by="revenue desc" limit="20"></data-table>',
  attributes: {
    table: {},
    measures: { required: "or by or attributes" },
    by: { type: "dimensions", mistakes: BY_MISTAKES2, description: 'One or several dimensions: by="country, channel". A click on a row filters on the first.' },
    attributes: { type: "dimensions", description: 'Columns that describe a dimension: attributes="city, manager".' },
    "sort-by": {},
    limit: {},
    format: { draws: CELL_FORMATS },
    title: {},
    where: {},
    "date-column": {},
    compare: {},
    download: {},
    "max-height": maxHeight,
    variation: {},
    totals: { type: "boolean", description: "A total row, computed by the engine on everything the table covers, not on the rows loaded. With breakdown-by, a Total column too." },
    "breakdown-by": { type: "dimension", description: "A dimension in columns: a group of columns per value, a column per measure in each." },
    "breakdown-limit": { type: "integer", description: "With breakdown-by: how many values to show in columns, the biggest first with table (12)." },
    subtotals: { type: "boolean", description: "With two dimensions or more in by: a subtotal row, computed by the engine, before each group, which opens and closes. With totals, the total row too." },
    search: { type: "boolean", description: "A search box above the table. It filters the rows loaded, on the text of their cells." },
    "page-size": { type: "integer", description: "The rows loaded are shown by pages of this size, with previous and next buttons." },
    sparkline: { type: "enum", values: GRANULARITIES2, description: "The grain of the sparkline columns of format, as time (without a value: the date_granularity option, else month)." },
    link: { type: "text", description: 'A link per row: link="https://shop.example.com/stores/{store}". Each {column} is the value of the row; the first column named shows it. http, https or relative only. In a sandboxed dashboard, only if the Host allows the address.' }
  },
  query: {
    // A year of months
    breakdownLimit: 12
  },
  outputs: {
    verdicts: {
      email: { simplified: [flat, flatSubtotals] },
      teams: { simplified: [flat, flatSubtotals] },
      slack: { simplified: [flat, flatSubtotals] },
      google_chat: { simplified: "is written as a grid of 10 rows and 3 columns at most in Google Chat" },
      xlsx: { simplified: [{ if: "subtotals", reason: "is written without its subtotals" }] },
      png: { refused: "is not a chart: <output-png> draws charts only" }
    },
    // Its columns, its changes and its total row
    // totals: the total row, computed by the engine
    queries: (spec, attrs) => {
      const totals = on(attrs.totals) ? totalsSpec(spec) : null;
      return totals ? { totals } : {};
    }
  }
  // What draws it, in the page only
});

// src/components/leaderboard-table/index.js
import { defineBuiltin as defineBuiltin14 } from "../../src/registry.js";
import { MEASURE_MISTAKES, valueCompare } from "../../src/attributes.js";
import { comparisonMethod, splitList as splitList6 } from "../../src/query_spec.js";
import { LEADERBOARD_ROWS, previousSpec, TABLE_ROWS } from "../../src/components/explorer_model.js";
function methodOf(attrs, state) {
  try {
    return comparisonMethod(attrs.compare ?? null, state.options?.period_comparison_method);
  } catch {
    return null;
  }
}
var sizeOf = (attrs) => parseInt(attrs.limit, 10) || LEADERBOARD_ROWS;
function omit(object, key) {
  const { [key]: _, ...rest } = object || {};
  return rest;
}
var leaderboard_table_default = defineBuiltin14({
  tag: "leaderboard-table",
  type: "element",
  summary: "The values of a dimension ranked by a measure: a bar each, the share of the total, the change against the period compared. A click filters the page, Ctrl / Cmd + click keeps only that value.",
  example: '<leaderboard-table measure="revenue" by="country" compare="previous" limit="7"></leaderboard-table>',
  attributes: {
    table: {},
    measure: { required: true },
    by: { type: "dimension", required: true, description: "The dimension ranked. Its own filter is left out of the query: every value stays, the selected ones checked." },
    columns: { type: "measures", mistakes: MEASURE_MISTAKES, description: 'Other measures as columns, after the change: columns="orders, avg_order_value".' },
    limit: { description: "The values shown (7); the selected values beyond them are added under a rule." },
    compare: valueCompare,
    "sort-by": { type: "text", description: 'The order: sort-by="revenue desc" (the measure, biggest first). sort-by="$sort|revenue desc" makes the headers sort, writing the view value sort.' },
    search: { type: "text", description: 'search="$search": a search box that writes the view value search; the engine answers the values that contain it.' },
    sets: { type: "text", description: 'A view value the title writes with by when clicked: sets="dimension".' },
    tools: { type: "boolean", description: "Select all and Exclude buttons above the table." },
    format: {},
    title: {},
    where: {},
    "date-column": {},
    download: false
  },
  check: [
    { if: { measure: "count>1" }, code: "several-measures", message: '<leaderboard-table> ranks by one measure: measure="{measure}", and the others in columns="...".' }
  ],
  query: {
    // The measure first, then the columns; the order of sort-by on a column it shows, else the measure, biggest first
    sort(attrs) {
      return { sort_by: splitList6(attrs.measure)[0] || null, sort_ascending: false };
    },
    spec(spec, attrs) {
      const columns = splitList6(attrs.columns).filter((name) => !spec.measures.includes(name));
      const [by] = splitList6(attrs.by);
      const search = (attrs.search || "").trim();
      const filters = search && by ? { ...spec.filters || {}, [by]: { contains: search.slice(0, 256) } } : spec.filters;
      const sorted = ["delta", "ratio", "share"].includes(spec.sort_by) ? { sort_by: spec.measures[0], sort_ascending: false } : {};
      return { ...spec, measures: [...spec.measures, ...columns], filters, ...sorted, limit: attrs.columns ? TABLE_ROWS : sizeOf(attrs) + 1 };
    },
    // The total without the filter on by (the share of each value), the selected values (those beyond the first
    // rows are shown under a rule), and with table the same queries on the period compared
    extras(spec, attrs, state) {
      const [by] = splitList6(attrs.by);
      const selected = [].concat(state.filters?.[by] ?? []).filter((value) => typeof value !== "object");
      const others = omit(spec.filters || {}, by);
      const total = { ...spec, dimensions: spec.mode === "table" ? [] : null, sort_by: null, limit: null, filters: spec.mode === "table" || Object.keys(others).length ? others : null };
      const chosen = selected.length && !attrs.columns ? { ...spec, filters: { ...spec.filters || {}, [by]: selected.length > 1 ? selected : selected[0] }, limit: null } : null;
      const method = spec.mode === "table" ? methodOf(attrs, state) : null;
      return {
        total,
        selected: chosen,
        previous: previousSpec(spec, method),
        selected_previous: chosen ? previousSpec(chosen, method) : null,
        total_previous: previousSpec(total, method)
      };
    }
  },
  outputs: {
    verdicts: {
      email: "pass",
      xlsx: "pass",
      png: "pass",
      teams: { simplified: "is drawn as horizontal bars of its values in Teams, without its shares and changes" },
      slack: { simplified: "is drawn as bars of its values in Slack, without its shares and changes" },
      google_chat: { simplified: "is drawn as text bars in Google Chat" }
    },
    shape: "horizontal-bars"
    // The block of its shape (src/outputs/content.js): in the outputs only
  }
  // What draws it, in the page only
  // An empty answer is a leaderboard without values: it says so in its table
  // Its title is the head of its first column
});

// src/components/period-table/index.js
import { defineBuiltin as defineBuiltin15 } from "../../src/registry.js";
import { valueCompare as valueCompare2 } from "../../src/attributes.js";
import { comparisonMethod as comparisonMethod2, splitList as splitList7 } from "../../src/query_spec.js";
import { LEADERBOARD_ROWS as LEADERBOARD_ROWS2, previousSpec as previousSpec2 } from "../../src/components/explorer_model.js";
var SERIES_ROWS = 5e3;
function methodOf2(attrs, state) {
  try {
    return comparisonMethod2(attrs.compare ?? null, state.options?.period_comparison_method);
  } catch {
    return null;
  }
}
var sizeOf2 = (attrs) => parseInt(attrs.limit, 10) || LEADERBOARD_ROWS2;
var none = (spec) => spec.mode === "table" ? [] : null;
var omit2 = (object, key) => Object.fromEntries(Object.entries(object || {}).filter(([name]) => name !== key));
var period_table_default = defineBuiltin15({
  tag: "period-table",
  type: "element",
  summary: "A measure by period, a column per period: the total and its change, then the period before and the change, or a row per value of a dimension (a click filters the page).",
  example: '<period-table measure="revenue" time="month" compare="previous" by="country"></period-table>',
  attributes: {
    table: {},
    measure: { required: true },
    time: { description: "The period of a column: day, week, month (by default), quarter or year." },
    by: { type: "dimension", description: "A row per value of this dimension, its first values by the measure, then the selected ones. A click on a row filters the page." },
    limit: { description: "The values of by shown (7)." },
    compare: valueCompare2,
    format: {},
    title: {},
    where: {},
    "date-column": {},
    "sort-by": false,
    download: false
  },
  check: [
    { if: { measure: "count>1" }, code: "several-measures", message: '<period-table> shows one measure: measure="{measure}".' }
  ],
  query: {
    // The total by period
    spec(spec) {
      return { ...spec, dimensions: none(spec), sort_by: null, limit: null };
    },
    // The total of the whole period; with by, its first values and their periods (without its own filter: every
    // value stays, the selected ones marked); with table, the same queries on the period compared
    extras(spec, attrs, state) {
      const [by] = splitList7(attrs.by);
      const method = spec.mode === "table" ? methodOf2(attrs, state) : null;
      const total = { ...spec, date_granularity: null };
      const top = by ? { ...total, dimensions: [by], filters: omit2(spec.filters, by), sort_by: spec.measures[0], sort_ascending: false, limit: sizeOf2(attrs) } : null;
      const series = by ? { ...spec, dimensions: [by], filters: omit2(spec.filters, by), period_comparison_method: null, limit: SERIES_ROWS } : null;
      return {
        total,
        top,
        series,
        previous: previousSpec2(spec, method),
        total_previous: previousSpec2(total, method),
        top_previous: top ? previousSpec2(top, method) : null
      };
    }
  },
  outputs: {
    verdicts: { "*": { refused: "is a table of the page only, for now" } }
  }
  // What draws it, in the page only
});

// src/components/active-filters/index.js
import { defineBuiltin as defineBuiltin16 } from "../../src/registry.js";
var active_filters_default = defineBuiltin16({
  tag: "active-filters",
  type: "element",
  kind: "filter",
  // No query of its own: it draws the filters of the page (and asks the values of an excluded dimension, ctx.query)
  query: false,
  // The view it reads (v.exclude) is the page's
  scope: "page",
  summary: "The filters of the page as pills: a click on a pill turns its values into an exclusion and back, its cross removes it, Clear filters removes them all.",
  example: '<active-filters labels="country:Country, channel:Sales channel"></active-filters>',
  attributes: {
    labels: { type: "text", description: 'The names of the dimensions: labels="country:Country, channel:Sales channel". Without, from their names.' },
    exclude: { type: "boolean", description: 'A click on a pill turns its values into an exclusion and back (on by default; exclude="false" for none).' }
  },
  outputs: {
    verdicts: { "*": { refused: "is a control of the live page: the outputs say the filters in their own header" } }
  }
  // What draws it, in the page only
});

// src/components/bar-chart-grid/index.js
import { defineBuiltin as defineBuiltin17 } from "../../src/registry.js";
import { BY_MISTAKES as BY_MISTAKES3, GRANULARITIES as GRANULARITIES3, horizontal as horizontal2 } from "../../src/attributes.js";
import { splitList as splitList8 } from "../../src/query_spec.js";
var on2 = (value) => value !== null && value !== void 0 && value !== "false";
var present2 = (attrs, name) => Object.hasOwn(attrs, name) && attrs[name] !== null;
var forwarded = (name) => ["table", "measure", "where", "date-column", "compare", "format"].includes(name) || name.startsWith("param-");
var cannot3 = { refused: "cannot be drawn in {channel}: take it out of include, or use a bar-chart per dimension" };
var bar_chart_grid_default = defineBuiltin17({
  tag: "bar-chart-grid",
  type: "element",
  kind: "explore",
  query: false,
  // The tags it draws: the page defines them (src/components/index.js)
  uses: ["bar-chart", "line-chart"],
  summary: "One bar chart per dimension, to explore a table.",
  example: '<bar-chart-grid table="orders" measure="count(*)" by="channel, country" horizontal limit="8"></bar-chart-grid>',
  semanticExample: '<bar-chart-grid measure="orders" by="channel, country" horizontal limit="8"></bar-chart-grid>',
  attributes: {
    table: {},
    measure: { required: true },
    by: { type: "dimensions", mistakes: BY_MISTAKES3, description: "The dimensions, one chart each. With table and without by: every text column." },
    time: { type: "enum", list: true, values: GRANULARITIES3, description: 'One line chart per grain: time="month", or time="week, month". With table, on the date column.' },
    "sort-by": {},
    limit: {},
    horizontal: horizontal2,
    format: {},
    title: {},
    where: {},
    "date-column": {},
    compare: {}
  },
  outputs: {
    verdicts: { email: "pass", xlsx: "pass", png: "pass", teams: cannot3, slack: cannot3, google_chat: cannot3 },
    // A static output cannot ask the columns of the table: by names the charts
    problems: [{ needs: "by", reason: "needs by in {channel}: the dimensions of its charts" }],
    // A <bar-chart> per dimension of by, as the grid draws it
    parts(attrs) {
      const shared = Object.fromEntries(Object.entries(attrs).filter(([name]) => forwarded(name)));
      return splitList8(attrs.by).map((dimension) => {
        const chart = { ...shared, by: dimension, ...present2(attrs, "sort-by") ? { "sort-by": attrs["sort-by"] } : {}, ...present2(attrs, "limit") ? { limit: attrs.limit } : {} };
        if (on2(attrs.horizontal)) {
          chart.horizontal = "";
        }
        if (present2(attrs, "table")) {
          chart.normalized = "";
        }
        return { role: `by:${dimension}`, tag: "bar-chart", attrs: chart };
      });
    }
  }
  // What draws it, in the page only
});

// src/components/measures-explorer/index.js
import { defineBuiltin as defineBuiltin18 } from "../../src/registry.js";
import { BY_MISTAKES as BY_MISTAKES4 } from "../../src/attributes.js";
var measures_explorer_default = defineBuiltin18({
  tag: "measures-explorer",
  type: "element",
  query: false,
  // The tags render writes: the page loads each of them (src/components/index.js)
  uses: ["score-card", "line-chart", "leaderboard-table", "period-table", "active-filters", "option-filter"],
  summary: "Explores every measure by every dimension: key figures and their trend, a leaderboard per dimension with changes and shares, the table of a dimension, a measure over time. A click filters the page.",
  example: '<measures-explorer measure="revenue, orders, avg_order_value" by="country, channel, category" compare="previous"></measures-explorer>',
  attributes: {
    table: {},
    measures: { description: "Several measures; without it, every one the engine declares (count(*) with table)." },
    by: { type: "dimensions", mistakes: BY_MISTAKES4, description: "A leaderboard per dimension; without it, every one the engine declares (the text columns with table)." },
    time: { description: "The grain of the time series (without a value: the date_granularity option; absent: from the period)." },
    // (with table too: the leaderboards and the cards compare themselves)
    compare: { only: null, description: "The comparison shown at start, as compare above; the toolbar switches it." },
    limit: { description: "The values of each leaderboard (7)." },
    format: {},
    title: {},
    where: {},
    "date-column": {}
  },
  // A static output cannot explore: the explorer is refused, its parts (<score-card>, <leaderboard-table>) are not
  outputs: {
    verdicts: { "*": { refused: "is an exploration of the live page: a static output cannot draw it" } }
  }
  // What draws it, in the page only
  // Escape closes the table of a dimension and the detail of a measure
});

// src/components/tables-list/index.js
import { defineBuiltin as defineBuiltin19 } from "../../src/registry.js";
import { maxHeight as maxHeight2 } from "../../src/attributes.js";
import { CELL_FORMATS as CELL_FORMATS2 } from "../../src/format.js";
var page = { "*": { refused: "describes the tables of the page: a static output cannot draw it" } };
var tables_list_default = defineBuiltin19({
  tag: "tables-list",
  type: "element",
  // (its drawing asks the engine what it says of the tables)
  query: false,
  summary: "Static page: the tables of the page.",
  example: "<tables-list></tables-list>",
  only: "table",
  attributes: {
    title: {},
    format: { draws: CELL_FORMATS2 },
    "max-height": maxHeight2
  },
  outputs: { verdicts: page }
  // What draws it, in the page only
});

// src/components/table-columns/index.js
import { defineBuiltin as defineBuiltin20 } from "../../src/registry.js";
import { maxHeight as maxHeight3 } from "../../src/attributes.js";
import { CELL_FORMATS as CELL_FORMATS3 } from "../../src/format.js";
var page2 = { "*": { refused: "describes the tables of the page: a static output cannot draw it" } };
var table_columns_default = defineBuiltin20({
  tag: "table-columns",
  type: "element",
  // (its drawing asks the engine what it says of the tables)
  query: false,
  summary: "Static page: the columns of a table and their types.",
  example: '<table-columns table="orders"></table-columns>',
  only: "table",
  attributes: {
    table: { required: true },
    title: {},
    format: { draws: CELL_FORMATS3 },
    "max-height": maxHeight3
  },
  outputs: { verdicts: page2 }
  // What draws it, in the page only
});

// src/components/index.js
var BUILTIN = [
  bar_chart_default,
  line_chart_default,
  area_chart_default,
  pie_chart_default,
  doughnut_chart_default,
  scatter_chart_default,
  histogram_chart_default,
  heatmap_chart_default,
  funnel_chart_default,
  waterfall_chart_default,
  score_card_default,
  bi_value_default,
  data_table_default,
  leaderboard_table_default,
  period_table_default,
  active_filters_default,
  bar_chart_grid_default,
  measures_explorer_default,
  tables_list_default,
  table_columns_default
];
var BUILTIN_TAGS = Object.freeze(BUILTIN.map((definition) => definition.tag));

// src/manifest.js
var PERIOD_FILTER = {
  presets: { type: "text", description: 'Among all, today, yesterday, <N>d, <N>m (the last N days or months), wtd, mtd, qtd, ytd (to date), last_week, last_month, last_quarter, last_year; a label after a colon: presets="last_month:Previous month, ytd". Without a label, it is written in the language of the page.' },
  max: { type: "text", description: "The last day of the presets, when it is not today: YYYY-MM-DD." },
  default: { type: "text", description: "The period at start: a preset, or two dates separated by a comma." },
  required: { type: "boolean", description: "The components wait for a period: a message asks for one." }
};
var LIST_TYPES = ["select", "segmented", "toggle"];
var filterType = { type: "enum", values: ["select", "segmented", "toggle"], description: "A list (default), buttons or a checkbox." };
var filterLabel = { type: "text", description: 'The text before the control. label="" for none.' };
var include = { type: "text", description: 'What the output takes: selectors separated by commas (a tag, #id, .class, [attr], and descendants: "#detail bar-chart"), in the order of the page. Without it, the whole page.' };
var outputTitle = { type: "text", description: "The heading of the card or mail, the name of the file: the first <h1> by default." };
var outputLink = { type: "url", description: 'The https address of "Open the dashboard". No button without it (the render may give it).' };
var maxRows = { type: "integer", description: "The rows of each <data-table> (email 25, Teams 10, Slack 20, Google Chat 10 by default)." };
var outputLang = { type: "text", description: "The language of its texts and formats (en, fr): the lang of the page by default." };
var timezone = { type: "text", description: 'The IANA time zone of today, of the period and of "Data at" (UTC by default).' };
var fileName = { type: "text", description: "The name of the file, without extension: the title by default." };
var OUTPUT = { include, title: outputTitle, link: outputLink, "max-rows": maxRows, lang: outputLang, timezone };
var MANIFEST = {
  // Attributes every tag accepts, whatever its list says
  patterns: {
    "param-*": 'Anything else the server understands: param-scope="like_for_like" travels as params.scope in the query.'
  },
  tags: {
    // The data components, from their definitions (src/components/<tag>/index.js), in the order of the library
    ...Object.fromEntries(BUILTIN.map((declaration) => [declaration.tag, declaration.manifest])),
    "period-filter": {
      kind: "filter",
      summary: "The period of the page: presets and two dates.",
      example: '<period-filter presets="all,30d,90d,365d,ytd" default="90d"></period-filter>',
      attributes: { ...PERIOD_FILTER }
    },
    "value-filter": {
      kind: "filter",
      summary: "A filter on the values of a dimension.",
      example: '<value-filter dimension="region" type="select" label="Region"></value-filter>',
      requires: [["dimension"]],
      attributes: {
        dimension: { type: "dimension", description: "The dimension to filter on." },
        type: { type: "enum", values: ["select", "segmented", "toggle", "range", "text"], description: "A list (default), buttons, a checkbox, from and to over a slider (numbers), or a text the values contain." },
        choices: { type: "text", types: LIST_TYPES, description: 'The values to offer: choices="Web, Store", or with labels choices="web:Online, store:In store". Without it, the values are read from the data.' },
        table: { type: "table", description: "Where to read the values (or the bounds of a range), with SQL expressions." },
        measure: { type: "measure", internal: true, description: "A measure for servers that cannot list the values of a dimension without one." },
        label: filterLabel,
        multiple: { type: "boolean", types: LIST_TYPES, description: "A list that takes several values." },
        searchable: { type: "boolean", types: LIST_TYPES, description: "A list with a search field, for many values: type, then arrows and Enter." },
        "depends-on": { type: "dimensions", types: LIST_TYPES, description: 'The values offered follow the filters on these dimensions: depends-on="country". "*": every other filter and the period.' },
        value: { type: "text", types: LIST_TYPES, description: "For a toggle: the value it filters on." },
        min: { type: "text", types: ["range"], description: 'type="range": the lowest value. Without table, min and max are needed.' },
        max: { type: "text", types: ["range"], description: 'type="range": the highest value.' },
        step: { type: "text", types: ["range"], description: 'type="range": the step.' },
        format: { ...valueFormat, types: ["range"] },
        required: { type: "boolean", description: "The components wait for a value: a message asks for one. Not an access rule." },
        default: { type: "text", description: 'The selection at start: default="Web", default="Web, Store"; a range default="10, 100", a text default="dup".' }
      }
    },
    "option-filter": {
      kind: "filter",
      summary: "A switch for an option of the page: the time of the charts, the comparison, or a business option the server reads.",
      example: '<option-filter option="date_granularity" type="segmented" choices="week:Week, month:Month"></option-filter>',
      requires: [["option", "variable"]],
      attributes: {
        option: { type: "text", description: "The option: date_granularity (what time and sparkline follow), period_comparison_method (what compare follows: year, month, previous), or a name the server reads." },
        variable: { type: "text", description: 'Instead of option, a value of the view that attributes read as $name: variable="grain" for time="$grain|week". It is never sent to the server.' },
        type: filterType,
        choices: { type: "text", description: 'The values to offer: choices="week, month", or with labels choices="week:Week, month:Month". A toggle needs none: it gives true or false.' },
        label: filterLabel,
        default: { type: "text", description: 'The value at start: default="month", default="true" for a toggle.' }
      }
    },
    "tab-group": {
      kind: "layout",
      summary: "Tabs: one <section> at a time, named by its first heading.",
      example: '<tab-group><section><h2>Sales</h2><bar-chart measure="revenue" by="region"></bar-chart></section><section><h2>Trend</h2>...</section></tab-group>',
      content: "sections",
      attributes: {}
    },
    "bi-markdown": {
      kind: "layout",
      summary: "Commentary in Markdown, where a block goes: ## headings, paragraphs, **bold**, *italic*, [links](https://...), - and 1. lists, > quotes. Every figure is a <bi-value>, never typed. Write &lt; before a letter. No HTML, tables or images inside.",
      example: '<bi-markdown>\n## What happened\n\nRevenue reached **<bi-value measure="revenue" format="eur"></bi-value>**, <bi-value measure="revenue" compare="year" show="change" compare-label="vs last year"></bi-value>.\n\n- Orders: <bi-value measure="orders" compare="year"></bi-value>\n</bi-markdown>',
      content: "markdown",
      attributes: {}
    },
    "bi-row": {
      kind: "layout",
      css: true,
      summary: "Side by side, stacked on a narrow screen. Elsewhere, the page lays the tags out in order: no CSS.",
      example: '<bi-row><line-chart measure="revenue"></line-chart><pie-chart measure="revenue" by="region"></pie-chart></bi-row>',
      attributes: {}
    },
    "bi-dashboard": {
      kind: "layout",
      css: true,
      internal: true,
      summary: "A page of your own: its children get the layout of a dashboard, as the <body> of a frame does.",
      example: '<bi-dashboard><h1>Sales</h1><score-card measure="revenue"></score-card></bi-dashboard>',
      attributes: {}
    },
    "url-state": {
      kind: "filter",
      summary: "A page of your own: keeps the filters, the period and the options in the address, so a view can be shared as a link. Renders nothing.",
      sandbox: "ignored",
      example: "<url-state></url-state>",
      attributes: {
        prefix: { type: "text", description: 'For several dashboards in one page: prefix="sales" gives ?sales.f.region=North.' },
        mode: { type: "enum", values: ["query", "hash"], description: "query (default: ?f.region=North) or hash (#f.region=North), for a server that refuses parameters it does not know." }
      }
    },
    "static-data": {
      kind: "static",
      summary: 'Rows of the page, in JSON, for any component with table="gaps" by="country" measure="gap" (column names, no expression): what a <script type="dashboard"> computed, or a few targets. Shown as they are: one row per value of by, no filter, period, compare or total. In innerHTML, dashboard.escape(JSON.stringify(rows)). Figures of the database are queried, never copied here.',
      example: '<static-data name="gaps">[{"country": "France", "gap": 1200}]</static-data>',
      content: "json",
      requires: [["name"]],
      attributes: {
        name: { type: "text", description: "What table names: letters, digits and _." }
      }
    },
    "source-table": {
      kind: "source",
      summary: 'Static page: a file queried in the browser, used as table="name"; with measures-file, its named measures too.',
      sandbox: "refused",
      example: '<source-table name="orders" url="orders.parquet" date-column="date" measures-file="measures.json"></source-table>',
      requires: [["name"]],
      attributes: {
        name: { type: "text", description: 'The name components use in table="...".' },
        url: { type: "url", description: "A Parquet, CSV or JSON file, or an API that returns JSON." },
        columns: { type: "sql", description: "The columns to keep or compute, as in an SQL select. * by default." },
        "date-column": { type: "sql", description: "The column the period of the page applies to." },
        format: { type: "enum", values: ["parquet", "csv", "tsv", "json"], description: "Else guessed: extension, type, bytes." },
        "measures-file": { type: "url", description: "A file of measures (JSON) for this table: components without table then ask for its measures and dimensions by name." }
      }
    },
    "source-view": {
      kind: "source",
      summary: 'Static page: an SQL query on the source tables, used as table="name".',
      sandboxSummary: 'A view: one SELECT on the tables of the database (joins, windows, CTEs), used as table="name". The server checks and runs it. Its numbers are not certified: use the measures when they answer the question.',
      sandbox: "engine",
      example: '<source-view name="top_stores">select store, sum(revenue) as revenue from orders group by 1</source-view>',
      content: "sql",
      requires: [["name"]],
      attributes: {
        name: { type: "text", description: 'The name components use in table="...".' },
        "date-column": { type: "sql", description: "The column the period of the page applies to." }
      }
    },
    "source-api": {
      kind: "source",
      summary: "Your backend: the queries of the page go to this address, one POST per batch.",
      sandbox: "refused",
      example: '<source-api url="/api/queries"></source-api>',
      requires: [["url"]],
      attributes: {
        url: { type: "url", description: "Where the queries go, relative to the page." },
        body: { type: "json", description: "A JSON object added to every request." },
        credentials: { type: "enum", values: ["same-origin", "include", "omit"], description: "same-origin (default), or include for an API on another site." }
      }
    },
    "source-cube": {
      kind: "source",
      summary: "Cube, called from the browser: the queries of the page go to its REST API, with a token for the viewer.",
      sandbox: "refused",
      example: '<source-cube url="https://cube.example.com/cubejs-api/v1" token-url="/cube-token"></source-cube>',
      requires: [["url"]],
      attributes: {
        url: { type: "url", description: "The REST API of Cube (.../cubejs-api/v1)." },
        "token-url": { type: "url", description: "An address of your backend that gives a token for the viewer, asked again before it expires." },
        token: { type: "text", description: "A token written in the page: public data only." },
        "time-dimension": { type: "text", description: "The Cube time dimension of time series, when Cube has several." }
      }
    },
    "source-supabase": {
      kind: "source",
      summary: "Supabase, called from the browser with the session of the signed-in user: row-level security decides the rows.",
      sandbox: "refused",
      example: '<source-supabase url="https://abcdefgh.supabase.co" anon-key="eyJ..."></source-supabase>',
      requires: [["url"]],
      attributes: {
        url: { type: "url", description: "The project, https://<project>.supabase.co." },
        "anon-key": { type: "text", description: "The anon (publishable) key of the project: public, sent as apikey." },
        "token-url": { type: "url", description: "An address of your backend that gives the JWT of the user, without a supabase-js session." },
        token: { type: "text", description: "A JWT written in the page: tests and demos only." },
        "storage-key": { type: "text", description: "Where supabase-js keeps the session: sb-<project>-auth-token by default." },
        "rest-path": { type: "text", description: 'The path of the REST API: /rest/v1 by default, "" for a PostgREST served at the url itself.' }
      }
    },
    "output-email": {
      kind: "output",
      summary: "An email: key figures and tables as text, charts as images, files of other outputs attached.",
      example: '<output-email include="#kpis, #trend" subject="Weekly sales \xB7 {period}" attach="#data"></output-email>',
      attributes: {
        ...OUTPUT,
        subject: { type: "text", description: "The subject: the title by default. {period}, {as_of} and {title} are replaced; never a figure." },
        preheader: { type: "text", description: "The text a mailbox shows after the subject: the selection by default." },
        attach: { type: "text", description: 'The #ids of <output-xlsx> and <output-png> to attach: attach="#data, #chart".' }
      }
    },
    "output-teams": {
      kind: "output",
      summary: "A Microsoft Teams card (Adaptive Card 1.5), with the charts Teams draws.",
      example: '<output-teams include="#kpis, #countries"></output-teams>',
      attributes: { ...OUTPUT }
    },
    "output-slack": {
      kind: "output",
      summary: "A Slack message for a bot (Block Kit), with the charts and tables Slack draws.",
      example: '<output-slack include="#kpis, #countries"></output-slack>',
      attributes: { ...OUTPUT, text: { type: "text", description: "The notification text: the title and the first key figure by default." } }
    },
    "output-google-chat": {
      kind: "output",
      summary: "A Google Chat card: key figures, charts as text bars, tables as grids.",
      example: '<output-google-chat include="#kpis, #countries"></output-google-chat>',
      attributes: { ...OUTPUT }
    },
    "output-xlsx": {
      kind: "output",
      summary: "An Excel file: a sheet per chart or table (every row), key figures, and an About sheet.",
      example: '<output-xlsx id="data" include="#countries, #detail" file-name="weekly-sales"></output-xlsx>',
      attributes: { ...OUTPUT, "file-name": fileName }
    },
    "output-png": {
      kind: "output",
      summary: "A PNG image per chart.",
      example: '<output-png id="chart" include="#countries" width="1200"></output-png>',
      attributes: { ...OUTPUT, "file-name": fileName, width: { type: "integer", description: "The width of the image in pixels, 300 to 2000 (1200)." } }
    }
  }
};
reservePrefixes(Object.keys(MANIFEST.tags));
var addDefined = (definition) => {
  var _a, _b;
  (_a = MANIFEST.tags)[_b = definition.tag] ?? (_a[_b] = definition.manifest);
};
definitions().forEach(addDefined);
onDefine(addDefined);
var SHARED_ATTRIBUTES = { LIBRARY, VALUE_LIBRARY };
function bundleManifest(bundle, manifest = MANIFEST) {
  const { builtins, absent, tags: own, components } = readBundle(bundle);
  const taken = Object.keys(own).filter((tag) => Object.hasOwn(manifest.tags, tag) && (definitionOf(tag)?.builtin ?? true));
  if (taken.length) {
    throw new TypeError(`bundle: <${taken[0]}> is a tag of the library: a component of your own has a prefix of its own (acme-...)`);
  }
  const tags = Object.fromEntries(Object.entries(manifest.tags).filter(([tag]) => !absent.includes(tag)));
  return { ...manifest, tags: { ...tags, ...own }, bundle: { builtins, absent, tags: own, components } };
}
var KINDS = [
  ["chart", "Charts"],
  ["value", "Key figures"],
  ["table", "Tables"],
  ["filter", "Filters"],
  ["layout", "Layout"],
  ["static", "Rows of the page"],
  ["source", "Data sources"],
  ["explore", "Explore a table"],
  ["output", "Outputs"]
];
var OUTPUTS_INTRO = 'One page, several outputs: the content first, ids on what an output takes, then one output tag per channel at the end of the page. They draw nothing in the dashboard. Filters are frozen at their default. for="xlsx" (or dashboard, email, teams, slack, google_chat, png, an output #id) on any element keeps it to those outputs. In subject, title, text and file-name, {period}, {as_of} and {title} are replaced: never write a figure there.';
var SCRIPT_INTRO = "Text, lists, charts or sections that depend on the figures: one <script type=\"dashboard\">, run by the dashboard and by every output (they ignore any other script). The body of an async function, plain JavaScript with two objects. `dashboard`, read only: const { rows, columns } = await dashboard.query({ measures: ['revenue'], dimensions: ['country'], sort_by: 'revenue', limit: 5 }), with the filters of the page (Promise.all for several; 5 rounds, 20 queries at most); format(value, 'eur'), 'pct' takes a ratio; escape(text), for each value written in innerHTML; filters.get(name). `document`, the standard DOM: textContent, innerHTML (components too: each asks its query, 20 at most; none filters on a value by itself, but by a param-* the engine has), remove(), setAttribute('subject', ...) on an output. Refused: fetch, timers, events, Intl, toLocaleString, localeCompare. new Date() is today at 00:00 UTC.";
var shown = (item) => !item.internal;
var DEFINE_TEXT = [
  "## Components of your own",
  "",
  "When no tag fits, define one in the dashboard: its data as JSON, then a script that draws it, then its tag:",
  '<script type="application/json" data-bi-definition>',
  '{"tag": "my-gauge", "type": "echarts", "summary": "A measure against its maximum, as a gauge.",',
  ' "attributes": {"measure": {"required": true}, "max": {"type": "integer", "default": 100, "description": "The end of the gauge."}}}',
  "<\/script>",
  "<script>(window.BIComponentsReady ||= []).push(({ define }) => define({ tag: 'my-gauge',",
  "  render: ({ value, attrs }, { format }) => ({ series: [{ type: 'gauge', max: attrs.max, data: [{ value }], detail: { formatter: (n) => format(n) } }] }),",
  "}));<\/script>",
  "- tag: a prefix of your own (my-), never the first word of a tag above. The same tag in the JSON and in define().",
  '- type: "echarts" (render returns an ECharts option) or "element" (render returns HTML).',
  '- attributes: a name above (measure, measures, by, time, compare...) takes that attribute: {} or {"required": true}; another name needs {"type", "description"} (integer, boolean, text, enum with "values"), "default" optional. table, where, title, format, download come with any query.',
  "- render(data, ctx): data.rows (by the names of the columns), data.value and data.text (the measure in the first row), data.measure, data.by, data.attrs (typed); ctx.format(value), ctx.label(column), ctx.escape(text).",
  "- The outputs made by the server (email, Teams, Slack, PNG) show its data as a table only: a tag above, when one fits, is drawn there too."
].join("\n");
function accepted(capabilities, setup) {
  const modes = Array.isArray(capabilities?.modes) ? capabilities.modes : null;
  const views = capabilities?.views && typeof capabilities.views === "object" ? capabilities.views : null;
  return { table: !modes || modes.includes("table"), semantic: !modes || modes.includes("semantic"), sources: !modes, sandbox: setup === "sandbox", views };
}
var viewsTaken = (item, engine) => item.sandbox === "engine" && Boolean(engine.views);
function takes(attribute, engine) {
  if (engine.sandbox && attribute.sandbox && !viewsTaken(attribute, engine)) {
    return false;
  }
  if (!engine.table && (attribute.only === "table" || attribute.type === "table" || attribute.type === "sql")) {
    return false;
  }
  return engine.semantic || attribute.only !== "semantic";
}
function describe(name, attribute, engine = accepted(null)) {
  const values = attribute.type === "enum" ? ` (${attribute.values.join(" | ")})` : "";
  const both = engine.table && engine.semantic;
  const only = !both ? "" : attribute.only === "table" ? " Only with table." : attribute.only === "semantic" ? " Only without table." : "";
  return `- ${name}${values}: ${attribute.description}${only}`;
}
function viewsText(views) {
  const tables = views.tables && typeof views.tables === "object" ? Object.keys(views.tables) : [];
  const dialect = typeof views.dialect === "string" && views.dialect ? ` Write it in ${views.dialect} SQL.` : "";
  return `${dialect}${tables.length ? ` It reads ${tables.join(", ")}.` : ""}`;
}
function modesText(engine) {
  if (engine.semantic && !engine.table) {
    return "measure and by are names the server knows.";
  }
  if (engine.table && !engine.semantic) {
    return 'measure and by are SQL expressions on the table named by table="...".';
  }
  return 'Without table, measure and by are names the server knows. With table="...", they are SQL expressions.';
}
function componentsReference(manifest = MANIFEST, { version, capabilities = null, setup, outputs = true, define = false } = {}) {
  const engine = accepted(capabilities, setup);
  const tags = Object.entries(manifest.tags).filter(([, tag]) => shown(tag) && takes(tag, engine) && (engine.sources || tag.kind !== "source" || viewsTaken(tag, engine)) && (outputs || tag.kind !== "output")).map(([name, tag]) => [name, { ...tag, attributes: Object.fromEntries(Object.entries(tag.attributes).filter(([, attribute]) => shown(attribute) && takes(attribute, engine))) }]).filter(([, tag]) => (tag.requires || []).every((group) => group.some((attribute) => attribute in tag.attributes)));
  const keyOf = (name, attribute) => describe(name, attribute, engine);
  const uses = /* @__PURE__ */ new Map();
  for (const [, tag] of tags.filter(([, one]) => one.kind !== "output")) {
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
    `# BI Components${version ? ` ${version}` : ""}: tags and attributes`,
    "",
    "A dashboard is HTML with these tags. Close every tag: <bar-chart ...></bar-chart>, never <bar-chart ... />.",
    `${modesText(engine)} Clicking a bar, a point, a slice or a table row filters the other components: nothing to code.`,
    "",
    "## Shared attributes",
    "",
    ...shared.map(([attribute, { name }]) => describe(name, attribute, engine)),
    ...Object.entries(manifest.patterns || {}).map(([name, description]) => `- ${name}: ${description}`)
  ];
  const printed = /* @__PURE__ */ new Map();
  const described = /* @__PURE__ */ new Map();
  for (const [kind, heading] of KINDS) {
    const group = tags.filter(([, tag]) => tag.kind === kind);
    if (!group.length) {
      continue;
    }
    lines.push("", `## ${heading}`);
    if (kind === "output") {
      const common = Object.entries(group[0][1].attributes).filter(([attribute, definition]) => shown(definition) && group.every(([, tag]) => tag.attributes[attribute] && keyOf(attribute, tag.attributes[attribute]) === keyOf(attribute, definition)));
      lines.push("", OUTPUTS_INTRO, SCRIPT_INTRO, "Every output tag takes:", ...common.map(([attribute, definition]) => describe(attribute, definition, engine)));
      for (const [name, tag] of group) {
        lines.push("", tag.example, `<${name}>: ${tag.summary}`, ...Object.entries(tag.attributes).filter(([attribute, definition]) => shown(definition) && !common.some(([other]) => other === attribute)).map(([attribute, definition]) => describe(attribute, definition, engine)));
      }
      continue;
    }
    for (const [name, tag] of group) {
      const isShared = ([attribute, definition]) => sharedKeys.has(keyOf(attribute, definition));
      const own = Object.entries(tag.attributes).filter((entry) => shown(entry[1]) && !isShared(entry));
      const common = Object.entries(tag.attributes).filter((entry) => shown(entry[1]) && isShared(entry)).map(([attribute]) => attribute);
      const summary = viewsTaken(tag, engine) && tag.sandboxSummary ? `${tag.sandboxSummary}${viewsText(engine.views)}` : tag.summary;
      lines.push("", !engine.table && tag.semanticExample ? tag.semanticExample : tag.example, `<${name}>: ${summary}`);
      if (common.length) {
        const missing = shared.map(([, { name: attribute }]) => attribute).filter((attribute) => !common.includes(attribute));
        const list = missing.length && missing.join(", ").length + "all except ".length < common.join(", ").length ? `all except ${missing.join(", ")}` : common.join(", ");
        lines.push(`Shared attributes: ${printed.has(list) ? `as <${printed.get(list)}>` : list}.`);
        if (!printed.has(list)) {
          printed.set(list, name);
        }
      }
      const same = /* @__PURE__ */ new Map();
      for (const [attribute, definition] of own) {
        const line = describe(attribute, definition, engine);
        if (described.has(line)) {
          same.set(described.get(line), [...same.get(described.get(line)) || [], attribute]);
        } else {
          described.set(line, name);
          lines.push(line);
        }
      }
      lines.push(...Array.from(same, ([other, attributes]) => `- ${attributes.join(", ")}: as <${other}>.`));
    }
  }
  if (define) {
    lines.push("", DEFINE_TEXT);
  }
  return `${lines.join("\n")}
`;
}

export {
  __publicField,
  MANIFEST,
  SHARED_ATTRIBUTES,
  bundleManifest,
  DEFINE_TEXT,
  componentsReference
};
