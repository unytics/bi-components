// <doughnut-chart>: its declaration (src/definitions/series_charts.js) and its drawing, the option the charts of series
// share (series_option.js), registered at the level option (echarts.js). Imports shared modules only.
import { doughnutChart } from '../definitions/series_charts.js';
import { seriesDrawing } from './series_option.js';
import { drawBuiltin } from '../registry.js';
import './echarts.js';

drawBuiltin(doughnutChart, seriesDrawing('doughnut'));
