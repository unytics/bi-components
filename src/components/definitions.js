// The components of the library written as definitions (src/registry.js), registered once in each realm: the
// manifest (src/manifest.js), the outputs (src/outputs/) and the modules of the page that give the class of a
// level (chart_types.js, score_cards.js) import this module.
// Pure: each definition here runs in Node too.
import { defineBuiltin } from '../registry.js';
import funnelChart from './funnel_chart.js';
import heatmapChart from './heatmap_chart.js';
import scoreCard from './score_card.js';
import leaderboardTable from './leaderboard_table.js';
import periodTable from './period_table.js';
import activeFilters from './active_filters.js';
import measuresExplorer from './measures_explorer_definition.js';

export const BUILTIN = [heatmapChart, funnelChart, scoreCard, leaderboardTable, periodTable, activeFilters, measuresExplorer];
BUILTIN.forEach(defineBuiltin);
