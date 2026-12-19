// The components a sandboxed frame of embedDashboard gets (embed.html): bundled as one classic script, the only kind
// the frame may load (`resources` of embedDashboard), by build.mjs. A resource runs before bi-components.js: the
// components wait in window.BIComponentsReady, which the library runs once it is there.
import choroplethMap from './choropleth_map.js';
import targetBars from './target_bars.js';
import tileMap from './tile_map.js';

(window.BIComponentsReady ||= []).push(({ define, attributes, Component }) => {
  [choroplethMap, targetBars, tileMap].forEach((make) => define(make({ attributes, Component })));
});
