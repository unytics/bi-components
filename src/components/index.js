// The data components of the library in the page: one module each, which registers its component (its declaration of
// src/definitions/ and its drawing, src/registry.js) and imports shared modules only, never another component. This
// list is the one place that names them: bi-components.js imports it. A page, or a bundle of its own, may import some
// of these modules only: each needs the core (src/bi-components.js without this list), and a component made of others
// (requires of its declaration: <measures-explorer>, <bar-chart-grid>) needs theirs too.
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
