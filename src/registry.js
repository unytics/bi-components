// The data components as definitions: one object per tag says everything the library needs to know of it, in the
// browser, in Node and in the build. BIComponents.define(definition) adds one to a page; the components of the
// library are defined the same way (src/components/<tag>/), docs/reference/define.md.
//
//   BIComponents.define({
//     tag: 'acme-gauge',
//     manifest: { kind: 'chart', summary: '...', example: '<acme-gauge measure="nps"></acme-gauge>', requires: [['measure']],
//                 attributes: { ...BIComponents.attributes.SHAPE_CHART } },
//     query: { multi: false },
//     option(answer, ctx) { return { series: [{ type: 'gauge', data: [{ value: answer.rows[0]?.[ctx.spec.measures[0]] }] }] }; },
//   });
//
// A definition:
// - tag: the name of the element. Outside the library, it starts with a prefix of its own (acme-gauge): the
//   prefixes of the library (bar-, bi-, source-...) are kept for the tags it may add.
// - manifest: its entry in the manifest (src/manifest.js): kind (chart, value, table, explore, filter), summary, example,
//   requires, attributes. The reference a model reads (componentsReference) and the validator take it from there.
// - query: how its attributes become a query (src/query_spec.js), the same in the page and in the outputs:
//   multi (several measures), sort(attrs) (the default order), breakdownLimit (the values of breakdown-by kept, 6),
//   check (what it cannot draw, said to the author: rules as data, src/checks.js, which the component and both
//   validators read),
//   spec(spec, attrs) (what it asks beyond buildQuerySpec); for the level html, extras(spec, attrs, state) (other
//   queries, by name, sent with it) and none (no query of its own).
// - describe (optional): { name: { en, fr }, total, measures(spec, attrs) }: the name of the chart a screen reader
//   hears ("Bar chart"), whether its values add up (a total is said), the measures it speaks of.
// - how it draws, one of five levels:
//   - option(answer, ctx): an ECharts chart. The library loads ECharts, applies the theme, resizes, shows the states,
//     downloads (CSV, XLSX, PNG), prints, describes the chart to screen readers, and draws the images of the outputs
//     from the same option. Pure: no DOM, so that it also runs in Node.
//   - figure: { css, html(figure, ctx) }: a key figure. The library asks the value, its comparison and its trend,
//     formats them, and gives the definition `figure` to write as HTML.
//   - html: { css, render(answer, ctx), actions }: HTML of its own from its answer (a leaderboard, a bar of pills).
//     The library asks the query and the extra queries of `query.extras`, shows the states, and wires the marks the
//     HTML carries: data-value (a click filters by, as a leaderboard does), data-set (a click writes the view,
//     src/view.js), data-action (a function of `actions`, given the page). Pure: no DOM.
//   - compose: { css, template(attrs, ctx) }: the HTML of other tags, from its attributes and the view (a template
//     such as <measures-explorer>). requires: the tags it uses, each loaded by the page (else it says which). Drawn again when its attributes, the view, the options or the period change:
//     the tags kept are updated in place, so that a part keeps its chart and its answer. No query of its own; its
//     `outputs.verdicts` say what the outputs do with it (its parts are not sent in its place).
//   - element: a class of custom element (extends BIComponents.Component, src/components/defined.js): everything
//     else, such as a map of Leaflet kept from one answer to the next. The library asks the query of the definition
//     and shows its states; the class writes generate_html(answer, spec), with this.context(answer, spec),
//     this.select(value, event) and this.stateOf(value).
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
// (declaration.js: tag, level, manifest, query, describe, outputs), which the validator, the outputs and the Host
// read, a drawing (index.js: the key of its level, with its CSS), which only the page loads, and, for some, the block
// function of the outputs (outputs.js), which only the outputs load. index.js registers it (drawBuiltin(declaration,
// drawing)) and imports shared helpers only, never another component; the list of the components of the library is
// src/components/declarations.js (declarations) and src/components/index.js (the page).
// A definition outside the library is one object, both at once.
//
// No DOM needed: in the browser, the module of each level gives its class (setLevelClass), and each definition becomes
// a custom element as soon as the class of its level and its drawing are known, in any order.
//
// One registry per realm, this module: a page has one (bi-components.js), the tabs of the outputs another
// (bi-components-outputs.js, which defines again what the page defined), a Node process one. What is defined stays
// defined: so nothing that reads a document defines into it. The validators and the outputs made on a server read the
// components a document defines (its <script type="application/json" data-bi-definition>) into a map of their own,
// for that document (src/validate.js, src/outputs/scope.js); only the library, a bundle of your own and the modules
// of `--components` (defined once per command) are added here. A registry passed as an argument to every reader
// (validator, manifest, outputs, describe) would allow two sets of components in one process: no use needs it yet.
import { buildQuerySpec } from './query_spec.js';
import { verdictsProblem } from './verdicts.js';
import { checkProblem } from './checks.js';
import * as ATTRIBUTES from './attributes.js';
import { drawingOf, fromType } from './definition_types.js';

const DEFINITIONS = new Map();
const listeners = new Set();
// The class of a level, from its definition: option (src/components/echarts.js), figure (score_cards.js)...
const makers = { element: (definition) => definition.element };

const DATA_KINDS = ['chart', 'value', 'table', 'explore', 'filter'];
// (mount: PROTOTYPE, an element of the short shape drawn by mount / update, src/components/element_type.js)
const LEVELS = ['option', 'figure', 'html', 'compose', 'element', 'mount'];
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

// The keys of the levels a definition has
const levelsIn = (definition) => LEVELS.filter((level) => definition[level] !== undefined);

function checkLevel(tag, definition) {
  if (definition.html !== undefined && typeof definition.html?.render !== 'function') {
    throw refuse(`<${tag}>: html is { css, render(answer, ctx), actions }.`);
  }
  if (definition.compose !== undefined && typeof definition.compose?.template !== 'function') {
    throw refuse(`<${tag}>: compose is { css, template(attrs, ctx) }.`);
  }
  if (definition.option !== undefined && typeof definition.option !== 'function') {
    throw refuse(`<${tag}>: option is a function (answer, ctx) -> an ECharts option.`);
  }
  if (definition.figure !== undefined && typeof definition.figure?.html !== 'function') {
    throw refuse(`<${tag}>: figure is { css, html(figure, ctx) }.`);
  }
  if (definition.mount !== undefined && (typeof definition.mount !== 'object' || definition.mount === null)) {
    throw refuse(`<${tag}>: mount is { mount, update, unmount, render, css }.`);
  }
  if (definition.element !== undefined && typeof definition.element !== 'function') {
    throw refuse(`<${tag}>: element is a class that extends BIComponents.Component.`);
  }
}

// A definition (outside the library), or the declaration of one of the library (builtin: its level is named, its
// drawing comes later)
function checkDefinition(definition, { builtin, typed = false }) {
  if (!definition || typeof definition !== 'object') {
    throw refuse('takes one object: { tag, manifest, query, option | figure | html | compose | element, outputs }.');
  }
  const { tag, manifest } = definition;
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
    if (definition.level !== undefined && !typed) {
      throw refuse(`<${tag}>: level is not written, it is the key of what draws: option, figure, html, compose or element.`);
    }
  }
  if (!manifest || typeof manifest !== 'object') {
    throw refuse(`<${tag}> needs manifest: { kind, summary, example, attributes }. A dashboard writes it in a <script type="application/json" data-bi-definition> before its script (docs/reference/define.md).`);
  }
  if (!DATA_KINDS.includes(manifest.kind)) {
    throw refuse(`<${tag}>: manifest.kind is one of ${DATA_KINDS.join(', ')}, not "${manifest.kind}".`);
  }
  // (the texts of a declaration of the library are left out of the page bundle: bin/strip_texts.mjs)
  if ((!builtin && (!manifest.summary || !manifest.example)) || !manifest.attributes || typeof manifest.attributes !== 'object') {
    throw refuse(`<${tag}>: manifest needs summary, example and attributes.`);
  }
  const levels = levelsIn(definition);
  if (builtin) {
    if (!LEVELS.includes(definition.level) || levels.length) {
      throw refuse(`<${tag}>: the declaration of a component of the library names its level (${LEVELS.join(', ')}) and draws nothing.`);
    }
  }
  else if (levels.length !== 1) {
    throw refuse(`<${tag}> draws with one of option (ECharts), figure (a key figure), html (HTML of its own), compose (other tags) or element (a class): it has ${levels.length ? levels.join(' and ') : 'none'}.`);
  }
  checkLevel(tag, definition);
  const check = definition.query?.check;
  if (check !== undefined && checkProblem(check)) {
    throw refuse(`<${tag}>: ${checkProblem(check)}`);
  }
  if (definition.requires !== undefined && !(Array.isArray(definition.requires) && definition.requires.every((one) => typeof one === 'string' && TAG.test(one)))) {
    throw refuse(`<${tag}>: requires is the list of the tags its template uses: requires: ['score-card', 'line-chart'].`);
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
}

// The level a definition draws at: 'option', 'figure', 'html', 'compose' or 'element'
export const levelOf = (definition) => definition.level;

function add(written, { builtin }) {
  // PROTOTYPE: a definition of the short shape (type: 'echarts' or 'element', src/definition_shape.js) becomes one
  // of the levels; `source` keeps it as written (the tabs of the outputs define it again)
  const typed = written !== null && typeof written === 'object' && written.type !== undefined;
  let definition = written;
  if (typed) {
    if (DEFINITIONS.has(written.tag)) {
      throw refuse(`<${written.tag}> is already defined.`);
    }
    try {
      definition = { ...fromType(written, ATTRIBUTES, { builtin }), source: written };
    }
    catch (error) {
      throw refuse(String(error.message).replace(/^BIComponents\.define: /, ''));
    }
  }
  checkDefinition(definition, { builtin, typed });
  const entry = Object.freeze({ ...definition, level: builtin || typed ? definition.level : levelsIn(definition)[0], builtin });
  DEFINITIONS.set(entry.tag, entry);
  for (const listener of listeners) {
    listener(entry);
  }
  defineElement(entry);
  return entry;
}

// A component of a page, an application or a test: BIComponents.define({ tag, manifest, ... })
export function define(definition) {
  return add(definition, { builtin: false });
}

// The declaration of a component of the library (src/components/<tag>/declaration.js): everything but what draws it.
// Declared once: the list of the library (src/components/declarations.js) and the module of the component may both declare it.
export function declareBuiltin(declaration) {
  const declared = DEFINITIONS.get(declaration?.tag);
  return declared?.builtin ? declared : add(declaration, { builtin: true });
}

// A component of the library in the page (src/components/<tag>/index.js): its declaration, and its drawing { tag, <its
// level>: ..., check(spec, attrs) }. check: what the drawing cannot draw, checked by the page before the query (the
// validator and the outputs do not run it).
export function drawBuiltin(declaration, drawing) {
  const declared = declareBuiltin(declaration);
  if (drawing?.tag !== declared.tag) {
    throw refuse(`the drawing of <${drawing?.tag}> is not that of <${declared.tag}>.`);
  }
  if (declared.type !== undefined) {
    // PROTOTYPE: the drawing of a declaration of the short shape is its code (render, css, mount...)
    if (declared[declared.level] !== undefined) {
      return declared;
    }
    const { level, ...drawn } = drawingOf({ ...declared, ...drawing, manifest: declared.manifest, query: declared.query });
    const entry = Object.freeze({ ...declared, ...drawn, level });
    DEFINITIONS.set(entry.tag, entry);
    defineElement(entry);
    return entry;
  }
  const levels = levelsIn(drawing);
  if (levels.length !== 1 || levels[0] !== declared.level) {
    throw refuse(`<${drawing.tag}> is declared at the level ${declared.level}: its drawing gives ${declared.level}, not ${levels.join(' and ') || 'nothing'}.`);
  }
  if (declared[declared.level] !== undefined) {
    return declared;
  }
  checkLevel(drawing.tag, drawing);
  const entry = Object.freeze({ ...declared, [declared.level]: drawing[declared.level], ...(drawing.check ? { pageCheck: drawing.check } : {}) });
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

// The tags a composition uses (requires of a definition of level compose) that the page has not defined: a
// composition draws nothing without its parts
export function missingParts(definition) {
  return typeof customElements === 'undefined' ? [] : (definition.requires || []).filter((tag) => !customElements.get(tag));
}

export const definitionOf = (tag) => DEFINITIONS.get(tag) || null;
export const definitions = () => Array.from(DEFINITIONS.values());

// Called with each definition added from now on (the manifest adds its entry, the outputs their lists)
export function onDefine(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// The custom element of a definition, once its class can be made and it is drawn (in a page only)
function defineElement(definition) {
  const make = makers[definition.level];
  if (!make || definition[definition.level] === undefined || typeof customElements === 'undefined' || customElements.get(definition.tag)) {
    return;
  }
  customElements.define(definition.tag, make(definition));
}

// The class of a level, given by the module that holds it: the definitions of that level become elements
export function setLevelClass(level, make) {
  makers[level] = make;
  for (const definition of DEFINITIONS.values()) {
    if (definition.level === level) {
      defineElement(definition);
    }
  }
}

// Several measures or one, as the definition says (a boolean, or a function of the attributes)
export function takesSeveral(definition, attrs = {}) {
  const multi = definition.query?.multi;
  return typeof multi === 'function' ? Boolean(multi(attrs)) : Boolean(multi);
}

// The query of a component of this definition, from its attributes as written and the state of the page (the
// filters, the period, the options): the same in the page (chartElement, figureElement) and in the outputs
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
