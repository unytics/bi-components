// BIComponents.define, BIComponents.Component and BIComponents.attributes: the public API to write a component.
//
// A definition (src/registry.js) becomes a custom element once the class of its level is known, each given by the
// module that holds it, so that a definition says what it draws and never how a component of the page works:
// - option: a chart of ECharts (chartElement, src/components/echarts.js): ECharts loaded with the query, its
//   theme, its resize, its click on a value of by, its states, download, print and text alternative.
// - figure: a key figure (figureElement, src/components/score_cards.js): its queries, its comparison and its trend.
// - html: HTML of its own (htmlElement, src/components/html_element.js); compose: a template of other tags
//   (composeElement, src/components/compose_element.js).
// - element: the class of the definition, as it is.
// This module imports those classes only, never a component: the components of the library are src/components/index.js.
import { define, definitionOf, definitions, onDefine, queryOf, setLevelClass, takesSeveral } from '../registry.js';
import { DATA_KEYS } from '../definition_shape.js';
import * as ATTRIBUTES from '../attributes.js';
import * as selection from '../selection.js';
import { blockAttributes } from '../definition_blocks.js';
import { optionContext } from '../definition_context.js';
import { localeOf } from '../i18n.js';
import { ChartElement } from './base_chart.js';
import './echarts.js';
import './score_cards.js';
import './html_element.js';
import './compose_element.js';
import { mountElement } from './element_type.js';

// The base class of an element of its own (level element). The library asks its query (the `query` of its
// definition, as the outputs do), shows its states, downloads and prints it; the class writes generate_html(answer,
// spec) into this.contentElement, keeping what it built there (a map of Leaflet) from one answer to the next.
// What it is given, as the other levels are:
// - this.definition, and this.context(answer, spec): the `ctx` of option(answer, ctx) (label, formatOf, format, msg...)
// - this.select(value, event): a click on a value of by filters the page (Ctrl / Cmd + click keeps only it)
// - this.stateOf(value): { checked, excluded }, the value in the selection of the page
export class Component extends ChartElement {
  get definition() {
    return definitionOf(this.localName);
  }

  get multi_measures() {
    return this.definition ? takesSeveral(this.definition, this.attributes_map) : false;
  }

  // Drawn again when the selection changes: it shows it
  get follows_view() {
    return true;
  }

  build_spec() {
    return this.definition ? queryOf(this.definition, this.attributes_map, this.query_state()) : super.build_spec();
  }

  context(answer, spec) {
    return optionContext(answer, { spec, attr: (name) => this.getAttribute(name), locale: localeOf(this), lang: this.language, selection: this.selected_values(this.by) });
  }

  select(value, event = {}) {
    if (this.by && this.dashboard && !this.frozen) {
      selection.toggleValue(this.dashboard, this.by, value, { only: Boolean(event.ctrlKey || event.metaKey) });
    }
  }

  stateOf(value) {
    const filters = this.dashboard?.filters;
    return filters ? selection.rowState(selection.selectionOf(filters.getAll(), filters.getView(), this.by), value) : { checked: false, excluded: false };
  }
}

// PROTOTYPE: an element of the short shape drawn by mount / update (src/components/element_type.js)
setLevelClass('mount', (definition) => mountElement(Component, definition));

// The block of JSON of a tag in the page: what a dashboard writes of a component it defines, which the validators read
// (src/definition_blocks.js), or null
function blockOf(tag) {
  for (const script of document.querySelectorAll('script[type="application/json"][data-bi-definition]')) {
    try {
      const block = JSON.parse(script.textContent);
      if (block?.tag === tag) {
        return block;
      }
    }
    catch {
      // Not JSON: the validator says so
    }
  }
  return null;
}

// BIComponents.define in a page: a definition whose tag has a block of JSON is that block (tag, manifest, the data of
// query) and what define() gives (what draws it, the functions of query)
function defineInPage(definition) {
  const block = definition && typeof definition === 'object' ? blockOf(definition.tag) : null;
  if (!block) {
    return define(definition);
  }
  // PROTOTYPE: a block of the short shape ({ tag, type, summary, attributes... }) and the code of its script
  if (block.type !== undefined) {
    const twice = DATA_KEYS.filter((key) => key !== 'tag' && key in definition && key in block);
    if (twice.length) {
      throw new TypeError(`BIComponents.define: <${definition.tag}> has ${twice.join(' and ')} in its <script type="application/json" data-bi-definition>: define() gives what draws it, not ${twice.join(' nor ')}.`);
    }
    return define({ ...block, ...definition });
  }
  const code = definition.query || {};
  const twice = ['manifest', ...Object.keys(block.query || {}).filter((key) => key in code).map((key) => `query.${key}`)].filter((key) => key !== 'manifest' || definition.manifest !== undefined);
  if (twice.length) {
    throw new TypeError(`BIComponents.define: <${definition.tag}> has ${twice.join(' and ')} in its <script type="application/json" data-bi-definition>: define() gives what draws it, not ${twice.join(' nor ')}.`);
  }
  const { manifest } = block;
  return define({ ...definition, manifest: manifest && { ...manifest, attributes: blockAttributes(manifest.attributes, ATTRIBUTES) }, query: { ...block.query, ...code } });
}

// A definition as it was written: its entry in the registry without what the library adds (level, builtin)
// (PROTOTYPE: a definition of the short shape, as written: `source`)
const written = ({ level: _level, builtin: _builtin, source, ...definition }) => source ?? definition;

window.BIComponents = Object.assign(window.BIComponents || {}, {
  define: defineInPage,
  // The components the page defined (BIComponents.define, a bundle of its own), as written, and a listener of those
  // defined later: the tabs of the outputs (bi-components-outputs.js, a bundle of its own) define them again
  definitions: () => definitions().filter((definition) => !definition.builtin).map(written),
  onDefine: (listener) => onDefine((definition) => !definition.builtin && listener(written(definition))),
  // The tags of the components of the library the page holds (all, or those of a bundle of its own)
  builtins: () => definitions().filter((definition) => definition.builtin).map((definition) => definition.tag),
  Component,
  // The attributes the components share, to build the attributes of a definition from
  attributes: ATTRIBUTES,
});

// A file of components may run before the library: a resource of a sandboxed frame (embedDashboard runs them before
// bi-components.js), a script without defer. It writes
//   (window.BIComponentsReady ||= []).push(({ define, attributes, Component }) => { define({ ... }); });
// The functions waiting run once every module of the library is there (the definitions of the library first, whose
// prefixes a page cannot take); those pushed later run at once. Each gets window.BIComponents.
function ready(callback) {
  try {
    if (typeof callback !== 'function') {
      throw new TypeError(`BIComponentsReady.push takes a function ({ define, attributes, Component }) => ..., not ${typeof callback}.`);
    }
    callback(window.BIComponents);
  }
  catch (error) {
    console.error(error);
  }
}
const waiting = Array.isArray(window.BIComponentsReady) ? window.BIComponentsReady : [];
window.BIComponentsReady = { push: (...callbacks) => callbacks.forEach(ready) };
queueMicrotask(() => waiting.forEach(ready));
