// Written by `node scripts/builtins.mjs` from src/builtins.js: change the list there, not this file.
//
// Every data component of the library in the page: one module each, which registers its component (its declaration
// of src/definitions/ and its drawing, src/registry.js) and imports shared modules only, never another component.
// dist/bi-components.js imports this list; a bundle of your own imports some of them (src/tags/<tag>.js) after
// bi-components/core.
import './bar_chart.js';
import './line_chart.js';
import './area_chart.js';
import './pie_chart.js';
import './doughnut_chart.js';
import './scatter_chart.js';
import './histogram_chart.js';
import './heatmap_chart.js';
import './funnel_chart.js';
import './waterfall_chart.js';
import './score_card.js';
import './bi_value.js';
import './data_table.js';
import './leaderboard_table.js';
import './period_table.js';
import './active_filters.js';
import './bar_chart_grid.js';
import './measures_explorer.js';
import './tables_list.js';
import './table_columns.js';
