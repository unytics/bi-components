// The blocks of the components of the library in the static outputs (src/outputs/content.js): the outputs.js of the
// folder of a component (src/components/<tag>/), which adds outputs.block to its declaration (src/registry.js:
// drawOutputs). Only the outputs load them: the validator and the Host read the declarations alone. A component whose
// outputs.block is a word ('kpi', 'value', 'table') or that has none has no outputs.js.
import '../components/bar-chart/outputs.js';
import '../components/line-chart/outputs.js';
import '../components/area-chart/outputs.js';
import '../components/pie-chart/outputs.js';
import '../components/doughnut-chart/outputs.js';
import '../components/scatter-chart/outputs.js';
import '../components/histogram-chart/outputs.js';
import '../components/heatmap-chart/outputs.js';
import '../components/funnel-chart/outputs.js';
import '../components/waterfall-chart/outputs.js';
import '../components/leaderboard-table/outputs.js';
