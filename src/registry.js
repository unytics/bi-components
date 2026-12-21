// The data components as definitions: one object per tag says everything the library needs to know of it, in the
// browser, in Node and in the build. BIComponents.define(definition) adds one to a page; the components of the
// library are defined the same way (src/components/<tag>/), docs/reference/define.md.
//
//   BIComponents.define({
//     tag: 'acme-gauge',
//     type: 'echarts',
//     summary: 'A measure against its maximum, as a gauge.',
//     attributes: { measure: { required: true }, max: { type: 'integer', default: 100, description: 'The end of the gauge.' } },
//     render: ({ value, attrs }) => ({ series: [{ type: 'gauge', max: attrs.max, data: [{ value }] }] }),
//   });
//
// A definition:
// - tag: the name of the element. Outside the library, it starts with a prefix of its own (acme-gauge): the
//   prefixes of the library (bar-, bi-, source-...) are kept for the tags it may add.
// - type: how it draws, one of two:
//   - echarts: render(data, ctx) returns an ECharts option. The library loads ECharts, applies the theme, resizes,
//     shows the states, downloads (CSV, XLSX, PNG), prints, describes the chart to screen readers, filters the page on
//     a click on a value of by, and draws the images of the outputs from the same option. Pure: no DOM, so that it
//     also runs in Node. maps: { name: GeoJSON } registered before.
//     click(params, ctx): a click on a mark, in place of the filter on a value of by. render may be async (ctx.query).
//   - element: render(data, ctx) returns HTML (a text or a Node), laid over what is shown. The library asks its query
//     and its extras, shows the states, downloads (CSV, XLSX), prints, and wires the marks the HTML carries: data-value
//     (a click filters by), data-set (a click writes the view, src/view.js), data-action (a function of `actions`).
//     One measure: data has the value, its comparison and its trend (a key figure). query: false: no query of its
//     own, it draws from its attributes and the view (a control, or other tags: uses). update(el, data, ctx) in place
//     of render: a display another library built, kept in el (unmount(el) frees it). inline: a value in a sentence.
//     src/components/element.js.
// - summary, kind, example, attributes, check, query, uses, scope: its data (src/definition_shape.js derives from them
//   its entry in the manifest, `manifest`, and its query, `query`, which the rest of the library reads).
// - describe (optional): { name: { en, fr }, total, measures(spec, attrs) }: the name of the chart a screen reader
//   hears ("Bar chart"), whether its values add up (a total is said), the measures it speaks of.
// - outputs (optional): what the static outputs (email, Teams, Slack, Google Chat, XLSX, PNG) do with it.
//   - verdicts: the verdict per channel, as data (src/verdicts.js): { email: 'pass', teams: { simplified: '...' },
//     png: { refused: '...' } }. The Python package reads the same data.
//   - shape: what the channels draw natively ('bars', 'lines', 'areas', 'pie', 'doughnut', 'bins', 'steps', 'points',
//     'horizontal-bars', 'heatmap'), from the block(answer, ctx) it returns
//   - block: block(answer, ctx), the chart block of its shape; or one of the blocks of the library: 'kpi' (a key
//     figure), 'value' (a figure in a sentence), 'table' (a table of its answer, with its changes and its total)
//   - svg(answer, ctx, { width, height }): the text of an <svg> element, its image in the email and the PNG, for a
//     definition that does not draw with ECharts (a map, a chart of another library). Pure: no DOM.
//   - queries(spec, attrs, state): the other queries of the outputs, by role (the total of a table)
//   - parts(attrs): the components the outputs draw in its place, [{ role, tag, attrs }] (a grid of charts)
//   - problems: what no static output can draw, as data (src/verdicts.js): [{ needs, if, reason }]
//   Without, a chart becomes an image of its option in the email and the PNG, and a table of its answer in a message.
//
// The library writes each of its own definitions the same way, one object in one file, src/components/<tag>/index.js
// (export default defineBuiltin({ ... })), which imports shared helpers only, never another component; the list of
// the components of the library, in their order, is src/components/index.js. The build leaves out of each bundle the
// keys it does not run (bin/define_keys.mjs): the Host and the validators get its data, the outputs its data and
// outputs.block, the page its data and what draws it. A definition of the library may give a class instead of render
// (`element`: the tables, their sorting, pages and pivots), which a definition outside it cannot.
//
// No DOM needed: in the browser, the module of each type gives its class (setTypeClass), and each definition becomes
// a custom element as soon as the class of its type and its drawing are known, in any order.
//
// One registry per realm, this module: a page has one (bi-components.js), the tabs of the outputs another
// (bi-components-outputs.js, which defines again what the page defined), a Node process one. What is defined stays
// defined: so nothing that reads a document defines into it. The validators and the outputs made on a server read the
// components a document defines (its <script type="application/json" data-bi-definition>) into a map of their own,
// for that document (src/validate.js, src/outputs/scope.js); only the library, a bundle of your own and the modules
// of `--components` (defined once per command) are added here.
import { buildQuerySpec } from './query_spec.js';
import { verdictsProblem } from './verdicts.js';
import { checkProblem } from './checks.js';
import { TYPES, deriveShape } from './definition_shape.js';
import { LIBRARY, VALUE_LIBRARY } from './attributes.js';

const DEFINITIONS = new Map();
const SHARED = { LIBRARY, VALUE_LIBRARY };
// What says the problems of a definition and makes its example: src/definition_check.js where it is loaded (the
// validators, Node), an earlier shape and the type only in a page (src/components/defined.js), nothing in the outputs
// (they define again what the page checked)
let shapeProblem = () => null;
let exampleOf = null;
export const checkShapesWith = (check, example = null) => {
  shapeProblem = check;
  exampleOf = example;
};
const listeners = new Set();
// The class of a type, from its definition: echarts (src/components/echarts.js), element (src/components/element.js)
const makers = {};

const BLOCKS = ['kpi', 'value', 'table'];
const TAG = /^[a-z][a-z0-9]*(-[a-z0-9]+)+$/;
// Kept for the tags the library may add: a definition outside it does not start with them, nor with the first word of
// a component of the library it knows (reservePrefixes: the manifest gives them all)
const RESERVED = new Set(['bi', 'source', 'output']);

// The first words of the tags of the library (the manifest gives them): bar of bar-chart, data of data-table...
export function reservePrefixes(tags) {
  for (const tag of tags) {
    RESERVED.add(tag.split('-')[0]);
  }
}

// What a definition gets wrong, said to its author
function refuse(message) {
  return new TypeError(`BIComponents.define: ${message}`);
}

// What draws: the functions of its type, each one a function when written
function checkCode(tag, definition) {
  for (const key of ['render', 'update', 'unmount', 'click', 'escape']) {
    if (definition[key] !== undefined && typeof definition[key] !== 'function') {
      throw refuse(`<${tag}>: ${key} is a function.`);
    }
  }
  if (definition.inline !== undefined && typeof definition.inline !== 'boolean') {
    throw refuse(`<${tag}>: inline is true (a value in a sentence: no card, no title) or false.`);
  }
  if (definition.actions !== undefined && !(definition.actions && typeof definition.actions === 'object' && Object.values(definition.actions).every((one) => typeof one === 'function'))) {
    throw refuse(`<${tag}>: actions is { name: ({ data, event }, page) => ... }, called by a click on data-action="name".`);
  }
  if (definition.maps !== undefined && !(definition.maps && typeof definition.maps === 'object')) {
    throw refuse(`<${tag}>: maps is { name: GeoJSON }, the maps of its option (series: [{ type: 'map', map: 'name' }]).`);
  }
}

// What draws a definition: render, or update for an element
function checkDrawing(tag, definition) {
  checkCode(tag, definition);
  if (definition.type === 'echarts' && typeof definition.render !== 'function') {
    throw refuse(`<${tag}> of type echarts needs render(data, ctx), which returns an ECharts option.`);
  }
  if (definition.type === 'element' && !['render', 'update'].some((key) => typeof definition[key] === 'function')) {
    throw refuse(`<${tag}> of type element needs render(data, ctx), which returns HTML; or update(el, data, ctx), which changes a display another library built in el.`);
  }
  if (definition.render && definition.update) {
    throw refuse(`<${tag}>: render describes the HTML, update changes a display another library built: one of the two.`);
  }
}

// A definition -> the entry of the registry: its data read (manifest, query), what draws it. builtin: one of the
// library (src/components/<tag>/index.js), which may come without what draws it (the build of the Host, of the
// validators and of the outputs leaves it out: bin/define_keys.mjs); again: it replaces the entry of its tag.
function entryOf(definition, { builtin, again = false }) {
  if (!definition || typeof definition !== 'object') {
    throw refuse(`takes one object: { tag, type: 'echarts' | 'element', summary, attributes, render(data, ctx) }.`);
  }
  const { tag } = definition;
  if (typeof tag !== 'string' || !TAG.test(tag)) {
    throw refuse(`tag "${tag}" is not the name of a custom element: lower case words joined by "-", such as acme-gauge.`);
  }
  if (DEFINITIONS.has(tag) && !again) {
    throw refuse(`<${tag}> is already defined.`);
  }
  if (!builtin) {
    const prefix = tag.split('-')[0];
    const builtins = Array.from(DEFINITIONS.values()).filter((one) => one.builtin).map((one) => one.tag.split('-')[0]);
    if (RESERVED.has(prefix) || builtins.includes(prefix)) {
      throw refuse(`<${tag}> starts with "${prefix}-", a prefix of the library, which may add a tag of that name: start it with a prefix of your own, such as acme-${tag.split('-').slice(1).join('-')}.`);
    }
  }
  const problem = shapeProblem(definition, SHARED, { builtin });
  if (problem) {
    throw refuse(`<${tag}>: ${problem}`);
  }
  const read = deriveShape(definition, SHARED, exampleOf);
  // What draws it: always outside the library; in the library, where its bundle kept it. A class (element) is the
  // library's only (the tables)
  const drawn = !builtin || drawsIn(definition);
  if (definition.element !== undefined) {
    if (typeof definition.element !== 'function') {
      throw refuse(`<${tag}>: element is a class.`);
    }
    checkCode(tag, definition);
  }
  else if (drawn) {
    checkDrawing(tag, definition);
  }
  else {
    checkCode(tag, definition);
  }
  const check = read.query.check;
  if (check !== undefined && checkProblem(check)) {
    throw refuse(`<${tag}>: ${checkProblem(check)}`);
  }
  const outputs = definition.outputs;
  if (outputs !== undefined) {
    const problem = outputs.verdicts === undefined ? null : verdictsProblem(outputs.verdicts);
    if (problem) {
      throw refuse(`<${tag}>: ${problem}`);
    }
    if (outputs.block !== undefined && typeof outputs.block !== 'function' && !BLOCKS.includes(outputs.block)) {
      throw refuse(`<${tag}>: outputs.block is a function (answer, ctx) -> the block of its shape, or one of ${BLOCKS.map((block) => `'${block}'`).join(', ')}.`);
    }
  }
  const { attributes: _attributes, query: _query, check: _check, kind: _kind, summary: _summary, example: _example, semanticExample: _semantic, ...rest } = definition;
  return { ...rest, manifest: read.manifest, query: read.query, builtin, source: definition, drawn };
}

const drawsIn = (definition) => ['render', 'update', 'element'].some((key) => definition[key] !== undefined);

function add(definition, { builtin }) {
  const entry = Object.freeze(entryOf(definition, { builtin }));
  DEFINITIONS.set(entry.tag, entry);
  for (const listener of listeners) {
    listener(entry);
  }
  defineElement(entry);
  return entry;
}

// A component of a page, an application or a test: BIComponents.define({ tag, type, summary, attributes, render })
// PROTOTYPE: or a class that extends BIComponents.EChartsElement, Element or ValueElement, read by
// src/component_class.js once it is loaded (it gives readClassesWith): a bundle without classes (the Host, the
// outputs: the build turns a class of the library into its object, bin/define_keys.mjs) never loads it.
let classes = { read: (given) => given, element: () => null };
export const readClassesWith = (reader) => {
  classes = reader;
};

export function define(definition) {
  return add(classes.read(definition), { builtin: false });
}

// A component of the library: src/components/<tag>/index.js, export default defineBuiltin({ ... }), the object define
// takes, with two keys of the library only: element (a class: the tables) and pageCheck(spec, attrs) (what its drawing
// cannot draw, checked by the page before the query). Each bundle gets the keys it runs (bin/define_keys.mjs). Defined
// once per realm; a second module of the same tag that brings more (what draws it, outputs.block: the modules of src/
// next to a stripped build of the package, dist/lib/) completes the entry, in its place.
export function defineBuiltin(given) {
  const definition = classes.read(given);
  const declared = DEFINITIONS.get(definition?.tag);
  if (!declared?.builtin) {
    return add(definition, { builtin: true });
  }
  const more = (!declared.drawn && drawsIn(definition)) || (typeof definition.outputs?.block === 'function' && typeof declared.outputs?.block !== 'function');
  if (!more) {
    return declared;
  }
  const { source } = declared;
  const merged = {
    ...source,
    ...definition,
    query: definition.query === false ? false : { ...source.query, ...definition.query },
    outputs: { ...source.outputs, ...definition.outputs },
  };
  const entry = Object.freeze(entryOf(merged, { builtin: true, again: true }));
  DEFINITIONS.set(entry.tag, entry);
  defineElement(entry);
  return entry;
}

export { TYPES };

// The tags an element writes (its `uses`) that the page has not defined: it draws nothing without its parts
export function missingParts(definition) {
  return typeof customElements === 'undefined' ? [] : (definition.uses || []).filter((tag) => !customElements.get(tag));
}

export const definitionOf = (tag) => DEFINITIONS.get(tag) || null;
export const definitions = () => Array.from(DEFINITIONS.values());

// Called with each definition added from now on (the manifest adds its entry, the outputs their lists)
export function onDefine(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Is it drawn: a definition outside the library always, one of the library once its drawing is registered
const isDrawn = (definition) => !definition.builtin || Boolean(definition.drawn);

// The custom element of a definition, once its class can be made and it is drawn (in a page only). A drawing of the
// library that gives a class is that class.
function defineElement(definition) {
  if (!isDrawn(definition) || typeof customElements === 'undefined' || customElements.get(definition.tag)) {
    return;
  }
  // PROTOTYPE: a class is its own element; it learns its entry here (src/component_class.js)
  const written = classes.element(definition);
  if (written) {
    if (makers[definition.type]) {
      customElements.define(definition.tag, written);
    }
    return;
  }
  const make = definition.element ? () => definition.element : makers[definition.type];
  if (make) {
    customElements.define(definition.tag, make(definition));
  }
}

// The class of a type, given by the module that holds it: the definitions of that type become elements
export function setTypeClass(type, make) {
  makers[type] = make;
  for (const definition of DEFINITIONS.values()) {
    if (definition.type === type) {
      defineElement(definition);
    }
  }
}

// Several measures or one: its attribute measures, or measure
export const takesSeveral = (definition) => Boolean(definition.query?.multi);

// The query of a component of this definition, from its attributes as written and the state of the page (the
// filters, the period, the options): the same in the page (src/components/echarts.js, element.js) and in the outputs
// (src/outputs/plan.js). What the definition cannot draw (query.check) is checked before, by the page
// (check_attributes of src/components/base_chart.js) and the validator (src/checks.js), never by the outputs.
export function queryOf(definition, attrs, state = {}) {
  const query = definition.query || {};
  const spec = buildQuerySpec(attrs, state, {
    multi: takesSeveral(definition, attrs),
    defaultSort: query.sort?.(attrs) || {},
    // A chart keeps every series of breakdown-by when the page filters on it: the selection is highlighted
    excludeBreakdownFilter: definition.manifest.kind === 'chart',
    ...(query.breakdownLimit ? { defaultBreakdownLimit: query.breakdownLimit } : {}),
  });
  return query.spec ? query.spec(spec, attrs) : spec;
}

// What a tag asks beyond buildQuerySpec (its query.spec), for the validator: the spec as it is for any other tag
export function specOf(tag, spec, attrs) {
  const query = DEFINITIONS.get(tag)?.query;
  return query?.spec ? query.spec(spec, attrs) : spec;
}
