// The tabs of the outputs (src/outputs/ui.js), as one classic script: `npm run build` writes it as
// dist/bi-components-outputs.js. bi-components.js loads it from its folder when a page declares two outputs or more
// (src/components/outputs.js); a sandboxed frame may load it, as echarts.js (src/libraries.js).
import { mountOutputs } from './outputs/ui.js';
import { define, definitionOf, definitions } from './registry.js';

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

// A bundle of your own holds some components of the library only (docs/reference/bundle.md): the others are not drawn
// in the page, nor in its outputs
const absent = () => {
  const page = new Set((window.BIComponents?.definitions?.() || []).map((definition) => definition.tag));
  return definitions().filter((definition) => definition.builtin && !page.has(definition.tag)).map((definition) => definition.tag);
};

window.BIComponentsOutputs = Object.assign(window.BIComponentsOutputs || {}, {
  mountOutputs: (options = {}) => mountOutputs({ ...options, bundle: { absent: absent() } }),
});
