// <line-chart>: its declaration (declaration.js, from src/components/series_charts.js) and its drawing, the option the charts of series
// share (series_option.js), registered at the level option (echarts.js). Imports shared modules only.
import lineChart from './declaration.js';
import { seriesDrawing } from '../series_option.js';
import { drawBuiltin } from '../../registry.js';
import '../echarts.js';

drawBuiltin(lineChart, seriesDrawing('line'));
