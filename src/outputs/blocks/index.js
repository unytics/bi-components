// Written by `node scripts/builtins.mjs` from src/builtins.js: change the list there, not this file.
//
// The blocks of the components of the library in the static outputs (src/outputs/content.js): one module each, which
// adds outputs.block to the declaration of its component (src/registry.js: drawOutputs). Only the outputs load them:
// the validator and the Host read the declarations alone. A component whose outputs.block is a word ('kpi',
// 'value', 'table') or that has none has no module here.
import './series_charts.js';
import './scatter_chart.js';
import './histogram_chart.js';
import './heatmap_chart.js';
import './funnel_chart.js';
import './waterfall_chart.js';
import './leaderboard_table.js';
