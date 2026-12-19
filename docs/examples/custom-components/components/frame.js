// The components a sandboxed frame of embedDashboard gets (embed.html): bundled as one classic script, the only kind
// the frame may load (`resources` of embedDashboard), by build.mjs. A resource runs before bi-components.js, which
// comes last in the frame: the components are defined once the document is parsed, when BIComponents is there.
import choroplethMap from './choropleth_map.js';
import targetBars from './target_bars.js';
import tileMap from './tile_map.js';

const defineAll = () => {
  const { define, attributes, Component } = window.BIComponents;
  [choroplethMap, targetBars, tileMap].forEach((make) => define(make({ attributes, Component })));
};
if (window.BIComponents?.define) {
  defineAll();
}
else {
  document.addEventListener('DOMContentLoaded', defineAll, { once: true });
}
