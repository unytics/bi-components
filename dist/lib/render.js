// src/outputs/plan.js
import { withViewDefaults as withViewDefaults2 } from "../../src/outputs/view_defaults.js";
import { splitList as splitList9 } from "../../src/query_spec.js";
import { presetRange } from "../../src/periods.js";
import { previousQuery as previousQuery3 } from "../../src/components/previous_query.js";
import { parseTree as parseTree2, elements as elements4 } from "../../src/outputs/tree.js";

// src/outputs/select.js
import { elements as elements2, ancestors } from "../../src/outputs/tree.js";
import { parseSelectors, matches } from "../../src/outputs/selector.js";

// src/outputs/kinds.js
import { definitionOf, definitions } from "../../src/registry.js";
import { KINDS, channelVerdicts, isKeyFigure, problemsOf, verdictsOf } from "../../src/verdicts.js";
import { STATIC_TAG } from "../../src/static_data.js";
import { elements } from "../../src/outputs/tree.js";

// src/components/bar-chart/index.js
import { defineBuiltin } from "../../src/registry.js";
import { horizontal } from "../../src/attributes.js";
import { splitList } from "../../src/query_spec.js";
import { DROPS, FILES, SERIES, drawnMeasures, withTooltip } from "../../src/components/series_charts.js";
import { seriesBlock } from "../../src/components/series_block.js";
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
    shape: "bars",
    // The block of its shape (src/outputs/content.js): in the outputs only
    block: seriesBlock("bar")
  }
  // What draws it, in the page only: the option of a chart of series, and what it cannot draw, checked before the query
});

// src/components/line-chart/index.js
import { defineBuiltin as defineBuiltin2 } from "../../src/registry.js";
import { DROPS as DROPS2, FILES as FILES2, SERIES as SERIES2, SPARKLINE, byOrder, drawnMeasures as drawnMeasures2, withTooltip as withTooltip2 } from "../../src/components/series_charts.js";
import { seriesBlock as seriesBlock2 } from "../../src/components/series_block.js";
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
    shape: "lines",
    // The block of its shape (src/outputs/content.js): in the outputs only
    block: seriesBlock2("line")
  }
  // What draws it, in the page only: the option of a chart of series, and what it cannot draw, checked before the query
});

// src/components/area-chart/index.js
import { defineBuiltin as defineBuiltin3 } from "../../src/registry.js";
import { DROPS as DROPS3, FILES as FILES3, SERIES as SERIES3, SPARKLINE as SPARKLINE2, byOrder as byOrder2, drawnMeasures as drawnMeasures3, withTooltip as withTooltip3 } from "../../src/components/series_charts.js";
import { seriesBlock as seriesBlock3 } from "../../src/components/series_block.js";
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
    shape: "areas",
    // The block of its shape (src/outputs/content.js): in the outputs only
    block: seriesBlock3("area")
  }
  // What draws it, in the page only: the option of a chart of series, and what it cannot draw, checked before the query
});

// src/components/pie-chart/index.js
import { defineBuiltin as defineBuiltin4 } from "../../src/registry.js";
import { FILES as FILES4, PIE, SHARES, drawnMeasures as drawnMeasures4, withTooltip as withTooltip4 } from "../../src/components/series_charts.js";
import { seriesBlock as seriesBlock4 } from "../../src/components/series_block.js";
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
    shape: "pie",
    // The block of its shape (src/outputs/content.js): in the outputs only
    block: seriesBlock4("pie")
  }
  // What draws it, in the page only: the option of a chart of series, and what it cannot draw, checked before the query
});

// src/components/doughnut-chart/index.js
import { defineBuiltin as defineBuiltin5 } from "../../src/registry.js";
import { FILES as FILES5, PIE as PIE2, SHARES as SHARES2, byOrder as byOrder3, drawnMeasures as drawnMeasures5, withTooltip as withTooltip5 } from "../../src/components/series_charts.js";
import { seriesBlock as seriesBlock5 } from "../../src/components/series_block.js";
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
    shape: "doughnut",
    // The block of its shape (src/outputs/content.js): in the outputs only
    block: seriesBlock5("doughnut")
  }
  // What draws it, in the page only: the option of a chart of series, and what it cannot draw, checked before the query
});

// src/components/scatter-chart/index.js
import { defineBuiltin as defineBuiltin6 } from "../../src/registry.js";
import { splitList as splitList2 } from "../../src/query_spec.js";
import { SCATTER_LIMIT, scatterPoints } from "../../src/components/chart_shapes.js";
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
    shape: "points",
    // The block of its shape (src/outputs/content.js): in the outputs only
    block(answer, ctx) {
      const [x, y, size] = ctx.spec.measures;
      const color = (ctx.attr("color") || "").trim() || null;
      const { groups } = scatterPoints(answer.rows || [], { by: ctx.by, x, y, size: size || null, color });
      return {
        points: groups.flatMap((group) => group.points),
        axes: { x: { name: ctx.label(x), format: ctx.formatOf(x) }, y: { name: ctx.label(y), format: ctx.formatOf(y) } },
        series: []
      };
    }
  }
  // What draws it, in the page only
});

// src/components/histogram-chart/index.js
import { defineBuiltin as defineBuiltin7 } from "../../src/registry.js";
import { binWidth as binWidthOf } from "../../src/answer.js";
import { HISTOGRAM_LIMIT, histogramBars } from "../../src/components/chart_shapes.js";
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
    shape: "bins",
    // The block of its shape (src/outputs/content.js), from its answer: in the outputs only
    block(answer, ctx) {
      const measure = ctx.spec.measures[0];
      const width = Number(ctx.attr("bin-width")) || binWidthOf(answer, ctx.by) || 1;
      const bars = histogramBars(answer.rows || [], { by: ctx.by, measure, width });
      return {
        categories: bars.map((bar) => `${ctx.format(bar.start, void 0)}\u2013${ctx.format(bar.end, void 0)}`),
        series: [{ name: ctx.label(measure), kind: "main", values: bars.map((bar) => bar.value), format: ctx.formatOf(measure) }]
      };
    }
  }
  // What draws it, in the page only
  // A click on a bar filters by on its bin, { between: [start, end] }; a click on the selected bar clears it
});

// src/components/heatmap-chart/index.js
import { defineBuiltin as defineBuiltin8 } from "../../src/registry.js";
import { BY_MISTAKES, GRANULARITIES } from "../../src/attributes.js";
import { splitList as splitList3 } from "../../src/query_spec.js";
import { heatmapAxes, heatmapCells } from "../../src/components/chart_shapes.js";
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
    shape: "heatmap",
    // The block of its shape (src/outputs/content.js): in the outputs only
    block(answer, ctx) {
      const { x, y } = heatmapAxes({ by: ctx.attr("by") }, ctx.spec);
      const { values: _values, ...cells } = heatmapCells(answer.rows, { x, y, measure: ctx.spec.measures[0], sorted: !ctx.attr("sort-by") });
      return { cells, format: ctx.formatOf(ctx.spec.measures[0]), series: [] };
    }
  }
  // What draws it, in the page only
});

// src/components/funnel-chart/index.js
import { defineBuiltin as defineBuiltin9 } from "../../src/registry.js";
import { splitList as splitList4 } from "../../src/query_spec.js";
import { funnelSteps, namesOf } from "../../src/components/chart_shapes.js";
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
    shape: "horizontal-bars",
    // The block of its shape (src/outputs/content.js): in the outputs only
    block(answer, ctx) {
      const { spec, by } = ctx;
      const steps = funnelSteps(answer.rows, { measures: spec.measures, by, labels: namesOf(spec.measures, ctx) });
      return {
        categories: steps.map((step) => ctx.labelText(step.name)),
        series: [{ name: ctx.label(spec.measures[0]), kind: "main", values: steps.map((step) => step.value), format: ctx.formatOf(spec.measures[0]) }],
        shares: steps.map((step) => step.share)
      };
    }
  }
  // What draws it, in the page only
});

// src/components/waterfall-chart/index.js
import { defineBuiltin as defineBuiltin10 } from "../../src/registry.js";
import { splitList as splitList5 } from "../../src/query_spec.js";
import { answerLabels } from "../../src/export.js";
import { measureName, waterfallSteps } from "../../src/components/chart_shapes.js";
var on = (value) => value !== null && value !== void 0 && value !== "false";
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
    shape: "steps",
    // The block of its shape (src/outputs/content.js): in the outputs only
    block(answer, ctx) {
      const { spec, by } = ctx;
      const rows = answer.rows || [];
      const labels = answerLabels(answer);
      const values = by ? rows.map((row) => row[spec.measures[0]]) : spec.measures.map((name) => rows[0]?.[name]);
      const names2 = by ? rows.map((row) => ctx.labelText(row[by])) : spec.measures.map((name) => measureName(name, labels));
      const total = on(ctx.attr("total"));
      const steps = waterfallSteps(values, { start: !by, total });
      return {
        categories: [...names2, ...total ? [ctx.attr("total").trim() || ctx.msg("output.total")] : []],
        steps,
        series: [{ name: ctx.label(spec.measures[0]), kind: "main", values: steps.map((step) => step.value), format: ctx.formatOf(spec.measures[0]) }]
      };
    }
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
    block: "value",
    queries: previousQuery2
  }
  // What draws it, in the page only
});

// src/components/data-table/index.js
import { defineBuiltin as defineBuiltin13 } from "../../src/registry.js";
import { BY_MISTAKES as BY_MISTAKES2, GRANULARITIES as GRANULARITIES2, maxHeight } from "../../src/attributes.js";
import { CELL_FORMATS } from "../../src/format.js";
import { totalsSpec } from "../../src/components/table_helpers.js";
var on2 = (value) => value !== null && value !== void 0 && value !== "false";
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
    block: "table",
    // totals: the total row, computed by the engine
    queries: (spec, attrs) => {
      const totals = on2(attrs.totals) ? totalsSpec(spec) : null;
      return totals ? { totals } : {};
    }
  }
  // What draws it, in the page only
});

// src/components/leaderboard-table/index.js
import { defineBuiltin as defineBuiltin14 } from "../../src/registry.js";
import { MEASURE_MISTAKES, valueCompare } from "../../src/attributes.js";
import { comparisonMethod, splitList as splitList6 } from "../../src/query_spec.js";
import { change, LEADERBOARD_ROWS, previousOf, previousSpec, TABLE_ROWS } from "../../src/components/explorer_model.js";
function methodOf(attrs, state) {
  try {
    return comparisonMethod(attrs.compare ?? null, state.options?.period_comparison_method);
  } catch {
    return null;
  }
}
var sizeOf = (attrs) => parseInt(attrs.limit, 10) || LEADERBOARD_ROWS;
var isNumber = (value) => typeof value === "number" && Number.isFinite(value);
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
      const selected2 = [].concat(state.filters?.[by] ?? []).filter((value) => typeof value !== "object");
      const others = omit(spec.filters || {}, by);
      const total = { ...spec, dimensions: spec.mode === "table" ? [] : null, sort_by: null, limit: null, filters: spec.mode === "table" || Object.keys(others).length ? others : null };
      const chosen = selected2.length && !attrs.columns ? { ...spec, filters: { ...spec.filters || {}, [by]: selected2.length > 1 ? selected2 : selected2[0] }, limit: null } : null;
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
    shape: "horizontal-bars",
    // The block of its shape (src/outputs/content.js): in the outputs only
    block(answer, ctx) {
      const { spec, by } = ctx;
      const measure = spec.measures[0];
      const size = parseInt(ctx.attr("limit"), 10) || LEADERBOARD_ROWS;
      const rows = (answer.rows || []).slice(0, size);
      const total = rows.reduce((sum, row) => sum + (isNumber(row[measure]) ? row[measure] : 0), 0);
      return {
        categories: rows.map((row) => ctx.labelText(row[by])),
        series: [{ name: ctx.label(measure), kind: "main", values: rows.map((row) => isNumber(row[measure]) ? row[measure] : null), format: ctx.formatOf(measure) }],
        shares: rows.map((row) => isNumber(row[measure]) && total ? row[measure] / total : null),
        previous: rows.map((row) => previousOf(row, answer, measure)),
        changes: rows.map((row) => change(row[measure], previousOf(row, answer, measure)).ratio)
      };
    }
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
var on3 = (value) => value !== null && value !== void 0 && value !== "false";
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
        if (on3(attrs.horizontal)) {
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

// src/outputs/kinds.js
var OUTPUT_TAGS = Object.freeze({
  "output-email": "email",
  "output-teams": "teams",
  "output-slack": "slack",
  "output-google-chat": "google_chat",
  "output-xlsx": "xlsx",
  "output-png": "png"
});
var FILE_KINDS = ["xlsx", "png"];
var ONE_PER_DOCUMENT = ["email", "teams", "slack", "google_chat"];
var KIND_LABELS = Object.freeze({ dashboard: "Dashboard", email: "Email", teams: "Teams", slack: "Slack", google_chat: "Google Chat", xlsx: "Excel", png: "PNG" });
var FOR_WORDS = ["dashboard", ...KINDS];
var DEFAULT_ROWS = Object.freeze({ email: 25, teams: 10, slack: 20, google_chat: 10 });
var CHANNEL_ROWS = Object.freeze({ email: 500, teams: 50, slack: 100, google_chat: 50 });
var LIMITS = Object.freeze({
  emailHtmlWarning: 90 * 1024,
  emailHtml: 100 * 1024,
  attachments: 10 * 1024 * 1024,
  teamsCard: 28 * 1024,
  teamsComponents: 6,
  teamsColumns: 6,
  slackBlocks: 50,
  slackCharts: 2,
  slackSeries: 12,
  slackPoints: 20,
  slackLabel: 20,
  slackTitle: 50,
  slackTableRows: 100,
  slackTableColumns: 20,
  slackTableCharacters: 1e4,
  slackText: 3e3,
  slackFields: 10,
  googleChatBytes: 32e3,
  googleChatWidgets: 100,
  googleChatGridColumns: 3,
  googleChatBars: 10,
  pngMinWidth: 300,
  pngMaxWidth: 2e3,
  graphAttachment: 3 * 1024 * 1024
});
function isContent(node) {
  const tag = node.tag;
  return tag !== "#text" && tag !== "#root" && !Object.hasOwn(OUTPUT_TAGS, tag) && !tag.startsWith("source-") && !["script", "style", "template", "url-state", "head", "meta", "link", "title", "noscript", "example-bar", STATIC_TAG].includes(tag);
}
var FILTER_TAGS = ["period-filter", "value-filter", "option-filter"];
var DATA_KINDS = ["chart", "value", "table", "explore"];
function scopeDocument(root, { bundle = null, defined = null } = {}) {
  if (root.scoped) {
    return root;
  }
  const absent = new Set(bundle?.absent || []);
  const nodes = Array.from(elements(root));
  const own = defined ? defined(nodes) : /* @__PURE__ */ new Map();
  for (const node of nodes) {
    if (own.has(node.tag)) {
      node.definition = own.get(node.tag);
    } else if (absent.has(node.tag)) {
      node.definition = null;
      node.unavailable = true;
    }
  }
  root.scoped = true;
  return root;
}
var definitionAt = (node) => typeof node === "string" ? definitionOf(node) : node.definition !== void 0 ? node.definition : definitionOf(node.tag);
var kindOf = (node) => definitionAt(node)?.manifest.kind ?? null;
var isChart = (node) => kindOf(node) === "chart";
var isData = (node) => DATA_KINDS.includes(kindOf(node));
function blockOf(node) {
  const definition = definitionAt(node);
  return definition ? definition.outputs?.block ?? (isKeyFigure(definition) ? "kpi" : null) : null;
}
var NATIVE_SHAPES = ["bars", "lines", "areas", "pie", "doughnut", "bins", "horizontal-bars"];
var shapeOf = (node) => definitionAt(node)?.outputs?.shape ?? null;
var drawsNatively = (node) => NATIVE_SHAPES.includes(shapeOf(node));
var isSlackChart = drawsNatively;
var isTeamsChart = drawsNatively;
var LAYOUT_VERDICTS = {
  "tab-group": {
    email: { simplified: "is drawn as stacked sections in the email" },
    slack: { simplified: "is drawn as stacked sections in Slack" },
    "*": "pass"
  },
  // Commentary: its text in every message, its values only in the file
  "bi-markdown": {
    "*": "pass",
    xlsx: { simplified: 'leaves its text out of the file: its values are in "Key figures"' },
    png: { refused: "is not a chart: <output-png> draws charts only" }
  }
};
function entriesOf(node) {
  const definition = definitionAt(node);
  if (definition) {
    return channelVerdicts(definition);
  }
  return Object.hasOwn(LAYOUT_VERDICTS, node.tag) ? LAYOUT_VERDICTS[node.tag] : null;
}
function verdictOf(node, kind) {
  const entries = entriesOf(node);
  return entries ? verdictsOf(entries, node.attrs || {})[kind] : null;
}
function problemsOfNode(node) {
  return problemsOf(definitionAt(node)?.outputs?.problems, node.attrs || {});
}
function partsOf(node) {
  const parts = definitionAt(node)?.outputs?.parts;
  return parts ? parts(node.attrs || {}) : null;
}
function verdictTable() {
  const tags = [...definitions().map((definition) => definition.tag), ...Object.keys(LAYOUT_VERDICTS)];
  return Object.fromEntries(tags.map((tag) => [tag, Object.fromEntries(KINDS.map((kind) => [kind, verdictOf({ tag, attrs: {} }, kind).level]))]));
}
function componentName(node) {
  return node.attrs?.id ? `<${node.tag} id="${node.attrs.id}">` : `<${node.tag}>`;
}
var outputName = (output) => output.id || output.kind;

// src/outputs/select.js
function readOutputs(root) {
  const outputs = [];
  for (const node of elements2(root)) {
    if (Object.hasOwn(OUTPUT_TAGS, node.tag)) {
      const id = (node.attrs.id || "").trim() || null;
      outputs.push({ node, tag: node.tag, kind: OUTPUT_TAGS[node.tag], id, attrs: node.attrs, name: id || OUTPUT_TAGS[node.tag] });
    }
  }
  return outputs;
}
function parseFor(value) {
  const words = String(value ?? "").split(/[\s,]+/).filter(Boolean);
  return {
    kinds: words.filter((word) => FOR_WORDS.includes(word.toLowerCase())).map((word) => word.toLowerCase()),
    ids: words.filter((word) => word.startsWith("#") && word.length > 1).map((word) => word.slice(1)),
    unknown: words.filter((word) => !FOR_WORDS.includes(word.toLowerCase()) && !(word.startsWith("#") && word.length > 1))
  };
}
var takesFor = (node) => node.tag !== "label" && node.tag !== "output" && Object.hasOwn(node.attrs || {}, "for");
function blockedBy(node, output) {
  for (const element of [node, ...ancestors(node)]) {
    if (takesFor(element)) {
      const { kinds, ids } = parseFor(element.attrs.for);
      if (!kinds.includes(output.kind) && !(output.id && ids.includes(output.id))) {
        return element;
      }
    }
  }
  return null;
}
var allowedIn = (node, output) => !node.hidden && !blockedBy(node, output);
function forElements(root) {
  return Array.from(elements2(root)).filter(takesFor);
}
var WRAPPERS = /* @__PURE__ */ new Set(["html", "body", "bi-dashboard"]);
function topContent(root) {
  const out = [];
  const walk = (node) => {
    for (const child of node.children || []) {
      if (child.tag === "#text") {
        if (child.text.trim() && node !== root) {
          out.push(child);
        }
      } else if (WRAPPERS.has(child.tag)) {
        walk(child);
      } else if (isContent(child)) {
        out.push(child);
      }
    }
  };
  walk(root);
  return out;
}
var hidden = (node) => [...ancestors(node)].some((parent) => !isContent(parent) && !WRAPPERS.has(parent.tag));
function selection(root, output) {
  const include2 = output.attrs.include;
  const problems = [];
  if (include2 === void 0) {
    return { nodes: topContent(root).filter((node) => node.tag === "#text" || allowedIn(node, output)), problems };
  }
  const { selectors, error } = parseSelectors(include2);
  if (error) {
    problems.push({ code: "output-selector", selector: error.text, reason: error.reason });
    return { nodes: [], problems };
  }
  const candidates = Array.from(elements2(root)).filter((node) => isContent(node) && !WRAPPERS.has(node.tag) && !hidden(node));
  const chosen = /* @__PURE__ */ new Set();
  for (const selector of selectors) {
    const found = candidates.filter((node) => matches(node, selector));
    if (!found.length) {
      problems.push({ code: "output-selector-empty", selector: selector.text });
      continue;
    }
    for (const node of found) {
      const blocker = blockedBy(node, output);
      if (blocker) {
        problems.push({ code: "output-for-conflict", selector: selector.text, node, blocker });
      } else {
        chosen.add(node);
      }
    }
  }
  const nodes = candidates.filter((node) => chosen.has(node) && ![...ancestors(node)].some((parent) => chosen.has(parent)));
  return { nodes, problems };
}
function* selected(nodes, output) {
  for (const node of nodes) {
    if (node.tag === "#text" || !allowedIn(node, output)) {
      continue;
    }
    yield node;
    for (const child of elements2(node)) {
      if (isContent(child) && allowedIn(child, output) && ![...ancestors(child)].some((parent) => parent !== node && !isContent(parent))) {
        yield child;
      }
    }
  }
}

// src/outputs/plan.js
import { queryKey } from "../../src/outputs/key.js";
import { queryOf } from "../../src/registry.js";
import { isKeyFigure as isKeyFigure2 } from "../../src/verdicts.js";
import { todayIn } from "../../src/outputs/text.js";

// src/outputs/dashboard_script.js
import { DashboardScriptError, assertDashboardScript, checkResult, readScript } from "../../src/dashboard_script.js";
import { escapeHtml } from "../../src/format.js";
import { elements as elements3, parseTree } from "../../src/outputs/tree.js";
import { withViewDefaults } from "../../src/outputs/view_defaults.js";
var MARK = "data-bic-n";
var VOID = /* @__PURE__ */ new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
function pageHtml(root) {
  const nodes = [];
  const write = (node) => {
    if (node.tag === "#text") {
      return ["script", "style"].includes(node.parent?.tag) ? node.text : escapeHtml(node.text);
    }
    nodes.push(node);
    const attributes = Object.entries(node.attrs).map(([name, value]) => ` ${name}="${escapeHtml(value)}"`).join("");
    const start = `<${node.tag} ${MARK}="${nodes.length - 1}"${attributes}>`;
    return VOID.has(node.tag) ? start : `${start}${node.children.map(write).join("")}</${node.tag}>`;
  };
  const all = Array.from(elements3(root));
  const [html, body] = ["html", "body"].map((tag) => all.find((node) => node.tag === tag));
  const text = body ? root.children.map(write).join("") : `<html${html?.attrs.lang ? ` lang="${escapeHtml(html.attrs.lang)}"` : ""}><head></head><body>${(html || root).children.map(write).join("")}</body></html>`;
  return { html: `<!DOCTYPE html>${text}`, nodes };
}
var scriptPage = (root) => readScript(root) ? pageHtml(root) : null;
var shows = (node) => !("hidden" in node.attrs) && !/(^|;)\s*display\s*:\s*none/i.test(node.attrs.style || "");
async function applyDashboardScript(root, { page: page3, answers = {}, errors = {}, state, today, lang, run, validate = null, scope = {} }) {
  if (!page3) {
    return { root, asked: [], missing: [] };
  }
  assertDashboardScript(root);
  const script = readScript(root);
  const { html, asked, missing } = await run(script.code, { html: page3.html, day: today, lang, state: { filters: state.filters, dateRange: state.dateRange, options: state.options }, answers, errors });
  if (missing) {
    return { root: null, asked, missing };
  }
  const result = scopeDocument(withViewDefaults(parseTree(html)), scope);
  const originals = /* @__PURE__ */ new Map();
  for (const node of elements3(result)) {
    const original = page3.nodes[node.attrs[MARK] ?? -1] ?? null;
    delete node.attrs[MARK];
    originals.set(node, original);
    node.offset = original?.offset ?? script.node.offset;
    node.children.filter((child) => child.tag === "#text").forEach((child) => {
      child.offset = node.offset;
    });
    node.hidden = !shows(node);
    node.added = !original;
    if (original && node.tag.startsWith("output-")) {
      node.scripted = new Set(Object.keys(node.attrs).filter((name) => node.attrs[name] !== original.attrs[name]));
    }
  }
  checkResult(result, { original: root, originalOf: (node) => originals.get(node) });
  if (validate) {
    const clean2 = (text) => text.replace(/ data-bic-n="\d+"/g, "");
    const before = new Set(validate(clean2(page3.html)));
    const added = validate(clean2(html)).find((message) => !before.has(message));
    if (added) {
      throw new DashboardScriptError(`The page the dashboard script leaves: ${added}`);
    }
  }
  return { root: result, asked, missing: [] };
}

// src/outputs/plan.js
import { checkAnswersFile } from "../../src/outputs/answers_file.js";
import { STATIC_TAG as STATIC_TAG2, attributeProblem, staticAnswer } from "../../src/static_data.js";
var OPTIONS_OF_THE_PAGE = ["date_granularity", "period_comparison_method"];
var DATE = /^\d{4}-\d{2}-\d{2}$/;
var labelOf = (node, name) => {
  const label2 = node.attrs.label;
  if (label2 !== void 0 && label2.trim()) {
    return label2.trim();
  }
  const text = String(name ?? "").replace(/[_-]+/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
};
function frozenState(root, { today }) {
  const state = { filters: {}, dateRange: null, options: {} };
  const said = [];
  for (const node of elements4(root)) {
    if (!FILTER_TAGS.includes(node.tag)) {
      continue;
    }
    const text = (node.attrs.default ?? "").trim();
    if (!text) {
      continue;
    }
    if (node.tag === "period-filter") {
      if (state.dateRange) {
        continue;
      }
      const dates = splitList9(text);
      const range = dates.length === 2 && dates.every((date) => DATE.test(date)) ? dates : presetRange(text, (node.attrs.max || "").trim() || today);
      if (range) {
        state.dateRange = [String(range[0]), String(range[1])];
        said.push({ kind: "period", range: state.dateRange, preset: dates.length === 2 ? null : text });
      }
      continue;
    }
    if (node.tag === "option-filter") {
      const option = (node.attrs.option || "").trim();
      if (!option) {
        continue;
      }
      state.options[option] = text === "true" ? true : text === "false" ? false : text;
      if (!OPTIONS_OF_THE_PAGE.includes(option)) {
        said.push({ kind: "option", label: labelOf(node, option), values: [text] });
      }
      continue;
    }
    const dimension = (node.attrs.dimension || "").trim();
    if (!dimension) {
      continue;
    }
    const type = (node.attrs.type || "").trim();
    let value;
    if (type === "text") {
      value = { contains: text };
    } else if (type === "range") {
      const ends = text.split(",").map((end) => end.trim() === "" ? null : Number(end.trim()));
      value = ends.length === 2 && ends.every((end) => end === null || Number.isFinite(end)) && ends.some((end) => end !== null) ? { between: ends } : null;
    } else {
      const values = splitList9(text);
      value = values.length > 1 ? values : values[0] ?? null;
    }
    if (value !== null && value !== void 0) {
      state.filters[dimension] = value;
      const shown2 = value.contains !== void 0 ? [`\u201C${value.contains}\u201D`] : value.between ? [`${value.between[0] ?? "\u2026"} \u2013 ${value.between[1] ?? "\u2026"}`] : [].concat(value);
      said.push({ kind: "filter", label: labelOf(node, dimension), values: shown2.map(String) });
    }
  }
  return { state, selection: said };
}
function writtenRows(node) {
  const name = (node.attrs?.table || "").trim();
  let root = node;
  while (root.parent) {
    root = root.parent;
  }
  const written = name ? Array.from(elements4(root)).find((one) => one.tag === STATIC_TAG2 && (one.attrs.name || "").trim() === name) : null;
  return written ? { name, text: written.children.map((child) => child.text ?? "").join("") } : null;
}
function rowsOfPage(node) {
  const written = writtenRows(node);
  return written && ((spec) => {
    try {
      const refused = attributeProblem(node.tag, node.attrs);
      return refused ? { error: refused.message } : staticAnswer(written.name, written.text, spec);
    } catch (error) {
      return { error: error.message };
    }
  });
}
function componentQueries(node, given) {
  const state = writtenRows(node) ? { ...given, filters: {}, dateRange: null } : given;
  const definition = definitionAt(node);
  if (!definition) {
    return [];
  }
  const attrs = { ...node.attrs };
  const parts = partsOf(node);
  if (parts) {
    return parts.map((part) => ({ role: part.role, spec: componentQueries({ tag: part.tag, attrs: part.attrs }, state)[0].spec, tag: part.tag, attrs: part.attrs }));
  }
  const spec = queryOf(definition, attrs, state);
  const others = definition.outputs?.queries ?? (isKeyFigure2(definition) ? previousQuery3 : null);
  const more = others ? others(spec, attrs, state) : {};
  return [{ role: "main", spec }, ...Object.entries(more).filter(([, one]) => one).map(([role, one]) => ({ role, spec: one }))];
}
function componentRef(root) {
  const counts = {};
  const names2 = /* @__PURE__ */ new Map();
  for (const node of elements4(root)) {
    counts[node.tag] = (counts[node.tag] || 0) + 1;
    names2.set(node, node.attrs.id ? `#${node.attrs.id}` : `${node.tag}:${counts[node.tag]}`);
  }
  return (node) => names2.get(node);
}
function askedOutputs(outputs, asked) {
  const wanted = [].concat(asked ?? []).map((word) => String(word).replace(/^#/, "").trim()).filter(Boolean);
  if (!wanted.length) {
    return outputs;
  }
  const found = outputs.filter((output) => wanted.includes(output.id) || wanted.includes(output.kind));
  const unknown = wanted.filter((word) => !outputs.some((output) => output.id === word || output.kind === word));
  if (unknown.length) {
    throw new Error(`The document has no output ${unknown.map((word) => `"${word}"`).join(", ")}: it has ${outputs.map((output) => output.id ? `#${output.id}` : output.kind).join(", ") || "none"}.`);
  }
  return found;
}
function outputComponents(root, output) {
  const { nodes } = selection(root, output);
  return Array.from(selected(nodes, output)).filter((node) => isData(node) && verdictOf(node, output.kind)?.level !== "refused");
}
async function planOutputs(html, { today, timezone: timezone2 = "UTC", outputs: asked, answers: known = null, lang, bundle = null, defined = null, runScript, validate } = {}) {
  if (known) {
    checkAnswersFile(known);
  }
  const given = typeof html === "string" ? parseTree2(html) : html;
  const page3 = scriptPage(given);
  const written = scopeDocument(withViewDefaults2(given), { bundle, defined });
  const day = today || known?.as_of || todayIn(timezone2);
  if (!DATE.test(day)) {
    throw new Error(`today is a day, YYYY-MM-DD: got "${day}"`);
  }
  const { state, selection: said } = frozenState(written, { today: day });
  const [answers, errors] = [known?.answers || {}, known?.errors || {}];
  const script = await applyDashboardScript(written, { page: page3, answers, errors, state, today: day, lang: lang || languageOf(written), run: runScript, validate, scope: { bundle, defined } });
  const root = script.root || written;
  const ref = componentRef(root);
  const queries = /* @__PURE__ */ new Map();
  const ask = (name, { key, spec }, keys) => {
    if (!queries.has(key)) {
      queries.set(key, { key, spec, components: [] });
    }
    const entry = queries.get(key);
    if (!entry.components.includes(name)) {
      entry.components.push(name);
    }
    if (!keys.includes(key)) {
      keys.push(key);
    }
  };
  const outputs = askedOutputs(readOutputs(root), asked).map((output) => {
    const keys = [];
    script.asked.forEach((query) => ask("dashboard script", query, keys));
    for (const node of script.root ? outputComponents(root, output).filter((one) => !writtenRows(one)) : []) {
      for (const { spec } of componentQueries(node, state)) {
        ask(ref(node), { key: queryKey(spec), spec }, keys);
      }
    }
    return { id: output.id, kind: output.kind, name: output.name, queries: keys };
  });
  return { as_of: day, today: day, timezone: timezone2, state, selection: said, complete: Boolean(script.root), queries: Array.from(queries.values()).filter(({ key }) => !answers[key] && !errors[key]), outputs };
}
var languageOf = (root) => root.children.find((node) => node.tag === "html")?.attrs.lang || "en";

// src/outputs/render.js
import { withViewDefaults as withViewDefaults3 } from "../../src/outputs/view_defaults.js";
import { parseTree as parseTree3, lineOf } from "../../src/outputs/tree.js";

// src/outputs/check.js
import { elements as elements5 } from "../../src/outputs/tree.js";
import { parseSelectors as parseSelectors2 } from "../../src/outputs/selector.js";
var PLACEHOLDERS = ["period", "as_of", "title"];
var TEMPLATE_ATTRIBUTES = ["subject", "title", "text", "file-name", "preheader"];
var PLACES = /* @__PURE__ */ new Set(["#root", "html", "body", "bi-dashboard"]);
var LAYOUT_TAGS = Object.keys(LAYOUT_VERDICTS);
var hasParts = (node) => Boolean(definitionAt(node)?.outputs?.parts);
var CHANNEL = { email: "the email", teams: "Teams", slack: "Slack", google_chat: "Google Chat", xlsx: "the Excel file", png: "the PNG files" };
function editDistance(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      current.push(Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    }
    previous = current;
  }
  return previous[b.length];
}
function closestId(text, ids) {
  if (!text.startsWith("#")) {
    return null;
  }
  const wanted = text.slice(1);
  let best = null;
  let distance = 3;
  for (const id of ids) {
    const found = editDistance(wanted, id);
    if (found < distance) {
      best = id;
      distance = found;
    }
  }
  return best === null ? null : `#${best}`;
}
var LITERAL_FIGURE = /(?:[\u20ac$\u00a3]\s?\d)|(?:\d[\d.,\u00a0 ]*\s?(?:%|\u20ac|\$|\u00a3|k\u20ac|M\u20ac|\bk\b|\bM\b))/;
function placeholders(value) {
  const unknown = [];
  const rest = String(value ?? "").replace(/\{([^{}]*)\}/g, (whole, name) => {
    if (!PLACEHOLDERS.includes(name.trim())) {
      unknown.push(whole);
    }
    return " ";
  });
  return { unknown, rest };
}
var isTimeZone = (zone) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};
var isHttpsLink = (value) => /^https:\/\/[^\s/@]+(\/[^\s]*)?$/i.test(String(value ?? "").trim());
function checkOutputs(root, { bundle = null, defined = null } = {}) {
  scopeDocument(root, { bundle, defined });
  const problems = [];
  const outputs = readOutputs(root);
  const add = (level, code, node, message, { attribute, output } = {}) => {
    problems.push({ level, code, offset: node?.offset ?? 0, tag: node?.tag ?? null, ...attribute ? { attribute } : {}, message, ...output ? { output } : {} });
  };
  const ids = Array.from(elements5(root)).map((node) => node.attrs.id).filter(Boolean);
  const fragment = !Array.from(elements5(root)).some((node) => !Object.hasOwn(OUTPUT_TAGS, node.tag) && !PLACES.has(node.tag) && node.tag !== "head");
  const declared = new Set(outputs.map((output) => output.kind));
  const outputIds = new Set(outputs.map((output) => output.id).filter(Boolean));
  for (const node of forElements(root)) {
    const { kinds, ids: forIds, unknown } = parseFor(node.attrs.for);
    for (const word of unknown) {
      add("warning", "output-for-unknown", node, `for="${node.attrs.for}": "${word}" is not an output (${[...KINDS, "dashboard"].join(", ")}, or the #id of one).`, { attribute: "for" });
    }
    for (const kind of kinds.filter((kind2) => kind2 !== "dashboard" && !declared.has(kind2))) {
      add("warning", "output-for-unknown", node, `for="${node.attrs.for}": the document has no <output-${kind}>.`, { attribute: "for" });
    }
    for (const id of forIds.filter((id2) => !outputIds.has(id2))) {
      add("warning", "output-for-unknown", node, `for="${node.attrs.for}": no output has id="${id}".`, { attribute: "for" });
    }
  }
  if (!outputs.length) {
    return problems;
  }
  const seenKinds = /* @__PURE__ */ new Map();
  const seenIds = /* @__PURE__ */ new Map();
  for (const output of outputs) {
    const { node, tag, kind } = output;
    if (!PLACES.has(node.parent?.tag)) {
      add("error", "output-placement", node, `<${tag}> must be a direct child of the page (or of <bi-dashboard>), after the content: not inside <${node.parent.tag}>.`, { output: output.name });
    }
    if (node.children.some((child) => child.tag !== "#text" || child.text.trim())) {
      add("error", "output-placement", node, `<${tag}> has no content: write <${tag} ...></${tag}>.`, { output: output.name });
    }
    if (ONE_PER_DOCUMENT.includes(kind) && seenKinds.has(kind)) {
      add("error", "output-duplicate", node, `Two <${tag}>: one per document.`, { output: output.name });
    }
    seenKinds.set(kind, [...seenKinds.get(kind) || [], output]);
    if (output.id) {
      if (seenIds.has(output.id)) {
        add("error", "output-id", node, `id="${output.id}" is used by two outputs: each needs its own.`, { attribute: "id", output: output.name });
      }
      seenIds.set(output.id, output);
    }
  }
  for (const kind of FILE_KINDS) {
    const many = seenKinds.get(kind) || [];
    if (many.length > 1) {
      for (const output of many.filter((one) => !one.id)) {
        add("error", "output-id", output.node, `Two <${output.tag}> need an id each: id="..." names the file in attach and in for.`, { attribute: "id", output: output.name });
      }
    }
  }
  for (const output of outputs) {
    const { node, tag, kind, attrs } = output;
    const name = output.name;
    for (const attribute of TEMPLATE_ATTRIBUTES.filter((one) => Object.hasOwn(attrs, one))) {
      if (node.scripted?.has(attribute)) {
        continue;
      }
      const { unknown, rest } = placeholders(attrs[attribute]);
      for (const word of unknown) {
        add("error", "output-placeholder", node, `${attribute} of <${tag}>: ${word} is not a placeholder: write {period}, {as_of} or {title}.`, { attribute, output: name });
      }
      if (attribute !== "file-name" && LITERAL_FIGURE.test(rest)) {
        add("warning", "output-literal-figure", node, `${attribute} of <${tag}> writes a figure: the engine did not answer it, and it will not change. Use {period}, {as_of} or {title} there, and the figures in the content.`, { attribute, output: name });
      }
    }
    if (Object.hasOwn(attrs, "link") && !isHttpsLink(attrs.link)) {
      add("error", "output-attribute", node, `link of <${tag}> is an https address: link="https://example.com/dashboards/sales".`, { attribute: "link", output: name });
    }
    if (Object.hasOwn(attrs, "timezone") && !isTimeZone(attrs.timezone)) {
      add("error", "output-attribute", node, `timezone="${attrs.timezone}" of <${tag}> is not a time zone: an IANA name such as Europe/Paris.`, { attribute: "timezone", output: name });
    }
    if (Object.hasOwn(attrs, "max-rows") && !/^[1-9]\d{0,5}$/.test(attrs["max-rows"].trim())) {
      add("error", "output-attribute", node, `max-rows of <${tag}> is a number of rows: max-rows="20".`, { attribute: "max-rows", output: name });
    }
    if (kind === "png" && Object.hasOwn(attrs, "width")) {
      const width = Number(attrs.width);
      if (!Number.isInteger(width) || width < LIMITS.pngMinWidth || width > LIMITS.pngMaxWidth) {
        add("error", "output-attribute", node, `width of <${tag}> is a number of pixels from ${LIMITS.pngMinWidth} to ${LIMITS.pngMaxWidth}: width="1200".`, { attribute: "width", output: name });
      }
    }
    if (kind === "email" && Object.hasOwn(attrs, "attach")) {
      const words = attrs.attach.split(/[\s,]+/).filter(Boolean);
      if (!words.length) {
        add("error", "output-attach", node, `attach of <${tag}> is a list of ids of file outputs: attach="#data, #chart".`, { attribute: "attach", output: name });
      }
      for (const word of words) {
        const target = word.startsWith("#") ? outputs.find((one) => one.id === word.slice(1)) : null;
        if (!word.startsWith("#")) {
          add("error", "output-attach", node, `attach="${attrs.attach}": "${word}" is not an id. Give the id of an <output-xlsx> or an <output-png>: attach="#data".`, { attribute: "attach", output: name });
        } else if (!target && !fragment) {
          add("error", "output-attach", node, `attach="${attrs.attach}": no output has id="${word.slice(1)}".`, { attribute: "attach", output: name });
        } else if (target && !FILE_KINDS.includes(target.kind)) {
          add("error", "output-attach", node, `attach="${attrs.attach}": ${word} is an <${target.tag}>: only <output-xlsx> and <output-png> can be attached.`, { attribute: "attach", output: name });
        }
      }
    }
  }
  for (const node of elements5(root)) {
    if (FILTER_TAGS.includes(node.tag) && Object.hasOwn(node.attrs, "required") && node.attrs.required !== "false" && !(node.attrs.default || "").trim()) {
      const what = node.tag === "period-filter" ? "a period" : "a value";
      add("error", "output-required-filter", node, `${componentName(node)} is required and has no default: a static output cannot ask for ${what}. Give it a default.`, { attribute: "default", output: outputs.map(outputName).join(", ") });
    }
  }
  for (const output of outputs) {
    const { node: outputNode, tag, kind } = output;
    const name = output.name;
    const channel = CHANNEL[kind];
    const { nodes, problems: chosen } = selection(root, output);
    for (const problem of chosen) {
      if (problem.code === "output-selector") {
        add("error", "output-selector", outputNode, `include of <${tag}>: "${problem.selector}": ${problem.reason}. A selector is a type, #id, .class, [attr] or [attr="value"], or several separated by spaces (#detail bar-chart).`, { attribute: "include", output: name });
      } else if (problem.code === "output-selector-empty") {
        if (fragment) {
          continue;
        }
        const suggestion = closestId(problem.selector, ids);
        add("error", "output-selector-empty", outputNode, `include of <${tag}>: "${problem.selector}" matches nothing in the document${suggestion ? ` (did you mean "${suggestion}"?)` : ""}.`, { attribute: "include", output: name });
      } else {
        const words = parseFor(problem.blocker.attrs.for);
        const what = [...words.kinds, ...words.ids.map((id) => `#${id}`)].join(", ") || "no output";
        add("error", "output-for-conflict", outputNode, `include of <${tag}>: "${problem.selector}" is for ${what} only (for="${problem.blocker.attrs.for}" on ${componentName(problem.blocker)}): take it out of include, or add ${kind} to its for.`, { attribute: "include", output: name });
      }
    }
    const named = new Set(nodes);
    let charts = 0;
    let slackCharts = 0;
    let teamsCharts = 0;
    let components = 0;
    for (const node of selected(nodes, output)) {
      if (node.unavailable) {
        add("error", "not-in-bundle", node, `${componentName(node)} is not available in this bundle: no output draws it.`, { output: name });
        continue;
      }
      const verdict = verdictOf(node, kind);
      if (!verdict) {
        continue;
      }
      if (kind === "png" && verdict.level === "refused" && !named.has(node)) {
        continue;
      }
      if (verdict.level === "refused") {
        add("error", "output-refused", node, `${componentName(node)} ${verdict.reason}.`, { output: name });
        continue;
      }
      if (verdict.level === "simplified") {
        add("warning", "output-simplified", node, `${componentName(node)} ${verdict.reason}.`, { output: name });
      }
      if (isChart(node) || hasParts(node)) {
        charts += 1;
      }
      if (isData(node) ? blockOf(node) !== "value" : !LAYOUT_TAGS.includes(node.tag)) {
        components += 1;
      }
      for (const problem of problemsOfNode(node)) {
        add("error", "output-refused", node, `${componentName(node)} ${problem.reason.replaceAll("{channel}", channel)}.`, { attribute: problem.attribute, output: name });
      }
      if (kind === "slack" && isSlackChart(node)) {
        slackCharts += 1;
        if (slackCharts > LIMITS.slackCharts && node.added) {
          add("warning", "output-limit", node, `${componentName(node)}: Slack shows ${LIMITS.slackCharts} charts per message: this one is a table there.`, { output: name });
        } else if (slackCharts > LIMITS.slackCharts) {
          add("error", "output-limit", node, `${componentName(node)}: Slack shows ${LIMITS.slackCharts} charts per message. Take this one out of include of <${tag}>: its link "Open the dashboard" leads to it.`, { output: name });
        }
      }
      if (kind === "teams" && isTeamsChart(node)) {
        teamsCharts += 1;
      }
    }
    if (kind === "png" && !charts && !fragment) {
      add("error", "output-refused", outputNode, `<${tag}> draws charts, and its selection has none: include a chart (include="#countries").`, { attribute: "include", output: name });
    }
    if (kind === "teams" && components > LIMITS.teamsComponents) {
      add("warning", "output-limit", outputNode, `<${tag}> takes ${components} components: a Teams card reads best with ${LIMITS.teamsComponents} at most, and holds 28 KB.`, { output: name });
    }
    if (kind === "slack" && slackCharts) {
      add("warning", "output-experimental", outputNode, "Slack charts (data_visualization) are experimental: their blocks follow the documentation, their rendering is not verified yet.", { output: name });
    }
    if (kind === "teams" && teamsCharts) {
      add("warning", "output-experimental", outputNode, "Teams charts on mobile are experimental: their rendering in the iOS and Android apps is not verified yet; each has a text fallback.", { output: name });
    }
  }
  return problems;
}

// src/outputs/render.js
import { DashboardScriptError as DashboardScriptError2 } from "../../src/dashboard_script.js";

// src/outputs/content.js
import { namedIn, splitList as splitList10 } from "../../src/query_spec.js";
import { columnLabel, figureFormat, formatValue, formatVariation, isDateColumn, parseFormat, parseFormats, readVariation, ruleOf, variationBetween } from "../../src/format.js";
import { checkAnswer, formatOf as columnFormat, previousColumn, variationColumn, variationFormat } from "../../src/answer.js";
import { readMarkdown, isSafeMarkdownLink } from "../../src/markdown.js";
import { sourceOfNode } from "../../src/markdown_check.js";
import { refusedLink } from "../../src/outputs/links.js";
import { describeChart } from "../../src/describe.js";
import { definitionOf as definitionOf2 } from "../../src/registry.js";
import { attrOf } from "../../src/definition_context.js";
import { isSafeLink, linkOf } from "../../src/components/table_helpers.js";
import { msg } from "../../src/i18n.js";
import { elements as elements6, textOf, clean } from "../../src/outputs/tree.js";
import { queryKey as queryKey2 } from "../../src/outputs/key.js";
import { dayText, dateTimeText, selectionLine } from "../../src/outputs/text.js";
var drawsAnswer = (node) => {
  const definition = definitionAt(node);
  return Boolean(definition) && ["table", "explore"].includes(definition.manifest.kind) && !definition.query?.none;
};
var CONTAINERS = /* @__PURE__ */ new Set(["div", "section", "article", "header", "footer", "aside", "main", "figure", "details", "nav", "bi-dashboard", "body", "html", "form", "fieldset", "center"]);
var TEXT_BLOCKS = /* @__PURE__ */ new Set(["p", "blockquote", "figcaption", "summary", "address", "pre", "dd", "dt", "caption"]);
var HEADINGS = { h1: 1, h2: 2, h3: 3, h4: 4, h5: 5, h6: 6 };
var ISO_DAY = /^(\d{4}-\d{2}-\d{2})(T00:00:00(\.000)?Z?)?$/;
var present3 = (attrs, name) => Object.hasOwn(attrs, name) && attrs[name] !== "false";
function labelText(value, lang) {
  if (value === null || value === void 0 || value === "") {
    return "\u2014";
  }
  const day = ISO_DAY.exec(String(value));
  if (day) {
    return dayText(day[1], lang, { year: true, month: "short" });
  }
  return typeof value === "number" ? String(value) : String(value);
}
function cellText(value, format, locale) {
  if (format && typeof format === "object" && format.variation) {
    return formatVariation({ value, format: format.variation }, format.of, { locale });
  }
  if (typeof value === "number" || typeof value === "bigint") {
    return formatValue(value, format, { locale });
  }
  const day = ISO_DAY.exec(String(value ?? ""));
  return day ? day[1] : formatValue(value, void 0, { locale });
}
function deltaText(variation, measureFormat, locale) {
  const value = variation?.value;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "";
  }
  const arrow = value > 0 ? "\u25B2" : value < 0 ? "\u25BC" : "\u25A0";
  return `${arrow} ${formatVariation(variation, measureFormat, { locale })}`;
}
function formatOf(attrs, answer, name) {
  const { shared } = parseFormat(attrs.format);
  return namedIn(parseFormats(attrs.format), name) ?? (shared || columnFormat(answer, name) || (present3(attrs, "normalized") ? "pct" : void 0));
}
var labelOf2 = (answer, name) => columnLabel(answer, name);
function partsOf2(node, ctx, style2 = {}) {
  const parts = [];
  for (const child of node.children || []) {
    if (child.tag === "#text") {
      parts.push({ text: child.text, ...style2 });
    } else if (!allowedIn(child, ctx.output) || !isContent(child) || FILTER_TAGS.includes(child.tag)) {
      continue;
    } else if (child.tag === "br") {
      parts.push({ text: "\n", ...style2 });
    } else if (blockOf(child) === "value") {
      parts.push(...ctx.valueParts(child, style2));
    } else if (["strong", "b"].includes(child.tag)) {
      parts.push(...partsOf2(child, ctx, { ...style2, strong: true }));
    } else if (["em", "i"].includes(child.tag)) {
      parts.push(...partsOf2(child, ctx, { ...style2, em: true }));
    } else if (["code", "kbd", "samp"].includes(child.tag)) {
      parts.push({ text: textOf(child), ...style2, code: true });
    } else if (child.tag === "a") {
      const href = (child.attrs.href || "").trim();
      const safe = ctx.ofThePage(child, href) && /^https?:\/\//i.test(href) && isSafeLink(href) && ctx.linkAllowed(href);
      parts.push(...partsOf2(child, ctx, safe ? { ...style2, href } : style2));
    } else {
      parts.push(...partsOf2(child, ctx, style2));
    }
  }
  const merged = [];
  for (const part of parts) {
    const text = part.text === "\n" ? "\n" : part.text.replace(/\s+/g, " ");
    if (text) {
      merged.push({ ...part, text });
    }
  }
  if (merged.length) {
    merged[0] = { ...merged[0], text: merged[0].text.replace(/^ +/, "") };
    const last = merged.length - 1;
    merged[last] = { ...merged[last], text: merged[last].text.replace(/ +$/, "") };
  }
  return merged.filter((part) => part.text);
}
var tidy = (value) => typeof value === "number" && Number.isFinite(value) ? Number(value.toPrecision(12)) : value;
var partsText = (parts) => parts.map((part) => part.text).join("");
function mergeParts(parts) {
  const same = (a, b) => ["strong", "em", "code", "href", "mailto"].every((key) => (a[key] ?? null) === (b[key] ?? null));
  const out = [];
  for (const { tone, ...part } of parts) {
    const last = out[out.length - 1];
    if (last && part.text !== "\n" && last.text !== "\n" && same(last, part)) {
      last.text += part.text;
    } else {
      out.push({ ...part });
    }
  }
  return out;
}
function buildContent(root, output, options) {
  const kind = output.kind;
  const lang = (output.attrs.lang || options.lang || "en").trim() || "en";
  const locale = options.locale || lang;
  const timezone2 = (output.attrs.timezone || options.timezone || "UTC").trim();
  const problems = [];
  const verdicts = [];
  const asked = Number.parseInt(output.attrs["max-rows"], 10);
  const maxRows2 = kind === "xlsx" ? Infinity : Math.min(asked > 0 ? asked : DEFAULT_ROWS[kind] ?? 25, CHANNEL_ROWS[kind] ?? 500);
  const linkHosts = options.linkHosts || null;
  const ctx = {
    output,
    linkAllowed: (href) => !linkHosts || linkHosts.some((host) => new URL(href).host === host),
    // Whether an output takes the address as far as the dashboard script goes; one refused is a problem, once
    ofThePage(node, address) {
      const refused = options.writtenLinks ? refusedLink(address, { written: options.writtenLinks, hosts: linkHosts }) : null;
      if (refused && !problems.some((problem) => problem.node === node && problem.message === refused)) {
        problems.push({ level: options.scriptLinks === "text" ? "warning" : "error", code: "output-script-link", node, message: refused });
      }
      return !refused;
    }
  };
  const given = (key, spec, attrs) => {
    try {
      checkAnswer(spec, options.answers[key]);
    } catch (error) {
      return { error: error.message, key, spec };
    }
    return { ...options.answers[key], key, spec, ...attrs ? { attrs } : {} };
  };
  const answerTo = (node, { spec, attrs }) => {
    const key = queryKey2(spec);
    const rows = rowsOfPage(node);
    if (rows) {
      return { ...rows(spec), written: true, key, spec, ...attrs ? { attrs } : {} };
    }
    if (options.errors?.[key]) {
      return { error: options.errors[key].message || "refused", key, spec };
    }
    return options.answers?.[key] ? given(key, spec, attrs) : { missing: true, key, spec };
  };
  const answerOf = (node, role = "main") => {
    const query = componentQueries(node, options.state).find((one) => one.role === role);
    if (!query) {
      return null;
    }
    return answerTo(node, query);
  };
  const failed = (node, answer) => {
    if (answer?.missing) {
      problems.push({ level: "error", code: "output-answers", node, message: `${componentName(node)} has no answer (key ${answer.key}): run the plan of this document again, with the same today and timezone, and answer each of its queries.` });
      return { type: "unavailable", ref: options.ref(node), title: node.attrs.title || null, message: msg("output.unavailable", { reason: "no answer" }, lang) };
    }
    if (answer?.error) {
      problems.push({ level: options.allowErrors ? "warning" : "error", code: "output-answers", node, message: answer.written ? `${componentName(node)}: ${answer.error}.` : `${componentName(node)}: the engine did not answer (${answer.error}).` });
      return { type: "unavailable", ref: options.ref(node), title: node.attrs.title || null, message: msg("output.unavailable", { reason: answer.error }, lang) };
    }
    return null;
  };
  const values = [];
  const figure = (node, answer) => {
    const measure = answer.spec.measures[0];
    const row = answer.rows?.[0];
    const { format, rules } = figureFormat(node.attrs.format, node.attrs.measure);
    const used = format || columnFormat(answer, measure) || void 0;
    const compared = present3(node.attrs, "compare");
    const attr = node.attrs.variation;
    let variation = compared ? readVariation(row, answer, measure, { attr }) : { value: null, format: "ratio" };
    const column = compared ? previousColumn(answer, measure) : null;
    let previous = column ? row?.[column] ?? null : null;
    if (compared && answer.spec.mode === "table") {
      const before = answerOf(node, "previous")?.rows?.[0]?.[measure];
      previous = typeof before === "number" ? before : null;
      variation = { value: variationBetween(row?.[measure], before, variation.format), format: variation.format };
    }
    const delta = variation.value;
    const good = node.attrs.good || "up";
    const tone = delta === null ? null : good === "none" || delta === 0 ? "neutral" : (good === "down" ? delta <= 0 : delta >= 0) ? "good" : "bad";
    return { measure, row, raw: row?.[measure] ?? null, used, rule: ruleOf(row?.[measure], rules), delta, variation, previous, tone };
  };
  ctx.valueParts = (node, style2 = {}) => {
    const answer = answerOf(node);
    if (!answer || answer.missing || answer.error) {
      failed(node, answer);
      return [{ text: "\u2014", ...style2 }];
    }
    const { raw, used, rule, delta, variation, previous, tone } = figure(node, answer);
    if (!values.some((item) => item.node === node)) {
      values.push({ node, item: null });
    }
    const written = (node.attrs.show || "").trim();
    const show = ["value", "change", "both", "previous"].includes(written) ? written : present3(node.attrs, "compare") ? "both" : "value";
    const label2 = (node.attrs["compare-label"] || "").trim();
    const change2 = () => [{ text: formatVariation(variation, used, { locale }), ...style2, tone }, ...label2 ? [{ text: ` ${label2}`, ...style2 }] : []];
    if (show === "previous") {
      return [{ text: previous === null ? "\u2014" : formatValue(previous, used, { locale }), ...style2 }];
    }
    if (show === "change") {
      return delta === null ? [{ text: "\u2014", ...style2 }] : change2();
    }
    const value = { text: raw === null ? "\u2014" : formatValue(raw, used, { locale }), ...style2, ...rule ? { tone: rule } : {} };
    return show === "both" && delta !== null && raw !== null ? [value, { text: " (", ...style2 }, ...change2(), { text: ")", ...style2 }] : [value];
  };
  const kpi = (node) => {
    const answer = answerOf(node);
    const unavailable = failed(node, answer);
    const measure = answer?.spec?.measures?.[0];
    const title2 = node.attrs.title || (measure ? labelOf2(answer, measure) : "");
    if (unavailable) {
      return { ref: options.ref(node), title: title2, value: "\u2014", raw: null, delta: null, deltaText: "", tone: null, compareLabel: "", unavailable: unavailable.message };
    }
    const { row, used, delta, variation, tone: toneOf } = figure(node, answer);
    const tone = delta === 0 && node.attrs.good !== "none" ? "good" : toneOf;
    return {
      ref: options.ref(node),
      title: title2,
      value: formatValue(row?.[measure], used, { locale }),
      raw: row?.[measure] ?? null,
      format: used,
      delta,
      // (ratio or absolute: how the Excel file writes the change)
      variation: variation.format,
      deltaText: deltaText(variation, used, locale),
      tone,
      compareLabel: delta === null ? "" : (node.attrs["compare-label"] || "").trim()
    };
  };
  const chart = (node, part = null, answerOverride = null) => {
    const attrs = part?.attrs || node.attrs;
    const answer = answerOverride || answerOf(node);
    const unavailable = failed(node, answer);
    if (unavailable) {
      return unavailable;
    }
    const rows = answer.rows || [];
    const meta = answer.meta || {};
    const spec = answer.spec;
    const tag = part?.tag || node.tag;
    const definition = part ? definitionOf2(part.tag) : definitionAt(node);
    const block = {
      type: "chart",
      ref: options.ref(node),
      tag,
      id: node.attrs.id || null,
      title: attrs.title || null,
      horizontal: present3(attrs, "horizontal"),
      stacked: present3(attrs, "stacked") ? attrs.stacked === "percent" ? "percent" : "value" : null,
      categories: [],
      series: [],
      columns: answer.columns || [],
      rows,
      meta,
      spec,
      attrs
    };
    const by = splitList10(attrs.by)[0] || null;
    let dimensions = spec.dimensions?.length ? [...spec.dimensions] : [];
    let time = false;
    const own = typeof definition.outputs?.block === "function" ? definition.outputs.block(answer, outputContext(answer, attrs, by)) : null;
    const drawn = definition.type === "echarts" || typeof definition.outputs?.svg === "function";
    if (!own && (["teams", "slack", "google_chat"].includes(kind) || !drawn)) {
      return answerTable(node, answer);
    }
    const { described: said, ...fields } = own || {};
    Object.assign(block, fields, { shape: definition.outputs?.shape || null });
    if (said) {
      dimensions = said.dimensions;
      time = said.time;
    }
    const head = (name, lower = false) => columnLabel(answer, name, { spec, lang, lower });
    block.categoryLabel = by ? head(by) : dimensions[0] ? head(dimensions[0]) : null;
    const described = definition.describe?.measures?.(spec, attrs) ?? spec.measures;
    const first = dimensions[0];
    time = time || Boolean(first) && isDateColumn(rows.map((row) => row[first]));
    block.alt = describeChart({
      tag,
      title: attrs.title || null,
      measures: described.map((name) => ({ key: name, label: labelOf2(answer, name), format: formatOf(attrs, answer, name) })),
      dimensions,
      dimensionLabel: dimensions.map((name) => head(name, true)).join(", "),
      rows,
      time,
      lang,
      locale
    });
    block.format = block.format || block.series[0]?.format;
    return block;
  };
  const outputContext = (answer, attrs, by) => ({
    spec: answer.spec,
    by,
    attr: attrOf(attrs),
    label: (name) => columnLabel(answer, name, { spec: answer.spec, lang }),
    labelText: (value) => labelText(value, lang),
    formatOf: (name) => formatOf(attrs, answer, name),
    format: (value, format, more) => formatValue(value, format, { locale, ...more }),
    msg: (key, params) => msg(key, params, lang),
    lang,
    locale
  });
  const answerTable = (node, answer) => {
    const rows = answer.rows || [];
    const shown2 = rows.slice(0, maxRows2);
    const columns = (answer.columns || []).map((column) => ({
      key: column.name,
      label: labelOf2(answer, column.name),
      format: formatOf(node.attrs, answer, column.name),
      numeric: rows.some((row) => typeof row[column.name] === "number")
    }));
    return {
      type: "table",
      ref: options.ref(node),
      id: node.attrs.id || null,
      title: node.attrs.title || null,
      columns,
      rows: shown2,
      totalRows: rows.length,
      total: null,
      note: shown2.length < rows.length ? msg("output.rows_shown", { shown: shown2.length, total: rows.length }, lang) : null
    };
  };
  const table = (node) => {
    const answer = answerOf(node);
    const unavailable = failed(node, answer);
    if (unavailable) {
      return unavailable;
    }
    const attrs = node.attrs;
    const rows = answer.rows || [];
    const spec = answer.spec;
    const breakdown = (attrs["breakdown-by"] || "").trim();
    const keys = [...splitList10(attrs.by), ...splitList10(attrs.attributes), ...breakdown ? [breakdown] : [], ...spec.measures];
    const present_ = (key) => !rows.length || rows.some((row) => Object.hasOwn(row, key));
    const columns = keys.filter((key, index) => keys.indexOf(key) === index && present_(key)).map((key) => ({
      key,
      label: labelOf2(answer, key),
      format: spec.measures.includes(key) ? formatOf(attrs, answer, key) : void 0,
      numeric: spec.measures.includes(key)
    }));
    const attr = attrs.variation;
    for (const measure of spec.measures) {
      const column = previousColumn(answer, measure) || variationColumn(answer, measure);
      if (column && rows.some((row) => row[column] !== void 0)) {
        const index = columns.findIndex((one) => one.key === measure);
        const format = { variation: variationFormat(answer, measure, attr), of: formatOf(attrs, answer, measure) };
        columns.splice(index + 1, 0, { key: `${measure}__change`, label: `${labelOf2(answer, measure)} \xB7 ${msg("output.change", {}, lang)}`, format, numeric: true, change: { measure } });
      }
    }
    const written = (attrs.link || "").trim();
    const link = written && ctx.ofThePage(node, written) ? written : "";
    const withChanges = rows.map((row) => {
      const out = { ...row };
      for (const column of columns.filter((one) => one.change)) {
        out[column.key] = readVariation(row, answer, column.change.measure, { attr }).value;
      }
      const href = link ? linkOf(link, row, keys) : null;
      if (href && /^https?:\/\//i.test(href) && ctx.linkAllowed(href)) {
        out.__link = href;
      }
      return out;
    });
    const totals = present3(attrs, "totals") ? answerOf(node, "totals") : null;
    const shown2 = withChanges.slice(0, maxRows2);
    if (shown2.length < withChanges.length) {
      problems.push({ level: "warning", code: "output-limit", node, message: `${componentName(node)}: ${shown2.length} rows of ${withChanges.length} in ${kind === "xlsx" ? "the sheet" : "this output"}: the rest is in the dashboard (max-rows raises it, up to ${CHANNEL_ROWS[kind] ?? "\u2014"}).` });
    }
    return {
      type: "table",
      ref: options.ref(node),
      id: attrs.id || null,
      title: attrs.title || null,
      columns,
      rows: shown2,
      totalRows: withChanges.length,
      total: totals && !totals.missing && !totals.error ? totals.rows?.[0] || null : null,
      note: shown2.length < withChanges.length ? msg("output.rows_shown", { shown: shown2.length, total: withChanges.length }, lang) : null
    };
  };
  const record = (node) => {
    const verdict = verdictOf(node, kind);
    if (verdict) {
      verdicts.push({ component: options.ref(node), tag: node.tag, level: verdict.level, ...verdict.reason ? { reason: verdict.reason } : {} });
    }
    return verdict;
  };
  function markdownBlocks(node) {
    const values2 = node.children.filter((child) => child.tag === "bi-value");
    const { blocks: blocks2 } = readMarkdown(sourceOfNode(node));
    const parts = (inlines, style2 = {}) => {
      const out = [];
      for (const inline2 of inlines) {
        if (inline2.type === "text") {
          out.push({ text: inline2.text, ...style2 });
        } else if (inline2.type === "break") {
          out.push({ text: "\n", ...style2 });
        } else if (inline2.type === "value") {
          const value = values2[inline2.index];
          out.push(...value && allowedIn(value, output) ? ctx.valueParts(value, style2) : [{ text: "\u2014", ...style2 }]);
        } else if (inline2.type === "strong" || inline2.type === "em") {
          out.push(...parts(inline2.children, { ...style2, [inline2.type]: true }));
        } else if (inline2.type === "link") {
          const href = ctx.ofThePage(node, inline2.href) ? inline2.href : "";
          const mailto = /^mailto:/i.test(href) && isSafeMarkdownLink(href) ? href.slice(7) : null;
          const web = !mailto && /^https?:\/\//i.test(href) && isSafeLink(href) && ctx.linkAllowed(href) ? href : null;
          out.push(...parts(inline2.children, web ? { ...style2, href: web } : mailto ? { ...style2, mailto } : style2));
        }
      }
      return out.filter((part) => part.text);
    };
    const block = (item) => {
      if (item.type === "heading") {
        return { type: "heading", level: item.level, text: clean(partsText(parts(item.inlines))) };
      }
      if (item.type === "paragraph") {
        return { type: "paragraph", parts: parts(item.inlines) };
      }
      if (item.type === "quote") {
        return { type: "quote", blocks: item.blocks.map(block) };
      }
      const list = (one) => ({
        type: "list",
        ordered: one.ordered,
        start: one.ordered ? one.start : 1,
        items: one.items.map((entry) => parts(entry.inlines)),
        sub: one.items.map((entry) => entry.list ? list(entry.list) : null)
      });
      return list(item);
    };
    return blocks2.map(block);
  }
  function blocksOf(nodes2) {
    const blocks2 = [];
    const pushKpi = (item) => {
      const last = blocks2[blocks2.length - 1];
      if (last?.type === "kpis") {
        last.items.push(item);
      } else {
        blocks2.push({ type: "kpis", items: [item] });
      }
    };
    for (const node of nodes2) {
      if (node.tag === "#text") {
        if (node.text.trim()) {
          blocks2.push({ type: "paragraph", parts: [{ text: clean(node.text) }] });
        }
        continue;
      }
      if (!allowedIn(node, output) || !isContent(node) || FILTER_TAGS.includes(node.tag)) {
        continue;
      }
      const verdict = record(node);
      if (verdict?.level === "refused") {
        continue;
      }
      if (HEADINGS[node.tag]) {
        const text = clean(partsText(partsOf2(node, ctx)));
        if (text) {
          blocks2.push({ type: "heading", level: HEADINGS[node.tag], text });
        }
      } else if (blockOf(node) === "kpi") {
        pushKpi(kpi(node));
      } else if (blockOf(node) === "value") {
        blocks2.push({ type: "paragraph", parts: ctx.valueParts(node) });
      } else if (node.tag === "bi-markdown") {
        blocks2.push(...markdownBlocks(node));
      } else if (blockOf(node) === "table") {
        blocks2.push(table(node));
      } else if (partsOf(node)) {
        for (const query of componentQueries(node, options.state)) {
          blocks2.push(chart(node, { tag: query.tag, attrs: query.attrs }, answerTo(node, { spec: query.spec })));
        }
      } else if (isChart(node) || drawsAnswer(node)) {
        blocks2.push(chart(node));
      } else if (node.tag === "tab-group") {
        const sections = node.children.filter((child) => child.tag !== "#text" && allowedIn(child, output) && isContent(child)).map((section2) => {
          const heading = section2.children.find((child) => HEADINGS[child.tag]);
          return {
            title: heading ? clean(textOf(heading)) : "",
            blocks: blocksOf(section2.children.filter((child) => child !== heading))
          };
        });
        blocks2.push({ type: "tabs", ref: options.ref(node), sections });
      } else if (node.tag === "bi-row") {
        const inner = blocksOf(node.children);
        if (inner.length && inner.every((block) => block.type === "kpis")) {
          for (const block of inner) {
            for (const item of block.items) {
              pushKpi(item);
            }
          }
        } else if (inner.length) {
          blocks2.push({ type: "row", blocks: inner });
        }
      } else if (node.tag === "ul" || node.tag === "ol") {
        const items = node.children.filter((child) => child.tag === "li" && allowedIn(child, output)).map((item) => partsOf2(item, ctx)).filter((parts) => parts.length);
        if (items.length) {
          blocks2.push({ type: "list", ordered: node.tag === "ol", items });
        }
      } else if (node.tag === "hr") {
        blocks2.push({ type: "divider" });
      } else if (TEXT_BLOCKS.has(node.tag) || !CONTAINERS.has(node.tag) && !hasBlockChildren(node)) {
        const parts = partsOf2(node, ctx);
        if (parts.length) {
          blocks2.push({ type: "paragraph", parts });
        }
      } else {
        blocks2.push(...blocksOf(node.children));
      }
    }
    return blocks2;
  }
  function hasBlockChildren(node) {
    return Array.from(elements6(node)).some((child) => CONTAINERS.has(child.tag) || TEXT_BLOCKS.has(child.tag) || HEADINGS[child.tag] || isChart(child) || ["kpi", "table"].includes(blockOf(child)) || Boolean(definitionAt(child)?.outputs?.parts) || ["tab-group", "bi-row", "ul", "ol", "bi-markdown"].includes(child.tag));
  }
  const { nodes } = selection(root, output);
  const all = Array.from(elements6(root));
  const inSelection = (node) => nodes.some((top) => top === node || [...ancestorsOf(node)].includes(top));
  const h1 = all.find((node) => node.tag === "h1" && inSelection(node) && allowedIn(node, output)) || all.find((node) => node.tag === "h1" && !node.hidden);
  const titleTag = all.find((node) => node.tag === "title");
  const title = output.attrs.title?.trim() || (h1 ? clean(textOf(h1)) : "") || (titleTag ? clean(textOf(titleTag)) : "");
  let blocks = blocksOf(nodes);
  const firstHeading = blocks.findIndex((block) => block.type === "heading" && block.level === 1);
  if (firstHeading !== -1 && blocks[firstHeading].text === title) {
    blocks = blocks.filter((_, index) => index !== firstHeading);
  }
  const ownLink = output.attrs.link?.trim() || null;
  return {
    kind,
    title,
    lang,
    locale,
    timezone: timezone2,
    selectionText: selectionLine(options.selection || [], lang),
    dataAt: options.computedAt ? msg("output.data_at", { date: dateTimeText(options.computedAt, lang, timezone2) }, lang) : "",
    link: options.link || (ownLink && ctx.ofThePage(output.node ?? output, ownLink) ? ownLink : null),
    blocks,
    // The <bi-value>s of the text, as key figures: { title, value, raw, delta, ... }
    values: values.map(({ node }) => kpi(node)),
    verdicts,
    problems
  };
}
function* ancestorsOf(node) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    yield parent;
  }
}
function* flatBlocks(blocks) {
  for (const block of blocks) {
    if (block.type === "tabs") {
      for (const section2 of block.sections) {
        yield { type: "heading", level: 2, text: section2.title, fromTab: true };
        yield* flatBlocks(section2.blocks);
      }
    } else if (block.type === "row") {
      yield* flatBlocks(block.blocks);
    } else {
      yield block;
    }
  }
}
function listLines(block, render, { bullet = "-", indent = "   " } = {}) {
  const lines = [];
  const number2 = (list, index) => list.ordered ? `${(list.start ?? 1) + index}.` : null;
  block.items.forEach((item, index) => {
    lines.push(`${number2(block, index) ?? bullet} ${render(item)}`);
    const inner = block.sub?.[index];
    inner?.items.forEach((child, k) => lines.push(`${indent}${number2(inner, k) ?? "\u25E6"} ${render(child)}`));
  });
  return lines;
}
function plainText(content, { tables = true } = {}) {
  const lines = [content.note, content.title, content.selectionText, content.dataAt].filter(Boolean);
  lines.push("");
  const text = (parts) => parts.map((part) => part.mailto ? `${part.text} (${part.mailto})` : part.text).join("");
  for (const block of flatBlocks(content.blocks)) {
    if (block.type === "heading" && block.text) {
      lines.push("", block.text);
    } else if (block.type === "paragraph") {
      lines.push(text(block.parts));
    } else if (block.type === "list") {
      lines.push(...listLines(block, text));
    } else if (block.type === "quote") {
      lines.push(...plainText({ blocks: block.blocks }, { tables }).trim().split("\n").map((line) => `> ${line}`.trimEnd()));
    } else if (block.type === "kpis") {
      for (const item of block.items) {
        lines.push(`${item.title}: ${item.value}${item.deltaText ? ` (${item.deltaText}${item.compareLabel ? ` ${item.compareLabel}` : ""})` : ""}`);
      }
    } else if (block.type === "chart") {
      lines.push(block.alt);
    } else if (block.type === "table" && tables) {
      if (block.title) {
        lines.push(block.title);
      }
      lines.push(block.columns.map((column) => column.label).join(" | "));
      for (const row of block.rows) {
        lines.push(block.columns.map((column) => cellText(row[column.key], column.format, content.locale)).join(" | "));
      }
      if (block.note) {
        lines.push(block.note);
      }
    } else if (block.type === "unavailable") {
      lines.push(`${block.title ? `${block.title}: ` : ""}${block.message}`);
    }
  }
  if (content.link) {
    lines.push("", `${msg("output.open", {}, content.lang)}: ${content.link}`);
  }
  return `${lines.join("\n").replace(/\n{3,}/g, "\n\n").trim()}
`;
}

// src/outputs/teams.js
import { msg as msg2 } from "../../src/i18n.js";
import { escapeTeams, plainText as plainText2, safeUrl } from "../../src/outputs/escape.js";
import { formatValue as formatValue2 } from "../../src/format.js";
var CARD_TYPE = "application/vnd.microsoft.card.adaptive";
var textBlock = (text, extra = {}) => ({ type: "TextBlock", text, wrap: true, ...extra });
function markdown(parts) {
  return mergeParts(parts).map((part) => {
    if (part.text === "\n") {
      return "\n\n";
    }
    let text = escapeTeams(part.text);
    if (part.strong) {
      text = `**${text}**`;
    }
    if (part.em) {
      text = `_${text}_`;
    }
    if (part.mailto) {
      return `${text} (${escapeTeams(part.mailto)})`;
    }
    const href = safeUrl(part.href);
    return href ? `[${text}](${href})` : text;
  }).join("");
}
var label = (value) => plainText2(value, 60);
var TEAMS_COLORS = Object.freeze([
  "categoricalTeal",
  "divergingGray",
  "categoricalMarigold",
  "divergingRed",
  "categoricalPurple",
  "categoricalGreen",
  "categoricalBlue",
  "categoricalRed",
  "categoricalLime",
  "divergingMaroon"
]);
var colorOf = (index) => TEAMS_COLORS[index % TEAMS_COLORS.length];
var amount = (value) => {
  const number2 = tidy(value ?? 0);
  return Math.abs(number2) >= 100 ? Math.round(number2) : number2;
};
var TEAMS_POINTS = 12;
function axisLabels(categories, days = null) {
  return categories.length > TEAMS_POINTS && days?.length === categories.length ? [...days] : categories.map(label);
}
function unitOf(format, locale) {
  if (!format) {
    return "";
  }
  return String(formatValue2(1, format, { locale }) ?? "").replace(/[\d\s.,\u00a0\u202f+\u2212-]/g, "");
}
function chartElement(block, lang, locale) {
  const fallback = textBlock(block.alt, { isSubtle: true });
  const base = { ...block.title ? { title: plainText2(block.title, 100) } : {}, fallback };
  const main = block.series.filter((series) => series.kind !== "comparison" || block.series.length > 1);
  const unit = unitOf(block.format || main[0]?.format, locale);
  const axis = unit ? { yAxisTitle: plainText2(main.length === 1 && main[0].name ? `${main[0].name} (${unit})` : unit, 60) } : {};
  const xs = axisLabels(block.categories, block.days);
  const points = (series) => xs.map((x, index) => ({ x, y: amount(series.values[index]) }));
  if (block.shape === "horizontal-bars") {
    return { type: "Chart.HorizontalBar", ...base, color: colorOf(0), data: points(block.series[0]) };
  }
  switch (block.shape) {
    case "bars":
    case "bins": {
      if (block.horizontal && block.stacked === "percent" && main.length > 1) {
        return { type: "Chart.HorizontalBar.Stacked", ...base, data: block.categories.map((category, index) => ({ title: label(category), data: main.map((series, at) => ({ legend: label(series.name), value: amount(series.values[index]), color: colorOf(at) })) })) };
      }
      if (main.length > 1 || block.stacked) {
        return { type: "Chart.VerticalBar.Grouped", ...base, ...axis, ...block.stacked ? { stacked: true } : {}, data: main.map((series, at) => ({ legend: label(series.name), color: colorOf(at), values: points(series) })) };
      }
      return { type: block.horizontal ? "Chart.HorizontalBar" : "Chart.VerticalBar", ...base, ...axis, color: colorOf(0), data: points(main[0] || { values: [] }) };
    }
    case "lines":
    case "areas":
      return { type: "Chart.Line", ...base, ...axis, data: block.series.map((series, at) => ({ legend: label(series.name), color: colorOf(at), values: points(series) })) };
    case "pie":
    case "doughnut":
      return {
        type: block.shape === "pie" ? "Chart.Pie" : "Chart.Donut",
        ...base,
        data: block.categories.map((category, index) => ({ legend: label(category), value: amount(block.series[0]?.values[index]), color: colorOf(index) })).filter((item) => item.value > 0)
      };
    default:
      return null;
  }
}
function tableElement(columns, rows, { title, total, note, locale, maxColumns = LIMITS.teamsColumns } = {}) {
  const kept = columns.slice(0, maxColumns);
  const cell = (text, column, header = false) => ({
    type: "TableCell",
    items: [textBlock(escapeTeams(text), { ...column.numeric ? { horizontalAlignment: "Right" } : {}, ...header ? { weight: "Bolder" } : {} })]
  });
  const line = (row) => ({ type: "TableRow", cells: kept.map((column) => cell(cellText(row[column.key], column.format, locale), column)) });
  const out = [];
  if (title) {
    out.push(textBlock(escapeTeams(title), { weight: "Bolder" }));
  }
  out.push({
    type: "Table",
    columns: kept.map((column) => ({ width: column.numeric ? 1 : 2 })),
    firstRowAsHeader: true,
    gridStyle: "accent",
    rows: [
      { type: "TableRow", style: "accent", cells: kept.map((column) => cell(column.label, column, true)) },
      ...rows.map(line),
      ...total ? [line(total)] : []
    ]
  });
  if (note) {
    out.push(textBlock(escapeTeams(note), { isSubtle: true, size: "Small" }));
  }
  return out;
}
function kpiColumns(items) {
  const sets = [];
  for (let index = 0; index < items.length; index += 3) {
    sets.push({
      type: "ColumnSet",
      columns: items.slice(index, index + 3).map((item) => ({
        type: "Column",
        width: "stretch",
        items: [
          textBlock(escapeTeams(item.title), { isSubtle: true, size: "Small" }),
          textBlock(escapeTeams(item.value), { size: "ExtraLarge", weight: "Bolder", spacing: "None" }),
          ...item.deltaText ? [textBlock(escapeTeams(`${item.deltaText}${item.compareLabel ? ` ${item.compareLabel}` : ""}`), { size: "Small", spacing: "None", color: item.tone === "good" ? "Good" : item.tone === "bad" ? "Attention" : "Default" })] : [],
          ...item.unavailable ? [textBlock(escapeTeams(item.unavailable), { size: "Small", color: "Attention" })] : []
        ]
      }))
    });
  }
  return sets;
}
function teamsCard(content) {
  const { lang, locale } = content;
  let counter = 0;
  const elements8 = (blocks) => {
    const out = [];
    for (const block of blocks) {
      if (block.type === "heading") {
        out.push(textBlock(escapeTeams(block.text), { weight: "Bolder", size: block.level <= 2 ? "Medium" : "Default", spacing: "Medium" }));
      } else if (block.type === "paragraph") {
        out.push(textBlock(markdown(block.parts)));
      } else if (block.type === "list") {
        const lines = listLines(block, markdown, { indent: "\xA0\xA0\xA0" });
        if (block.sub?.some(Boolean)) {
          lines.forEach((line, index) => out.push(textBlock(line, index ? { spacing: "None" } : {})));
        } else {
          out.push(textBlock(lines.join("\n")));
        }
      } else if (block.type === "quote") {
        out.push({ type: "Container", style: "emphasis", items: elements8(block.blocks) });
      } else if (block.type === "kpis") {
        out.push(...kpiColumns(block.items));
      } else if (block.type === "chart") {
        const chart = chartElement(block, lang, locale);
        if (chart) {
          out.push(chart);
        } else if (block.shape === "steps") {
          const columns = [{ key: "label", label: block.categoryLabel || msg2("output.title", {}, lang) }, { key: "value", label: block.series[0].name, numeric: true, format: block.series[0].format }];
          out.push(...tableElement(columns, block.categories.map((category, index) => ({ label: category, value: block.series[0].values[index] })), { title: block.title, locale }));
        } else {
          out.push(textBlock(escapeTeams(block.alt)));
        }
      } else if (block.type === "table") {
        out.push(...tableElement(block.columns, block.rows, { title: block.title, total: block.total, note: block.note, locale }));
      } else if (block.type === "unavailable") {
        out.push(textBlock(escapeTeams(`${block.title ? `${block.title}: ` : ""}${block.message}`), { color: "Attention" }));
      } else if (block.type === "divider") {
        out.push({ type: "Container", separator: true, items: [] });
      } else if (block.type === "row") {
        out.push({ type: "ColumnSet", columns: block.blocks.map((inner) => ({ type: "Column", width: "stretch", items: elements8([inner]) })) });
      } else if (block.type === "tabs") {
        counter += 1;
        const ids = block.sections.map((_, index) => `tab-${counter}-${index + 1}`);
        out.push({
          type: "ActionSet",
          actions: block.sections.map((section2, index) => ({
            type: "Action.ToggleVisibility",
            title: plainText2(section2.title || `${index + 1}`, 40),
            targetElements: ids.map((id, other) => ({ elementId: id, isVisible: other === index }))
          }))
        });
        block.sections.forEach((section2, index) => {
          out.push({ type: "Container", id: ids[index], isVisible: index === 0, items: [textBlock(escapeTeams(section2.title), { weight: "Bolder" }), ...elements8(section2.blocks)] });
        });
      }
    }
    return out;
  };
  const body = [
    ...content.note ? [textBlock(escapeTeams(content.note), { isSubtle: true, size: "Small" })] : [],
    textBlock(escapeTeams(content.title), { size: "Large", weight: "Bolder", style: "heading" }),
    ...content.selectionText ? [textBlock(escapeTeams(content.selectionText), { isSubtle: true, spacing: "None" })] : [],
    ...content.dataAt ? [textBlock(escapeTeams(content.dataAt), { isSubtle: true, size: "Small", spacing: "None" })] : [],
    ...elements8(content.blocks)
  ];
  const link = safeUrl(content.link);
  const card = {
    type: "AdaptiveCard",
    $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
    version: "1.5",
    ...lang ? { lang } : {},
    msteams: { width: "Full" },
    body,
    ...link ? { actions: [{ type: "Action.OpenUrl", title: msg2("output.open", {}, lang), url: link }] } : {}
  };
  return card;
}
var teamsMessage = (card) => ({ type: "message", attachments: [{ contentType: CARD_TYPE, contentUrl: null, content: card }] });
function renderTeams(content) {
  const card = teamsCard(content);
  const payload = teamsMessage(card);
  const size = new TextEncoder().encode(JSON.stringify(payload)).length;
  const problems = [];
  if (size > LIMITS.teamsCard) {
    problems.push({ level: "error", code: "output-limit", message: `The Teams card weighs ${(size / 1024).toFixed(1)} KB, for ${LIMITS.teamsCard / 1024} KB at most: take a component out of include, or lower max-rows.` });
  }
  for (const block of flatBlocks(content.blocks)) {
    if (block.type === "table" && block.columns.length > LIMITS.teamsColumns) {
      problems.push({ level: "warning", code: "output-limit", message: `${block.id ? `#${block.id}` : "A table"}: ${LIMITS.teamsColumns} columns of ${block.columns.length} in Teams, the first ones.` });
    }
  }
  return { card, payload, size, limit: LIMITS.teamsCard, problems };
}

// src/outputs/slack.js
import { msg as msg3 } from "../../src/i18n.js";
import { escapeSlack, plainText as plainText3, clip, safeUrl as safeUrl2 } from "../../src/outputs/escape.js";
var mrkdwn = (text) => ({ type: "mrkdwn", text: clip(text, LIMITS.slackText) });
var section = (text) => ({ type: "section", text: mrkdwn(text) });
var context = (texts) => ({ type: "context", elements: texts.map((text) => mrkdwn(text)) });
var short = (value) => plainText3(value, LIMITS.slackLabel) || "\u2014";
var number = (value) => typeof value === "number" && Number.isFinite(value) ? Math.abs(value) >= 100 ? Math.round(value) : tidy(value) : 0;
function mrkdwnOf(parts) {
  return mergeParts(parts).map((part) => {
    if (part.text === "\n") {
      return "\n";
    }
    let text = escapeSlack(part.text);
    if (part.code) {
      text = `\`${part.text.replace(/`/g, "'")}\``;
    }
    if (part.strong) {
      text = `*${text}*`;
    }
    if (part.em) {
      text = `_${text}_`;
    }
    if (part.mailto) {
      return /[<>|&\s]/.test(part.mailto) ? `${text} (${escapeSlack(part.mailto)})` : `<mailto:${part.mailto}|${text.replace(/\|/g, "\xA6")}>`;
    }
    const href = safeUrl2(part.href);
    return href ? `<${href}|${text.replace(/\|/g, "\xA6")}>` : text;
  }).join("");
}
function quoteLines(blocks) {
  const lines = [];
  for (const block of blocks) {
    if (lines.length) {
      lines.push("");
    }
    if (block.type === "heading") {
      lines.push(`*${escapeSlack(block.text)}*`);
    } else if (block.type === "paragraph") {
      lines.push(...mrkdwnOf(block.parts).split("\n"));
    } else if (block.type === "list") {
      lines.push(...listLines(block, mrkdwnOf, { bullet: "\u2022", indent: "    " }));
    } else if (block.type === "quote") {
      lines.push(...quoteLines(block.blocks));
    }
  }
  return lines;
}
function chartBlock(block) {
  const title = plainText3(block.title || block.series[0]?.name || "", LIMITS.slackTitle) || "\u2014";
  if (["pie", "doughnut"].includes(block.shape)) {
    let segments = block.categories.map((label2, index) => ({ label: short(label2), value: number(block.series[0]?.values[index]) })).filter((segment) => segment.value > 0);
    if (segments.length > LIMITS.slackSeries) {
      const rest = segments.slice(LIMITS.slackSeries - 1).reduce((sum, segment) => sum + segment.value, 0);
      segments = [...segments.slice(0, LIMITS.slackSeries - 1), { label: "Other", value: rest }];
    }
    return segments.length ? { type: "data_visualization", title, chart: { type: "pie", segments } } : null;
  }
  const type = { lines: "line", areas: "area" }[block.shape] || "bar";
  if (!["bars", "lines", "areas", "bins", "horizontal-bars"].includes(block.shape) || !block.categories.length) {
    return null;
  }
  const from = ["lines", "areas"].includes(block.shape) ? Math.max(0, block.categories.length - LIMITS.slackPoints) : 0;
  const seen = /* @__PURE__ */ new Set();
  const categories = block.categories.slice(from, from + LIMITS.slackPoints).map((label2) => {
    let text = short(label2);
    for (let index = 2; seen.has(text); index += 1) {
      text = `${clip(short(label2), LIMITS.slackLabel - String(index).length - 1)} ${index}`;
    }
    seen.add(text);
    return text;
  });
  const names2 = /* @__PURE__ */ new Set();
  const series = block.series.slice(0, LIMITS.slackSeries).map((item) => {
    let name = short(item.name);
    for (let index = 2; names2.has(name); index += 1) {
      name = `${clip(short(item.name), LIMITS.slackLabel - 2)} ${index}`;
    }
    names2.add(name);
    return { name, data: categories.map((label2, index) => ({ label: label2, value: number(item.values[from + index]) })) };
  });
  return { type: "data_visualization", title, chart: { type, series, axis_config: { categories } } };
}
function tableBlock(columns, rows, { total, locale, budget }) {
  const kept = columns.slice(0, LIMITS.slackTableColumns);
  const cell = (text) => ({ type: "raw_text", text: plainText3(text, 200) || " " });
  const lines = [kept.map((column) => cell(column.label))];
  let chars = kept.reduce((sum, column) => sum + column.label.length, 0);
  let cut = false;
  for (const row of [...rows, ...total ? [total] : []]) {
    const line = kept.map((column) => cell(cellText(row[column.key], column.format, locale)));
    const size = line.reduce((sum, one) => sum + one.text.length, 0);
    if (lines.length >= LIMITS.slackTableRows || chars + size > budget) {
      cut = true;
      break;
    }
    chars += size;
    lines.push(line);
  }
  return {
    block: { type: "table", rows: lines, column_settings: kept.map((column) => column.numeric ? { align: "right" } : { is_wrapped: true }) },
    chars,
    cut
  };
}
function slackMessage(content, { text: notification = null } = {}) {
  const { lang, locale } = content;
  const problems = [];
  const blocks = [...content.note ? [context([escapeSlack(content.note)])] : [], { type: "header", text: { type: "plain_text", text: plainText3(content.title, 150) || " ", emoji: false } }];
  const meta = [content.selectionText, content.dataAt].filter(Boolean).map((text2) => escapeSlack(text2));
  if (meta.length) {
    blocks.push(context(meta));
  }
  let charts = 0;
  let tableChars = 0;
  const pushTable = (columns, rows, options = {}) => {
    const budget = LIMITS.slackTableCharacters - tableChars;
    if (options.title) {
      blocks.push(section(`*${escapeSlack(options.title)}*`));
    }
    if (budget < 50) {
      problems.push({ level: "warning", code: "output-limit", message: `${options.title || "A table"}: left out, the tables of a Slack message hold ${LIMITS.slackTableCharacters} characters at most.` });
      return;
    }
    const { block, chars, cut } = tableBlock(columns, rows, { total: options.total, locale, budget });
    tableChars += chars;
    blocks.push(block);
    if (cut) {
      problems.push({ level: "warning", code: "output-limit", message: `${options.title || "A table"}: cut to ${block.rows.length - 1} rows in Slack (${LIMITS.slackTableCharacters} characters across the tables of a message).` });
    }
    if (options.note || cut) {
      blocks.push(context([escapeSlack(options.note || msg3("output.rows_shown", { shown: block.rows.length - 1, total: rows.length }, lang))]));
    }
  };
  for (const block of flatBlocks(content.blocks)) {
    if (block.type === "heading") {
      if (block.text) {
        blocks.push(section(`*${escapeSlack(block.text)}*`));
      }
    } else if (block.type === "paragraph") {
      blocks.push(section(mrkdwnOf(block.parts)));
    } else if (block.type === "list") {
      blocks.push(section(listLines(block, mrkdwnOf, { bullet: "\u2022", indent: "    " }).join("\n")));
    } else if (block.type === "quote") {
      blocks.push(section(quoteLines(block.blocks).map((line) => `>${line ? ` ${line}` : ""}`).join("\n")));
    } else if (block.type === "kpis") {
      for (let start = 0; start < block.items.length; start += LIMITS.slackFields) {
        blocks.push({
          type: "section",
          fields: block.items.slice(start, start + LIMITS.slackFields).map((item) => mrkdwn(
            `${escapeSlack(item.title)}
*${escapeSlack(item.value)}*${item.deltaText ? `  ${escapeSlack(item.deltaText)}${item.compareLabel ? ` ${escapeSlack(item.compareLabel)}` : ""}` : ""}${item.unavailable ? `
${escapeSlack(item.unavailable)}` : ""}`
          ))
        });
      }
    } else if (block.type === "chart") {
      const drawn = charts < LIMITS.slackCharts ? chartBlock(block) : null;
      if (drawn) {
        charts += 1;
        blocks.push(drawn);
        blocks.push(context([escapeSlack(block.alt)]));
      } else if (block.categories?.length && block.series?.length) {
        const columns = [{ key: "label", label: block.categoryLabel || msg3("output.title", {}, lang) }, ...block.series.map((item, index) => ({ key: `s${index}`, label: item.name, format: item.format, numeric: true }))];
        const rows = block.categories.map((label2, index) => Object.fromEntries([["label", label2], ...block.series.map((item, at) => [`s${at}`, item.values[index]])]));
        pushTable(columns, rows, { title: block.title });
      } else {
        blocks.push(section(escapeSlack(block.alt)));
      }
    } else if (block.type === "table") {
      pushTable(block.columns, block.rows, { title: block.title, total: block.total, note: block.note });
    } else if (block.type === "unavailable") {
      blocks.push(section(`:warning: ${escapeSlack(`${block.title ? `${block.title}: ` : ""}${block.message}`)}`));
    } else if (block.type === "divider") {
      blocks.push({ type: "divider" });
    }
  }
  const link = safeUrl2(content.link);
  if (link) {
    blocks.push({ type: "actions", elements: [{ type: "button", text: { type: "plain_text", text: msg3("output.open", {}, lang) }, url: link }] });
  }
  if (blocks.length > LIMITS.slackBlocks) {
    problems.push({ level: "error", code: "output-limit", message: `The Slack message has ${blocks.length} blocks, for ${LIMITS.slackBlocks} at most: take components out of include.` });
  }
  const first = Array.from(flatBlocks(content.blocks)).find((block) => block.type === "kpis")?.items[0];
  const text = clip(notification || `${content.title}${first ? ` \xB7 ${first.title}: ${first.value}` : ""}`, 300);
  return { message: { text: escapeSlack(text), blocks }, problems };
}
function renderSlack(content, options = {}) {
  const { message, problems } = slackMessage(content, options);
  return { payload: message, text: plainText(content), size: new TextEncoder().encode(JSON.stringify(message)).length, problems };
}

// src/outputs/google_chat.js
import { msg as msg4 } from "../../src/i18n.js";
import { escapeGoogleChat, plainText as plainText4, clip as clip2, safeUrl as safeUrl3 } from "../../src/outputs/escape.js";
import { formatValue as formatValue3 } from "../../src/format.js";
var paragraph = (text) => ({ textParagraph: { text } });
var TONES = { good: "#15803d", bad: "#b42318", warn: "#b45309" };
var BAR = "\u2588";
function htmlOf(parts) {
  return parts.map((part) => {
    if (part.text === "\n") {
      return "<br>";
    }
    let text = escapeGoogleChat(part.text);
    if (part.strong) {
      text = `<b>${text}</b>`;
    }
    if (part.em) {
      text = `<i>${text}</i>`;
    }
    if (part.tone && TONES[part.tone]) {
      text = `<font color="${TONES[part.tone]}">${text}</font>`;
    }
    if (part.mailto) {
      return `${text} (${escapeGoogleChat(part.mailto)})`;
    }
    const href = safeUrl3(part.href);
    return href ? `<a href="${escapeGoogleChat(href)}">${text}</a>` : text;
  }).join("");
}
function textBars(block, locale) {
  const series = block.series[0];
  if (!series) {
    return escapeGoogleChat(block.alt);
  }
  const values = block.categories.map((label2, index) => ({ label: label2, value: series.values[index] })).slice(0, LIMITS.googleChatBars);
  const max = Math.max(...values.map((item) => Math.abs(item.value ?? 0)), 0) || 1;
  const pie = ["pie", "doughnut"].includes(block.shape);
  const sum = pie ? values.reduce((total, item) => total + (item.value ?? 0), 0) || 1 : 1;
  const lines = values.map((item, index) => {
    const width = Math.max(item.value ? 1 : 0, Math.round(Math.abs(item.value ?? 0) / max * 12));
    const share = pie ? ` (${formatValue3((item.value ?? 0) / sum, "pct", { locale })})` : block.shares ? ` (${formatValue3(block.shares[index], "pct", { locale })})` : "";
    return `${escapeGoogleChat(clip2(item.label, 24))}<br><font color="#0e7490">${BAR.repeat(width)}</font> <b>${escapeGoogleChat(cellText(item.value, series.format, locale))}</b>${share}`;
  });
  return lines.join("<br>");
}
function sparkline(block, locale) {
  const blocks = "\u2581\u2582\u2583\u2584\u2585\u2586\u2587\u2588";
  return block.series.slice(0, 3).map((series) => {
    const values = series.values.filter((value) => typeof value === "number");
    if (!values.length) {
      return escapeGoogleChat(series.name);
    }
    const low = Math.min(...values);
    const high = Math.max(...values);
    const spark = values.slice(-24).map((value) => blocks[high === low ? 3 : Math.round((value - low) / (high - low) * 7)]).join("");
    const first = cellText(values[0], series.format, locale);
    const last = cellText(values[values.length - 1], series.format, locale);
    return `<b>${escapeGoogleChat(series.name)}</b><br><font color="#0e7490">${spark}</font><br>${escapeGoogleChat(block.categories[0] ?? "")}: ${escapeGoogleChat(first)} \xB7 ${escapeGoogleChat(block.categories[block.categories.length - 1] ?? "")}: <b>${escapeGoogleChat(last)}</b>`;
  }).join("<br>");
}
function grid(columns, rows, { title, total, locale }) {
  const kept = columns.slice(0, LIMITS.googleChatGridColumns);
  const item = (text, header = false) => ({ title: clip2(plainText4(text) || "\u2014", 60), ...header ? { textAlignment: "START" } : {} });
  const items = [
    ...kept.map((column) => item(column.label, true)),
    ...[...rows, ...total ? [total] : []].flatMap((row) => kept.map((column) => item(cellText(row[column.key], column.format, locale))))
  ];
  return { grid: { ...title ? { title: plainText4(title, 100) } : {}, columnCount: kept.length, borderStyle: { type: "STROKE", cornerRadius: 4 }, items } };
}
function googleChatMessage(content) {
  const { lang, locale } = content;
  const sections = [];
  let current = { widgets: [] };
  const start = (header2 = null, collapsible = false) => {
    if (current.widgets.length) {
      sections.push(current);
    }
    current = { ...header2 ? { header: escapeGoogleChat(clip2(header2, 100)) } : {}, ...collapsible ? { collapsible: true, uncollapsibleWidgetsCount: 2 } : {}, widgets: [] };
  };
  const push = (widget) => current.widgets.push(widget);
  const walk = (blocks) => {
    for (const block of blocks) {
      if (block.type === "heading") {
        start(block.text);
      } else if (block.type === "paragraph") {
        push(paragraph(htmlOf(block.parts)));
      } else if (block.type === "list") {
        push(paragraph(listLines(block, htmlOf, { bullet: "\u2022", indent: "&nbsp;&nbsp;&nbsp;" }).join("<br>")));
      } else if (block.type === "quote") {
        for (const inner of block.blocks) {
          if (inner.type === "paragraph") {
            push(paragraph(`<i>${htmlOf(inner.parts)}</i>`));
          } else if (inner.type === "list") {
            push(paragraph(`<i>${listLines(inner, htmlOf, { bullet: "\u2022", indent: "&nbsp;&nbsp;&nbsp;" }).join("<br>")}</i>`));
          } else if (inner.type === "heading") {
            push(paragraph(`<i><b>${escapeGoogleChat(inner.text)}</b></i>`));
          }
        }
      } else if (block.type === "kpis") {
        const figure = (item) => ({
          decoratedText: {
            topLabel: escapeGoogleChat(item.title),
            text: `<b>${escapeGoogleChat(item.value)}</b>`,
            ...item.deltaText || item.unavailable ? { bottomLabel: escapeGoogleChat(item.unavailable || `${item.deltaText}${item.compareLabel ? ` ${item.compareLabel}` : ""}`) } : {}
          }
        });
        for (let at = 0; at < block.items.length; at += 2) {
          const pair = block.items.slice(at, at + 2);
          push(pair.length === 1 ? figure(pair[0]) : {
            columns: { columnItems: pair.map((item) => ({ horizontalSizeStyle: "FILL_AVAILABLE_SPACE", horizontalAlignment: "START", verticalAlignment: "CENTER", widgets: [figure(item)] })) }
          });
        }
      } else if (block.type === "chart") {
        if (block.title) {
          push(paragraph(`<b>${escapeGoogleChat(block.title)}</b>`));
        }
        if (block.shape === "steps") {
          const columns = [{ key: "label", label: block.categoryLabel || msg4("output.title", {}, lang) }, { key: "value", label: block.series[0].name, format: block.series[0].format, numeric: true }];
          push(grid(columns, block.categories.slice(0, 10).map((label2, index) => ({ label: label2, value: block.series[0].values[index] })), { locale }));
        } else if (["lines", "areas"].includes(block.shape)) {
          push(paragraph(sparkline(block, locale)));
        } else {
          push(paragraph(textBars(block, locale)));
        }
      } else if (block.type === "table") {
        push(grid(block.columns, block.rows.slice(0, LIMITS.googleChatBars), { title: block.title, total: block.total, locale }));
        const hidden2 = block.totalRows - Math.min(block.rows.length, LIMITS.googleChatBars);
        if (hidden2 > 0) {
          push(paragraph(`<i>${escapeGoogleChat(msg4("output.rows_shown", { shown: Math.min(block.rows.length, LIMITS.googleChatBars), total: block.totalRows }, lang))}</i>`));
        }
      } else if (block.type === "tabs") {
        for (const tab of block.sections) {
          start(tab.title, true);
          walk(tab.blocks);
        }
        start();
      } else if (block.type === "row") {
        walk(block.blocks);
      } else if (block.type === "unavailable") {
        push(paragraph(`<font color="#b3261e">${escapeGoogleChat(`${block.title ? `${block.title}: ` : ""}${block.message}`)}</font>`));
      } else if (block.type === "divider") {
        push({ divider: {} });
      }
    }
  };
  if (content.note) {
    push(paragraph(escapeGoogleChat(content.note)));
  }
  walk(content.blocks);
  const link = safeUrl3(content.link);
  if (link) {
    push({ buttonList: { buttons: [{ text: msg4("output.open", {}, lang), onClick: { openLink: { url: link } } }] } });
  }
  start();
  const header = { title: plainText4(content.title, 200) || " ", ...content.selectionText || content.dataAt ? { subtitle: plainText4([content.selectionText, content.dataAt].filter(Boolean).join(" \xB7 "), 200) } : {} };
  return {
    text: escapeGoogleChat(clip2(`${content.title}${content.selectionText ? ` \xB7 ${content.selectionText}` : ""}`, 300)),
    cardsV2: [{ cardId: "bi-components", card: { header, sections } }]
  };
}
function renderGoogleChat(content) {
  const message = googleChatMessage(content);
  const size = new TextEncoder().encode(JSON.stringify(message)).length;
  const widgets = message.cardsV2[0].card.sections.reduce((sum, one) => sum + one.widgets.length, 0);
  const problems = [];
  if (size > LIMITS.googleChatBytes) {
    problems.push({ level: "error", code: "output-limit", message: `The Google Chat message weighs ${(size / 1024).toFixed(1)} KB, for ${Math.round(LIMITS.googleChatBytes / 1024)} KB at most: take components out of include, or lower max-rows.` });
  }
  if (widgets > LIMITS.googleChatWidgets) {
    problems.push({ level: "error", code: "output-limit", message: `The Google Chat card has ${widgets} widgets, for ${LIMITS.googleChatWidgets} at most: take components out of include.` });
  }
  return { payload: message, size, problems };
}

// src/outputs/email.js
import { msg as msg5 } from "../../src/i18n.js";
import { escapeHtml as escapeHtml2, safeUrl as safeUrl4 } from "../../src/outputs/escape.js";
var WIDTH = 600;
var PAD = 24;
var FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
var C = { text: "#141413", muted: "#5f5e58", line: "#e3e0d5", soft: "#f6f5f0", page: "#f1f0ea", accent: "#0e7490", good: "#15803d", bad: "#b42318", warn: "#b45309" };
var style = (rules) => Object.entries(rules).map(([key, value]) => `${key}:${value}`).join(";");
var P = style({ margin: "0 0 12px", "font-family": FONT, "font-size": "15px", "line-height": "22px", color: C.text });
function inline(parts) {
  return parts.map((part) => {
    if (part.text === "\n") {
      return "<br>";
    }
    let html = escapeHtml2(part.text);
    if (part.code) {
      html = `<code style="font-family:Consolas,Menlo,monospace;font-size:13px">${html}</code>`;
    }
    if (part.strong) {
      html = `<strong>${html}</strong>`;
    }
    if (part.em) {
      html = `<em>${html}</em>`;
    }
    if (part.tone && C[part.tone]) {
      html = `<span style="color:${C[part.tone]}">${html}</span>`;
    }
    if (part.mailto) {
      return `<a href="mailto:${escapeHtml2(part.mailto)}" style="color:${C.accent}">${html}</a>`;
    }
    const href = safeUrl4(part.href);
    return href ? `<a href="${escapeHtml2(href)}" style="color:${C.accent}">${html}</a>` : html;
  }).join("");
}
var cidOf = (index) => `chart-${index}@bi-components`;
async function renderEmail(content, { subject, preheader, png, attachments = [] } = {}) {
  const { lang, locale } = content;
  const images = [];
  const problems = [];
  const kpis = (items, width) => {
    const perRow = Math.min(items.length, width >= 450 ? 3 : width >= 280 ? 2 : 1) || 1;
    const rows = [];
    for (let at = 0; at < items.length; at += perRow) {
      const cells = items.slice(at, at + perRow).map((item) => {
        const color = item.tone === "good" ? C.good : item.tone === "bad" ? C.bad : C.muted;
        return `<td valign="top" width="${Math.floor(100 / perRow)}%" style="padding:12px 14px;border:1px solid ${C.line};background:#ffffff"><div style="font-family:${FONT};font-size:13px;line-height:18px;color:${C.muted}">${escapeHtml2(item.title)}</div><div style="font-family:${FONT};font-size:24px;line-height:32px;font-weight:600;color:${C.text}">${escapeHtml2(item.value)}</div>` + (item.deltaText ? `<div style="font-family:${FONT};font-size:13px;line-height:18px;color:${color}">${escapeHtml2(item.deltaText)}${item.compareLabel ? ` <span style="color:${C.muted}">${escapeHtml2(item.compareLabel)}</span>` : ""}</div>` : "") + (item.unavailable ? `<div style="font-family:${FONT};font-size:13px;color:${C.bad}">${escapeHtml2(item.unavailable)}</div>` : "") + "</td>";
      });
      while (cells.length < perRow) {
        cells.push(`<td width="${Math.floor(100 / perRow)}%">&nbsp;</td>`);
      }
      rows.push(`<tr>${cells.join('<td width="8" style="width:8px">&nbsp;</td>')}</tr>`);
    }
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;margin:0 0 16px">${rows.join('<tr><td height="8" style="height:8px;line-height:8px;font-size:0">&nbsp;</td></tr>')}</table>`;
  };
  const table = (block) => {
    const head = block.columns.map((column) => `<th scope="col" align="${column.numeric ? "right" : "left"}" style="padding:6px 8px;border-bottom:2px solid ${C.line};font-family:${FONT};font-size:13px;line-height:18px;color:${C.muted};font-weight:600">${escapeHtml2(column.label)}</th>`).join("");
    const line = (row, total = false) => `<tr>${block.columns.map((column, index) => {
      let text = escapeHtml2(cellText(row[column.key], column.format, locale));
      const href = index === 0 && row.__link ? safeUrl4(row.__link) : null;
      if (href) {
        text = `<a href="${escapeHtml2(href)}" style="color:${C.accent}">${text}</a>`;
      }
      return `<td align="${column.numeric ? "right" : "left"}" style="padding:6px 8px;border-bottom:1px solid ${C.line};font-family:${FONT};font-size:14px;line-height:20px;color:${C.text}${total ? ";font-weight:600" : ""}${column.numeric ? ";white-space:nowrap" : ""}">${text}</td>`;
    }).join("")}</tr>`;
    return (block.title ? `<p style="${P};font-weight:600">${escapeHtml2(block.title)}</p>` : "") + `<table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:0 0 8px"><thead><tr>${head}</tr></thead><tbody>${block.rows.map((row) => line(row)).join("")}${block.total ? line(block.total, true) : ""}</tbody></table>` + (block.note ? `<p style="${P};font-size:13px;color:${C.muted}">${escapeHtml2(block.note)}</p>` : '<div style="height:8px"></div>');
  };
  const chart = async (block, width) => {
    const drawn = await png(block, Math.round(width * 2));
    const index = images.length + 1;
    const image = { contentId: cidOf(index), filename: `chart-${index}.png`, bytes: drawn.bytes, alt: drawn.alt || block.alt, width: drawn.width, height: drawn.height };
    images.push(image);
    const shown2 = Math.round(drawn.height / drawn.width * width);
    return (block.title ? `<p style="${P};font-weight:600;margin-bottom:4px">${escapeHtml2(block.title)}</p>` : "") + `<img src="cid:${image.contentId}" width="${width}" height="${shown2}" alt="${escapeHtml2(image.alt)}" style="display:block;width:100%;max-width:${width}px;height:auto;border:0;margin:0 0 16px">`;
  };
  const blocksHtml = async (blocks, width) => {
    const out = [];
    for (const block of blocks) {
      if (block.type === "heading") {
        const size2 = block.level <= 2 ? 19 : 16;
        const level = Math.min(6, block.level);
        out.push(`<h${level} style="margin:20px 0 10px;font-family:${FONT};font-size:${size2}px;line-height:${size2 + 7}px;font-weight:600;color:${C.text}">${escapeHtml2(block.text)}</h${level}>`);
      } else if (block.type === "paragraph") {
        out.push(`<p style="${P}">${inline(block.parts)}</p>`);
      } else if (block.type === "list") {
        const list = (one, margin) => {
          const tag = one.ordered ? "ol" : "ul";
          const start = one.ordered && (one.start ?? 1) !== 1 ? ` start="${Number(one.start)}"` : "";
          return `<${tag}${start} style="margin:${margin};padding-left:22px;font-family:${FONT};font-size:15px;line-height:22px;color:${C.text}">${one.items.map((item, index) => `<li>${inline(item)}${one.sub?.[index] ? list(one.sub[index], "4px 0 0") : ""}</li>`).join("")}</${tag}>`;
        };
        out.push(list(block, "0 0 12px"));
      } else if (block.type === "quote") {
        out.push(`<blockquote style="margin:0 0 12px;padding:0 0 0 14px;border-left:3px solid ${C.line};color:${C.muted}">${await blocksHtml(block.blocks, width - 17)}</blockquote>`);
      } else if (block.type === "kpis") {
        out.push(kpis(block.items, width));
      } else if (block.type === "chart") {
        out.push(await chart(block, width));
      } else if (block.type === "table") {
        out.push(table(block));
      } else if (block.type === "tabs") {
        for (const section2 of block.sections) {
          if (section2.title) {
            out.push(`<h2 style="margin:24px 0 10px;font-family:${FONT};font-size:19px;line-height:26px;font-weight:600;color:${C.text}">${escapeHtml2(section2.title)}</h2>`);
          }
          out.push(await blocksHtml(section2.blocks, width));
        }
      } else if (block.type === "row") {
        const cells = block.blocks.slice(0, 3);
        const gap = 12;
        const cellWidth = Math.floor((width - gap * (cells.length - 1)) / cells.length);
        const html2 = [];
        for (const inner2 of cells) {
          html2.push(`<td valign="top" width="${cellWidth}" style="width:${cellWidth}px">${await blocksHtml([inner2], cellWidth)}</td>`);
        }
        out.push(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${html2.join(`<td width="${gap}" style="width:${gap}px">&nbsp;</td>`)}</tr></table>`);
        if (block.blocks.length > 3) {
          out.push(await blocksHtml(block.blocks.slice(3), width));
        }
      } else if (block.type === "unavailable") {
        out.push(`<p style="${P};color:${C.bad}">${escapeHtml2(`${block.title ? `${block.title}: ` : ""}${block.message}`)}</p>`);
      } else if (block.type === "divider") {
        out.push(`<hr style="border:0;border-top:1px solid ${C.line};margin:16px 0">`);
      }
    }
    return out.join("\n");
  };
  const inner = WIDTH - PAD * 2;
  const body = await blocksHtml(content.blocks, inner);
  const link = safeUrl4(content.link);
  const button = link ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0 8px"><tr><td bgcolor="${C.accent}" style="border-radius:4px"><a href="${escapeHtml2(link)}" style="display:inline-block;padding:10px 18px;font-family:${FONT};font-size:15px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none">${escapeHtml2(msg5("output.open", {}, lang))}</a></td></tr></table>` : "";
  const subjectText = subject || content.title;
  const pre = preheader ?? content.selectionText;
  const html = [
    "<!DOCTYPE html>",
    `<html lang="${escapeHtml2(lang)}">`,
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light only">',
    `<title>${escapeHtml2(subjectText)}</title></head>`,
    `<body style="margin:0;padding:0;background:${C.page}">`,
    pre ? `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${escapeHtml2(pre)}</div>` : "",
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.page}"><tr><td align="center" style="padding:24px 8px">`,
    `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:${WIDTH}px;background:#ffffff;border:1px solid ${C.line}"><tr><td style="padding:${PAD}px">`,
    content.note ? `<p style="${P};margin-bottom:12px;font-size:13px;color:${C.muted}">${escapeHtml2(content.note)}</p>` : "",
    `<h1 style="margin:0 0 6px;font-family:${FONT};font-size:24px;line-height:30px;font-weight:600;color:${C.text}">${escapeHtml2(content.title)}</h1>`,
    content.selectionText ? `<p style="${P};margin-bottom:2px;font-size:14px;color:${C.muted}">${escapeHtml2(content.selectionText)}</p>` : "",
    content.dataAt ? `<p style="${P};font-size:13px;color:${C.muted}">${escapeHtml2(content.dataAt)}</p>` : "",
    body,
    button,
    "</td></tr></table>",
    "</td></tr></table>",
    "</body></html>"
  ].filter(Boolean).join("\n");
  const size = new TextEncoder().encode(html).length;
  if (size > LIMITS.emailHtml) {
    problems.push({ level: "error", code: "output-limit", message: `The email HTML weighs ${(size / 1024).toFixed(1)} KB, for ${LIMITS.emailHtml / 1024} KB at most (Gmail clips longer mails): take components out of include, or lower max-rows.` });
  } else if (size > LIMITS.emailHtmlWarning) {
    problems.push({ level: "warning", code: "output-limit", message: `The email HTML weighs ${(size / 1024).toFixed(1)} KB: Gmail clips mails above about 100 KB.` });
  }
  const attached = attachments.reduce((sum, file) => sum + file.bytes.length, 0) + images.reduce((sum, image) => sum + image.bytes.length, 0);
  if (attached > LIMITS.attachments) {
    problems.push({ level: "error", code: "output-limit", message: `The attachments and images of the email weigh ${(attached / 1048576).toFixed(1)} MB, for ${LIMITS.attachments / 1048576} MB at most.` });
  }
  return { subject: subjectText, preheader: pre || "", html, text: plainText(content), images, attachments, size, problems };
}

// src/outputs/render.js
import { toEml } from "../../src/outputs/mime.js";
import { renderXlsx, XLSX_TYPE } from "../../src/outputs/xlsx_output.js";
import { chartPng } from "../../src/outputs/png.js";
import { fillPlaceholders, shortPeriod, dayText as dayText2, todayIn as todayIn2, dateTimeText as dateTimeText2 } from "../../src/outputs/text.js";
import { fileName } from "../../src/export.js";
import { checkAnswersFile as checkAnswersFile2 } from "../../src/outputs/answers_file.js";
import { linksOf } from "../../src/outputs/links.js";
import { clip as clip3 } from "../../src/outputs/escape.js";
import { msg as msg6 } from "../../src/i18n.js";
var encoder = new TextEncoder();
var json = (value) => encoder.encode(`${JSON.stringify(value, null, 2)}
`);
var DATE2 = /^\d{4}-\d{2}-\d{2}$/;
function computedAt(answers) {
  const times = [answers?.computed_at, ...Object.values(answers?.answers || {}).map((answer) => answer?.computed_at)].filter(Boolean);
  return times.sort()[0] || null;
}
function noteText(note, lang) {
  if (!note || typeof note === "string") {
    return clip3((note || "").trim(), 500);
  }
  const said = msg6(note.scheduled ? "note.scheduled_by" : "note.sent_by", { name: note.by }, lang);
  return note.rights_of ? msg6("note.rights_of", { note: said, name: note.rights_of }, lang) : said;
}
async function renderOutputs(html, answers, options = {}) {
  checkAnswersFile2(answers);
  const given = typeof html === "string" ? parseTree3(html) : html;
  const scope = { bundle: options.bundle, defined: options.defined };
  const page3 = scriptPage(given);
  const written = scopeDocument(withViewDefaults3(given), scope);
  const source = typeof html === "string" ? html : "";
  const timezone2 = options.timezone || answers.timezone || "UTC";
  const today = options.today || answers.as_of || todayIn2(timezone2);
  if (!DATE2.test(today)) {
    throw new Error(`today is a day, YYYY-MM-DD: got "${today}"`);
  }
  const now = options.now ? new Date(options.now) : /* @__PURE__ */ new Date();
  const { state, selection: selection2 } = frozenState(written, { today });
  const lang = options.lang || languageOf(written);
  const { root, missing } = await applyDashboardScript(written, { page: page3, answers: answers.answers, errors: answers.errors, state, today, lang, run: options.runScript, validate: options.validate, scope });
  if (!root) {
    throw new DashboardScriptError2(`The dashboard script asks ${missing.length === 1 ? "a query that has" : `${missing.length} queries that have`} no answer (key ${missing.map((query) => query.key).join(", ")}): plan again with these answers, answer the queries it gives, until the plan is complete.`);
  }
  const writtenLinks = page3 ? linksOf(written) : null;
  const all = readOutputs(root);
  const asked = askedOutputs(all, options.outputs);
  const ref = componentRef(root);
  const at = computedAt(answers);
  const statics = checkOutputs(root);
  const period = selection2.find((item) => item.kind === "period")?.range || null;
  const png = options.png || ((block, pngOptions) => chartPng(block, pngOptions));
  const message = (output, problem) => ({
    output: output.name,
    level: problem.level,
    code: problem.code,
    tag: problem.tag ?? problem.node?.tag ?? null,
    ...problem.attribute ? { attribute: problem.attribute } : {},
    line: source && (problem.offset ?? problem.node?.offset) !== void 0 ? lineOf(source, problem.offset ?? problem.node.offset) : null,
    ...!source && (problem.offset ?? problem.node?.offset) !== void 0 ? { offset: problem.offset ?? problem.node.offset } : {},
    message: problem.message
  });
  const files = [];
  const results = {};
  const reports = [];
  const done = /* @__PURE__ */ new Map();
  async function renderOne(output) {
    if (done.has(output)) {
      return done.get(output);
    }
    const promise = (async () => {
      const messages = statics.filter((problem) => problem.output === output.name || !problem.output && problem.level === "error" && problem.code === "output-required-filter").map((problem) => message(output, problem));
      const content = buildContent(root, output, {
        answers: answers.answers || {},
        errors: answers.errors || {},
        state,
        selection: selection2,
        lang,
        timezone: timezone2,
        computedAt: at,
        link: options.link || null,
        linkHosts: options.linkHosts || null,
        writtenLinks,
        scriptLinks: options.scriptLinks,
        ref,
        allowErrors: Boolean(options.allowErrors)
      });
      content.note = noteText(options.note, content.lang);
      content.renderedAt = dateTimeText2(now.toISOString(), content.lang, content.timezone);
      messages.push(...content.problems.map((problem) => message(output, problem)));
      const fill = (template) => fillPlaceholders(template, { period: shortPeriod(period, content.lang), asOf: dayText2(today, content.lang), title: content.title });
      const out = { id: output.id, kind: output.kind, name: output.name, title: content.title, files: [], verdicts: content.verdicts, size: null, limit: null };
      const failedStatic = messages.some((one) => one.level === "error");
      const own = [];
      if (!failedStatic) {
        if (output.kind === "teams") {
          const teams = renderTeams(content);
          own.push({ name: "teams.json", type: "application/json", bytes: json(teams.card) }, { name: "teams.message.json", type: "application/json", bytes: json(teams.payload) });
          messages.push(...teams.problems.map((problem) => message(output, problem)));
          Object.assign(out, { size: teams.size, limit: teams.limit });
          results[output.name] = { kind: "teams", card: teams.card, payload: teams.payload, size: teams.size };
        } else if (output.kind === "slack") {
          const slack = renderSlack(content, { text: output.attrs.text ? fill(output.attrs.text) : null });
          own.push({ name: "slack.json", type: "application/json", bytes: json(slack.payload) });
          messages.push(...slack.problems.map((problem) => message(output, problem)));
          Object.assign(out, { size: slack.size });
          results[output.name] = { kind: "slack", card: slack.payload, payload: slack.payload, size: slack.size };
        } else if (output.kind === "google_chat") {
          const chat = renderGoogleChat(content);
          own.push({ name: "google_chat.json", type: "application/json", bytes: json(chat.payload) });
          messages.push(...chat.problems.map((problem) => message(output, problem)));
          Object.assign(out, { size: chat.size, limit: LIMITS.googleChatBytes });
          results[output.name] = { kind: "google_chat", card: chat.payload, payload: chat.payload, size: chat.size };
        } else if (output.kind === "xlsx") {
          const base = fileName(fill(output.attrs["file-name"] || "") || content.title || output.id || "data", "xlsx");
          const xlsx = await renderXlsx(content);
          own.push({ name: base, type: XLSX_TYPE, bytes: xlsx.bytes });
          results[output.name] = { kind: "xlsx", filename: base, sheets: xlsx.sheets, tables: xlsx.tables, size: xlsx.bytes.length };
          out.size = xlsx.bytes.length;
        } else if (output.kind === "png") {
          const width = Number.parseInt(output.attrs.width, 10) || 1200;
          const charts = Array.from(flatBlocks(content.blocks)).filter((block) => block.type === "chart");
          const named = fill(output.attrs["file-name"] || "");
          const pngs = [];
          for (const [index, block] of charts.entries()) {
            const drawn = await png(block, { width, locale: content.locale, title: true, dataAt: content.dataAt });
            const base = named ? charts.length > 1 ? `${named}-${index + 1}` : named : block.id || block.title || `chart-${index + 1}`;
            let name = fileName(base, "png");
            for (let n = 2; pngs.some((one) => one.filename === name); n += 1) {
              name = fileName(`${base}-${n}`, "png");
            }
            const alt = [drawn.alt, content.selectionText, content.dataAt].filter(Boolean).join(" \xB7 ");
            pngs.push({ filename: name, bytes: drawn.bytes, alt, width: drawn.width, height: drawn.height });
            own.push({ name, type: "image/png", bytes: drawn.bytes }, { name: name.replace(/\.png$/, ".alt.txt"), type: "text/plain", bytes: encoder.encode(`${alt}
`) });
          }
          results[output.name] = { kind: "png", files: pngs.map(({ bytes, ...rest }) => ({ ...rest, size: bytes.length })) };
          results[output.name].images = pngs;
        } else if (output.kind === "email") {
          const attachments = [];
          for (const id of (output.attrs.attach || "").split(/[\s,]+/).map((word) => word.replace(/^#/, "")).filter(Boolean)) {
            const target = all.find((one) => one.id === id);
            if (!target) {
              continue;
            }
            const attached = await renderOne(target);
            if (!attached.ok) {
              messages.push({ output: output.name, level: "error", code: "output-attach", tag: "output-email", attribute: "attach", line: null, message: `#${id} has an error: the email is not rendered without its attachment.` });
              continue;
            }
            const tables = results[target.name]?.tables;
            for (const file of attached.own.filter((one) => one.type !== "text/plain")) {
              attachments.push({ filename: file.name, type: file.type, bytes: file.bytes, ...file.type === XLSX_TYPE && tables ? { tables } : {} });
            }
          }
          const subject = fill(output.attrs.subject || "") || content.title;
          const preheader = output.attrs.preheader ? fill(output.attrs.preheader) : void 0;
          const email = await renderEmail(content, {
            subject,
            preheader,
            attachments,
            png: (block, width) => png(block, { width, locale: content.locale, title: false, dataAt: content.dataAt })
          });
          messages.push(...email.problems.map((problem) => message(output, problem)));
          if (!email.problems.some((problem) => problem.level === "error")) {
            const eml = toEml(email, { date: now });
            own.push({ name: "email.eml", type: "message/rfc822", bytes: eml }, { name: "email.html", type: "text/html", bytes: encoder.encode(email.html) });
            for (const image of email.images) {
              own.push({ name: `email/${image.filename}`, type: "image/png", bytes: image.bytes });
            }
          }
          Object.assign(out, { size: email.size, limit: LIMITS.emailHtml });
          results[output.name] = { kind: "email", subject: email.subject, preheader: email.preheader, html: email.html, text: email.text, images: email.images, attachments: email.attachments };
        }
      }
      const ok2 = !messages.some((one) => one.level === "error");
      out.ok = ok2;
      out.messages = messages;
      out.files = ok2 ? own.map((file) => file.name) : [];
      return { ok: ok2, out, own: ok2 ? own : [], messages };
    })();
    done.set(output, promise);
    return promise;
  }
  for (const output of asked) {
    const result = await renderOne(output);
    reports.push(result.out);
    files.push(...result.own);
  }
  const ok = reports.every((one) => one.ok);
  const counts = (level) => reports.reduce((sum, one) => sum + one.verdicts.filter((verdict) => verdict.level === level).length, 0);
  const report = {
    ok,
    as_of: today,
    timezone: timezone2,
    computed_at: at,
    rendered_at: now.toISOString(),
    verdicts: { passes: counts("pass"), simplified: counts("simplified"), refused: counts("refused") },
    outputs: reports,
    messages: reports.flatMap((one) => one.messages)
  };
  files.push({ name: "report.json", type: "application/json", bytes: json(report) });
  return { ok, files, report, results };
}

// src/outputs/index.js
import { parseTree as parseTree5 } from "../../src/outputs/tree.js";
import { base64 } from "../../src/outputs/mime.js";
import { definedBy as definedBy2 } from "../../src/outputs/scope.js";
import { readBundle as readBundle2 } from "../../src/bundle.js";

// src/manifest.js
import { LIBRARY, VALUE_LIBRARY, valueFormat } from "../../src/attributes.js";
import { definitionOf as definitionOf3, definitions as definitions2, onDefine, reservePrefixes } from "../../src/registry.js";
import "../../src/definition_check.js";
import { readBundle } from "../../src/bundle.js";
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
var fileName2 = { type: "text", description: "The name of the file, without extension: the title by default." };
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
      attributes: { ...OUTPUT, "file-name": fileName2 }
    },
    "output-png": {
      kind: "output",
      summary: "A PNG image per chart.",
      example: '<output-png id="chart" include="#countries" width="1200"></output-png>',
      attributes: { ...OUTPUT, "file-name": fileName2, width: { type: "integer", description: "The width of the image in pixels, 300 to 2000 (1200)." } }
    }
  }
};
reservePrefixes(Object.keys(MANIFEST.tags));
var addDefined = (definition) => {
  var _a, _b;
  (_a = MANIFEST.tags)[_b = definition.tag] ?? (_a[_b] = definition.manifest);
};
definitions2().forEach(addDefined);
onDefine(addDefined);
var SHARED_ATTRIBUTES = { LIBRARY, VALUE_LIBRARY };
function bundleManifest(bundle, manifest = MANIFEST) {
  const { builtins, absent, tags: own, components } = readBundle(bundle);
  const taken = Object.keys(own).filter((tag) => Object.hasOwn(manifest.tags, tag) && (definitionOf3(tag)?.builtin ?? true));
  if (taken.length) {
    throw new TypeError(`bundle: <${taken[0]}> is a tag of the library: a component of your own has a prefix of its own (acme-...)`);
  }
  const tags = Object.fromEntries(Object.entries(manifest.tags).filter(([tag]) => !absent.includes(tag)));
  return { ...manifest, tags: { ...tags, ...own }, bundle: { builtins, absent, tags: own, components } };
}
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

// src/validate.js
import { OLD_DEFINITION, definitionBlocks, oldDefinitions, readBlock } from "../../src/definition_blocks.js";
import { decodeEntities } from "../../src/entities.js";
import { viewReference } from "../../src/view.js";
import { withViewDefaults as withViewDefaults4 } from "../../src/outputs/view_defaults.js";
import { RULE_LEVELS, WIDTH_UNITS, NAMED_FORMATS, currencyProblem, figureFormat as figureFormat2, isNumberFormat, isPattern, parseFormat as parseFormat2 } from "../../src/format.js";
import { isStateResult } from "../../src/state_results.js";
import { STATIC_NAME, STATIC_TAG as STATIC_TAG3, attributeProblem as attributeProblem2, checkQuery, readRows } from "../../src/static_data.js";
import { isSafeLink as isSafeLink2, linkNames, pickColumns } from "../../src/components/table_helpers.js";
import { COMPARISONS, COMPARISON_NAME, buildQuerySpec, splitAlias, splitList as splitList11, parseSort } from "../../src/query_spec.js";
import { COMPARISON_METHODS } from "../../src/connectors/comparisons.js";
import { PRESETS, isPeriodDefault, isPreset } from "../../src/periods.js";
import { capabilitiesDictionary, checkCapabilities } from "../../src/capabilities.js";
import { checkTableSpec, validateExpression, validateTableSpec } from "../../src/connectors/sql_compiler.js";
import { checkSeriesOptions, parseAnnotations, parseAxis, parseColors, parseReferences } from "../../src/components/series.js";
import { chartQuery } from "../../src/components/chart_shapes.js";
import { brokenRule } from "../../src/checks.js";
import { definitionOf as definitionOf4 } from "../../src/registry.js";
import { extractViews, viewProblems } from "../../src/views.js";
import { isPageTag } from "../../src/page_tags.js";
import { definedBy } from "../../src/outputs/scope.js";
import { elements as elements7, parseTree as parseTree4 } from "../../src/outputs/tree.js";
import { checkDashboardScript, checkOrdinaryScripts, readScript as readScript2 } from "../../src/dashboard_script.js";
import { checkMarkdown } from "../../src/markdown_check.js";
import { variationError } from "../../src/answer.js";
var SETUPS = ["page", "backend", "sandbox"];
var MODE_NAMES = { semantic: "named measures", table: "SQL expressions", named: "named queries" };
var listModes = (modes) => modes.length ? modes.map((mode) => MODE_NAMES[mode]).join(", ") : "no query";
var ALWAYS_ACCEPTED = /^(data-|aria-|param-)|^(class|style|id|hidden|slot|role|tabindex|for)$/;
var RESOURCES = { script: "src", link: "href", img: "src", iframe: "src" };
var LOCAL_ADDRESS = /^(data:|blob:|about:|#|javascript:)/i;
var RAW_TEXT = ["script", "style"];
var VOID2 = ["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"];
var DATA_KINDS2 = ["chart", "value", "table", "explore"];
var PAGE_FILTERS = ["period-filter", "value-filter", "option-filter"];
var FROZEN_FILTER = 'Frozen figures (table="q_\u2026") cannot be filtered: remove the filters, or make a live dashboard / artifact to explore.';
var FROZEN_SCRIPT = 'A visual of the conversation has no <script type="dashboard">: its figures never change, and it asks no query. Write the texts from the results of query_data; a script is for an artifact.';
var NOT_FROZEN = (name) => `<${name}> reads no result of query_data: here every component draws one. Call query_data, then cite its name: table="q_...". A live dashboard (named measures, filters) is an artifact.`;
var ROW = "bi-row";
var OLD_CLASSES = { "bic-row": "bi-row", "bic-dashboard": "bi-dashboard" };
var oldClasses = (attributes) => {
  const value = attributes.find((attribute) => attribute.name === "class")?.value || "";
  return value.split(/\s+/).filter((word) => Object.hasOwn(OLD_CLASSES, word));
};
var NOT_CUSTOM = ["annotation-xml", "color-profile", "font-face", "font-face-src", "font-face-uri", "font-face-format", "font-face-name", "missing-glyph"];
var RENAMED_TAGS = {
  "ui-filter": '<value-filter dimension="..."> for a dimension, <option-filter option="..."> for an option of the page',
  "date-range-filter": "<period-filter>",
  "simple-value": "<bi-value>",
  "tables-list-chart": "<tables-list>",
  "table-description-chart": "<table-columns>"
};
var RENAMED_ATTRIBUTES = {
  measures: 'measure="a, b"',
  formats: 'format="revenue:eur"',
  lines: 'format="measure:line"',
  "right-axis": 'format="measure:right"',
  "reference-line": 'reference="100000:Target"',
  "reference-label": 'reference="100000:Target"',
  "target-label": 'target="1200000:Budget"',
  granularity: 'time="month"',
  "sparkline-granularity": 'sparkline="month"',
  "sparkline-by": 'sparkline="month"',
  "time-by": 'time="month"',
  time_by: 'time="month"',
  options: 'choices="..."'
};
var V1_TAGS = {
  "table-chart": "<data-table>",
  "date-range-picker": "<period-filter>",
  "generic-chart": "<bar-chart>, <line-chart>, <pie-chart> or <doughnut-chart>",
  "unytics-app": '<source-table name="..." url="..."> for each table'
};
var V1_ATTRIBUTES = {
  value: 'measure="..."',
  breakdown_by: 'breakdown-by="..."',
  breakdown_limit: 'breakdown-limit="..."',
  sort_by: 'sort-by="revenue desc"',
  order_by: 'sort-by="revenue desc"',
  "order-by": 'sort-by="revenue desc"',
  "sort-asc": 'sort-by="revenue asc"',
  sort_asc: 'sort-by="revenue asc"',
  date_column: 'date-column="..."',
  style_value: null
};
var REMOVED_VALUES = {
  time: { auto: "time alone, which follows the date_granularity option of the page" },
  compare: { auto: "compare alone, which follows the period_comparison_method option of the page" },
  sparkline: { auto: "sparkline alone, which follows the date_granularity option of the page" }
};
var NO_AXIS = { level: "warning", instead: "a pie has no axis, so it did nothing. Remove it" };
var setFromScript = (attribute, instead) => ({ level: "error", instead: `write ${instead}, or set ${attribute} from a script of the page (element.setAttribute('${attribute}', value)): the component queries again` });
var REMOVED_ATTRIBUTES = {
  "*": {
    "measure-option": setFromScript("measure", 'measure="..."'),
    "by-option": setFromScript("by", "one chart per dimension"),
    "breakdown-by-option": setFromScript("breakdown-by", "one chart per dimension")
  },
  chart: { "hide-axis-names": { level: "warning", instead: "the chart shows the names of its axes. Remove it" } },
  "pie-chart": { "hide-axis-names": NO_AXIS },
  "doughnut-chart": { "hide-axis-names": NO_AXIS }
};
var removedAttribute = (tag, attribute, definition) => [tag, ...definition.kind === "chart" ? ["chart"] : [], ...definition.attributes.measure ? ["*"] : []].map((key) => Object.hasOwn(REMOVED_ATTRIBUTES, key) && Object.hasOwn(REMOVED_ATTRIBUTES[key], attribute) ? REMOVED_ATTRIBUTES[key][attribute] : null).find(Boolean) ?? null;
var STANDS_FOR = { measures: "measure", value: "measure", "measure-option": "measure" };
var REMOVED_TAGS = {
  "inline-value": "<bi-value>, the same value, which also takes compare and show"
};
function oldTag(name) {
  if (Object.hasOwn(REMOVED_TAGS, name)) {
    return `<${name}> was removed: write ${REMOVED_TAGS[name]}.`;
  }
  if (Object.hasOwn(RENAMED_TAGS, name)) {
    return `<${name}> was renamed in 1.6.0: write ${RENAMED_TAGS[name]}.`;
  }
  return Object.hasOwn(V1_TAGS, name) ? `<${name}> is a name of version 1, removed in 1.6.0: write ${V1_TAGS[name]}.` : null;
}
function oldAttribute(name) {
  if (Object.hasOwn(RENAMED_ATTRIBUTES, name)) {
    return `"${name}" was renamed in 1.6.0: write ${RENAMED_ATTRIBUTES[name]}.`;
  }
  if (!Object.hasOwn(V1_ATTRIBUTES, name)) {
    return null;
  }
  return V1_ATTRIBUTES[name] ? `"${name}" is a name of version 1, removed in 1.6.0: write ${V1_ATTRIBUTES[name]}.` : `"${name}" is a name of version 1, removed in 1.6.0. Remove it.`;
}
var CHART_SETTINGS = {
  axis: parseAxis,
  colors: parseColors,
  annotations: parseAnnotations,
  reference: (value) => checkSeriesOptions({ references: parseReferences(value) })
};
var TAG = /<(\/?)([A-Za-z][^\s/>]*)/y;
var ATTRIBUTE = /([^\s/>=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*)))?/y;
function scanHtml(html, { rawText = [], count = [] } = {}) {
  const text = String(html ?? "");
  const wanted = (name) => name.includes("-") && !NOT_CUSTOM.includes(name) || Object.hasOwn(RESOURCES, name);
  const tags = [];
  const stack = [];
  let position = 0;
  while (position < text.length) {
    const start = text.indexOf("<", position);
    if (start === -1) {
      break;
    }
    if (text.startsWith("<!--", start)) {
      const end = text.indexOf("-->", start + 2);
      position = end === -1 ? text.length : end + 3;
      continue;
    }
    TAG.lastIndex = start;
    const match = TAG.exec(text);
    if (!match) {
      position = start + 1;
      continue;
    }
    const name = match[2].toLowerCase();
    position = TAG.lastIndex;
    if (match[1]) {
      const end = text.indexOf(">", position);
      position = end === -1 ? text.length : end + 1;
      const index = stack.map((element) => element.name).lastIndexOf(name);
      const closed = index === -1 ? null : stack[index];
      stack.length = index === -1 ? stack.length : index;
      if (wanted(name)) {
        tags.push({ type: "close", name, offset: start, ...closed && count.includes(name) ? { children: closed.children } : {} });
      }
      continue;
    }
    const attributes = [];
    let selfClosed = false;
    while (position < text.length) {
      const char = text[position];
      if (char === ">") {
        position += 1;
        break;
      }
      if (char === "/" && text[position + 1] === ">") {
        selfClosed = true;
        position += 2;
        break;
      }
      ATTRIBUTE.lastIndex = position;
      const attribute = /\s|\/|=/.test(char) ? null : ATTRIBUTE.exec(text);
      if (!attribute) {
        position += 1;
        continue;
      }
      const value = attribute[2] ?? attribute[3] ?? attribute[4] ?? null;
      attributes.push({ name: attribute[1].toLowerCase(), value: value === null ? null : decodeEntities(value), offset: position });
      position = ATTRIBUTE.lastIndex;
    }
    if (wanted(name) || oldClasses(attributes).length) {
      tags.push({ type: "open", name, offset: start, selfClosed, attributes });
    }
    if (stack.length && count.includes(stack[stack.length - 1].name)) {
      stack[stack.length - 1].children += 1;
    }
    if (!selfClosed && !VOID2.includes(name)) {
      stack.push({ name, children: 0 });
    }
    if (!selfClosed && (RAW_TEXT.includes(name) || rawText.includes(name))) {
      const closing = new RegExp(`</${name}(?![\\w-])`, "ig");
      closing.lastIndex = position;
      const end = closing.exec(text);
      position = end ? end.index : text.length;
    }
  }
  return tags;
}
function editDistance2(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[b.length];
}
function closest(name, names2) {
  let best = null;
  let bestDistance = 3;
  for (const candidate of names2) {
    if (Math.abs(candidate.length - name.length) >= bestDistance) {
      continue;
    }
    const distance = editDistance2(name.toLowerCase(), candidate.toLowerCase());
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}
var quoted = (names2) => names2.map((name) => `"${name}"`).join(", ");
var oneOf = (names2) => names2.length > 1 ? `${quoted(names2.slice(0, -1))} or "${names2[names2.length - 1]}"` : quoted(names2);
var shown = (item) => !item.internal;
var names = (list) => Array.isArray(list) ? list.map((item) => typeof item === "string" ? item : item?.name).filter(Boolean) : null;
function spellings(tag) {
  return new Map(Object.entries(tag.attributes).map(([name, definition]) => [name, { name, definition }]));
}
function suggestAttribute(name, tag) {
  const current = Object.entries(tag.attributes).filter(([, definition]) => shown(definition));
  const mistaken = current.find(([, definition]) => definition.mistakes?.includes(name));
  return mistaken ? mistaken[0] : closest(name, current.map(([attribute]) => attribute));
}
function validateDashboard(html, { setup, dictionary, tables, dateColumns, capabilities, frozenOnly = false, figures = false, manifest: given = MANIFEST, bundle = null, scripted = false } = {}) {
  let manifest = bundle === null || bundle === void 0 ? given : bundleManifest(bundle, given);
  if (setup !== void 0 && setup !== null && !SETUPS.includes(setup)) {
    throw new Error(`Unknown setup "${setup}": ${oneOf(SETUPS)}`);
  }
  const engine = capabilities === void 0 || capabilities === null ? null : checkCapabilities(capabilities);
  if (engine) {
    dictionary ?? (dictionary = capabilitiesDictionary(engine));
    tables ?? (tables = engine.tables ?? null);
  }
  const comparisonNames = engine?.comparisons ? engine.comparisons.map((comparison) => comparison.name) : null;
  const paramNames = engine?.params ? Object.keys(engine.params) : null;
  const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
  if (dictionary !== void 0 && dictionary !== null) {
    const lists = ["measures", "dimensions", "attributes"].filter((key) => dictionary[key] !== void 0 && dictionary[key] !== null);
    if (!isObject(dictionary) || !lists.length || !lists.every((key) => Array.isArray(dictionary[key]))) {
      throw new TypeError("dictionary is { measures, dimensions, attributes }, each a list of names");
    }
    const { synonyms: synonyms2 } = dictionary;
    if (synonyms2 !== void 0 && synonyms2 !== null && !(isObject(synonyms2) && Object.values(synonyms2).every((name) => typeof name === "string"))) {
      throw new TypeError("dictionary is { measures, dimensions, attributes }, each a list of names, and synonyms: { word: name }");
    }
  }
  if (tables !== void 0 && tables !== null && !(isObject(tables) && Object.values(tables).every(Array.isArray))) {
    throw new TypeError("tables is { table: [columns] }: an object with the list of columns of each table");
  }
  if (dateColumns !== void 0 && dateColumns !== null && !(isObject(dateColumns) && Object.values(dateColumns).every((column) => typeof column === "string"))) {
    throw new TypeError("dateColumns is { table: column }: an object with the date column of each table");
  }
  const text = String(html ?? "");
  const sandbox = setup === "sandbox";
  const errors = [];
  const warnings = [];
  const viewsTaken = Boolean(engine?.views);
  const views = viewsTaken ? extractViews(text).views : [];
  const viewNames = new Set(views.map((view) => view.name));
  const written = /* @__PURE__ */ new Map();
  const staticProblems = [];
  if (/<static-data[\s/>]/i.test(text)) {
    const tree = parseTree4(text);
    const filled = Boolean(readScript2(tree));
    for (const node of Array.from(elements7(tree)).filter(({ tag }) => tag === STATIC_TAG3)) {
      const name = (node.attrs.name || "").trim();
      const refuse = (message) => staticProblems.push({ offset: node.offset, message });
      if (!name) {
        continue;
      }
      if (!STATIC_NAME.test(name) || isStateResult(name)) {
        refuse(`<static-data name="${name.slice(0, 60)}">: a name is letters without accents, digits and _, starting with a letter: name="gaps".`);
      }
      if (written.has(name)) {
        refuse(`<static-data name="${name}">: two have this name. Give each its own.`);
        continue;
      }
      const content = node.children.map((child) => child.text ?? "").join("");
      written.set(name, null);
      try {
        written.set(name, readRows(name, content));
        if (!content.trim() && !filled) {
          refuse(`<static-data name="${name}"> has no rows: write them in it, [{"country": "France", "gap": 1200}].`);
        }
      } catch (exception) {
        refuse(`${exception.message}.`);
      }
    }
  }
  const lineStarts = [0];
  for (let index = text.indexOf("\n"); index !== -1; index = text.indexOf("\n", index + 1)) {
    lineStarts.push(index + 1);
  }
  const lineOf2 = (offset) => {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (lineStarts[middle] <= offset) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    return low + 1;
  };
  const report = (list, code, offset, tag, attribute, message) => {
    list.push({ code, line: lineOf2(offset), ...tag ? { tag } : {}, ...attribute ? { attribute } : {}, message });
  };
  const error = (...args) => report(errors, ...args);
  const warning = (...args) => report(warnings, ...args);
  const checkRules = (tagName, attribute, rules, at) => {
    for (const rule of rules) {
      if (!RULE_LEVELS.includes(rule.level)) {
        const suggestion = closest(rule.level, RULE_LEVELS);
        error("invalid-value", at, tagName, attribute, `"${rule.word}" in ${attribute}: "${rule.level}" is not a level. ${suggestion ? `Did you mean "${suggestion}"? ` : ""}A rule is good, bad or warn, an operator and a number: bad<0.1.`);
      } else if (!Number.isFinite(rule.value)) {
        error("invalid-value", at, tagName, attribute, `"${rule.word}" in ${attribute}: a rule compares with a number, written as the value is (0.1 for 10 %): bad<0.1.`);
      }
    }
  };
  const checkFormats = (tagName, attribute, definition, value, at) => {
    const numbers = definition.values || [];
    const draws = definition.draws || [];
    const cells = draws.filter((word) => !["line", "right", "sparkline"].includes(word));
    const example = cells.length ? "revenue:eur:bar" : draws.length ? "revenue:eur, margin_rate:pct:line" : "revenue:eur";
    const words = `The formats are: ${numbers.join(", ")}, a currency (usd, gbp, currency:USD)${draws.length ? `, and to draw: ${draws.join(", ")}` : ""}.`;
    const badCurrency = (format) => {
      const problem = currencyProblem(format);
      if (problem) {
        error("invalid-value", at, tagName, attribute, `"${format}" in ${attribute}: ${problem}.`);
      }
      return Boolean(problem);
    };
    for (const part of value.split(",")) {
      if (!part.trim()) {
        continue;
      }
      const { shared, entries: [entry] } = parseFormat2(part);
      if (shared !== null) {
        if (!badCurrency(shared) && !isNumberFormat(shared, numbers)) {
          const suggestion = closest(shared, numbers);
          error("invalid-value", at, tagName, attribute, `"${shared}" is not a format of ${attribute} on <${tagName}>. ${suggestion ? `Did you mean "${suggestion}"? ` : ""}${words}`);
        }
        continue;
      }
      if (!entry) {
        error("invalid-value", at, tagName, attribute, `"${part.trim()}" in ${attribute} is not column:format. Write for instance ${attribute}="${example}".`);
        continue;
      }
      if (/[()]|::/.test(entry.column)) {
        error("invalid-value", at, tagName, attribute, `"${entry.column}" in ${attribute}: name the measure with as, then use the name: measure="sum(revenue) as revenue" ${attribute}="revenue:eur".`);
      }
      const refused = entry.draw.filter((word) => !draws.includes(word));
      if (refused.length) {
        error("invalid-value", at, tagName, attribute, `"${refused[0]}" in ${attribute}: <${tagName}> does not draw it. ${words}`);
      }
      if (!cells.length && (entry.rules.length || entry.width)) {
        error("invalid-value", at, tagName, attribute, `"${entry.rules[0]?.word || entry.width}" in ${attribute}: rules and widths are for tables and key figures, not <${tagName}>.`);
      }
      checkRules(tagName, attribute, entry.rules, at);
      if (entry.format !== null && /^\d+(\.\d+)?[a-z]+$/i.test(entry.format) && cells.length) {
        error("invalid-value", at, tagName, attribute, `"${entry.format}" in ${attribute}: a width is a number with ${WIDTH_UNITS.join(", ")}: ${entry.column}:14em.`);
      } else if (entry.format !== null && badCurrency(entry.format)) {
      } else if (entry.format !== null && !isNumberFormat(entry.format, numbers)) {
        const twice = [...draws, "line", "right", "bar", "heatmap", "delta", "sparkline"].includes(entry.format.toLowerCase());
        const suggestion = twice ? null : closest(entry.format, [...numbers, ...draws]);
        error("invalid-value", at, tagName, attribute, twice ? `"${entry.column}" has "${entry.format}" twice in ${attribute}: write each word once.` : `"${entry.format}" is not a format of ${attribute} on <${tagName}>. ${suggestion ? `Did you mean "${suggestion}"? ` : ""}${words}`);
      } else if (entry.draw.filter((word) => cells.includes(word)).length > 1) {
        error("invalid-value", at, tagName, attribute, `"${entry.column}" has two cell formats in ${attribute}: one per column, among ${cells.join(", ")}.`);
      }
    }
  };
  const libraryTags = [...Object.keys(manifest.tags), ...manifest.bundle?.absent || []];
  const definedTags = { ...manifest.tags };
  const inline2 = [];
  for (const { text: json2, offset } of definitionBlocks(text)) {
    const { tag, definition, problems } = readBlock(json2, { attributes: SHARED_ATTRIBUTES, tags: libraryTags });
    for (const problem of problems) {
      error("invalid-definition", offset, tag, null, problem);
    }
    if (!definition) {
      continue;
    }
    if (Object.hasOwn(definedTags, tag)) {
      error("invalid-definition", offset, tag, null, `BIComponents.define refuses <${tag}>: it is defined twice in the page.`);
      continue;
    }
    const { kind, summary, example, requires, attributes } = definition.manifest;
    definedTags[tag] = { kind, summary, example, requires: requires || [], attributes, inline: true };
    inline2.push(definition);
  }
  const inlineChecks = Object.fromEntries(inline2.map((definition) => [definition.tag, definition.query.check]));
  for (const offset of oldDefinitions(text)) {
    error("invalid-definition", offset, null, null, OLD_DEFINITION);
  }
  manifest = { ...manifest, tags: definedTags };
  const tagNames = Object.keys(manifest.tags);
  const currentTags = tagNames.filter((name) => shown(manifest.tags[name]));
  const rawText = tagNames.filter((name) => manifest.tags[name].content === "sql");
  const dictionaryNames = {
    measures: names(dictionary?.measures),
    dimensions: names(dictionary?.dimensions),
    attributes: names(dictionary?.attributes)
  };
  const synonyms = dictionary?.synonyms || {};
  const open = /* @__PURE__ */ Object.create(null);
  const sources = /* @__PURE__ */ Object.create(null);
  const dated = [];
  let periodFilter = false;
  const pageFilters = [];
  let frozenData = 0;
  let components = 0;
  let outputTags = 0;
  let unknownTags = 0;
  for (const element of scanHtml(text, { rawText, count: [ROW] })) {
    const { name, offset } = element;
    if (element.type === "open") {
      for (const word of oldClasses(element.attributes)) {
        const at = element.attributes.find((attribute) => attribute.name === "class").offset;
        error("renamed", at, name, "class", `class="${word}" was replaced in 1.12.0 by a tag: write <${OLD_CLASSES[word]}>...</${OLD_CLASSES[word]}> instead of <${name} class="${word}">...</${name}>.`);
      }
      if (!name.includes("-") && !Object.hasOwn(RESOURCES, name)) {
        continue;
      }
    }
    if (Object.hasOwn(RESOURCES, name)) {
      const address = element.attributes?.find((attribute) => attribute.name === RESOURCES[name])?.value?.trim();
      if (element.type === "open" && isPageTag(name, element.attributes)) {
        continue;
      }
      if (sandbox && address && !LOCAL_ADDRESS.test(address)) {
        warning("external-resource", offset, name, RESOURCES[name], `<${name} ${RESOURCES[name]}="${address}">: a sandboxed frame cannot load an address, unless the Host allows this one. Put the code or the styles in the page itself.`);
      }
      continue;
    }
    const tag = Object.hasOwn(manifest.tags, name) ? manifest.tags[name] : void 0;
    if (element.type === "close") {
      const opened = open[name]?.pop();
      if (name === ROW && opened !== void 0 && element.children < 2) {
        warning("row-children", opened, name, null, `<${ROW}> holds ${element.children ? "one element" : "nothing"}: it puts two elements or more side by side. Put in it the elements to show next to each other, or remove it.`);
      }
      continue;
    }
    if (element.selfClosed) {
      error("self-closed-tag", offset, name, null, `<${name} ... /> does not close the tag in HTML: what follows ends up inside it and disappears. Write <${name} ...></${name}>.`);
    } else {
      (open[name] || (open[name] = [])).push(offset);
    }
    if (!tag && oldTag(name)) {
      error("renamed", offset, name, null, oldTag(name));
      unknownTags += 1;
      continue;
    }
    if (!tag && manifest.bundle?.absent.includes(name)) {
      error("not-in-bundle", offset, name, null, `<${name}> is not available in this bundle: write one of its components (${currentTags.filter((current) => DATA_KINDS2.includes(manifest.tags[current].kind)).map((current) => `<${current}>`).join(", ")}), or build the bundle again with import 'bi-components/tags/${name}'.`);
      unknownTags += 1;
      continue;
    }
    if (!tag) {
      const suggestion = closest(name, currentTags);
      warning("unknown-tag", offset, name, null, `<${name}> is not a component: it is left as your own custom element. ${suggestion ? `If you meant a component: <${suggestion}>.` : `The components are: ${currentTags.map((current) => `<${current}>`).join(", ")}.`}`);
      unknownTags += 1;
      continue;
    }
    components += 1;
    outputTags += tag.kind === "output" ? 1 : 0;
    periodFilter || (periodFilter = name === "period-filter");
    if (sandbox && tag.kind === "source" && !(viewsTaken && tag.sandbox === "engine")) {
      const unless = tag.sandbox === "engine" ? ", unless the engine takes views (views in its capabilities)" : "";
      error("not-allowed-in-sandbox", offset, name, null, `<${name}> does not work in a sandboxed dashboard: the frame has no network, its data comes from the Host${unless}. Remove it.`);
    }
    if (sandbox && tag.sandbox === "ignored") {
      warning("ignored-in-sandbox", offset, name, null, `<${name}> has no effect in a sandboxed dashboard: the app keeps the selection in the address (readUrlState and writeUrlState). Remove it.`);
    }
    const known = spellings(tag);
    const attrs = /* @__PURE__ */ Object.create(null);
    const present4 = /* @__PURE__ */ new Set();
    const offsets = /* @__PURE__ */ Object.create(null);
    const writtenFor = /* @__PURE__ */ Object.create(null);
    for (const attribute of element.attributes) {
      if (attribute.name in attrs) {
        continue;
      }
      attrs[attribute.name] = attribute.value ?? "";
      offsets[attribute.name] = attribute.offset;
      if (known.has(attribute.name)) {
        present4.add(known.get(attribute.name).name);
      }
    }
    for (const [attribute, value] of Object.entries(attrs)) {
      const reference = viewReference(value);
      if (reference && reference.fallback !== null) {
        attrs[attribute] = reference.fallback;
      } else if (reference) {
        delete attrs[attribute];
      }
    }
    const hasTable = Boolean(tag.attributes.table && (attrs.table || "").trim());
    const onRows = hasTable && written.has(attrs.table.trim());
    if (DATA_KINDS2.includes(tag.kind)) {
      if (hasTable && isStateResult(attrs.table)) {
        frozenData += 1;
      } else if (frozenOnly) {
        error("not-frozen", offset, name, null, NOT_FROZEN(name));
      }
    }
    if (PAGE_FILTERS.includes(name)) {
      pageFilters.push({ name, offset });
    }
    const oneMeasure = tag.attributes.measure?.type === "measure";
    const several = `<${name}> shows one measure. Write one <${name}> per measure${manifest.tags["data-table"] && name !== "data-table" ? ', or a <data-table measure="..."> for several' : ""}.`;
    for (const [attribute, value] of Object.entries(attrs)) {
      const at = offsets[attribute];
      if (ALWAYS_ACCEPTED.test(attribute)) {
        checkParam(name, attribute, at);
        continue;
      }
      if (!known.has(attribute)) {
        const removed = removedAttribute(name, attribute, tag);
        if (removed) {
          (removed.level === "warning" ? warning : error)(removed.level === "warning" ? "ignored-attribute" : "renamed", at, name, attribute, `"${attribute}" was removed from <${name}> in 1.8.0: ${removed.instead}.`);
          if (STANDS_FOR[attribute]) {
            present4.add(STANDS_FOR[attribute]);
          }
          continue;
        }
        if (oldAttribute(attribute)) {
          error("renamed", at, name, attribute, oldAttribute(attribute));
          if (STANDS_FOR[attribute]) {
            present4.add(STANDS_FOR[attribute]);
          }
          continue;
        }
        const suggestion = suggestAttribute(attribute, tag);
        if (suggestion) {
          (writtenFor[suggestion] || (writtenFor[suggestion] = [])).push(attribute);
          warning("unknown-attribute", at, name, attribute, `<${name}> has no "${attribute}" attribute: it is ignored. Did you mean "${suggestion}"?`);
        }
        continue;
      }
      const { name: current, definition } = known.get(attribute);
      if (sandbox && current === "where") {
        error("not-allowed-in-sandbox", at, name, attribute, `"where" is refused in a sandboxed dashboard: it is free SQL. Use a <value-filter>, or put the condition in the measure: sum(case when ... then revenue end).`);
      }
      if (sandbox && current === "date-column" && value.trim() && !/^\w{1,100}$/.test(value.trim())) {
        error("not-allowed-in-sandbox", at, name, attribute, `date-column="${value.trim()}" is refused in a sandboxed dashboard: write the name of a column (letters, digits and _), not an expression.`);
      }
      const type = (attrs.type || "select").trim();
      if (definition.types && !definition.types.includes(type)) {
        warning("ignored-attribute", at, name, attribute, `"${attribute}" does nothing with type="${type}" on <${name}>: remove it.`);
      }
      if (definition.only === "table" && !hasTable) {
        error("wrong-mode", at, name, attribute, `"${attribute}" only works with table="...", where measure and by are SQL expressions. Remove it, or add table.`);
      } else if (definition.only === "semantic" && hasTable) {
        error("wrong-mode", at, name, attribute, `"${attribute}" only works without table, with the measures the server knows. Remove it, or remove table.`);
      }
      const trimmed = value.trim();
      const wrong = definition.type === "enum" && trimmed && (definition.list ? splitList11(trimmed) : [trimmed]).find((word) => !definition.values.includes(word));
      if (wrong && Object.hasOwn(REMOVED_VALUES, current) && Object.hasOwn(REMOVED_VALUES[current], wrong)) {
        error("renamed", at, name, attribute, `${attribute}="${wrong}" was removed in 1.8.0: write ${REMOVED_VALUES[current][wrong]}.`);
      } else if (wrong && definition.open && COMPARISON_NAME.test(wrong)) {
        if (!comparisonNames && !Object.hasOwn(COMPARISON_METHODS, wrong)) {
          warning("invalid-value", at, name, attribute, `${attribute}="${wrong}" is not ${definition.values.join(", ")} nor a comparison the components know (${Object.keys(COMPARISON_METHODS).join(", ")}): it works only if the engine declares it. Give the capabilities of the engine to check it.`);
        }
      } else if (wrong && current === "variation") {
        error("invalid-value", at, name, attribute, variationError(wrong));
      } else if (wrong) {
        const suggestion = closest(wrong, definition.values);
        error("invalid-value", at, name, attribute, `${attribute}="${value}" is not a value of "${attribute}" on <${name}>. ${suggestion ? `Did you mean "${suggestion}"? ` : ""}The values are: ${definition.values.join(", ")}.`);
      } else if (definition.type === "integer" && !/^\d+$/.test(trimmed)) {
        error("invalid-value", at, name, attribute, `${attribute}="${value}" is not a whole number. Write for instance ${attribute}="10".`);
      } else if (definition.type === "json") {
        try {
          JSON.parse(value);
        } catch (exception) {
          error("invalid-value", at, name, attribute, `The value of "${attribute}" is not JSON (${exception.message}). Write for instance ${attribute}='{"key": "value"}'.`);
        }
      } else if (definition.type === "formats") {
        checkFormats(name, attribute, definition, value, at);
      } else if (definition.type === "format") {
        const { format: own, rules } = figureFormat2(value, attrs.measure);
        const problem = currencyProblem(own);
        if (problem) {
          error("invalid-value", at, name, attribute, `"${own}" in ${attribute}: ${problem}.`);
        } else if (own && !isNumberFormat(own) && !isPattern(own)) {
          const figure = splitList11(attrs.measure).map((one) => splitAlias(one).alias || one)[0] || "revenue";
          const last = own.slice(own.lastIndexOf(":") + 1).trim();
          const other = own.includes(":") && (isNumberFormat(last) || isPattern(last));
          const suggestion = other ? last : closest(last, NAMED_FORMATS);
          error("invalid-value", at, name, attribute, `${attribute}="${value}" is not a format of <${name}>${other ? `, which has one measure, ${figure}` : ""}. Write ${attribute}="${suggestion || "eur"}" (or "${figure}:${suggestion || "eur"}"): ${NAMED_FORMATS.join(", ")}, a currency (usd, gbp, currency:USD) or a spreadsheet pattern (#,##0.0).`);
        }
        checkRules(name, attribute, rules, at);
      } else if (tag.kind === "chart" && Object.hasOwn(CHART_SETTINGS, current)) {
        try {
          CHART_SETTINGS[current](value);
        } catch (exception) {
          error("invalid-value", at, name, attribute, exception.message);
        }
      }
      if (name === "period-filter") {
        checkPeriod(name, attribute, current, value, at);
      }
      if (current === "link" && tag.kind !== "output") {
        checkLink(name, attribute, value, attrs, at);
      }
      if (definition.type === "measure" && oneMeasure && splitList11(value).length > 1) {
        error("several-measures", at, name, attribute, `${attribute}="${value}" has ${splitList11(value).length} measures. ${several}`);
      }
      if (!hasTable) {
        checkNames(name, attribute, current, definition, value, at, Boolean("time" in attrs));
      }
    }
    if (present4.has("repeat-by") && tag.attributes["repeat-by"]) {
      const measures = splitList11(attrs.measure ?? attrs.value);
      if (present4.has("breakdown-by")) {
        error("conflicting-attributes", offsets["repeat-by"], name, "repeat-by", `breakdown-by and repeat-by cannot be used together on <${name}>: a chart takes one second dimension. Keep one of the two.`);
      } else if (measures.length > 1) {
        error("conflicting-attributes", offsets["repeat-by"], name, "repeat-by", `repeat-by takes one measure: write one <${name}> per measure, or measure="${measures[0]}".`);
      }
    }
    if ((attrs.type || "").trim() === "range" && tag.attributes.min && !hasTable && !(present4.has("min") && present4.has("max"))) {
      error("missing-attribute", offset, name, "min", `<${name} type="range"> needs min and max, or table to read them from the data: min="0" max="1000".`);
    }
    for (const group of tag.requires || []) {
      const members = group;
      if (!members.some((member) => present4.has(member))) {
        const example = tag.example ? ` As in ${tag.example}` : "";
        const written2 = members.flatMap((member) => (writtenFor[member] || []).map((attribute) => `"${attribute}" is not "${member}"`));
        const hint = written2.length ? ` ${written2.join(", ")}.` : "";
        error("missing-attribute", offset, name, members[0], `<${name}> needs ${members.length > 1 ? `one of these attributes: ${members.join(", ")}` : `a "${members[0]}" attribute`}.${hint}${example}`);
      }
    }
    if (tag.attributes.subtotals && "subtotals" in attrs && attrs.subtotals !== "false" && splitList11(attrs.by).length < 2) {
      warning("subtotals-one-dimension", offsets.subtotals, name, "subtotals", `<${name} subtotals> needs two dimensions or more in by: by="country, category". With one, it shows no subtotal.`);
    }
    const broken = brokenRule(definitionOf4(name)?.query?.check ?? inlineChecks[name] ?? manifest.bundle?.components?.[name]?.check, attrs);
    if (broken) {
      error(broken.code, offset, name, null, broken.message);
    }
    if (engine) {
      checkModes(name, tag, attrs, present4, hasTable, offset, offsets);
    }
    if (onRows) {
      checkRows(name, tag, attrs, offset, offsets);
    } else if (hasTable && (tables || setup !== "page")) {
      checkTableQuery(name, tag, attrs, offset);
    }
    const sourceName = (attrs.name || "").trim();
    if (tag.kind === "source" && tag.attributes["date-column"] && sourceName && (!sandbox || viewsTaken && tag.sandbox === "engine") && !Object.hasOwn(sources, sourceName)) {
      sources[sourceName] = { tag: name, dateColumn: (attrs["date-column"] || "").trim() || null };
    }
    if (hasTable && tag.attributes["date-column"] && !isStateResult(attrs.table) && !onRows) {
      dated.push({ name, offset, attrs, offsets, needs: dateNeeds(tag, attrs) });
    }
  }
  function dateNeeds(tag, attrs) {
    const needs = [];
    const written2 = (attribute) => attrs[attribute] ? `${attribute}="${attrs[attribute]}"` : attribute;
    const time = tag.attributes.time;
    if (time && "time" in attrs && (!time.list || splitList11(attrs.time).length)) {
      needs.push({ attribute: "time", written: written2("time") });
    }
    if (tag.attributes.format?.draws?.includes("sparkline")) {
      const sparklines = parseFormat2(attrs.format).entries.filter((entry) => entry.sparkline);
      if (sparklines.length) {
        needs.push({ attribute: "format", written: `${sparklines[0].column}:sparkline in format` });
      }
    } else if (tag.attributes.sparkline && "sparkline" in attrs) {
      needs.push({ attribute: "sparkline", written: written2("sparkline") });
    }
    if (tag.attributes.compare && tag.attributes.compare.only !== "semantic" && "compare" in attrs) {
      needs.push({ attribute: "compare", written: written2("compare") });
    }
    return needs;
  }
  const checkedDateColumns = /* @__PURE__ */ new Set();
  for (const { name, offset, attrs, offsets, needs } of dated) {
    const table = attrs.table.trim();
    if ((attrs["date-column"] || "").trim()) {
      continue;
    }
    const source = Object.hasOwn(sources, table) ? sources[table] : null;
    const fromOption = dateColumns && Object.hasOwn(dateColumns, table) ? dateColumns[table].trim() || null : null;
    const column = source?.dateColumn || fromOption;
    const where = source ? `<${source.tag} name="${table}">` : "dateColumns";
    if (column) {
      if (tables && Object.hasOwn(tables, table) && !checkedDateColumns.has(table)) {
        checkedDateColumns.add(table);
        try {
          validateExpression(column, tables[table]);
        } catch (exception) {
          error("invalid-table-query", offset, name, null, `The date column of ${table} (${source?.dateColumn ? `date-column="${column}" on ${where}` : `dateColumns: "${column}"`}): ${exception.message}. The columns of ${table} are: ${tables[table].join(", ")}.`);
        }
      }
      continue;
    }
    if (!source && !dateColumns) {
      continue;
    }
    const fix = source ? `add date-column="..." on <${name}> or on ${where}` : `add date-column="..." on <${name}>, or the table to dateColumns`;
    if (needs.length) {
      const what = needs.map((need) => need.written);
      error("missing-date-column", offsets[needs[0].attribute], name, needs[0].attribute, `${what.join(" and ")} on <${name} table="${table}"> ${what.length > 1 ? "need" : "needs"} the date column of ${table}, and none is known: ${fix}.${source?.tag === "source-table" ? ` As in <source-table name="${table}" url="..." date-column="date">.` : ""}`);
    } else if (periodFilter) {
      warning("period-ignored", offset, name, null, `The period of the <period-filter> does not apply to <${name} table="${table}">: ${table} has no date column, so it shows every date. To filter it, ${fix}.`);
    }
  }
  function checkPeriod(tagName, attribute, current, value, at) {
    const words = `The presets are ${PRESETS.slice(0, 3).join(", ")}, <N>d, <N>m (the last N days or months), ${PRESETS.slice(3).join(", ")}`;
    if (current === "default" && value.trim() && !isPeriodDefault(value)) {
      const suggestion = closest(value.trim(), PRESETS);
      error("invalid-value", at, tagName, attribute, `${attribute}="${value}" is neither a preset nor two dates: the period would be left open. ${suggestion ? `Did you mean "${suggestion}"? ` : ""}${words}; or two dates: ${attribute}="2026-06-01, 2026-11-30".`);
    }
    if (current === "presets") {
      const wrong = splitList11(value).map((item) => item.split(":")[0].trim()).find((word) => !isPreset(word));
      if (wrong !== void 0) {
        const suggestion = closest(wrong, PRESETS);
        error("invalid-value", at, tagName, attribute, `"${wrong}" in ${attribute} is not a preset: it is left out. ${suggestion ? `Did you mean "${suggestion}"? ` : ""}${words}.`);
      }
    }
  }
  function checkLink(tagName, attribute, value, attrs, at) {
    if (!isSafeLink2(value.replace(/\{[^{}]*\}/g, "x"))) {
      error("invalid-value", at, tagName, attribute, `${attribute}="${value}": a link is an http or https address, or one relative to the page. Write for instance ${attribute}="https://shop.example.com/stores/{store}".`);
      return;
    }
    const columns = [...splitList11(attrs.by), ...splitList11(attrs.attributes), ...splitList11(attrs.measure ?? attrs.value)];
    const names2 = linkNames(value);
    if (!names2.length) {
      error("invalid-value", at, tagName, attribute, `${attribute}="${value}" names no column: write the column whose value goes in the address between braces, ${attribute}="https://shop.example.com/stores/{store}".`);
    }
    for (const written2 of names2) {
      if (!pickColumns([written2], columns).length) {
        error("invalid-value", at, tagName, attribute, `{${written2}} in ${attribute} is not a column of the table. The columns are: ${columns.map((column) => splitAlias(column).alias || column).join(", ")}.`);
      }
    }
  }
  function checkModes(tagName, tag, attrs, present4, hasTable, offset, offsets) {
    const modes = engine.modes;
    const type = (attrs.type || "select").trim();
    const asksMeasures = Object.entries(tag.attributes).some(([attribute, definition]) => (definition.type === "measure" || definition.type === "measures") && !definition.internal && present4.has(attribute));
    const asksValues = tag.kind === "filter" && present4.has("dimension") && !present4.has("choices") && Boolean(tag.attributes.choices?.types?.includes(type));
    if (hasTable && !modes.includes("table") && !isStateResult(attrs.table) && !written.has(attrs.table.trim())) {
      const instead = modes.includes("semantic") ? " Remove table, and use the measures and dimensions the engine knows." : "";
      error("mode-not-accepted", offsets.table ?? offset, tagName, "table", `The engine does not accept SQL expressions (table="..."): it accepts ${listModes(modes)}.${instead}`);
    } else if (!hasTable && (asksMeasures || asksValues) && !modes.includes("semantic")) {
      const instead = modes.includes("table") ? ' Add table="..." and write SQL expressions.' : "";
      error("mode-not-accepted", offset, tagName, null, `The engine does not accept named measures and dimensions: it accepts ${listModes(modes)}.${instead}`);
    }
    if (!comparisonNames) {
      return;
    }
    const known = comparisonNames.length ? `The engine knows: ${comparisonNames.join(", ")}.` : "The engine compares no period.";
    const compare = (attrs.compare ?? "").trim();
    const method = Object.hasOwn(COMPARISONS, compare) ? COMPARISONS[compare] : compare;
    if (!hasTable && tag.attributes.compare && "compare" in attrs && method && COMPARISON_NAME.test(method) && compare !== "auto" && !comparisonNames.includes(method)) {
      const asks = method === compare ? "" : ` asks the engine for "${method}", which it`;
      error("comparison-not-accepted", offsets.compare, tagName, "compare", `compare="${compare}"${asks || " is a comparison the engine"} does not know. ${known}`);
    }
    if (tagName === "option-filter" && (attrs.option || "").trim() === "period_comparison_method") {
      for (const choice of splitList11(attrs.choices)) {
        const word = choice.split(":")[0].trim();
        const method2 = Object.hasOwn(COMPARISONS, word) ? COMPARISONS[word] : word;
        if (method2 && !comparisonNames.includes(method2)) {
          error("comparison-not-accepted", offsets.choices, tagName, "choices", `"${word}" in choices is a comparison the engine does not know. ${known}`);
        }
      }
    }
  }
  function checkParam(tagName, attribute, at) {
    if (!paramNames || !attribute.startsWith("param-") || attribute.length <= 6) {
      return;
    }
    const param = attribute.slice(6).replace(/-/g, "_");
    if (!paramNames.includes(param)) {
      const suggestion = closest(param, paramNames);
      const list = paramNames.length ? `The params of the engine are: ${paramNames.join(", ")}.` : "The engine reads no param.";
      error("unknown-param", at, tagName, attribute, `The engine does not read the param "${param}".${suggestion ? ` Did you mean "param-${suggestion.replace(/_/g, "-")}"?` : ""} ${list}`);
    }
  }
  function checkNames(tagName, attribute, current, definition, value, at, timeSeries) {
    const check = (written2, allowed, code, what) => {
      if (!allowed || allowed.includes(written2)) {
        return;
      }
      const synonym = Object.hasOwn(synonyms, written2) && allowed.includes(synonyms[written2]) ? synonyms[written2] : null;
      const suggestion = synonym || closest(written2, allowed);
      const list = allowed.length < 30 ? ` The ${what}s are: ${allowed.join(", ")}.` : "";
      error(code, at, tagName, attribute, `"${written2}" is not a ${what} the server knows.${suggestion ? ` Did you mean "${suggestion}"?` : ""}${list}`);
    };
    if (current === "sort-by") {
      const { sort_by: sortBy } = parseSort(value);
      const { measures, dimensions, attributes } = dictionaryNames;
      if (sortBy && measures && dimensions && !timeSeries) {
        check(sortBy, [...measures, ...dimensions, ...attributes || []], "unknown-measure", "measure or dimension");
      }
    } else if (definition.type === "measure" || definition.type === "measures") {
      splitList11(value).forEach((written2) => check(written2, dictionaryNames.measures, "unknown-measure", "measure"));
    } else if (definition.type === "dimension" || definition.type === "dimensions") {
      const described = current === "attributes" || current === "color";
      splitList11(value).forEach((written2) => check(written2, described ? dictionaryNames.attributes : dictionaryNames.dimensions, "unknown-dimension", described ? "attribute" : "dimension"));
    }
  }
  function checkTableQuery(tagName, tag, attrs, offset) {
    const { where: _, ...rest } = attrs;
    const queryAttrs = tag.kind === "filter" ? { table: rest.table, by: rest.dimension } : rest;
    try {
      const spec = chartQuery(tagName, buildQuerySpec(queryAttrs, {}, { multi: tag.attributes.measure?.type === "measures" }), queryAttrs);
      const view = (viewNames.has(spec.table) || isStateResult(spec.table)) && !(tables && Object.hasOwn(tables, spec.table));
      if (tables && !view && !Object.hasOwn(tables, spec.table)) {
        throw new Error(`Unknown table: ${spec.table}`);
      }
      if (tables && !view) {
        validateTableSpec(spec, tables);
      } else {
        checkTableSpec(spec);
      }
    } catch (exception) {
      const known = [...Object.keys(tables || {}), ...Array.from(viewNames)];
      const hint = tables && /^Unknown table/.test(exception.message) ? known.length || !viewsTaken ? ` The tables are: ${known.join(", ")}.` : " Write a <source-view> of that name." : tables && Object.hasOwn(tables, queryAttrs.table?.trim()) && /^Unknown column/.test(exception.message) ? ` The columns of ${queryAttrs.table.trim()} are: ${tables[queryAttrs.table.trim()].join(", ")}.` : "";
      error("invalid-table-query", offset, tagName, null, `${exception.message}.${hint}`);
    }
  }
  function checkRows(tagName, tag, attrs, offset, offsets) {
    const name = attrs.table.trim();
    const refused = attributeProblem2(tagName, attrs);
    if (refused) {
      error("static-data", offsets[refused.attribute] ?? offset, tagName, refused.attribute, `${refused.message}.`);
      return;
    }
    const queryAttrs = tag.kind === "filter" ? { table: attrs.table, by: attrs.dimension } : attrs;
    try {
      const table = written.get(name);
      const spec = chartQuery(tagName, buildQuerySpec(queryAttrs, {}, { multi: tag.attributes.measure?.type === "measures" }), queryAttrs);
      if (table) {
        checkQuery(name, table, spec);
      }
    } catch (exception) {
      error("static-data", offset, tagName, null, `${exception.message}.`);
    }
  }
  for (const { offset, message } of staticProblems) {
    error("static-data", offset, STATIC_TAG3, null, message);
  }
  for (const name of written.keys()) {
    if (Object.hasOwn(sources, name) || tables && Object.hasOwn(tables, name)) {
      warning("static-data", 0, STATIC_TAG3, null, `<static-data name="${name}"> has the name of a table: the components read the rows of the page. Give it another name.`);
    }
  }
  for (const problem of viewProblems(views, { tables: engine?.views?.tables, maxViews: engine?.views?.max_views })) {
    error(problem.code, problem.offset, "source-view", null, problem.message);
  }
  for (const [name, offsets] of Object.entries(open)) {
    for (const offset of offsets) {
      error("unclosed-tag", offset, name, null, `<${name}> is not closed: what follows ends up inside it and disappears. Add </${name}>.`);
    }
  }
  if (frozenData || frozenOnly) {
    for (const { name, offset } of pageFilters) {
      error("frozen-filter", offset, name, null, FROZEN_FILTER);
    }
  }
  if (!components && !unknownTags) {
    warning("no-component", 0, null, null, `The document has no component. A dashboard is HTML with tags such as ${currentTags.slice(0, 3).map((current) => `<${current}>`).join(", ")}.`);
  }
  if (outputTags || /\sfor\s*=/i.test(text)) {
    for (const problem of checkOutputs(withViewDefaults4(parseTree4(text)), { bundle: manifest.bundle, defined: definedBy(manifest.bundle, () => inline2) })) {
      if (problem.code === "not-in-bundle") {
        continue;
      }
      const entry = { code: problem.code, line: lineOf2(problem.offset), ...problem.tag ? { tag: problem.tag } : {}, ...problem.attribute ? { attribute: problem.attribute } : {}, message: problem.message, ...problem.output ? { output: problem.output } : {} };
      (problem.level === "error" ? errors : warnings).push(entry);
    }
  }
  if (!scripted && /<script/i.test(text)) {
    const root = scopeDocument(withViewDefaults4(parseTree4(text)), { bundle: manifest.bundle, defined: definedBy(manifest.bundle, () => inline2) });
    const refused = frozenOnly ? readScript2(root)?.node : null;
    if (refused) {
      error("frozen-script", refused.offset, "script", null, FROZEN_SCRIPT);
    }
    for (const problem of refused ? [] : checkDashboardScript(root)) {
      error(problem.code, problem.offset, problem.tag, problem.attribute, problem.message);
    }
    for (const problem of checkOrdinaryScripts(root)) {
      warning(problem.code, problem.offset, problem.tag, null, problem.message);
    }
  }
  if (/<bi-(markdown|value)(?![\w-])/i.test(text)) {
    for (const problem of checkMarkdown(parseTree4(text), text, { manifest, figures })) {
      const { level, ...entry } = problem;
      (level === "error" ? errors : warnings).push(entry);
    }
  }
  const byLine = (a, b) => a.line - b.line;
  errors.sort(byLine);
  warnings.sort(byLine);
  return { ok: errors.length === 0, errors, warnings };
}

// src/outputs/index.js
import { runDashboardScript } from "../../src/outputs/dashboard_script_node.js";
import { checkAnswersFile as checkAnswersFile3 } from "../../src/outputs/answers_file.js";
import { toEml as toEml2 } from "../../src/outputs/mime.js";
import { queryKey as queryKey3, canonicalJson } from "../../src/outputs/key.js";
var scoped = (options = {}) => {
  const bundle = options.bundle === void 0 || options.bundle === null || Array.isArray(options.bundle.absent) ? options.bundle ?? null : readBundle2(options.bundle);
  return { ...options, bundle, defined: definedBy2(bundle) };
};
var errorsOf = (html) => validateDashboard(html, { scripted: true }).errors.filter((error) => !error.code.startsWith("output-")).map((error) => error.message);
var served = (options) => ({ runScript: runDashboardScript, validate: errorsOf, ...scoped(options) });
var planOutputs2 = (html, options) => planOutputs(html, served(options));
var renderOutputs2 = (html, answers, options) => renderOutputs(html, answers, served(options));
var checkOutputs2 = (root, options) => checkOutputs(root, scoped(options));
var PROTOCOL_VERSION = 1;
function plain(value) {
  if (value instanceof Uint8Array) {
    return base64(value);
  }
  if (Array.isArray(value)) {
    return value.map(plain);
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, plain(item)]));
  }
  return value;
}
async function handleRequest(request) {
  try {
    if (!request || typeof request !== "object" || typeof request.html !== "string") {
      return { ok: false, usage: true, error: 'The request is { "command": "plan" | "render", "html": "...", "answers": {...}, "options": {...} }' };
    }
    const options = request.options || {};
    if (request.command === "plan") {
      return { ok: true, plan: await planOutputs2(request.html, { ...options, answers: request.answers }) };
    }
    if (request.command === "render") {
      const { ok, files, report, results } = await renderOutputs2(request.html, request.answers, options);
      return { ok, report, files: files.map(({ name, type, bytes }) => ({ name, type, data: base64(bytes) })), results: plain(results) };
    }
    return { ok: false, usage: true, error: `Unknown command "${request.command}": plan or render` };
  } catch (error) {
    return { ok: false, usage: /^(today is|The document has no output|answers file: )/.test(error.message), error: error.message };
  }
}
export {
  DEFAULT_ROWS,
  KINDS,
  LIMITS,
  PROTOCOL_VERSION,
  canonicalJson,
  checkAnswersFile3 as checkAnswersFile,
  checkOutputs2 as checkOutputs,
  handleRequest,
  parseTree5 as parseTree,
  planOutputs2 as planOutputs,
  queryKey3 as queryKey,
  renderOutputs2 as renderOutputs,
  toEml2 as toEml,
  verdictTable
};
