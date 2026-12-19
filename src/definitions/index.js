// The list of the data components of the library, as declarations (src/registry.js), registered once in each realm: the
// manifest (src/manifest.js), the validator, the outputs (src/outputs/), the description of a chart (src/describe.js)
// and the modules of the page that draw them import this module. A declaration says everything but how its component
// draws: its drawing (src/components/<name>.js) is loaded by the page only, so that the Host, the outputs and Node
// carry no drawing code.
// Pure: each declaration here runs in Node too.
import { declareBuiltin } from '../registry.js';
import { areaChart, barChart, doughnutChart, lineChart, pieChart } from './series_charts.js';
import scatterChart from './scatter_chart.js';
import histogramChart from './histogram_chart.js';
import heatmapChart from './heatmap_chart.js';
import funnelChart from './funnel_chart.js';
import waterfallChart from './waterfall_chart.js';
import scoreCard from './score_card.js';
import biValue from './bi_value.js';
import dataTable from './data_table.js';
import leaderboardTable from './leaderboard_table.js';
import periodTable from './period_table.js';
import activeFilters from './active_filters.js';
import barChartGrid from './bar_chart_grid.js';
import measuresExplorer from './measures_explorer.js';
import { tableColumns, tablesList } from './tables_list.js';

export const BUILTIN = [
  barChart, lineChart, areaChart, pieChart, doughnutChart, scatterChart, histogramChart, heatmapChart, funnelChart, waterfallChart, scoreCard, biValue, dataTable,
  leaderboardTable, periodTable, activeFilters, barChartGrid, measuresExplorer, tablesList, tableColumns,
];
BUILTIN.forEach(declareBuiltin);
