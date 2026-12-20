// The shape of a definition (src/registry.js, docs/reference/define.md): two types, and its data written at the top.
//
//   define({
//     tag: 'acme-gauge',
//     type: 'echarts',                                   // or 'element'
//     summary: 'A measure against its maximum, as a gauge.',
//     attributes: {
//       measure: { required: true },                     // a name of the library: its type, its description, its mistakes
//       max: { type: 'integer', default: 100, description: 'The end of the gauge.' },
//     },
//     render: ({ value, attrs }) => ({ series: [{ type: 'gauge', max: attrs.max, data: [{ value }] }] }),
//   });
//
// This module derives what the rest of the library reads of a component: its entry in the manifest (kind, summary,
// example, requires, attributes: src/manifest.js, the validators, the reference of a model) and its query (multi,
// sort, spec, extras, answer, breakdownLimit, check, none: src/query_spec.js, the page and the outputs). What is wrong in a
// definition is said by src/definition_check.js (bi_components/_definition_shape.py, line for line:
// tests/fixtures/definition_shape.json), which the validators, Node and the tests load; a page bundle only derives,
// and refuses an earlier shape (manifest, option, html, figure, compose, a class, mount, level, requires) with the new form.
// What is derived:
// - kind: echarts -> chart; element -> explore without a query, table with by or several measures, value with one
//   measure, table otherwise. `kind` overrides it.
// - attributes: a name of the library (LIBRARY of src/attributes.js) takes its attribute, with the keys written over
//   it (null removes one: compare: { only: null }); written with a type, it is replaced. Any other name needs a type
//   or is text, and a description. `measures` is the attribute measure with several values. A component that asks a
//   query also takes table, where, date-column, title, format and download (height for echarts; sort-by and limit
//   with by) without writing them; false leaves one out (download: false).
// - requires: `required: true` on an attribute; `required: 'or time'` on by: by or time.
// - example: the tag and its required attributes, when not written.
// - the query: several measures with `measures`; `query: false` asks none.
// Pure module: no DOM.

export const TYPES = ['echarts', 'element'];
// The keys of a definition that are data (a block of JSON holds them), then those that are code, per type
export const DATA_KEYS = ['tag', 'type', 'kind', 'summary', 'example', 'attributes', 'check', 'query', 'uses', 'scope'];
export const CODE_KEYS = {
  echarts: ['render', 'click', 'maps', 'describe', 'outputs'],
  element: ['render', 'update', 'unmount', 'css', 'actions', 'escape', 'inline', 'title', 'empty', 'describe', 'outputs'],
};
// What `query` may change of the query derived from the attributes (a block of JSON holds the data only)
export const QUERY_DATA = ['breakdownLimit'];

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// What a component that asks a query takes without writing it
export const QUERY_COMMON = ['table', 'where', 'date-column', 'title', 'format', 'download'];
// What an earlier shape writes, said with the new form: a message, or null
export function oldShape(definition, { builtin = false } = {}) {
  // The keys of an earlier shape, and what to write instead (the page says it too; src/definition_check.js the rest)
  const OLD_KEYS = {
    manifest: "manifest is not written any more: kind, summary, example and attributes go at the top of the definition, and requires is required: true on an attribute: { tag, type: 'echarts', summary, attributes: { measure: { required: true } }, render }.",
    option: "option(answer, ctx) is now type: 'echarts' with render(data, ctx), which returns the option.",
    html: "html: { render, css, actions } is now type: 'element' with render(data, ctx), css and actions at the top.",
    figure: "figure: { html, css } is now type: 'element' with render(data, ctx): one measure gets data.value, data.text, data.comparison.",
    compose: "compose: { template, css } is now type: 'element', query: false, render(data, ctx) and uses: the tags it writes.",
    element: "element (a class) is now type: 'element' with update(el, data, ctx), and unmount(el) to free what it built.",
    mount: "mount(el, ctx) is now update(el, data, ctx) alone: el stays the same from one answer to the next, build on the first call (el.map ||= L.map(el)); unmount(el) frees what it built.",
    level: "level is now type: 'echarts' or 'element'.",
    requires: "requires is now uses: the tags render writes.",
  };
  const OLD_QUERY = {
    multi: 'query.multi is now attributes: { measures: {} } for several measures.',
    check: 'query.check is now check, at the top.',
    none: 'query: { none: true } is now query: false.',
  };
  // (element: a class, still written by the tables of the library)
  const key = Object.keys(OLD_KEYS).find((one) => definition[one] !== undefined && !(builtin && one === 'element'));
  if (key) {
    return OLD_KEYS[key];
  }
  const query = isObject(definition.query) ? definition.query : {};
  const old = Object.keys(OLD_QUERY).find((one) => query[one] !== undefined);
  return old ? OLD_QUERY[old] : null;
}

// The kind of a component, from its type, whether it asks a query and the names of its attributes
export const kindOf = (type, asks, names) => (type === 'echarts' ? 'chart' : !asks ? 'explore'
  : names.includes('by') || names.includes('measures') ? 'table' : names.includes('measure') ? 'value' : 'table');

// The names of the attributes it has, in order: those written, then those a query implies (false leaves one out)
export function attributeNames(written, type, asks) {
  const names = Object.keys(written);
  const implied = asks ? [...QUERY_COMMON, ...(type === 'echarts' ? ['height'] : []), ...(names.includes('by') ? ['sort-by', 'limit'] : [])] : [];
  return { implied, all: [...names, ...implied.filter((one) => !names.includes(one))] };
}

// An attribute as the manifest writes it: that of the library with the keys written over it (null removes one), or
// the one written with its type
export function attributeOf(own, shared) {
  const { required: _required, ...keys } = own;
  // (the object of the library itself when nothing is written over it: the reference describes it once)
  if (shared && !Object.keys(keys).length) {
    return shared;
  }
  return Object.fromEntries(Object.entries(keys.type === undefined ? { ...(shared || { type: 'text' }), ...keys } : keys).filter(([, value]) => value !== null && value !== undefined));
}

// required: 'or time' -> the names of the group, measures written measure
export const orGroup = (key, required) => [key, ...required.trim().split(/\s+or\s+|^or\s+/).filter(Boolean).map((one) => (one === 'measures' ? 'measure' : one))];

// The data of a definition -> { manifest, query }: its entry in the manifest and its query, as the library reads them.
// Checked before by src/definition_check.js where a model or its author reads the problems (the validators, Node, the
// tests), which also gives exampleOf (the example made for a model); a page bundle derives only, without example.
// `shared`: src/attributes.js (LIBRARY, VALUE_LIBRARY).
export function deriveShape(definition, shared, exampleOf = null) {
  const { tag, type } = definition;
  const query = definition.query ?? {};
  const asks = query !== false;
  const written = isObject(definition.attributes) ? definition.attributes : {};
  const kind = definition.kind ?? kindOf(type, asks, Object.keys(written).filter((name) => written[name] !== false));
  const library = (kind === 'value' ? shared.VALUE_LIBRARY : shared.LIBRARY) || {};
  const { implied, all } = attributeNames(written, type, asks);
  const attributes = {};
  const requires = [];
  for (const name of all) {
    const own = Object.hasOwn(written, name) ? written[name] : {};
    if (own === false && implied.includes(name)) {
      continue;
    }
    // measures: the attribute measure="a, b", several values
    const key = name === 'measures' ? 'measure' : name;
    attributes[key] = attributeOf(own, Object.hasOwn(library, name) ? library[name] : undefined);
    const group = own.required === true ? [key] : typeof own.required === 'string' ? orGroup(key, own.required) : null;
    if (group && !requires.some((one) => [...one].sort().join() === [...group].sort().join())) {
      requires.push(group);
    }
  }
  const manifest = {
    kind,
    summary: definition.summary,
    example: definition.example ?? exampleOf?.(tag, attributes, requires),
    ...(definition.semanticExample !== undefined ? { semanticExample: definition.semanticExample } : {}),
    ...(definition.only !== undefined ? { only: definition.only } : {}),
    ...(requires.length ? { requires } : {}),
    attributes,
  };
  const check = definition.check !== undefined ? { check: definition.check } : {};
  const internal = asks ? { ...query, multi: attributes.measure?.type === 'measures', ...check } : { none: true, ...check };
  return { manifest, query: internal };
}

// ---- At run time: the attributes render is given ----

const LIST_TYPES = ['measures', 'dimensions', 'formats'];

// The attributes as render reads them: each declared one typed (a number, true / false, a list), its default when
// not written; the others as written (param-*)
export function typedAttributes(attributes, written) {
  const typed = { ...written };
  for (const [name, entry] of Object.entries(attributes || {})) {
    const value = Object.hasOwn(written, name) ? written[name] : null;
    if (value === null || value === undefined) {
      typed[name] = entry.default ?? (entry.type === 'boolean' ? false : LIST_TYPES.includes(entry.type) ? [] : null);
      continue;
    }
    if (entry.type === 'integer' || entry.type === 'number') {
      const number = Number(String(value).trim());
      typed[name] = String(value).trim() !== '' && Number.isFinite(number) ? number : entry.default ?? null;
    }
    else if (entry.type === 'boolean') {
      typed[name] = value !== 'false';
    }
    else if (LIST_TYPES.includes(entry.type)) {
      typed[name] = splitTop(value);
    }
    else {
      typed[name] = value;
    }
  }
  return typed;
}

// "sum(a), round(avg(b), 2)" -> ["sum(a)", "round(avg(b), 2)"]: the commas inside parentheses do not split
function splitTop(text) {
  const items = [];
  let depth = 0;
  let current = '';
  for (const character of String(text)) {
    depth += character === '(' ? 1 : character === ')' ? -1 : 0;
    if (character === ',' && depth === 0) {
      items.push(current.trim());
      current = '';
    }
    else {
      current += character;
    }
  }
  items.push(current.trim());
  return items.filter(Boolean);
}
