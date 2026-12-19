// The data components of the library: the one list of them. Each entry names the files of its component
// (src/registry.js): its declaration (src/definitions/<declaration>.js, the export `name`), its drawing in the page
// (src/components/<drawing>.js) and, when it has one, its block in the static outputs (src/outputs/blocks/<block>.js).
//
// `node scripts/builtins.mjs` writes from it the three lists that import those files (src/definitions/index.js: the
// validator, the outputs, the Host; src/components/index.js: the page; src/outputs/blocks/index.js: the outputs) and
// one entry per tag, src/tags/<tag>.js, which a bundle of your own imports as bi-components/components/<tag>
// (docs/reference/bundle.md). tests/builtins.test.mjs fails when they are not what this list says.
//
// Pure data, read by the page too: the first word of each tag is kept for the library (src/registry.js), whichever
// components a bundle holds.
export const BUILTINS = Object.freeze([
  { tag: 'bar-chart', declaration: 'series_charts', name: 'barChart', drawing: 'bar_chart', block: 'series_charts' },
  { tag: 'line-chart', declaration: 'series_charts', name: 'lineChart', drawing: 'line_chart', block: 'series_charts' },
  { tag: 'area-chart', declaration: 'series_charts', name: 'areaChart', drawing: 'area_chart', block: 'series_charts' },
  { tag: 'pie-chart', declaration: 'series_charts', name: 'pieChart', drawing: 'pie_chart', block: 'series_charts' },
  { tag: 'doughnut-chart', declaration: 'series_charts', name: 'doughnutChart', drawing: 'doughnut_chart', block: 'series_charts' },
  { tag: 'scatter-chart', declaration: 'scatter_chart', name: 'default', drawing: 'scatter_chart', block: 'scatter_chart' },
  { tag: 'histogram-chart', declaration: 'histogram_chart', name: 'default', drawing: 'histogram_chart', block: 'histogram_chart' },
  { tag: 'heatmap-chart', declaration: 'heatmap_chart', name: 'default', drawing: 'heatmap_chart', block: 'heatmap_chart' },
  { tag: 'funnel-chart', declaration: 'funnel_chart', name: 'default', drawing: 'funnel_chart', block: 'funnel_chart' },
  { tag: 'waterfall-chart', declaration: 'waterfall_chart', name: 'default', drawing: 'waterfall_chart', block: 'waterfall_chart' },
  { tag: 'score-card', declaration: 'score_card', name: 'default', drawing: 'score_card' },
  { tag: 'bi-value', declaration: 'bi_value', name: 'default', drawing: 'bi_value' },
  { tag: 'data-table', declaration: 'data_table', name: 'default', drawing: 'data_table' },
  { tag: 'leaderboard-table', declaration: 'leaderboard_table', name: 'default', drawing: 'leaderboard_table', block: 'leaderboard_table' },
  { tag: 'period-table', declaration: 'period_table', name: 'default', drawing: 'period_table' },
  { tag: 'active-filters', declaration: 'active_filters', name: 'default', drawing: 'active_filters' },
  { tag: 'bar-chart-grid', declaration: 'bar_chart_grid', name: 'default', drawing: 'bar_chart_grid' },
  { tag: 'measures-explorer', declaration: 'measures_explorer', name: 'default', drawing: 'measures_explorer' },
  { tag: 'tables-list', declaration: 'tables_list', name: 'tablesList', drawing: 'tables_list' },
  { tag: 'table-columns', declaration: 'tables_list', name: 'tableColumns', drawing: 'table_columns' },
].map(Object.freeze));

export const BUILTIN_TAGS = Object.freeze(BUILTINS.map((builtin) => builtin.tag));
