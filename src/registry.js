// The data components as definitions: one object per tag says everything the library needs to know of it, in the
// browser, in Node and in the build. BIComponents.define(definition) adds one to a page; the components of the
// library are defined the same way (src/components/definitions.js).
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
//   multi (several measures), sort(attrs) (the default order), check(attrs) (throws, for the author, what it cannot
//   draw: the component and the validator call it), spec(spec, attrs) (what it asks beyond buildQuerySpec); for the
//   level html, extras(spec, attrs, state) (other queries, by name, sent with it) and none (no query of its own).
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
//     such as <measures-explorer>). Drawn again when its attributes, the view, the options or the period change:
//     the tags kept are updated in place, so that a part keeps its chart and its answer. No query of its own; its
//     `outputs.verdicts` say what the outputs do with it (its parts are not sent in its place).
//   - element: a class of custom element (extends BIComponents.Component, src/components/defined.js): everything
//     else, such as a map of Leaflet kept from one answer to the next. The library asks the query of the definition
//     and shows its states; the class writes generate_html(answer, spec), with this.context(answer, spec),
//     this.select(value, event) and this.stateOf(value).
// - outputs (optional): what the static outputs (email, Teams, Slack, Google Chat, XLSX, PNG) do with it.
//   - verdicts(attrs, { pass, simplified, refused }): the verdict per channel (src/outputs/kinds.js)
//   - shape: what the channels draw natively ('horizontal-bars', 'heatmap'), from the block(answer, ctx) it returns
//   - svg(answer, ctx, { width, height }): the text of an <svg> element, its image in the email and the PNG, for a
//     definition that does not draw with ECharts (a map, a chart of another library). Pure: no DOM.
//   Without, a chart becomes an image of its option in the email and the PNG, and a table of its answer in a message.
//
// No DOM needed: in the browser, the module of each level gives its class (setLevelClass), and each definition becomes
// a custom element as soon as the class of its level is known, before or after it is defined.
import { buildQuerySpec } from './query_spec.js';

const DEFINITIONS = new Map();
const listeners = new Set();
// The class of a level, from its definition: option (src/components/chart_types.js), figure (score_cards.js)
const makers = { element: (definition) => definition.element };

const DATA_KINDS = ['chart', 'value', 'table', 'explore', 'filter'];
const LEVELS = ['option', 'figure', 'html', 'compose', 'element'];
const TAG = /^[a-z][a-z0-9]*(-[a-z0-9]+)+$/;
// Kept for the tags the library may add: a definition outside it does not start with them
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

function checkDefinition(definition, { builtin }) {
  if (!definition || typeof definition !== 'object') {
    throw refuse('takes one object: { tag, manifest, query, option | figure | element, outputs }.');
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
  }
  if (!manifest || typeof manifest !== 'object') {
    throw refuse(`<${tag}> needs manifest: { kind, summary, example, attributes }.`);
  }
  if (!DATA_KINDS.includes(manifest.kind)) {
    throw refuse(`<${tag}>: manifest.kind is one of ${DATA_KINDS.join(', ')}, not "${manifest.kind}".`);
  }
  if (!manifest.summary || !manifest.example || !manifest.attributes || typeof manifest.attributes !== 'object') {
    throw refuse(`<${tag}>: manifest needs summary, example and attributes.`);
  }
  const levels = LEVELS.filter((level) => definition[level] !== undefined);
  if (levels.length !== 1) {
    throw refuse(`<${tag}> draws with one of option (ECharts), figure (a key figure), html (HTML of its own), compose (other tags) or element (a class): it has ${levels.length ? levels.join(' and ') : 'none'}.`);
  }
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
  if (definition.element !== undefined && typeof definition.element !== 'function') {
    throw refuse(`<${tag}>: element is a class that extends BIComponents.Component.`);
  }
}

// The level a definition draws at: 'option', 'figure', 'html', 'compose' or 'element'
export const levelOf = (definition) => LEVELS.find((level) => definition[level] !== undefined);

function add(definition, { builtin }) {
  checkDefinition(definition, { builtin });
  const entry = Object.freeze({ ...definition, builtin });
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

// A component of the library (src/components/definitions.js)
export function defineBuiltin(definition) {
  return add(definition, { builtin: true });
}

export const definitionOf = (tag) => DEFINITIONS.get(tag) || null;
export const definitions = () => Array.from(DEFINITIONS.values());

// Called with each definition added from now on (the manifest adds its entry, the outputs their lists)
export function onDefine(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// The custom element of a definition, once its class can be made (in a page only)
function defineElement(definition) {
  const make = makers[levelOf(definition)];
  if (!make || typeof customElements === 'undefined' || customElements.get(definition.tag)) {
    return;
  }
  customElements.define(definition.tag, make(definition));
}

// The class of a level, given by the module that holds it: the definitions of that level become elements
export function setLevelClass(level, make) {
  makers[level] = make;
  for (const definition of DEFINITIONS.values()) {
    if (levelOf(definition) === level) {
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
// (src/outputs/plan.js). Throws what the definition cannot draw.
// (check: false in the plan of the outputs, which reports the problems of a document elsewhere)
export function queryOf(definition, attrs, state = {}, { defaultBreakdownLimit, check = true } = {}) {
  const query = definition.query || {};
  if (check) {
    query.check?.(attrs);
  }
  const spec = buildQuerySpec(attrs, state, {
    multi: takesSeveral(definition, attrs),
    defaultSort: query.sort?.(attrs) || {},
    // A chart keeps every series of breakdown-by when the page filters on it: the selection is highlighted
    excludeBreakdownFilter: definition.manifest.kind === 'chart',
    ...(defaultBreakdownLimit ? { defaultBreakdownLimit } : {}),
  });
  return query.spec ? query.spec(spec, attrs) : spec;
}

// The checks of a definition, for the validator: throws an Error (with a `code`) for what the tag cannot draw
export function checkDefined(tag, attrs) {
  DEFINITIONS.get(tag)?.query?.check?.(attrs);
}
