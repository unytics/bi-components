// The tabs of the outputs (src/outputs/ui.js), as one classic script: `npm run build` writes it as
// dist/bi-components-outputs.js. bi-components.js loads it from its folder when a page declares two outputs or more
// (src/components/outputs.js); a sandboxed frame may load it, as echarts.js (src/libraries.js).
import { mountOutputs } from './outputs/ui.js';

window.BIComponentsOutputs = Object.assign(window.BIComponentsOutputs || {}, { mountOutputs });
