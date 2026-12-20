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
// The library keeps each of its own definitions in one folder, src/components/<tag>/, split in files: a declaration
// (declaration.js: its data, describe, outputs), which the validator, the outputs and the Host read, a drawing
// (index.js: render, css..., with its CSS), which only the page loads, and, for some, the block function of the outputs
// (outputs.js), which only the outputs load. index.js registers it (drawBuiltin(declaration, drawing)) and imports
// shared helpers only, never another component; the list of the components of the library is
// src/components/declarations.js (declarations) and src/components/index.js (the page). A drawing of the library may
// still give a class instead (`element`: the tables, their sorting, pages and pivots), which a definition outside it
// cannot.
// A definition outside the library is one object, both at once.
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
import { CODE_KEYS, TYPES, deriveShape } from './definition_shape.js';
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

// A definition (outside the library), or the declaration of one of the library (builtin: what draws it comes later)
// -> the entry of the registry: its data read (manifest, query), what draws it
function entryOf(definition, { builtin, whole = false }) {
  if (!definition || typeof definition !== 'object') {
    throw refuse(`takes one object: { tag, type: 'echarts' | 'element', summary, attributes, render(data, ctx) }.`);
  }
  const { tag } = definition;
  if (typeof tag !== 'string' || !TAG.test(tag)) {
    throw refuse(`tag "${tag}" is not the name of a custom element: lower case words joined by "-", such as acme-gauge.`);
  }
  if (DEFINITIONS.has(tag)) {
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
  // (PROTOTYPE: defineBuiltin, a definition of the library as one object: drawn when its bundle kept what draws)
  const drawn = whole && ['render', 'update', 'element'].some((key) => definition[key] !== undefined);
  if (whole) {
    if (definition.element !== undefined) {
      checkCode(tag, definition);
    }
    else if (drawn) {
      checkDrawing(tag, definition);
    }
  }
  else if (builtin) {
    const drawn = [...CODE_KEYS[definition.type].filter((key) => !['describe', 'outputs'].includes(key)), 'element'].filter((key) => definition[key] !== undefined);
    if (drawn.length) {
      throw refuse(`<${tag}>: the declaration of a component of the library draws nothing: ${drawn.join(', ')} go in its drawing (index.js).`);
    }
  }
  else {
    checkDrawing(tag, definition);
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
  return { ...rest, manifest: read.manifest, query: read.query, builtin, source: definition, ...(drawn ? { drawn } : {}) };
}

function add(definition, { builtin, whole }) {
  const entry = Object.freeze(entryOf(definition, { builtin, whole }));
  DEFINITIONS.set(entry.tag, entry);
  for (const listener of listeners) {
    listener(entry);
  }
  defineElement(entry);
  return entry;
}

// A component of a page, an application or a test: BIComponents.define({ tag, type, summary, attributes, render })
export function define(definition) {
  return add(definition, { builtin: false });
}

// The declaration of a component of the library (src/components/<tag>/declaration.js): everything but what draws it.
// Declared once: the list of the library (src/components/declarations.js) and the module of the component may both declare it.
export function declareBuiltin(declaration) {
  const declared = DEFINITIONS.get(declaration?.tag);
  return declared?.builtin ? declared : add(declaration, { builtin: true });
}

// A component of the library in the page (src/components/<tag>/index.js): its declaration, and its drawing { tag,
// render, click, css, actions, update, unmount, inline, maps, title, empty, check(spec, attrs), query: { answer } }.
// check: what the drawing cannot draw, checked by the page before the query; query.answer, the answer asked in several
// queries (the validator and the outputs run neither).
export function drawBuiltin(declaration, drawing) {
  const declared = declareBuiltin(declaration);
  if (drawing?.tag !== declared.tag) {
    throw refuse(`the drawing of <${drawing?.tag}> is not that of <${declared.tag}>.`);
  }
  if (declared.drawn) {
    return declared;
  }
  const { tag: _tag, check, element, query, ...code } = drawing;
  const unknown = Object.keys(code).filter((key) => !CODE_KEYS[declared.type].includes(key) || ['describe', 'outputs'].includes(key));
  // query.answer, which only the page runs (the outputs ask the query once): with the drawing
  if (query && Object.keys(query).some((key) => key !== 'answer')) {
    unknown.push('query (but its answer)');
  }
  if (unknown.length || (element !== undefined && typeof element !== 'function')) {
    throw refuse(`the drawing of <${declared.tag}> (type ${declared.type}) gives ${CODE_KEYS[declared.type].filter((key) => !['describe', 'outputs'].includes(key)).join(', ')}, or element (a class)${unknown.length ? `, not ${unknown.join(', ')}` : ''}.`);
  }
  if (element) {
    checkCode(declared.tag, code);
  }
  else {
    checkDrawing(declared.tag, { ...code, type: declared.type });
  }
  const entry = Object.freeze({ ...declared, ...code, ...(element ? { element } : {}), ...(check ? { pageCheck: check } : {}), ...(query ? { query: { ...declared.query, ...query } } : {}), drawn: true });
  DEFINITIONS.set(entry.tag, entry);
  defineElement(entry);
  return entry;
}

// The block of a component of the library in the static outputs (src/components/<tag>/outputs.js): outputs.block of its
// declaration, a function (answer, ctx) -> the block of its shape. Only the outputs load it, so that the validator and
// the Host carry no drawing code.
export function drawOutputs(declaration, { tag, block }) {
  const declared = declareBuiltin(declaration);
  if (tag !== declared.tag || typeof block !== 'function') {
    throw refuse(`the block of <${tag}> is a function (answer, ctx), for <${declared.tag}>.`);
  }
  if (typeof declared.outputs?.block === 'function') {
    return declared;
  }
  const entry = Object.freeze({ ...declared, outputs: { ...declared.outputs, block } });
  DEFINITIONS.set(entry.tag, entry);
  return entry;
}

// PROTOTYPE (one object per component): a component of the library written as one definition, the object `define`
// takes, in one file (src/components/<tag>/index.js: export default defineBuiltin({...})). The build removes from it
// what a bundle does not run (bin/define_keys.mjs): the Host and the validators get the declaration alone, the outputs
// the declaration and outputs.block, the page the declaration and what draws. Each realm registers what it was given.
// Two keys only the library writes: element (a class) and pageCheck(spec, attrs) (what the drawing cannot draw,
// checked by the page before the query). Defined once: the list of the library and the page may both import it.
export function defineBuiltin(definition) {
  const declared = DEFINITIONS.get(definition?.tag);
  return declared?.builtin ? declared : add(definition, { builtin: true, whole: true });
}

// PROTOTYPE: the components written as one definition register when their module is evaluated, before the
// declarations the list of the library registers at its end: the registry back in the order of that list (the
// manifest, the outputs and the Python package read it in that order). A full migration needs none of it.
export function orderBuiltins(tags) {
  const entries = new Map(DEFINITIONS);
  DEFINITIONS.clear();
  for (const tag of tags) {
    if (entries.has(tag)) {
      DEFINITIONS.set(tag, entries.get(tag));
      entries.delete(tag);
    }
  }
  entries.forEach((entry, tag) => DEFINITIONS.set(tag, entry));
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
