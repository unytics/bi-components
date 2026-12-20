// The components of this folder, each a function of what the library gives ({ attributes, Component }) that returns
// a definition: the page defines them with window.BIComponents (index.html), a script of Node with the modules of the
// library (tests/custom_components.test.mjs), where Component may be any class (the element is not drawn there).
import choroplethMap from './choropleth_map.js';
import bubbleMap from './bubble_map.js';
import beeswarm from './beeswarm_plot.js';
import targetBars from './target_bars.js';
import tileMap from './tile_map.js';
import gauge from './gauge.js';

export const COMPONENTS = [choroplethMap, bubbleMap, beeswarm, targetBars, tileMap, gauge];

// define: BIComponents.define (the page) or define of src/registry.js (Node); attributes: BIComponents.attributes
// (the default export: what `bi-components validate --components components/index.js` calls)
export default function defineAll({ define, attributes, Component = class {} }) {
  return COMPONENTS.map((make) => define(make({ attributes, Component })));
}
export { defineAll };
