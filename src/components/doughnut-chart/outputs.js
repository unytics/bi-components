// <doughnut-chart> in the static outputs: the block of its shape (src/outputs/content.js), from the factory of the charts
// of series. Only the outputs load it. Pure module.
import declaration from './declaration.js';
import { seriesBlock } from '../series_block.js';
import { drawOutputs } from '../../registry.js';

drawOutputs(declaration, { tag: declaration.tag, block: seriesBlock('doughnut') });
