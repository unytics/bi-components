// What is wrong in a definition (src/definition_shape.js, docs/reference/define.md), said to its author with what to
// write: its type, its keys, its summary, its query, its attributes. The same as bi_components/_definition_shape.py,
// line for line (tests/fixtures/definition_shape.json).
//
// Loaded where an author or a model reads the problems: the validators (src/definition_blocks.js), Node (the CLI, the
// tests), the Host. Loading it makes BIComponents.define of this registry check each definition (checkShapesWith of
// src/registry.js). A page bundle does not load it: it derives, and refuses an earlier shape only.
import { CODE_KEYS, DATA_KEYS, TYPES, attributeNames, attributeOf, deriveShape, kindOf, oldShape } from './definition_shape.js';
import { checkShapesWith } from './registry.js';

export const KINDS = ['chart', 'value', 'table', 'explore', 'filter'];
// What `query` may change of the query derived from the attributes
export const QUERY_KEYS = ['sort', 'spec', 'extras', 'answer', 'breakdownLimit'];
// Written by the library only (src/components/<tag>/declaration.js)
const BUILTIN_KEYS = ['semanticExample', 'only', 'element', 'pageCheck'];

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const TAG_LIKE = /^[a-z][a-z0-9]*(-[a-z0-9]+)+$/;
const OR = /^or\s+[a-z][\w-]*(\s+or\s+[a-z][\w-]*)*$/;
// The value of a required attribute in the example made for a model
const EXAMPLE_VALUES = { table: 'orders', measure: 'revenue', measures: 'revenue, orders', by: 'country', time: 'month', compare: 'previous', 'breakdown-by': 'channel' };

// The tag with its required attributes: what a model reads as an example
export function exampleOf(tag, attributes, requires) {
  const parts = requires.map((group) => {
    const name = group[0];
    const entry = attributes[name];
    // (a value of the list of the attribute, when it has one)
    const usual = Array.isArray(entry.values) && !entry.values.includes(EXAMPLE_VALUES[name]) ? undefined : EXAMPLE_VALUES[name];
    const value = name === 'measure' && entry.type === 'measures' ? EXAMPLE_VALUES.measures
      : usual ?? (entry.default !== undefined ? String(entry.default) : entry.values?.[0] ?? '...');
    return ` ${name}="${String(value).replace(/"/g, '&quot;')}"`;
  });
  return `<${tag}${parts.join('')}></${tag}>`;
}


// The attributes written -> a problem, or null
function attributesProblem(written, { type, asks, builtin }, library) {
  if (!isObject(written)) {
    return 'attributes is { name: { required, type, default, description } }: attributes: { measure: { required: true } }.';
  }
  if (written.measure && written.measures) {
    return 'attributes has measure (one) or measures (several), not both.';
  }
  const { implied, all } = attributeNames(written, type, asks);
  const keys = [];
  const groups = [];
  for (const name of all) {
    const own = Object.hasOwn(written, name) ? written[name] : {};
    if (own === false && implied.includes(name)) {
      continue;
    }
    if (!isObject(own)) {
      return `attributes.${name} is an object: { required: true }, { type: 'integer', default: 100, description: '...' }${implied.includes(name) ? ', or false to leave it out' : ''}.`;
    }
    const shared = Object.hasOwn(library, name) ? library[name] : undefined;
    const entry = attributeOf(own, shared);
    if (entry !== shared) {
      if (typeof entry.type !== 'string') {
        return `attributes.${name}.type is a text: 'integer', 'boolean', 'text', 'enum', 'measure', 'dimension'...`;
      }
      if (typeof entry.description !== 'string' && !builtin) {
        return shared
          ? `attributes.${name} is written with its type: it replaces the attribute of the library, and needs a description, what a model reads. Without type, the keys written change that of the library.`
          : `attributes.${name} is not an attribute of the library: it needs a description, what a model reads: { type: 'integer', description: 'The end of the gauge.' }.`;
      }
    }
    const key = name === 'measures' ? 'measure' : name;
    keys.push(key);
    const { required } = own;
    if (typeof required === 'string' && OR.test(required.trim())) {
      groups.push([key, ...required.trim().split(/\s+or\s+|^or\s+/).filter(Boolean).map((one) => (one === 'measures' ? 'measure' : one))]);
    }
    else if (required !== undefined && required !== true && required !== false) {
      return `attributes.${name}.required is true, or 'or <attribute>' for one of two: by: { required: 'or time' }.`;
    }
  }
  for (const group of groups) {
    const unknown = group.find((name) => !keys.includes(name));
    if (unknown) {
      return `attributes: "${unknown}" is required with ${group.join(' or ')} but is not an attribute: add it, ${unknown}: {}.`;
    }
  }
  return null;
}

// What is wrong in a definition, said with what to write, or null. builtin: a declaration of the library, whose
// texts a page bundle leaves out (bin/strip_texts.mjs).
export function shapeProblem(definition, shared, { builtin = false } = {}) {
  const { tag, type } = definition;
  const old = oldShape(definition, { builtin });
  if (old) {
    return old;
  }
  if (!TYPES.includes(type)) {
    return `type is 'echarts' (render returns an ECharts option) or 'element' (render returns HTML), not ${JSON.stringify(type)}.`;
  }
  const allowed = new Set([...DATA_KEYS, ...CODE_KEYS[type], ...(builtin ? BUILTIN_KEYS : [])]);
  const unknown = Object.keys(definition).filter((key) => !allowed.has(key));
  if (unknown.length) {
    return `a definition of type ${type} has no ${unknown.join(', ')}: it takes ${Array.from(allowed).join(', ')}.`;
  }
  if (typeof definition.summary !== 'string' || (!builtin && !definition.summary.trim())) {
    return 'summary is what it shows, in one sentence: what a model reads.';
  }
  if (definition.example !== undefined && typeof definition.example !== 'string') {
    return `example is the tag as a dashboard writes it: example: '<${tag} measure="revenue"></${tag}>'.`;
  }
  const query = definition.query ?? {};
  if (query !== false && !isObject(query)) {
    return `query is false (no query of its own), or what changes the query its attributes make: { ${QUERY_KEYS.join(', ')} }.`;
  }
  const asks = query !== false;
  if (asks) {
    const wrong = Object.keys(query).find((key) => !QUERY_KEYS.includes(key));
    if (wrong) {
      return `query has no ${wrong}: it takes ${QUERY_KEYS.join(', ')}.`;
    }
    if (query.breakdownLimit !== undefined && !(Number.isInteger(query.breakdownLimit) && query.breakdownLimit > 0)) {
      return 'query.breakdownLimit is a whole number above 0.';
    }
  }
  if (type === 'echarts' && !asks) {
    return 'a component of type echarts draws its answer: query: false is for an element.';
  }
  if (definition.kind !== undefined && !KINDS.includes(definition.kind)) {
    return `kind is one of ${KINDS.join(', ')}: it is derived from the type and the attributes when not written.`;
  }
  if (definition.uses !== undefined && !(Array.isArray(definition.uses) && definition.uses.every((one) => typeof one === 'string' && TAG_LIKE.test(one)))) {
    return "uses is the list of the tags render writes: uses: ['score-card', 'line-chart'].";
  }
  if (definition.scope !== undefined && definition.scope !== 'page') {
    return "scope is 'page' (the view values its HTML names are those of the page), or not written (its own).";
  }
  const written = definition.attributes ?? {};
  const names = isObject(written) ? Object.keys(written).filter((name) => written[name] !== false) : [];
  const kind = definition.kind ?? kindOf(type, asks, names);
  return attributesProblem(written, { type, asks, builtin }, (kind === 'value' ? shared.VALUE_LIBRARY : shared.LIBRARY) || {});
}

// The data of a definition -> { manifest, query }, or a TypeError that says what to write
export function readShape(definition, shared, options = {}) {
  const problem = shapeProblem(definition, shared, options);
  if (problem) {
    throw new TypeError(`<${definition.tag}>: ${problem}`);
  }
  return deriveShape(definition, shared, exampleOf);
}

// BIComponents.define of this registry checks each definition from now on, and makes the example a model reads
checkShapesWith(shapeProblem, exampleOf);
