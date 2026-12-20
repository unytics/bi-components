// The components of this folder, each a function that returns a definition: the page defines them with
// window.BIComponents (index.html), a script of Node with define of the library (tests/custom_components.test.mjs,
// `bi-components validate --components components/index.js`).
import choroplethMap from './choropleth_map.js';
import bubbleMap from './bubble_map.js';
import beeswarm from './beeswarm_plot.js';
import targetBars from './target_bars.js';
import tileMap from './tile_map.js';
import gauge from './gauge.js';

export const COMPONENTS = [choroplethMap, bubbleMap, beeswarm, targetBars, tileMap, gauge];

// define: BIComponents.define (the page) or define of src/registry.js (Node)
export default function defineAll({ define }) {
  return COMPONENTS.map((make) => define(make()));
}
export { defineAll };
