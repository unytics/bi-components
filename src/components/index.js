// The data components of the library, in their order: that of the registry, the manifest, the reference a model reads
// and the table of the outputs. One folder each, src/components/<tag>/, holding one file, index.js: its definition,
// the object define takes (export default defineBuiltin({ ... }), src/registry.js), which registers it when it is
// imported, and imports shared modules only, never another component.
//
// The page (dist/bi-components.js), the Host and the validators, the outputs and Node import this list; each bundle
// gets the keys of each definition it runs (bin/define_keys.mjs; the public entries of the package that read the
// components, dist/lib/). It draws nothing by itself: the classes of the types are in src/core.js. A bundle of your
// own imports bi-components/core and some of these modules, as bi-components/tags/<tag> (docs/reference/bundle.md).
// tests/components_folders.test.mjs fails when a folder of src/components/ is missing here.
import barChart from './bar-chart/index.js';
import lineChart from './line-chart/index.js';
import areaChart from './area-chart/index.js';
import pieChart from './pie-chart/index.js';
import doughnutChart from './doughnut-chart/index.js';
import scatterChart from './scatter-chart/index.js';
import histogramChart from './histogram-chart/index.js';
import heatmapChart from './heatmap-chart/index.js';
import funnelChart from './funnel-chart/index.js';
import waterfallChart from './waterfall-chart/index.js';
import scoreCard from './score-card/index.js';
import biValue from './bi-value/index.js';
import dataTable from './data-table/index.js';
import leaderboardTable from './leaderboard-table/index.js';
import periodTable from './period-table/index.js';
import activeFilters from './active-filters/index.js';
import barChartGrid from './bar-chart-grid/index.js';
import measuresExplorer from './measures-explorer/index.js';
import tablesList from './tables-list/index.js';
import tableColumns from './table-columns/index.js';

export const BUILTIN = [
  barChart,
  lineChart,
  areaChart,
  pieChart,
  doughnutChart,
  scatterChart,
  histogramChart,
  heatmapChart,
  funnelChart,
  waterfallChart,
  scoreCard,
  biValue,
  dataTable,
  leaderboardTable,
  periodTable,
  activeFilters,
  barChartGrid,
  measuresExplorer,
  tablesList,
  tableColumns,
];

// The tags of the data components of the library, in that order
export const BUILTIN_TAGS = Object.freeze(BUILTIN.map((definition) => definition.tag));
