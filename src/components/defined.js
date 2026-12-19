// BIComponents.define, BIComponents.Component and BIComponents.attributes: the public API to write a component.
//
// A definition (src/registry.js) becomes a custom element once the class of its level is known, each given by the
// module that holds it, so that a definition says what it draws and never how a component of the page works:
// - option: a chart of ECharts (chartElement, src/components/chart_types.js): ECharts loaded with the query, its
//   theme, its resize, its click on a value of by, its states, download, print and text alternative.
// - figure: a key figure (figureElement, src/components/score_cards.js): its queries, its comparison and its trend.
// - element: the class of the definition, as it is.
import { define } from '../registry.js';
import * as ATTRIBUTES from '../attributes.js';
import { ChartElement } from './base_chart.js';
import './chart_types.js';
import './score_cards.js';
import './html_element.js';
import './compose_element.js';

window.BIComponents = Object.assign(window.BIComponents || {}, {
  define,
  // The base class of an element of its own (level element): its query, its states, its download, its print
  Component: ChartElement,
  // The attributes the components share, to build the attributes of a definition from
  attributes: ATTRIBUTES,
});
