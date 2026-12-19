// Every data component of the library in the page: the drawing of each (src/components/<tag>/index.js), which
// registers it with its declaration and imports shared modules only, never another component. dist/bi-components.js
// imports this list; a bundle of your own imports some of them, as bi-components/tags/<tag> (docs/reference/bundle.md).
import './bar-chart/index.js';
import './line-chart/index.js';
import './area-chart/index.js';
import './pie-chart/index.js';
import './doughnut-chart/index.js';
import './scatter-chart/index.js';
import './histogram-chart/index.js';
import './heatmap-chart/index.js';
import './funnel-chart/index.js';
import './waterfall-chart/index.js';
import './score-card/index.js';
import './bi-value/index.js';
import './data-table/index.js';
import './leaderboard-table/index.js';
import './period-table/index.js';
import './active-filters/index.js';
import './bar-chart-grid/index.js';
import './measures-explorer/index.js';
import './tables-list/index.js';
import './table-columns/index.js';
