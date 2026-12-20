// The declarations of the data components of the library (src/registry.js), one folder each: src/components/<tag>/
// holds its declaration (declaration.js: tag, level, manifest, query, describe, outputs as data), its drawing (index.js,
// which only the page loads) and, when it has one, its block in the static outputs (outputs.js, which only the outputs
// load). The manifest (src/manifest.js), the validator, the outputs and the Host import this module, registered once
// in each realm, so that they carry no drawing code. Pure: each declaration runs in Node too.
//
// The order of this list is that of the manifest and of the reference a model reads. tests/components_folders.test.mjs
// fails when a folder of src/components/ is missing here, in index.js or in src/outputs/blocks.js.
// PROTOTYPE: bar-chart, histogram-chart and score-card are one definition each (index.js), the build leaves out what
// draws (bin/define_keys.mjs).
import { declareBuiltin, orderBuiltins } from '../registry.js';
import barChart from './bar-chart/index.js';
import lineChart from './line-chart/declaration.js';
import areaChart from './area-chart/declaration.js';
import pieChart from './pie-chart/declaration.js';
import doughnutChart from './doughnut-chart/declaration.js';
import scatterChart from './scatter-chart/declaration.js';
import histogramChart from './histogram-chart/index.js';
import heatmapChart from './heatmap-chart/declaration.js';
import funnelChart from './funnel-chart/declaration.js';
import waterfallChart from './waterfall-chart/declaration.js';
import scoreCard from './score-card/index.js';
import biValue from './bi-value/declaration.js';
import dataTable from './data-table/declaration.js';
import leaderboardTable from './leaderboard-table/declaration.js';
import periodTable from './period-table/declaration.js';
import activeFilters from './active-filters/declaration.js';
import barChartGrid from './bar-chart-grid/declaration.js';
import measuresExplorer from './measures-explorer/declaration.js';
import tablesList from './tables-list/declaration.js';
import tableColumns from './table-columns/declaration.js';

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
BUILTIN.forEach(declareBuiltin);

// The tags of the data components of the library, in that order
export const BUILTIN_TAGS = Object.freeze(BUILTIN.map((declaration) => declaration.tag));
orderBuiltins(BUILTIN_TAGS);
