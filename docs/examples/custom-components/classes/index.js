// PROTOTYPE: the class form of three components of ../components/ (docs/proto/classes-vs-objects.md). Each file is a
// function of the bases that returns a class; this one defines them all: the page pushes it to BIComponentsReady
// (classes.html), a script of Node calls it with define and the bases (tests/proto_classes.test.mjs,
// `bi-components manifest --components classes/index.js`).
import gauge from './gauge.js';
import choroplethMap from './choropleth_map.js';
import tileMap from './tile_map.js';

export const CLASSES = [gauge, choroplethMap, tileMap];

// bases: window.BIComponents in a page, { define, EChartsElement, Element, ValueElement } in Node
export default function defineAll(bases) {
  return CLASSES.map((make) => bases.define(make(bases)));
}
