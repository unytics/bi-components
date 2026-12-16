// What the catalogs of generative UI frameworks share (packages/a2ui, packages/json-render): the tags of BI
// Components as components with props, written from the manifest, and the way back to the JSON form of the tags
// (src/dashboard_json.js), so that the validator checks what an agent wrote.
//
//   <bar-chart measure="revenue" by="country" breakdown-by="channel"></bar-chart>
//   { "component": "BarChart", "measure": "revenue", "by": "country", "breakdownBy": "channel" }    (A2UI)
//   { "type": "BarChart", "props": { "measure": "revenue", "by": "country", "breakdownBy": "channel" } }  (json-render)
//
// The agent names measures and dimensions; the engine of the application answers. So a catalog offers the
// components that ask the engine (charts, key figures, tables, filters) with their named measures only: no
// `table`, no SQL, no source. The connection belongs to the application: the `Dashboard` component holds it.
//
// Pure: no DOM, no framework. It runs in Node, in a browser and in an agent.
import { MANIFEST } from '../src/manifest.js';
import { dashboardFromHtml, validateDashboardJson } from '../src/dashboard_json.js';
import { dictionaryText } from '../src/conversation.js';
import { measuresDictionary } from '../src/measures.js';
import { checkCapabilities, capabilitiesDictionary } from '../src/capabilities.js';
import { componentName } from './core.js';

// The kinds of tags an agent places, and the tags left to the page (the state in the address is the page's)
const KINDS = ['value', 'chart', 'table', 'filter'];
// <bi-value> lives in the text of <bi-markdown> (docs/reference/components.md): the catalogs are frozen, and commentary in
// those protocols is their own text component, so neither is offered (<inline-value>, which it replaced, is gone)
const PAGE_TAGS = new Set(['url-state', 'bi-value']);
// Attributes that take SQL, or that select SQL expressions: the application's, never the agent's
const SQL_TYPES = new Set(['table', 'sql']);
// Several names in one attribute: a list is accepted too, and joined with commas
const LIST_TYPES = new Set(['measures', 'dimensions', 'formats']);
// Props of free text, which a model often writes as numbers: binWidth: 50, min: 0, height: 300. An attribute is
// text, so a number is written as its text: the schemas of the catalogs take both, as the validator does.
export const TEXT_OR_NUMBER = new Set(['text', 'css-length']);
// The prop that becomes param-* attributes: { "params": { "scope": "like_for_like" } }
export const PARAMS_PROP = 'params';
// A grid of the Dashboard: how many of its columns a component takes
export const SPAN_PROP = 'span';

export const DASHBOARD = 'Dashboard';

// 'breakdown-by' -> 'breakdownBy'
export const propName = (attribute) => attribute.replace(/-([a-z0-9])/g, (_, letter) => letter.toUpperCase());

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// The descriptions of the manifest speak HTML (sort-by="revenue desc"): the catalogs speak props
// (sortBy: "revenue desc"). A few speak of SQL, which the catalogs do not offer: their own text.
const DESCRIPTIONS = {
  measure: 'What to compute: the name of a measure. Bar, line, area, scatter, funnel and waterfall charts and tables take several, as a list: ["revenue", "margin_rate"].',
};
export function propDescription(attribute, definition) {
  if (DESCRIPTIONS[attribute] && ['measure', 'measures'].includes(definition.type)) {
    return DESCRIPTIONS[attribute];
  }
  return definition.description.replace(/\b([a-z][a-z0-9]*(?:-[a-z0-9]+)*)="([^"]*)"/g, (_, name, value) => `${propName(name)}: "${value}"`);
}

function offered(definition) {
  return !definition.internal && definition.only !== 'table' && !SQL_TYPES.has(definition.type);
}

// The components of the catalogs, from the manifest:
// [{ name: 'BarChart', tag: 'bar-chart', kind, summary, example: { props }, requires: [[props]], props: [...] }]
// Each prop: { name: 'breakdownBy', attribute: 'breakdown-by', definition } (definition: the manifest's).
export function catalogComponents(manifest = MANIFEST) {
  const components = [];
  for (const [tag, definition] of Object.entries(manifest.tags)) {
    if (definition.internal || !KINDS.includes(definition.kind) || PAGE_TAGS.has(tag)) {
      continue;
    }
    const props = Object.entries(definition.attributes)
      .filter(([, attribute]) => offered(attribute))
      .map(([attribute, attributeDefinition]) => ({
        name: propName(attribute), attribute, definition: attributeDefinition, description: propDescription(attribute, attributeDefinition),
      }));
    const names = new Set(props.map((prop) => prop.attribute));
    const requires = (definition.requires || [])
      .map((group) => group.filter((attribute) => names.has(attribute)).map(propName))
      .filter((group) => group.length);
    const [node] = dashboardFromHtml(definition.example);
    const example = {};
    for (const [attribute, value] of Object.entries(node || {})) {
      if (attribute !== 'tag' && attribute !== 'children' && names.has(attribute)) {
        example[propName(attribute)] = value;
      }
    }
    components.push({
      name: componentName(tag), tag, kind: definition.kind, summary: definition.summary, example, requires, props,
      params: definition.kind !== 'filter',
    });
  }
  return components;
}

// ---------------------------------------------------------------------------
// The data of the application: the names the agent may use, and their text
// ---------------------------------------------------------------------------

// { measures } (the JSON of a file of measures), { capabilities } (what the engine answers to
// { mode: 'capabilities' }) or { dictionary } ({ measures, dimensions, attributes, synonyms }) ->
// { names: the dictionary of the validator, or null; text: the data dictionary for the model }
export function dataOf({ measures, capabilities, dictionary } = {}) {
  if (measures) {
    return { names: measuresDictionary(measures), text: dictionaryText({ measures }), capabilities: null };
  }
  if (capabilities) {
    const checked = checkCapabilities(capabilities);
    return { names: capabilitiesDictionary(checked), text: dictionaryText({ capabilities: checked }), capabilities: checked };
  }
  if (dictionary) {
    return { names: dictionary, text: dictionaryText({ dictionary }), capabilities: null };
  }
  return { names: null, text: '', capabilities: null };
}

// ---------------------------------------------------------------------------
// Props -> attributes
// ---------------------------------------------------------------------------

const byName = new Map();
function componentsByName(manifest) {
  if (!byName.has(manifest)) {
    byName.set(manifest, new Map(catalogComponents(manifest).map((component) => [component.name, component])));
  }
  return byName.get(manifest);
}

// The props of a component of the catalog -> the node of the JSON form: { tag: 'bar-chart', 'breakdown-by': ... }.
// A prop the component does not have is kept under its attribute name: the validator reports it, with the
// attribute it meant. Lists are joined with commas; params become param-* attributes; span a class of the grid.
export function propsToNode(component, props) {
  const node = { tag: component.tag };
  const attributes = new Map(component.props.map((prop) => [prop.name, prop.attribute]));
  const problems = [];
  for (const [name, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) {
      continue;
    }
    if (name === PARAMS_PROP && component.params) {
      if (!isObject(value)) {
        problems.push({ prop: name, message: `${PARAMS_PROP} is an object: { "scope": "like_for_like" }` });
        continue;
      }
      for (const [param, paramValue] of Object.entries(value)) {
        node[`param-${param}`] = paramValue;
      }
      continue;
    }
    if (name === SPAN_PROP) {
      if (Number.isInteger(value) && value > 1) {
        node.class = `col-span-${Math.min(value, 4)}`;
      }
      continue;
    }
    const attribute = attributes.get(name) ?? name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
    node[attribute] = Array.isArray(value) && value.every((item) => typeof item === 'string') ? value.join(', ') : value;
  }
  return { node, problems };
}

// ---------------------------------------------------------------------------
// A tree of components -> the JSON form of the tags, and the validator
// ---------------------------------------------------------------------------

// `items` is the flat list of an agent: [{ id, name, props, children: [ids], text }]. `root` is the id to start
// from. Components of the catalog become their tags; the Dashboard and the components of other catalogs
// (a Column, a Card of the framework) become a <div> around their children, and a text a <p>: what they are
// is the framework's business, what they hold is checked.
// Returns { json, paths: { path: id }, problems: [{ componentId, message }] } (problems of shape).
export function treeToDashboardJson(items, root, { manifest = MANIFEST } = {}) {
  const components = componentsByName(manifest);
  const all = new Map(items.map((item) => [item.id, item]));
  const paths = {};
  const problems = [];
  const seen = new Set();

  function convert(id, path) {
    const item = all.get(id);
    if (!item) {
      problems.push({ componentId: id, message: `"${id}" is a child that no component has as its id` });
      return null;
    }
    if (seen.has(id)) {
      problems.push({ componentId: id, message: `"${id}" is placed twice: a component has one parent` });
      return null;
    }
    seen.add(id);
    paths[path] = id;
    const component = components.get(item.name);
    if (component) {
      const { node, problems: found } = propsToNode(component, item.props);
      found.forEach((problem) => problems.push({ componentId: id, message: problem.message }));
      if (item.children?.length) {
        problems.push({ componentId: id, message: `${item.name} holds no other component` });
      }
      return node;
    }
    const children = (item.children || [])
      .map((child, index) => convert(child, `${path}.children[${index}]`))
      .filter((child) => child !== null);
    if (typeof item.text === 'string' && !children.length) {
      return { tag: 'p', children: [item.text] };
    }
    if (item.name === DASHBOARD) {
      const columns = Number.isInteger(item.props?.columns) ? Math.min(Math.max(item.props.columns, 1), 4) : 1;
      const title = typeof item.props?.title === 'string' && item.props.title ? [{ tag: 'h2', children: [item.props.title] }] : [];
      return { tag: 'div', class: `grid grid-cols-${columns} gap-4`, children: [...title, ...children] };
    }
    return { tag: 'div', children };
  }

  const node = convert(root, 'dashboard[0]');
  const unplaced = items.filter((item) => !seen.has(item.id) && components.has(item.name));
  for (const item of unplaced) {
    problems.push({ componentId: item.id, message: `${item.name} "${item.id}" is in no Dashboard: give its id to the children of one` });
  }
  return { json: { dashboard: node ? [node] : [] }, paths, problems };
}

// The id of the component of a path of the JSON form: the deepest path known that starts it
function componentIdOf(paths, path) {
  let current = path || '';
  while (current) {
    if (Object.hasOwn(paths, current)) {
      return paths[current];
    }
    const cut = current.search(/(\.[^.[\]]+|\[\d+\])$/);
    current = cut > 0 ? current.slice(0, cut) : '';
  }
  return null;
}

// A message of the validator, in the words of the catalog: BarChart and breakdownBy, not <bar-chart> and breakdown-by
function inCatalogWords(message, manifest) {
  let text = String(message ?? '');
  for (const component of componentsByName(manifest).values()) {
    text = text.split(`<${component.tag}>`).join(component.name);
  }
  return text.replace(/"([a-z0-9]+(?:-[a-z0-9]+)+)"/g, (match, attribute) => (attribute.startsWith('param-') ? match : `"${propName(attribute)}"`));
}

// The warnings that are mistakes when an agent writes the components: it has no props of its own to add
const STRICT_WARNINGS = ['unknown-tag', 'unknown-attribute'];

// Checks a tree of components: its shape, then the tags with the validator of the library (setup 'backend':
// the components run in the page of the application, and ask its engine).
// Returns { ok, errors, warnings, json }: each problem with `componentId` (the id the agent gave), `code` and
// a `message` in the words of the catalog. `ok` when no error; an unknown prop is an error here.
export function validateTree(items, root, { measures, capabilities, dictionary, manifest = MANIFEST, setup = 'backend' } = {}) {
  const { json, paths, problems } = treeToDashboardJson(items, root, { manifest });
  const errors = problems.map((problem) => ({ code: 'shape', ...problem }));
  if (!json.dashboard.length) {
    return { ok: false, errors, warnings: [], json };
  }
  const data = dataOf({ measures, capabilities, dictionary });
  const result = validateDashboardJson(json, { setup, dictionary: data.names ?? undefined, capabilities: data.capabilities ?? undefined, manifest });
  const located = (problem) => ({
    code: problem.code,
    componentId: componentIdOf(paths, problem.path),
    ...(problem.attribute ? { prop: problem.attribute.startsWith('param-') ? problem.attribute : propName(problem.attribute) } : {}),
    message: inCatalogWords(problem.message, manifest),
  });
  const strict = result.warnings.filter((warning) => STRICT_WARNINGS.includes(warning.code));
  errors.push(...result.errors.map(located), ...strict.map(located));
  const warnings = result.warnings.filter((warning) => !STRICT_WARNINGS.includes(warning.code)).map(located);
  return { ok: !errors.length, errors, warnings, json };
}

// The problems as a message for the agent, each with the id of its component
export function problemsText(errors, { intro = 'The components have problems. Fix them and send the components again:' } = {}) {
  const lines = Array.from(new Set(errors.map((error) => `- ${error.componentId ? `${error.componentId}: ` : ''}${error.message}`)));
  return `${intro}\n${lines.slice(0, 20).join('\n')}`;
}

// ---------------------------------------------------------------------------
// The reference of the components, for the prompt
// ---------------------------------------------------------------------------

function typeText(definition) {
  if (definition.type === 'boolean') {
    return 'true';
  }
  if (definition.type === 'integer') {
    return 'a number';
  }
  if (definition.type === 'enum') {
    return definition.values.map((value) => `"${value}"`).join(' | ');
  }
  if (LIST_TYPES.has(definition.type)) {
    return 'a name or a list';
  }
  return 'a text';
}

// The components and their props, as a short text: the props shared by several components once, then one
// example per component with its own props. `write(component, props)` writes an example in the framework's
// form (a line of JSON).
export function catalogReference({ manifest = MANIFEST, write }) {
  const components = catalogComponents(manifest);
  const describe = (prop) => `- ${prop.name} (${typeText(prop.definition)}): ${prop.description}`;
  const uses = new Map();
  for (const component of components) {
    for (const prop of component.props) {
      const key = describe(prop);
      uses.set(key, (uses.get(key) || 0) + 1);
    }
  }
  const isShared = (prop) => uses.get(describe(prop)) >= 3;
  const shared = new Map();
  for (const component of components) {
    for (const prop of component.props.filter(isShared)) {
      shared.set(describe(prop), prop);
    }
  }
  const lines = [
    '### Shared props',
    '',
    ...Array.from(shared.keys()),
    `- ${PARAMS_PROP} (an object): anything else the engine understands: { "scope": "like_for_like" }. Not on filters.`,
    `- ${SPAN_PROP} (a number): in a Dashboard of several columns, how many this component takes.`,
  ];
  const headings = { value: 'Key figures', chart: 'Charts', table: 'Tables', filter: 'Filters' };
  for (const kind of KINDS) {
    const group = components.filter((component) => component.kind === kind);
    lines.push('', `### ${headings[kind]}`);
    for (const component of group) {
      const own = component.props.filter((prop) => !isShared(prop));
      const common = component.props.filter(isShared).map((prop) => prop.name);
      lines.push('', `${component.name}: ${component.summary}`, write(component, component.example));
      if (common.length) {
        lines.push(`Shared props: ${common.join(', ')}.`);
      }
      lines.push(...own.map(describe));
    }
  }
  return lines.join('\n');
}

// The rules every agent reads, whatever the framework
export const RULES = [
  'Figures come from the engine of the application: never write a figure, a row or a series yourself. Name a measure and the dimensions to split it by; the component asks the engine and draws what it answers.',
  'Use only the measures and dimensions of the data dictionary below. Any other name is refused.',
  'Put the components of a dashboard in one Dashboard: it connects them to the engine. A filter in a Dashboard filters every component of it; a click on a bar or a row filters the others too.',
  'Keep each chart to one or two measures. Several measures: a list, ["revenue", "orders"].',
];
