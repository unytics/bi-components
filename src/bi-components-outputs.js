// The tabs of the outputs (src/outputs/ui.js), as one classic script: `npm run build` writes it as
// dist/bi-components-outputs.js. bi-components.js loads it from its folder when a page declares two outputs or more
// (src/components/outputs.js); a sandboxed frame may load it, as echarts.js (src/libraries.js).
import { mountOutputs } from './outputs/ui.js';
import { define, definitionOf } from './registry.js';

// This file is a bundle of its own, with its own registry of definitions: the components a page defined with
// BIComponents.define (in bi-components.js) are added to it, those defined before it loaded and those after
// (the definition as written: its entry in the registry of the page adds level and builtin)
const adopt = ({ level: _level, builtin, ...definition }) => {
  if (!builtin && !definitionOf(definition.tag)) {
    define(definition);
  }
};
window.BIComponents?.definitions?.().forEach(adopt);
window.BIComponents?.onDefine?.(adopt);

window.BIComponentsOutputs = Object.assign(window.BIComponentsOutputs || {}, { mountOutputs });
